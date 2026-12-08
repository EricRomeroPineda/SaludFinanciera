import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import sharp from 'sharp'
import { pool } from './db.js'
import { getBackground, handleBackgroundRoute, saveBackground } from './background-photo.js'

const image = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#4488aa' } }).png().toBuffer()
const diskPath = (root, photo) => {
  const parts = photo.split('/')
  return join(root, decodeURIComponent(parts[4]), 'perfil', parts[5])
}

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'sf-background-'))
  const previous = process.env.PROFILE_PHOTO_DIR
  process.env.PROFILE_PHOTO_DIR = root
  t.after(async () => {
    if (previous === undefined) delete process.env.PROFILE_PHOTO_DIR
    else process.env.PROFILE_PHOTO_DIR = previous
    await rm(root, { recursive: true, force: true })
  })
  const state = { root, user: { correo: 'ana@example.com', correo_verificado: 1 }, backgrounds: {}, pending: [], calls: [] }
  let snapshot
  const execute = async (sql, params) => {
    state.calls.push({ sql, params })
    assert.equal((sql.match(/\?/g) || []).length, params.length)
    if (sql.includes('FROM usuario WHERE')) return params[0] === 7 ? [[state.user]] : [[]]
    if (sql.includes('FROM usuario_fondo')) {
      if (sql.includes('AND foto =')) return [Object.values(state.backgrounds).filter((background) => background.photo === params[1])]
      return [state.backgrounds[params[1]] ? [state.backgrounds[params[1]]] : []]
    }
    if (state.fail && sql.startsWith('INSERT INTO usuario_fondo')) throw new Error('Write failed')
    if (sql.startsWith('INSERT INTO usuario_fondo')) state.backgrounds[params[3]] = { photo: params[1], mode: params[2], opacity: params[4], imageOpacity: params[5] }
    else if (sql.startsWith('DELETE FROM usuario_fondo')) delete state.backgrounds[params[1]]
    else if (sql.startsWith('INSERT INTO archivo_borrado_pendiente')) state.pending.push(params[0])
    else if (sql.startsWith('DELETE FROM archivo_borrado_pendiente')) state.pending = state.pending.filter((photo) => photo !== params[0])
    else assert.fail(sql)
    return [{ affectedRows: 1 }]
  }
  t.mock.method(pool, 'execute', execute)
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => { snapshot = structuredClone({ backgrounds: state.backgrounds, pending: state.pending }) },
    execute, commit: async () => {},
    rollback: async () => { Object.assign(state, snapshot) }, release() {},
  }))
  return state
}

test('verified users save backgrounds in perfil, preserve proportions and persist all presentation modes', async (t) => {
  const state = await setup(t)
  assert.deepEqual(await getBackground(7), { photo: null, mode: 'stretched', opacity: 92, imageOpacity: 20 })
  const saved = await saveBackground(7, 'mosaic', image)
  assert.match(saved.photo, /^\/api\/background-photo\/7\/ana@example.com\//)
  const metadata = await sharp(await readFile(diskPath(state.root, saved.photo))).metadata()
  assert.equal(metadata.format, 'webp')
  assert.equal(metadata.width, 2560)
  assert.equal(metadata.height, 1280)
  for (const mode of ['centered', 'stretched', 'mosaic']) {
    assert.equal((await saveBackground(7, mode)).photo, saved.photo)
    assert.deepEqual(await getBackground(7), { photo: saved.photo, mode, opacity: 92, imageOpacity: 20 })
  }
  assert.equal(state.pending.length, 0)
})

test('each section persists an independent image and mode without replacing or deleting another section', async (t) => {
  const state = await setup(t)
  const menu = await saveBackground(7, 'mosaic', image)
  const finance = await saveBackground(7, 'centered', image, false, 'finance')
  assert.notEqual(menu.photo, finance.photo)
  assert.deepEqual(await getBackground(7), { photo: menu.photo, mode: 'mosaic', opacity: 92, imageOpacity: 20 })
  assert.deepEqual(await getBackground(7, 'finance'), { photo: finance.photo, mode: 'centered', opacity: 92, imageOpacity: 20 })
  assert.deepEqual(await getBackground(7, 'storage'), { photo: null, mode: 'stretched', opacity: 92, imageOpacity: 20 })
  await saveBackground(7, 'stretched', null, false, 'finance')
  assert.equal((await getBackground(7)).mode, 'mosaic')
  await saveBackground(7, null, null, true, 'finance')
  assert.equal((await getBackground(7, 'finance')).photo, null)
  assert.ok((await readFile(diskPath(state.root, menu.photo))).length)
  assert.equal(state.pending.length, 0)
  await assert.rejects(getBackground(7, 'invalid'), { statusCode: 400 })
  await assert.rejects(saveBackground(7, 'centered', image, false, '../menu'), { statusCode: 400 })
})

test('opacity changes reuse the photo and stay independent per section', async (t) => {
  await setup(t)
  const menu = await saveBackground(7, 'mosaic', image, false, 'menu', 60)
  const finance = await saveBackground(7, 'centered', image, false, 'finance', 100)
  await saveBackground(7, 'mosaic', null, false, 'menu', 85)
  assert.deepEqual(await getBackground(7), { photo: menu.photo, mode: 'mosaic', opacity: 85, imageOpacity: 20 })
  assert.deepEqual(await getBackground(7, 'finance'), { photo: finance.photo, mode: 'centered', opacity: 100, imageOpacity: 20 })
})

test('image opacity supports both endpoints independently from panels and other sections', async (t) => {
  await setup(t)
  const menu = await saveBackground(7, 'mosaic', image, false, 'menu', 92, 0)
  const finance = await saveBackground(7, 'centered', image, false, 'finance', 80, 100)
  await saveBackground(7, 'mosaic', null, false, 'menu', 92, 55)
  assert.deepEqual(await getBackground(7), { photo: menu.photo, mode: 'mosaic', opacity: 92, imageOpacity: 55 })
  assert.deepEqual(await getBackground(7, 'finance'), { photo: finance.photo, mode: 'centered', opacity: 80, imageOpacity: 100 })
  for (const value of [-1, 101, 50.5, '50', null]) {
    await assert.rejects(saveBackground(7, 'mosaic', null, false, 'menu', 92, value), { statusCode: 400 })
  }
})

test('replacement and removal delete the previous image; failed writes preserve the saved background', async (t) => {
  const state = await setup(t)
  const first = await saveBackground(7, 'stretched', image)
  state.fail = true
  await assert.rejects(saveBackground(7, 'mosaic', image), /Write failed/)
  assert.deepEqual(await getBackground(7), { photo: first.photo, mode: first.mode, opacity: 92, imageOpacity: 20 })
  assert.equal((await readdir(join(state.root, 'ana@example.com', 'perfil'))).length, 1)
  state.fail = false
  const second = await saveBackground(7, 'centered', image)
  await assert.rejects(readFile(diskPath(state.root, first.photo)), { code: 'ENOENT' })
  assert.notEqual(first.photo, second.photo)
  assert.deepEqual(await saveBackground(7, null, null, true), { photo: null, mode: 'stretched', opacity: 92, imageOpacity: 20, warning: '' })
  await assert.rejects(readFile(diskPath(state.root, second.photo)), { code: 'ENOENT' })
  assert.equal(state.pending.length, 0)
})

test('unverified users, unsupported modes, missing photos and invalid files cannot save a background', async (t) => {
  const state = await setup(t)
  await assert.rejects(saveBackground(7, 'invalid', image), { statusCode: 400 })
  for (const opacity of [59, 101, 80.5, '80', null]) {
    await assert.rejects(saveBackground(7, 'centered', image, false, 'menu', opacity), { statusCode: 400 })
  }
  await assert.rejects(saveBackground(7, 'centered'), { statusCode: 400 })
  await assert.rejects(saveBackground(7, 'centered', Buffer.from('invalid')), { statusCode: 400 })
  state.user.correo_verificado = 0
  await assert.rejects(saveBackground(7, 'centered', Buffer.from('invalid')), { statusCode: 403 })
  const request = Readable.from([image])
  request.method = 'POST'
  await assert.rejects(handleBackgroundRoute(request, {}, new URL('http://localhost/api/auth/background?mode=mosaic'), {
    getUserId: async () => 7, readJson: () => assert.fail(), sendJson: () => assert.fail(),
  }), { statusCode: 403 })
  assert.equal(request.readableEnded, false)
})

test('private background reads authenticate, enforce ownership and reject obsolete filenames', async (t) => {
  await setup(t)
  const first = await saveBackground(7, 'centered', image)
  const context = { getUserId: async () => 7, readJson: () => assert.fail(), sendJson: () => assert.fail() }
  let headers
  let body
  const response = { writeHead(status, values) { assert.equal(status, 200); headers = values }, end(value) { body = value } }
  await handleBackgroundRoute({ method: 'HEAD' }, response, new URL(`http://localhost${first.photo}`), context)
  assert.equal(body, undefined)
  assert.equal(headers['Cache-Control'], 'private, no-store')
  assert.equal(headers['Content-Type'], 'image/webp')
  await assert.rejects(handleBackgroundRoute({ method: 'GET' }, response, new URL(`http://localhost${first.photo}`),
    { ...context, getUserId: async () => 8 }), { statusCode: 403 })
  await saveBackground(7, 'centered', image)
  await assert.rejects(handleBackgroundRoute({ method: 'GET' }, response, new URL(`http://localhost${first.photo}`), context), { statusCode: 404 })
  assert.equal(await handleBackgroundRoute({ method: 'GET' }, response, new URL(`http://localhost${first.photo}`),
    { ...context, getUserId: async () => null }), true)
})
