import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { pool } from './db.js'
import { deleteRecordImage, getRecordImageInfo, handleRecordImageRoute, queueRecordImageRemoval, saveRecordImage } from './record-images.js'
import { readRecordImage, normalizeRecordImage } from './record-image-files.js'
import { userStoragePath } from './user-storage.js'
import { deletePlan } from '../saludFinanciera/server/modules.js'

after(() => pool.end())
const relations = ['account', 'plan', 'subscription', 'loan']
const png = await sharp({ create: { width: 160, height: 80, channels: 3, background: '#147d64' } }).png().toBuffer()

function database(t) {
  const state = { verified: true, family: false, images: new Map(), pending: [], statements: [], committed: 0 }
  const execute = async (sql, params = []) => {
    state.statements.push({ sql, params })
    if (sql.startsWith('SELECT correo')) return [[{ correo: 'Ana@Example.com', correo_verificado: state.verified ? 1 : 0 }]]
    if (/FROM (cuenta|plan_futuro|suscripciones|prestamo) r/.test(sql)) {
      const permitted = params[0] === 9 && (params[1] === 7 || (params.length === 3 && state.family))
      return [permitted ? [{ ownerId: 7, name: 'BBVA', type: 'Tarjeta de débito' }] : []]
    }
    if (sql.includes('FROM catalogo_tarjeta_imagen r')) return [[{
      id: 3, keyword: 'BBVA', scope: 'banco', kind: 'general', file: 'catalog.webp', version: 'admin-version', alias: null,
    }]]
    const key = JSON.stringify(params.slice(0, 3))
    if (sql.startsWith('SELECT archivo')) return [state.images.has(key) ? [{ archivo: state.images.get(key) }] : []]
    if (sql.startsWith('INSERT INTO usuario_imagen_registro')) {
      state.images.set(key, params[3])
      return [{ affectedRows: 1 }]
    }
    if (sql.includes("VALUES ('tarjeta'")) {
      state.pending.push(params[0])
      return [{ affectedRows: 1 }]
    }
    if (sql.includes("SELECT 'tarjeta', archivo")) {
      if (state.images.has(key)) state.pending.push(state.images.get(key))
      return [{ affectedRows: 1 }]
    }
    if (sql.startsWith('DELETE FROM usuario_imagen_registro')) {
      state.images.delete(key)
      return [{ affectedRows: 1 }]
    }
    assert.fail(sql)
  }
  t.mock.method(pool, 'execute', execute)
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => {}, execute, commit: async () => { state.committed++ },
    rollback: async () => {}, release() {},
  }))
  return state
}

async function storage(t) {
  const root = await mkdtemp(join(tmpdir(), 'sf-record-images-'))
  const previous = process.env.PROFILE_PHOTO_DIR
  process.env.PROFILE_PHOTO_DIR = root
  t.after(async () => {
    if (previous === undefined) delete process.env.PROFILE_PHOTO_DIR
    else process.env.PROFILE_PHOTO_DIR = previous
    await rm(root, { recursive: true, force: true })
  })
  return root
}

test('each record uses the administrator image by default and editing requires verified ownership', async (t) => {
  const state = database(t)
  for (const relation of relations) {
    const info = await getRecordImageInfo(7, relation, 9)
    assert.equal(info.custom, false)
    assert.equal(info.canEdit, true)
    assert.equal(info.imageUrl, '/api/card-images/3/admin-version.webp')
    state.verified = false
    assert.equal((await getRecordImageInfo(7, relation, 9)).canEdit, false)
    state.verified = true
    await assert.rejects(getRecordImageInfo(8, relation, 9), { statusCode: 404 })
    state.family = true
    assert.equal((await getRecordImageInfo(8, relation, 9, true)).canEdit, false)
    assert.equal((await getRecordImageInfo(7, relation, 9, true)).canEdit, false)
    state.family = false
  }
})

test('unverified and foreign writes are rejected before reading or decoding images', async (t) => {
  const state = database(t)
  state.verified = false
  await assert.rejects(saveRecordImage(7, 'account', 9, Buffer.from('invalid')), { statusCode: 403 })
  state.verified = true
  await assert.rejects(saveRecordImage(8, 'account', 9, png), { statusCode: 404 })
  await assert.rejects(deleteRecordImage(8, 'account', 9), { statusCode: 404 })
  const request = { method: 'POST', headers: {}, [Symbol.asyncIterator]() { assert.fail('Must authorize before buffering') } }
  state.verified = false
  await assert.rejects(handleRecordImageRoute(request, {}, new URL('http://localhost/api/record-images/account/9'), {
    getUserId: async () => 7, sendJson() {},
  }), { statusCode: 403 })
})

test('personal images are isolated by record and stored in the verified email folder, replacing only their own file', async (t) => {
  const state = database(t)
  const root = await storage(t)
  for (const relation of relations) {
    const result = await saveRecordImage(7, relation, 9, png)
    const reference = state.images.get(JSON.stringify([7, relation, 9]))
    assert.match(reference, /^ana@example\.com\/tarjetas\/[a-f0-9-]{36}\.webp$/)
    const image = await readFile(join(root, reference))
    const metadata = await sharp(image).metadata()
    assert.equal(metadata.width, 160)
    assert.equal(metadata.height, 80)
    assert.equal(metadata.format, 'webp')
    assert.equal((await getRecordImageInfo(7, relation, 9)).imageUrl, result.imageUrl)
  }
  const old = state.images.get(JSON.stringify([7, 'account', 9]))
  await saveRecordImage(7, 'account', 9, png)
  await assert.rejects(readRecordImage(old), { code: 'ENOENT' })
  assert.ok(state.pending.includes(old))
  assert.equal(state.images.size, 4)
  await deleteRecordImage(7, 'account', 9)
  const restored = await getRecordImageInfo(7, 'account', 9)
  assert.equal(restored.custom, false)
  assert.equal(restored.imageUrl, '/api/card-images/3/admin-version.webp')
  assert.equal(state.images.size, 3)
})

test('saved square and rectangular outputs retain their shape and report it for reopening the editor', async (t) => {
  database(t)
  await storage(t)
  for (const [width, height, shape] of [[600, 600, 'square'], [900, 600, 'rectangle']]) {
    const edited = await sharp({ create: { width, height, channels: 4, background: '#147d64' } }).webp().toBuffer()
    await saveRecordImage(7, 'plan', 9, edited)
    const info = await getRecordImageInfo(7, 'plan', 9)
    assert.equal(info.shape, shape)
    const normalized = await sharp(await normalizeRecordImage(edited)).metadata()
    assert.equal(normalized.width, width)
    assert.equal(normalized.height, height)
  }
})

test('image reads check current family membership and reject obsolete versions', async (t) => {
  const state = database(t)
  await storage(t)
  const saved = await saveRecordImage(7, 'loan', 9, png)
  let etag
  const response = { writeHead(status, headers) {
    assert.equal(status, 200)
    assert.equal(headers['Cache-Control'], 'private, no-cache')
    etag = headers.ETag
  }, end(image) { assert.ok(Buffer.isBuffer(image)) } }
  const options = { getUserId: async () => 8, sendJson() {} }
  const request = { method: 'GET' }
  state.family = true
  await handleRecordImageRoute(request, response, new URL(`http://localhost${saved.imageUrl}`), options)
  const conditionalRequest = { method: 'GET', headers: { 'if-none-match': etag } }
  await handleRecordImageRoute(conditionalRequest, {
    writeHead(status) { assert.equal(status, 304) },
    end(buffer) { assert.equal(buffer, undefined) },
  }, new URL(`http://localhost${saved.imageUrl}`), options)
  state.family = false
  await assert.rejects(handleRecordImageRoute(conditionalRequest, {
    writeHead() { assert.fail('A revoked viewer must never receive 304') }, end() {},
  }, new URL(`http://localhost${saved.imageUrl}`), options), { statusCode: 404 })
  await saveRecordImage(7, 'loan', 9, png)
  await assert.rejects(handleRecordImageRoute(request, response, new URL(`http://localhost${saved.imageUrl}`), {
    ...options, getUserId: async () => 7,
  }), { statusCode: 404 })
})

test('image normalization rejects invalid data and user paths do not allow traversal', async () => {
  await assert.rejects(normalizeRecordImage(Buffer.from('<svg></svg>')), { statusCode: 400 })
  assert.throws(() => userStoragePath('..', 'tarjetas', '11111111-1111-4111-8111-111111111111.webp'))
  await assert.rejects(readRecordImage('../tarjetas/file.webp'), { statusCode: 404 })
})

test('record removal queues personal files and deletes the reference in the same transaction', async (t) => {
  const statements = []
  const connection = { execute: async (sql, params) => { statements.push({ sql, params }); return [{ affectedRows: 1 }] } }
  await queueRecordImageRemoval(connection, 7, 'plan', 9)
  await queueRecordImageRemoval(connection, 7)
  assert.match(statements[0].sql, /INSERT INTO archivo_borrado_pendiente/)
  assert.deepEqual(statements[0].params, [7, 'plan', 9])
  assert.match(statements[1].sql, /^DELETE FROM usuario_imagen_registro/)
  assert.deepEqual(statements[2].params, [7])
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => {}, release() {}, rollback: async () => {},
    execute: async (sql, params) => {
      statements.push({ sql, params })
      if (sql.startsWith('SELECT id')) return [[{ id: 9 }]]
      if (sql.startsWith('SELECT COUNT')) return [[{ count: 0 }]]
      return [{ affectedRows: 1 }]
    },
    commit: async () => { statements.push({ sql: 'COMMIT' }) },
  }))
  await deletePlan(7, 9)
  const queue = statements.findLastIndex((entry) => entry.sql.includes("SELECT 'tarjeta', archivo"))
  const deletion = statements.findIndex((entry) => entry.sql.startsWith('DELETE FROM plan_futuro'))
  assert.ok(queue < deletion)
  assert.equal(statements.at(-1).sql, 'COMMIT')
})
