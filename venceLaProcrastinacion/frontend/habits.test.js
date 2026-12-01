import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.customElements = { define() {} }
const { AjoHabits } = await import('./habits.js')
const flatten = (value) => Array.isArray(value) ? value.map(flatten).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
    : value == null || typeof value === 'function' ? '' : String(value)
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const data = () => ({
  version: 3, timezone: 'America/Mexico_City', today: '2026-12-01', date: '2026-12-01',
  serverNow: 1000000, storageKey: 'momentum-habits:7', session: null, report: [], achieved: [],
  groups: [{ id: 1, title: 'Mi mañana', goalDays: 30, achievedDays: ['2026-11-28'], activities: [
    { id: 2, title: 'Leer', durationSeconds: 120, position: 1, completedToday: false },
    { id: 3, title: 'Caminar', durationSeconds: 300, position: 2, completedToday: false },
  ] }],
})
function component() {
  const instance = new AjoHabits()
  Object.defineProperty(instance, 'isConnected', { value: true, configurable: true })
  return instance
}
function storage(t) {
  const values = new Map()
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor)
    else delete globalThis.sessionStorage
  })
  return values
}
function confirmation(t, accept) {
  const original = globalThis.confirm
  globalThis.confirm = accept
  t.after(() => {
    if (original) globalThis.confirm = original
    else delete globalThis.confirm
  })
}

test('group UI exposes configurable forms, progress semantics and date-selected local reports', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    paths.push(path)
    assert.equal(options.credentials, 'same-origin')
    return json(data())
  })
  const instance = component()
  instance.zone = 'America/Mexico_City'
  await instance.load()
  instance.date = '2026-11-28'
  await instance.load()
  assert.equal(new URL(paths[0], 'http://localhost').searchParams.get('timezone'), instance.zone)
  assert.equal(new URL(paths[1], 'http://localhost').searchParams.get('date'), '2026-11-28')
  const markup = flatten(instance.render())
  assert.match(markup, /Faltan 29 días para tu meta de hábito/)
  assert.match(markup, /no consecutivos/)
  assert.match(markup, /no garantiza formar un hábito/)
  assert.match(markup, /Siguiente: Leer/)
  assert.match(markup, /type="date"/)
  assert.match(markup, /Meta de días acumulados/)
  assert.match(markup, /America\/Mexico_City/)
  assert.match(markup, /Sin temporizador: 0 s/)
  assert.doesNotMatch(markup, /Gemini|<ajo-chat/)
})

test('early Terminada confirms and sends just one completion, next activity waits for a new explicit start', async (t) => {
  storage(t)
  let accept = false
  confirmation(t, () => accept)
  const saved = data(), posts = []
  saved.session = { id: 4, activityId: 2, groupId: 1, groupTitle: 'Mi mañana', title: 'Leer',
    durationSeconds: 120, elapsedMs: 12000, status: 'running' }
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version++
      saved.session = null
      saved.groups[0].activities[0].completedToday = true
    }
    return json(saved)
  })
  const instance = component()
  await instance.load()
  await instance.complete(saved.groups[0], saved.groups[0].activities[0])
  assert.equal(posts.length, 0)
  accept = true
  await Promise.all([instance.complete(saved.groups[0], saved.groups[0].activities[0]),
    instance.complete(saved.groups[0], saved.groups[0].activities[0])])
  assert.equal(posts.length, 1)
  assert.equal(posts[0].command, 'complete')
  assert.equal(posts[0].timezone, 'America/Mexico_City')
  assert.equal(posts[0].activityId, 2)
  assert.equal(posts[0].version, 3)
  assert.equal(instance.data.session, null)
  assert.match(flatten(instance.render()), /Siguiente: Caminar/)
  assert.match(instance.notice, /nunca arranca automáticamente/)
})

test('lost response survives reload under the same owner key and retries UUID/version exactly', async (t) => {
  const savedStorage = storage(t)
  const saved = data(), posts = []
  let fail = true
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version = 4
      if (fail) throw new TypeError('Respuesta perdida')
    }
    return json(saved)
  })
  const first = component()
  await first.load()
  await first.send('start', { groupId: 1, activityId: 2 })
  assert.ok(first.pending)
  assert.ok(savedStorage.get(saved.storageKey))
  const reload = component()
  await reload.load()
  assert.deepEqual(reload.pending, posts[0])
  assert.equal(reload.disabled, true)
  fail = false
  await reload.send(null, {}, true)
  assert.deepEqual(posts[0], posts[1])
  assert.equal(reload.pending, null)
  assert.equal(savedStorage.size, 0)
})

test('another account never retries a pending body belonging to the previous account', async (t) => {
  const savedStorage = storage(t)
  savedStorage.set('momentum-habits:7', JSON.stringify({ command: 'archiveGroup', groupId: 1 }))
  const saved = data()
  saved.storageKey = 'momentum-habits:8'
  t.mock.method(globalThis, 'fetch', async () => json(saved))
  const instance = component()
  await instance.load()
  assert.equal(instance.pending, null)
})

test('500 keeps retry identity; version conflict refreshes and clears pending, no blind resubmission', async (t) => {
  storage(t)
  let status = 500, posts = 0
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') { posts++; return json({ error: 'Cambió en otra pestaña' }, status) }
    return json({ ...data(), version: 4 })
  })
  const instance = component()
  await instance.load()
  await instance.send('complete', { groupId: 1, activityId: 2 })
  assert.ok(instance.pending)
  status = 409
  await instance.send(null, {}, true)
  assert.equal(instance.pending, null)
  assert.equal(instance.data.version, 4)
  assert.equal(posts, 2)
  assert.match(instance.error, /otra pestaña/)
})

test('timer reconstructs server elapsed time, pause freezes, zero does not create completion or next session', async () => {
  const instance = component()
  instance.data = data()
  instance.data.session = { id: 4, activityId: 2, groupId: 1, groupTitle: 'Mi mañana', title: 'Leer',
    durationSeconds: 120, elapsedMs: 10000, status: 'running' }
  instance.now = instance.data.serverNow + 5000
  assert.equal(instance.remaining, 105000)
  instance.data.session.status = 'paused'
  assert.equal(instance.remaining, 110000)
  instance.data.session.status = 'running'
  instance.now += 999999
  assert.equal(instance.remaining, 0)
  assert.equal(instance.data.groups[0].activities[0].completedToday, false)
  assert.match(flatten(instance.render()), /Terminada · Guardar y confirmar/)
  instance.data.session = null
  assert.match(flatten(instance.render()), /Siguiente: Leer/)
})

test('archive requires confirmation, reports display archived snapshots and real seconds', async (t) => {
  storage(t)
  let accept = false
  confirmation(t, () => accept)
  const posts = [], saved = data()
  saved.report = [{ groupTitle: 'Nombre histórico', title: 'Leer antes', elapsedMs: 12500,
    completed: true, sessions: [{ id: 4, title: 'Leer antes', groupTitle: 'Nombre histórico', elapsedMs: 12500, status: 'finished' }] }]
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') posts.push(JSON.parse(options.body))
    return json(saved)
  })
  const instance = component()
  await instance.load()
  await instance.archive(saved.groups[0])
  assert.equal(posts.length, 0)
  accept = true
  await instance.archive(saved.groups[0])
  assert.equal(posts[0].command, 'archiveGroup')
  const markup = flatten(instance.render())
  assert.match(markup, /Nombre histórico · Leer antes/)
  assert.match(markup, /Tiempo efectivo: 0 min 12 s/)
})

test('late fetch cannot change disconnected instance or overwrite form drafts on polling', async (t) => {
  let resolve
  t.mock.method(globalThis, 'fetch', () => new Promise((done) => { resolve = done }))
  const instance = component()
  const loading = instance.load()
  Object.defineProperty(instance, 'isConnected', { value: false })
  resolve(json(data()))
  await loading
  assert.equal(instance.data, null)
  t.mock.method(globalThis, 'fetch', async () => json(data()))
  const connected = component()
  connected.groupDraft = { title: 'Borrador', goalDays: 100 }
  connected.activityDraft = { title: 'Otro borrador', groupId: 1, minutes: 25 }
  await connected.load()
  assert.equal(connected.groupDraft.title, 'Borrador')
  assert.equal(connected.activityDraft.minutes, 25)
})
