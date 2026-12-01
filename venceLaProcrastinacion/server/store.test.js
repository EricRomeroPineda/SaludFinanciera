import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { pool } from '../../server/db.js'
import { handleMomentumRoute } from './routes.js'
import { handleMomentumStoreRoute, storeInput } from './store.js'
import { applyHabitCommand, habitsSnapshot, initialHabits } from './habits.js'

const draft = () => ({ title: 'Mi mañana', description: 'Un comienzo amable', goalDays: 21, published: true,
  activities: [{ title: 'Leer', durationSeconds: 300 }, { title: 'Caminar', durationSeconds: 600 }] })
const command = (version = 0, number = 1) => ({ command: 'importGroup', templateId: 7, version,
  commandId: `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`, timezone: 'America/Mexico_City' })
const template = () => ({ ...draft(), id: 7, imageUrl: '/api/momentum/store/7/photo' })
async function route(path, method = 'GET', body = {}, userId = 3, handler = handleMomentumStoreRoute) {
  const response = { writeHead(status, headers) { this.status = status; this.headers = headers }, end(buffer) { this.buffer = buffer } }
  await handler({ method }, response, new URL(path, 'http://localhost'), {
    getUserId: async () => userId,
    readJson: async (_request, limit) => {
      if (path.startsWith('/api/admin/momentum-store')) assert.equal(limit, 8 * 1024 * 1024)
      return body
    },
    sendJson: (res, status, data) => Object.assign(res, { status, data }),
  })
  return response
}

test('store input validates limits and strips untrusted activity fields', () => {
  assert.deepEqual(storeInput({ ...draft(), activities: [{ title: ' Leer ', durationSeconds: 60, completed: true }] }).activities,
    [{ title: 'Leer', durationSeconds: 60 }])
  for (const patch of [{ title: '' }, { description: 'a'.repeat(601) }, { goalDays: 0 }, { goalDays: 1.5 },
    { published: 'true' }, { activities: [] }, { activities: Array(51).fill(draft().activities[0]) },
    { activities: [null] }, { activities: [{ title: 'Leer', durationSeconds: 59 }] },
    { activities: [{ title: 'Leer', durationSeconds: 14401 }] }]) {
    assert.throws(() => storeInput({ ...draft(), ...patch }), { statusCode: 400 })
  }
})

test('import copies only trusted template data, is independent, idempotent and starts without progress', () => {
  const state = initialHabits()
  const source = template()
  const body = { ...command(), title: 'Injected', activities: [{ completed: true }] }
  applyHabitCommand(state, body, Date.now(), source)
  source.activities[0].title = 'Changed catalog'
  source.title = 'Changed catalog'
  const snapshot = habitsSnapshot(state, Date.now(), body.timezone)
  assert.equal(snapshot.groups[0].title, 'Mi mañana')
  assert.equal(snapshot.groups[0].activities[0].title, 'Leer')
  assert.deepEqual(snapshot.groups[0].activities.map((item) => item.id), [2, 3])
  assert.ok(snapshot.groups[0].activities.every((item) => !item.completedToday))
  assert.deepEqual(snapshot.groups[0].achievedDays, [])
  assert.equal(snapshot.groups[0].imageUrl, source.imageUrl)
  assert.equal(state.sessions.length, 0)
  applyHabitCommand(state, body, Date.now(), null)
  assert.equal(state.groups.length, 1, 'replay succeeds even if template is no longer available')
  assert.equal(state.version, 1)
  assert.throws(() => applyHabitCommand(state, command(1, 2), Date.now(), template()), { statusCode: 409 })
  state.groups[0].archived = true
  applyHabitCommand(state, command(1, 3), Date.now(), template())
  assert.equal(state.groups.length, 2)
  assert.notEqual(state.groups[0].id, state.groups[1].id)
  for (const source of [null, { ...template(), published: false }, { ...template(), id: 8 }]) {
    assert.throws(() => applyHabitCommand(initialHabits(), command(), Date.now(), source), { statusCode: 404 })
  }
})

test('catalog routes require authentication and admin privileges, including through Momentum dispatch', async (t) => {
  let queries = 0
  t.mock.method(pool, 'execute', async (sql) => {
    queries++
    assert.match(sql, /SELECT rol FROM usuario/)
    return [[{ rol: 'free' }]]
  })
  await route('/api/momentum/store', 'GET', {}, null)
  assert.equal(queries, 0)
  for (const [path, method] of [['/api/admin/momentum-store', 'GET'], ['/api/admin/momentum-store', 'POST'],
    ['/api/admin/momentum-store/7', 'PUT']]) {
    await assert.rejects(() => route(path, method, draft(), 3, handleMomentumRoute), { statusCode: 403 })
  }
})

test('public catalog filters drafts and deserializes activities without image blobs', async (t) => {
  t.mock.method(pool, 'execute', async (sql) => {
    assert.match(sql, /WHERE publicada = 1/)
    assert.doesNotMatch(sql, /SELECT foto[, ]/)
    return [[{ ...draft(), id: 7, published: 1, hasPhoto: 1, activities: JSON.stringify(draft().activities) }]]
  })
  const response = await route('/api/momentum/store')
  assert.equal(response.status, 200)
  assert.equal(response.data.groups[0].imageUrl, '/api/momentum/store/7/photo')
  assert.deepEqual(response.data.groups[0].activities, draft().activities)
})

test('admin save normalizes photos, persists publication and preserves images when omitted', async (t) => {
  const image = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#89ab89' } }).png().toBuffer()
  let saved
  t.mock.method(pool, 'execute', async (sql, params) => {
    if (sql.startsWith('SELECT rol')) return [[{ rol: 'admin' }]]
    saved = { sql, params }
    return [{ insertId: 7, affectedRows: 1 }]
  })
  const response = await route('/api/admin/momentum-store', 'POST', { ...draft(), imageData: `data:image/png;base64,${image.toString('base64')}` })
  assert.equal(response.status, 201)
  assert.equal(response.data.id, 7)
  assert.equal(saved.params[4], 1)
  const metadata = await sharp(saved.params[5]).metadata()
  assert.equal(metadata.format, 'webp')
  assert.equal(metadata.width, 512)
  assert.equal(metadata.height, 512)
  await route('/api/admin/momentum-store/7', 'PUT', { ...draft(), published: false })
  assert.doesNotMatch(saved.sql, /foto =/)
  assert.equal(saved.params[4], 0)
  await assert.rejects(() => route('/api/admin/momentum-store', 'POST', { ...draft(), imageData: 'data:image/svg+xml;base64,AAAA' }), { statusCode: 400 })
  await assert.rejects(() => route('/api/admin/momentum-store', 'POST', { ...draft(), imageData: 'data:image/png;base64,AAAA' }), { statusCode: 400 })
})

test('draft photos require admin or a previous personal copy; published photos support HEAD', async (t) => {
  let published = 0, copied = false, role = 'free'
  t.mock.method(pool, 'execute', async (sql) => {
    if (sql.startsWith('SELECT foto')) return [[{ foto: Buffer.from('webp'), published }]]
    if (sql.startsWith('SELECT documento')) return [[{ documento: JSON.stringify({ groups: copied ? [{ templateId: 7 }] : [] }) }]]
    if (sql.startsWith('SELECT rol')) return [[{ rol: role }]]
    throw new Error(`Unexpected SQL: ${sql}`)
  })
  await assert.rejects(() => route('/api/momentum/store/7/photo'), { statusCode: 403 })
  copied = true
  assert.equal((await route('/api/momentum/store/7/photo')).headers['Content-Type'], 'image/webp')
  copied = false
  role = 'admin'
  assert.equal((await route('/api/momentum/store/7/photo')).status, 200)
  published = 1
  role = 'free'
  const head = await route('/api/momentum/store/7/photo', 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.buffer, undefined)
})
