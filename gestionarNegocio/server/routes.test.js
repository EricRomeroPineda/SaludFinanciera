import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { pool } from '../../server/db.js'
import { createBusiness, getBusinesses, handleBusinessRoute } from './routes.js'
import { getRecordImageInfo, handleRecordImageRoute } from '../../server/record-images.js'

after(() => pool.end())

function database(t, changes = {}) {
  const state = { statements: [], committed: false, rolledBack: false, verified: true, accountOwner: 7, ...changes }
  const execute = async (sql, params) => {
    state.statements.push({ sql, params })
    if (state.fail?.(sql)) throw new Error('Fallo de registro')
    if (sql.startsWith('SELECT correo')) return [[{ correo: 'Ana@Example.com', correo_verificado: state.verified ? 1 : 0 }]]
    if (sql.startsWith('SELECT id FROM cuenta')) return [params[1] === state.accountOwner ? [{ id: params[0] }] : []]
    if (sql.startsWith('INSERT INTO negocio ')) return [{ insertId: 9 }]
    if (sql.startsWith('INSERT')) return [{ affectedRows: 1 }]
    assert.fail(sql)
  }
  t.mock.method(pool, 'getConnection', async () => ({
    execute, beginTransaction: async () => {}, commit: async () => { state.committed = true },
    rollback: async () => { state.rolledBack = true }, release() {},
  }))
  return state
}

async function storage(t) {
  const root = await mkdtemp(join(tmpdir(), 'sf-business-'))
  const previous = process.env.PROFILE_PHOTO_DIR
  process.env.PROFILE_PHOTO_DIR = root
  t.after(async () => {
    if (previous === undefined) delete process.env.PROFILE_PHOTO_DIR
    else process.env.PROFILE_PHOTO_DIR = previous
    await rm(root, { recursive: true, force: true })
  })
  return root
}

test('an exclusive business account is created at zero without changing personal accounts', async (t) => {
  const state = database(t)
  assert.deepEqual(await createBusiness(7, { name: ' Mi tienda ', type: 'point-of-sale', moneyMode: 'business' }), { id: 9 })
  const insert = state.statements.find(({ sql }) => sql.startsWith('INSERT INTO negocio '))
  assert.deepEqual(insert.params, [7, 'Mi tienda', 'point-of-sale', null])
  assert.ok(state.statements.some(({ sql, params }) => sql === 'INSERT INTO negocio_cuenta (id_negocio) VALUES (?)' && params[0] === 9))
  assert.ok(state.statements.every(({ sql }) => !/UPDATE cuenta|INSERT INTO cuenta/.test(sql)))
  assert.equal(state.committed, true)
})

test('personal account selection checks ownership under lock and does not create an exclusive account', async (t) => {
  const state = database(t)
  await createBusiness(7, { name: 'Inversión', type: 'classic-investment', moneyMode: 'personal', accountId: 12, userId: 8 })
  assert.deepEqual(state.statements.find(({ sql }) => sql.startsWith('SELECT id FROM cuenta')).params, [12, 7])
  assert.match(state.statements.find(({ sql }) => sql.startsWith('SELECT id FROM cuenta')).sql, /FOR UPDATE/)
  assert.deepEqual(state.statements.find(({ sql }) => sql.startsWith('INSERT INTO negocio ')).params, [7, 'Inversión', 'classic-investment', 12])
  assert.ok(state.statements.every(({ sql }) => !sql.startsWith('INSERT INTO negocio_cuenta')))
  state.accountOwner = 8
  await assert.rejects(createBusiness(7, { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'personal', accountId: 12 }), { statusCode: 404 })
  assert.equal(state.rolledBack, true)
})

test('invalid names, types, account mode and image bodies are rejected before database writes', async (t) => {
  const state = database(t)
  const base = { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' }
  for (const changes of [{ name: '' }, { name: 'a'.repeat(101) }, { type: 'unknown' }, { moneyMode: '' },
    { moneyMode: 'personal', accountId: '' }, { accountId: 12 }, { image: 'not base64!' }, { image: {} }]) {
    await assert.rejects(createBusiness(7, { ...base, ...changes }), { statusCode: 400 })
  }
  assert.deepEqual(state.statements, [])
})

test('the business image uses the existing engine and verified user folder in the registration transaction', async (t) => {
  const root = await storage(t)
  const state = database(t)
  const image = await sharp({ create: { width: 160, height: 80, channels: 3, background: '#147d64' } }).png().toBuffer()
  await createBusiness(7, { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business', image: image.toString('base64') })
  const saved = state.statements.find(({ sql }) => sql.startsWith('INSERT INTO usuario_imagen_registro'))
  assert.deepEqual(saved.params.slice(0, 3), [7, 'business', 9])
  assert.match(saved.params[3], /^ana@example\.com\/tarjetas\/[a-f0-9-]{36}\.webp$/)
  const metadata = await sharp(await readFile(join(root, saved.params[3]))).metadata()
  assert.equal(metadata.format, 'webp')
  assert.equal(metadata.width, 160)
  assert.equal(state.committed, true)
  t.mock.method(pool, 'execute', async (sql, params) => {
    if (sql.includes('FROM negocio r')) {
      assert.deepEqual(params, [9, 7])
      assert.doesNotMatch(sql, /familia_integrante/)
      return [[{ ownerId: 7, name: 'Mi tienda', type: 'business' }]]
    }
    if (sql.startsWith('SELECT archivo')) {
      assert.deepEqual(params, [7, 'business', 9])
      return [[{ archivo: saved.params[3] }]]
    }
    if (sql.startsWith('SELECT correo')) return [[{ correo: 'ana@example.com', correo_verificado: 1 }]]
    assert.fail(sql)
  })
  const info = await getRecordImageInfo(7, 'business', 9)
  assert.equal(info.canEdit, true)
  assert.equal(info.custom, true)
  assert.match(info.imageUrl, /^\/api\/record-images\/business\/9\/[a-f0-9-]{36}\.webp$/)
  assert.equal(await handleRecordImageRoute({ method: 'GET' }, {
    writeHead(status, headers) {
      assert.equal(status, 200)
      assert.equal(headers['Content-Type'], 'image/webp')
      assert.equal(headers['Cache-Control'], 'private, no-cache')
    },
    end(buffer) { assert.ok(Buffer.isBuffer(buffer)) },
  }, new URL(info.imageUrl, 'http://localhost'), { getUserId: async () => 7, sendJson() {} }), true)
})

test('unverified images and failed registration roll back without leaving image files', async (t) => {
  const root = await storage(t)
  const state = database(t, { verified: false })
  const input = { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' }
  const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#147d64' } }).png().toBuffer()
  await assert.rejects(createBusiness(7, { ...input, image: image.toString('base64') }), { statusCode: 403 })
  assert.ok(state.statements.every(({ sql }) => !sql.startsWith('INSERT')))
  state.verified = true
  state.fail = (sql) => sql.startsWith('INSERT INTO usuario_imagen_registro')
  await assert.rejects(createBusiness(7, { ...input, image: image.toString('base64') }), /Fallo de registro/)
  const saved = state.statements.find(({ sql }) => sql.startsWith('INSERT INTO usuario_imagen_registro'))
  await assert.rejects(readFile(join(root, saved.params[3])), { code: 'ENOENT' })
  assert.equal(state.committed, false)
  assert.equal(state.rolledBack, true)
  state.fail = null
  await assert.rejects(createBusiness(7, { ...input, image: Buffer.from('invalid-image').toString('base64') }), { statusCode: 400 })
})

test('listing scopes businesses and selectable accounts to the session user', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.deepEqual(params, [7])
    if (sql.startsWith('SELECT n.id')) {
      assert.match(sql, /WHERE n.id_usuario = \?/)
      assert.match(sql, /c.id_usuario = n.id_usuario/)
      return [[{ id: 9, name: 'Mi tienda', type: 'point-of-sale', balance: '0.00' }]]
    }
    if (sql.startsWith('SELECT id,')) {
      assert.match(sql, /WHERE id_usuario = \?/)
      return [[{ id: 12, name: 'Mi débito' }]]
    }
    return [[{ correo: 'ana@example.com', correo_verificado: 1 }]]
  })
  const data = await getBusinesses(7)
  assert.equal(data.businesses.length, 1)
  assert.equal(data.accounts.length, 1)
  assert.equal(data.canCustomizeImage, true)
})

test('business image access is private even when the viewer is a family member', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.match(sql, /FROM negocio r/)
    assert.doesNotMatch(sql, /familia_integrante/)
    assert.deepEqual(params, [9, 8])
    return [[]]
  })
  await assert.rejects(getRecordImageInfo(8, 'business', 9), { statusCode: 404 })
})

test('business routes authenticate before reading input and allow the bounded image body', async (t) => {
  const url = new URL('http://localhost/api/businesses')
  const helpers = { getUserId: async () => null, readJson: () => assert.fail('Must authenticate'), sendJson() {} }
  assert.equal(await handleBusinessRoute({ method: 'POST' }, {}, url, helpers), true)
  assert.equal(await handleBusinessRoute({ method: 'GET' }, {}, url, helpers), true)
  database(t)
  await handleBusinessRoute({ method: 'POST' }, {}, url, {
    getUserId: async () => 7,
    readJson: async (_, limit) => {
      assert.equal(limit, 8 * 1024 * 1024)
      return { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' }
    },
    sendJson: (_, status, payload) => {
      assert.equal(status, 201)
      assert.deepEqual(payload, { id: 9 })
    },
  })

})
