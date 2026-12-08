import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { handleMomentumRoute } from './routes.js'
import { expireTimer, timerSnapshot, transitionTimer, validateCommand } from './timer.js'
import { initialHabits } from './habits.js'

const uuid = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const initialState = () => ({ taskId: null, status: 'idle', action: '', durationSeconds: 300,
  elapsedMs: 0, startedAtMs: null, version: 0, lastCommand: null, fingerprint: null })
const command = (name, version, id = 1, extra = {}) => ({ command: name, version, commandId: uuid(id),
  ...(name === 'start' ? { taskId: 1, action: 'Abrir documento', durationSeconds: 120 } : {}), ...extra })

// In-memory SQL contract double: transactions queue on the same per-user row and undo on rollback.
// It deliberately rejects unknown SQL and assertions verify every task operation's owner predicate.
function database(t) {
  const states = new Map()
  const tasks = new Map([[1, { id: 1, userId: 7, title: 'Documento', completed: 0 }],
    [2, { id: 2, userId: 8, title: 'Privada de otra cuenta', completed: 0 }]])
  const locks = new Map()
  const documents = new Map()
  let now = 1000000
  let nextId = 3
  let releases = 0
  let rollbacks = 0
  let failNextSave = false
  let failNextHabitSave = false
  t.mock.method(pool, 'getConnection', async () => {
    let userId, unlock, previousState, previousTasks, previousDocument
    const releaseLock = () => { unlock?.(); unlock = null }
    return {
      async beginTransaction() {},
      async commit() { releaseLock() },
      async rollback() {
        rollbacks++
        if (userId) {
          if (previousState) states.set(userId, previousState)
          else states.delete(userId)
          for (const [id, task] of tasks) if (task.userId === userId) tasks.delete(id)
          for (const [id, task] of previousTasks) tasks.set(id, task)
          if (previousDocument) documents.set(userId, previousDocument)
          else documents.delete(userId)
        }
        releaseLock()
      },
      release() { releases++; releaseLock() },
      async execute(sql, params = []) {
        const query = sql.replace(/\s+/g, ' ').trim()
        if (query.startsWith('INSERT INTO momentum_estado')) {
          userId = params[0]
          const previousLock = locks.get(userId) || Promise.resolve()
          locks.set(userId, new Promise((resolve) => { unlock = resolve }))
          await previousLock
          previousState = states.has(userId) ? structuredClone(states.get(userId)) : null
          previousTasks = structuredClone([...tasks].filter(([, task]) => task.userId === userId))
          previousDocument = structuredClone(documents.get(userId))
          if (!states.has(userId)) states.set(userId, initialState())
          return [{ affectedRows: 1 }]
        }
        if (query.includes('FROM momentum_estado')) {
          assert.match(query, /WHERE id_usuario = \? FOR UPDATE$/)
          assert.deepEqual(params, [userId])
          return [[structuredClone(states.get(userId))]]
        }
        if (query.startsWith('SELECT FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))')) return [[{ nowMs: now }]]
        if (query.startsWith('SELECT documento FROM momentum_habitos')) {
          assert.match(query, /WHERE id_usuario = \? FOR UPDATE$/)
          assert.deepEqual(params, [userId])
          return [documents.has(userId) ? [{ documento: structuredClone(documents.get(userId)) }] : []]
        }
        if (query.includes('FROM momentum_catalogo')) {
          assert.match(query, /WHERE id = \?$/)
          return [params[0] === 7 ? [{ id: 7, title: 'Desde la tienda', description: '', goalDays: 21,
            published: 1, hasPhoto: 1, activities: JSON.stringify([{ title: 'Leer', durationSeconds: 300 }]) }] : []]
        }
        if (query.startsWith('INSERT INTO momentum_habitos')) {
          if (failNextHabitSave) { failNextHabitSave = false; throw new Error('Synthetic habit write failure') }
          assert.equal(params[0], userId)
          documents.set(userId, JSON.parse(params[1]))
          return [{ affectedRows: 1 }]
        }
        if (query.startsWith('UPDATE momentum_estado')) {
          if (failNextSave) { failNextSave = false; throw new Error('Synthetic write failure') }
          assert.equal(params[9], userId)
          const [taskId, status, action, durationSeconds, elapsedMs, startedAtMs, version, lastCommand, fingerprint] = params
          states.set(userId, { taskId, status, action, durationSeconds, elapsedMs, startedAtMs, version, lastCommand, fingerprint })
          return [{ affectedRows: 1 }]
        }
        if (query.startsWith('SELECT id, titulo AS title')) {
          assert.match(query, /WHERE id_usuario = \?/)
          assert.deepEqual(params, [userId])
          return [[...tasks.values()].filter((task) => task.userId === userId)
            .map(({ userId: _, ...task }) => ({ ...task, createdAt: '2026-12-01T10:00:00Z' }))]
        }
        if (query.startsWith('SELECT id') && query.includes('FROM momentum_tarea')) {
          assert.match(query, /WHERE id = \? AND id_usuario = \?$/)
          assert.equal(params[1], userId)
          const task = tasks.get(params[0])
          return [task?.userId === userId ? [{ id: task.id, completada: task.completed }] : []]
        }
        if (query.startsWith('INSERT INTO momentum_tarea')) {
          assert.equal(params[0], userId)
          const id = nextId++
          tasks.set(id, { id, userId, title: params[1], completed: 0 })
          return [{ insertId: id }]
        }
        if (query.startsWith('DELETE FROM momentum_tarea')) {
          assert.match(query, /WHERE id = \? AND id_usuario = \?$/)
          assert.equal(params[1], userId)
          assert.equal(tasks.get(params[0])?.userId, userId)
          tasks.delete(params[0])
          return [{ affectedRows: 1 }]
        }
        if (query.startsWith('UPDATE momentum_tarea')) {
          assert.match(query, /WHERE id = \? AND id_usuario = \?$/)
          assert.equal(params[2], userId)
          const task = tasks.get(params[1])
          assert.equal(task?.userId, userId)
          if (query.includes('SET titulo')) task.title = params[0]
          else task.completed = params[0]
          return [{ affectedRows: 1 }]
        }
        assert.fail(`Unexpected SQL: ${query}`)
      },
    }
  })
  return {
    states, tasks, documents, advance: (ms) => { now += ms }, failSave: () => { failNextSave = true },
    failHabitSave: () => { failNextHabitSave = true },
    get releases() { return releases }, get rollbacks() { return rollbacks },
  }
}

async function route(path = '', method = 'GET', body, userId = 7) {
  let result
  const handled = await handleMomentumRoute({ method }, {}, new URL(`/api/momentum${path}`, 'http://localhost'), {
    getUserId: async () => userId,
    readJson: async () => body,
    sendJson: (_, status, payload) => { result = { status, ...payload } },
  })
  assert.equal(handled, true)
  return result
}

const rejects = (operation, statusCode) => assert.rejects(operation, (error) => error.statusCode === statusCode)

test('legacy group cleanup is owner-scoped, durable and rolled back if saving fails', async (t) => {
  const db = database(t)
  const state = initialHabits()
  state.version = 3
  state.groups = [{ id: 1, archived: true, title: 'Eliminado', activities: [] }]
  state.days = [{ groupId: 1, date: '2026-12-01', activities: [] }]
  state.completions = [{ groupId: 1, activityId: 2, date: '2026-12-01' }]
  db.documents.set(7, structuredClone(state))
  db.documents.set(8, structuredClone(state))
  db.failHabitSave()
  await assert.rejects(route('/habits?timezone=UTC'), /Synthetic habit write failure/)
  assert.deepEqual(db.documents.get(7), state)
  const result = await route('/habits?timezone=UTC')
  assert.equal(result.version, 4)
  assert.deepEqual(result.groups, [])
  for (const key of ['groups', 'sessions', 'completions', 'days']) assert.deepEqual(db.documents.get(7)[key], [])
  assert.deepEqual(db.documents.get(8), state)
  const reloaded = await route('/habits?timezone=UTC')
  assert.equal(reloaded.version, 4)
})

test('namespace ignores unrelated routes and authenticates before reading a body or touching SQL', async (t) => {
  t.mock.method(pool, 'getConnection', () => assert.fail('No SQL before authentication'))
  for (const [path, method] of [['', 'GET'], ['/tasks', 'POST'], ['/tasks/1', 'PATCH'], ['/tasks/1', 'DELETE'], ['/timer', 'POST'], ['/habits', 'GET'], ['/habits', 'POST']]) {
    assert.equal(await handleMomentumRoute({ method }, {}, new URL(`/api/momentum${path}`, 'http://localhost'), {
      getUserId: async () => null,
      readJson: () => assert.fail('No body before authentication'),
      sendJson() {},
    }), true)
  }
  assert.equal(await handleMomentumRoute({}, {}, new URL('http://localhost/api/momentum-other'), {
    getUserId: () => assert.fail('Not our route'),
  }), false)
})

test('real HTTP orchestrator protects every Momentum endpoint with the existing session and no SQL', async (t) => {
  t.mock.method(pool, 'getConnection', () => assert.fail('No SQL without a session'))
  t.mock.method(pool, 'execute', () => assert.fail('No SQL without a session'))
  const { server } = await import('../../server/index.js')
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}/api/momentum`
  for (const [path, method] of [['', 'GET'], ['/tasks', 'POST'], ['/tasks/1', 'PATCH'], ['/tasks/1', 'DELETE'], ['/timer', 'POST'], ['/habits', 'GET'], ['/habits', 'POST']]) {
    const response = await fetch(`${base}${path}`, { method })
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), { error: 'Inicia sesión para continuar.' })
  }
})

test('tasks CRUD remains private, validates input and persists across route calls', async (t) => {
  const db = database(t)
  assert.deepEqual((await route()).tasks.map((task) => task.id), [1])
  const { task } = await route('/tasks', 'POST', { title: '  Preparar una página  ', userId: 8 })
  assert.equal(task.title, 'Preparar una página')
  assert.equal(db.tasks.get(task.id).userId, 7)
  await route(`/tasks/${task.id}`, 'PATCH', { title: 'Página breve', completed: true })
  assert.equal((await route()).tasks.find((item) => item.id === task.id).completed, true)
  await route(`/tasks/${task.id}`, 'PATCH', { completed: false })
  assert.equal(db.tasks.get(task.id).title, 'Página breve')
  await route(`/tasks/${task.id}`, 'DELETE')
  assert.equal(db.tasks.has(task.id), false)
  for (const [method, body] of [['PATCH', { completed: true }], ['DELETE'], ['PATCH', { title: 'Intrusión' }]]) {
    await rejects(() => route('/tasks/2', method, body), 404)
  }
  await rejects(() => route('/timer', 'POST', command('start', 0, 1, { taskId: 2 })), 404)
  assert.equal(db.tasks.get(2).title, 'Privada de otra cuenta')
  assert.deepEqual((await route('', 'GET', undefined, 8)).tasks.map((item) => item.id), [2])
  assert.equal(db.states.get(8).status, 'idle')
  for (const title of ['', ' ', 'x'.repeat(201), 1]) await rejects(() => route('/tasks', 'POST', { title }), 400)
  for (const body of [{}, { completed: 'true' }, { title: '' }]) await rejects(() => route('/tasks/1', 'PATCH', body), 400)
  await rejects(() => route('/tasks/4294967296', 'DELETE'), 400)
  await rejects(() => route('/not-found'), 404)
  await rejects(() => route('/timer', 'DELETE'), 404)
})

test('timer persists running, pause, reload, resume and finish using server timestamps', async (t) => {
  const db = database(t)
  const started = (await route('/timer', 'POST', command('start', 0))).timer
  assert.equal(started.status, 'running')
  assert.equal(started.startedAtMs, 1000000)
  db.advance(10000)
  assert.equal((await route()).timer.elapsedMs, 10000)
  const paused = (await route('/timer', 'POST', command('pause', 1, 2))).timer
  assert.equal(paused.status, 'paused')
  assert.equal(paused.startedAtMs, null)
  db.advance(40000)
  assert.equal((await route()).timer.elapsedMs, 10000)
  const resumed = (await route('/timer', 'POST', command('resume', 2, 3))).timer
  assert.equal(resumed.startedAtMs, 1050000)
  db.advance(5000)
  const finished = (await route('/timer', 'POST', command('finish', 3, 4))).timer
  assert.equal(finished.status, 'finished')
  assert.equal(finished.elapsedMs, 15000)
  assert.equal(finished.version, 4)
  db.advance(100000)
  assert.equal((await route()).timer.elapsedMs, 15000)
  assert.equal(db.tasks.get(1).completed, 0)
  assert.equal(db.releases, 7)
})

test('time limit is normalized and saved on reload, no client clock or background worker needed', async (t) => {
  const db = database(t)
  await route('/timer', 'POST', command('start', 0))
  db.advance(999999)
  const snapshot = (await route()).timer
  assert.equal(snapshot.status, 'finished')
  assert.equal(snapshot.elapsedMs, 120000)
  assert.equal(snapshot.version, 2)
  assert.equal(db.states.get(7).startedAtMs, null)
  assert.deepEqual((await route()).timer, snapshot)
  await route('/timer', 'POST', command('start', 2, 2))
  assert.equal(db.states.get(7).status, 'running')
})

test('same command retries are idempotent and changed payload / stale versions cannot apply', async (t) => {
  const db = database(t)
  const start = command('start', 0)
  await route('/timer', 'POST', start)
  db.advance(9000)
  const retry = (await route('/timer', 'POST', start)).timer
  assert.equal(retry.version, 1)
  assert.equal(retry.elapsedMs, 9000)
  await rejects(() => route('/timer', 'POST', { ...start, action: 'Otro texto' }), 409)
  const pause = command('pause', 1, 2)
  await route('/timer', 'POST', pause)
  const again = (await route('/timer', 'POST', pause)).timer
  assert.equal(again.version, 2)
  await rejects(() => route('/timer', 'POST', start), 409)
  await rejects(() => route('/timer', 'POST', command('resume', 1, 3)), 409)
  assert.equal(db.states.get(7).status, 'paused')
})

test('parallel commands serialize by user: one start wins, repeated identical pause applies once', async (t) => {
  const db = database(t)
  const attempts = await Promise.allSettled([
    route('/timer', 'POST', command('start', 0, 1)),
    route('/timer', 'POST', command('start', 0, 2)),
  ])
  assert.equal(attempts.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(attempts.find((result) => result.status === 'rejected').reason.statusCode, 409)
  db.advance(3000)
  const pause = command('pause', 1, 3)
  const retries = await Promise.all([route('/timer', 'POST', pause), route('/timer', 'POST', pause)])
  assert.deepEqual(retries[0].timer, retries[1].timer)
  assert.equal(retries[0].timer.version, 2)
  assert.equal(db.states.get(7).elapsedMs, 3000)
  assert.equal(db.rollbacks, 1)
})

test('parallel users have independent sessions and every active task is locked against mutations', async (t) => {
  const db = database(t)
  await Promise.all([route('/timer', 'POST', command('start', 0)),
    route('/timer', 'POST', command('start', 0, 1, { taskId: 2 }), 8)])
  for (const [method, body] of [['PATCH', { completed: true }], ['PATCH', { title: 'Cambiar' }], ['DELETE']]) {
    await rejects(() => route('/tasks/1', method, body), 409)
  }
  await route('/timer', 'POST', command('pause', 1, 2))
  await rejects(() => route('/tasks/1', 'DELETE'), 409)
  await route('/timer', 'POST', command('finish', 2, 3))
  await route('/tasks/1', 'PATCH', { completed: true })
  await rejects(() => route('/timer', 'POST', command('start', 3, 4)), 409)
  await route('/tasks/1', 'DELETE')
  assert.equal(db.states.get(7).status, 'idle')
  assert.equal(db.states.get(7).taskId, null)
  assert.equal(db.states.get(7).action, '')
  assert.equal(db.states.get(8).status, 'running')
})

test('task deletion and start share the user lock, so concurrent requests cannot leave an orphan timer', async (t) => {
  const db = database(t)
  const startFirst = await Promise.allSettled([
    route('/timer', 'POST', command('start', 0)),
    route('/tasks/1', 'DELETE'),
  ])
  assert.equal(startFirst.filter((result) => result.status === 'fulfilled').length, 1)
  if (startFirst[0].status === 'fulfilled') {
    assert.equal(startFirst[1].reason.statusCode, 409)
    assert.equal(db.tasks.has(1), true)
    await route('/timer', 'POST', command('finish', 1, 2))
    await route('/tasks/1', 'DELETE')
  } else {
    assert.equal(startFirst[0].reason.statusCode, 404)
    assert.equal(db.tasks.has(1), false)
  }
  assert.equal(db.states.get(7).status, 'idle')
  const version = db.states.get(7).version
  const { task } = await route('/tasks', 'POST', { title: 'Otro pendiente' })
  const deleteFirst = await Promise.allSettled([
    route(`/tasks/${task.id}`, 'DELETE'),
    route('/timer', 'POST', command('start', version, 3, { taskId: task.id })),
  ])
  assert.equal(deleteFirst[0].status, 'fulfilled')
  assert.equal(deleteFirst[1].reason.statusCode, 404)
  assert.equal(db.states.get(7).status, 'idle')
  assert.equal(db.states.get(7).taskId, null)
})

test('failed save rolls back and releases the connection; identical command can safely retry', async (t) => {
  const db = database(t)
  await route()
  db.failSave()
  await assert.rejects(() => route('/timer', 'POST', command('start', 0)), /Synthetic write failure/)
  assert.equal(db.states.get(7).version, 0)
  assert.equal(db.states.get(7).status, 'idle')
  await route('/timer', 'POST', command('start', 0))
  assert.equal(db.states.get(7).version, 1)
  assert.equal(db.rollbacks, 1)
  assert.equal(db.releases, 3)
})

test('invalid timer inputs and impossible transitions fail deterministically', () => {
  for (const changes of [{ command: 'delete' }, { version: -1 }, { version: '0' }, { commandId: 'bad' },
    { durationSeconds: 0 }, { durationSeconds: 3601 }, { durationSeconds: 60.5 }, { taskId: -1 }, { action: ' ' }]) {
    assert.throws(() => validateCommand({ ...command('start', 0), ...changes }), { statusCode: 400 })
  }
  for (const name of ['pause', 'resume', 'finish']) {
    assert.throws(() => transitionTimer(initialState(), command(name, 0), 1000), { statusCode: 409 })
  }
  const row = initialState()
  transitionTimer(row, command('start', 0), 1000)
  assert.throws(() => transitionTimer(row, command('start', 1, 2), 2000), { statusCode: 409 })
  assert.throws(() => transitionTimer(row, command('resume', 1, 2), 2000), { statusCode: 409 })
  assert.equal(timerSnapshot(row, 0).elapsedMs, 0)
  assert.equal(expireTimer(row, 2000), false)
  assert.equal(expireTimer(row, 121000), true)
  assert.equal(expireTimer(row, 999999), false)
})

test('habit routes isolate owners, persist reloads, serialize duplicate commands and roll back invalid writes', async (t) => {
  const db = database(t)
  const path = '/habits?timezone=America%2FMexico_City'
  const send = (body, user = 7) => route(path, 'POST', { timezone: 'America/Mexico_City', ...body }, user)
  assert.equal((await route(path)).timezone, 'America/Mexico_City')
  const create = { command: 'createGroup', title: 'Mañana', goalDays: 30, commandId: uuid(101), version: 0 }
  const attempts = await Promise.all([send(create), send(create)])
  assert.deepEqual(attempts[0], attempts[1])
  assert.equal(attempts[0].groups.length, 1)
  assert.equal((await route(path, 'GET', undefined, 8)).groups.length, 0)
  const groupId = attempts[0].groups[0].id
  await rejects(() => send({ command: 'editGroup', groupId, title: 'Intrusión', goalDays: 1, commandId: uuid(102), version: 0 }, 8), 404)
  const added = await send({ command: 'addActivity', groupId, title: 'Leer', durationSeconds: 120, commandId: uuid(103), version: 1 })
  const activityId = added.groups[0].activities[0].id
  const starts = await Promise.allSettled([104, 105].map((n) => send({
    command: 'start', groupId, activityId, commandId: uuid(n), version: 2,
  })))
  assert.equal(starts.filter((item) => item.status === 'fulfilled').length, 1)
  assert.equal(starts.find((item) => item.status === 'rejected').reason.statusCode, 409)
  db.advance(10000)
  const reloaded = await route(path)
  assert.equal(reloaded.session.elapsedMs, 10000)
  assert.equal(db.documents.get(7).sessions.length, 1)
  const completion = { command: 'complete', groupId, activityId, commandId: uuid(106), version: 3 }
  const completed = await send(completion)
  assert.equal(completed.report[0].elapsedMs, 10000)
  assert.equal(completed.groups[0].achievedDays.length, 1)
  await send(completion)
  assert.equal(db.documents.get(7).completions.length, 1)
  assert.equal(db.documents.get(7).days.length, 1)
  await rejects(() => send({ ...completion, activityId: 200 }), 409)
  await rejects(() => route('/habits?timezone=Invalid'), 400)
  await rejects(() => route(`${path}&date=2026-02-30`), 400)
  assert.equal((await route(`${path}&date=1970-01-01`)).report.length, 0)
  assert.equal(db.documents.get(7).groups[0].title, 'Mañana')
  assert.equal(db.documents.has(8), false)
  const month = completed.today.slice(0, 7)
  const overview = await route(`${path}&month=${month}`)
  assert.equal(overview.overview.month, month)
  assert.deepEqual(overview.overview.totals, { elapsedMs: 10000, completed: 1, achieved: 1 })
  const other = await route(`${path}&month=${month}`, 'GET', undefined, 8)
  assert.deepEqual(other.overview.totals, { elapsedMs: 0, completed: 0, achieved: 0 })
  assert.ok(other.overview.days.every((day) => !day.groups.length))
  assert.equal((await route(`${path}&month=2026-11`)).overview.days.length, 30)
  for (const month of ['2026-13', '2026-1', '2026-00', '']) {
    await rejects(() => route(`${path}&month=${month}`), 400)
  }
})

test('store import uses the habit transaction, survives retries and never copies another user progress', async (t) => {
  const db = database(t)
  const body = { command: 'importGroup', templateId: 7, version: 0, commandId: uuid(901), timezone: 'UTC' }
  db.failHabitSave()
  await assert.rejects(() => route('/habits', 'POST', body), /Synthetic habit write failure/)
  assert.equal(db.documents.has(7), false)
  const [first, duplicate] = await Promise.all([route('/habits', 'POST', body), route('/habits', 'POST', body)])
  assert.deepEqual(first, duplicate)
  assert.equal(first.groups.length, 1)
  assert.equal(first.groups[0].title, 'Desde la tienda')
  assert.equal(first.groups[0].imageUrl, '/api/momentum/store/7/photo')
  assert.equal((await route('/habits?timezone=UTC')).groups.length, 1)
  await rejects(() => route('/habits', 'POST', { ...body, commandId: uuid(902), version: 1 }), 409)
  const other = await route('/habits', 'POST', body, 8)
  assert.equal(other.groups.length, 1)
  assert.equal(other.groups[0].activities[0].completedToday, false)
  assert.equal(other.session, null)
  assert.deepEqual(other.groups[0].achievedDays, [])
  await rejects(() => route('/habits', 'POST', { ...body, templateId: 999, commandId: uuid(903), version: 1 }), 404)
  assert.equal(db.documents.get(7).groups.length, 1)
})

test('uncomplete persists atomically under owner scope, rolls back failures, and replays without undoing a later completion', async (t) => {
  const db = database(t)
  let key = 500
  const path = '/habits?timezone=UTC'
  const body = (command, version, fields = {}) => ({ command, version, commandId: uuid(++key), timezone: 'UTC', ...fields })
  const post = (payload, user = 7) => route(path, 'POST', payload, user)
  for (const user of [7, 8]) {
    await post(body('createGroup', 0, { title: `Privado ${user}`, goalDays: 2 }), user)
    await post(body('addActivity', 1, { groupId: 1, title: 'Leer', durationSeconds: 120 }), user)
    await post(body('completeGroup', 2, { groupId: 1 }), user)
  }
  const foreign = structuredClone(db.documents.get(8))
  const before = structuredClone(db.documents.get(7))
  const undo = body('uncomplete', 3, { groupId: 1, activityId: 2, date: '1970-01-01', userId: 8 })
  db.failHabitSave()
  await assert.rejects(() => post(undo), /Synthetic habit write failure/)
  assert.deepEqual(db.documents.get(7), before)
  const attempts = await Promise.all([post(undo), post(undo)])
  assert.deepEqual(attempts[0], attempts[1])
  assert.equal(attempts[0].groups[0].activities[0].completedToday, false)
  assert.equal(attempts[0].groups[0].achievedDays.length, 0)
  assert.deepEqual(db.documents.get(8), foreign)
  await rejects(() => post(body('uncomplete', 4, { groupId: 99, activityId: 2 })), 404)
  await rejects(() => post(body('uncomplete', 0, { groupId: 1, activityId: 2 })), 409)
  await post(body('complete', 4, { groupId: 1, activityId: 2 }))
  await post(undo)
  const reloaded = await route(path)
  assert.equal(reloaded.groups[0].activities[0].completedToday, true)
  assert.equal(reloaded.groups[0].achievedDays.length, 1)
  assert.deepEqual(reloaded.overview.totals, { elapsedMs: 0, completed: 1, achieved: 1 })
  assert.deepEqual(db.documents.get(8), foreign)
})

test('habit write failure rolls back history/idempotency and active archive races cannot orphan a timer', async (t) => {
  const db = database(t)
  let version = 0, key = 200
  const send = async (command, fields = {}) => {
    const result = await route('/habits', 'POST', { command, timezone: 'UTC', version,
      commandId: uuid(++key), ...fields })
    version = result.version
    return result
  }
  const create = { commandId: uuid(199) }
  db.failHabitSave()
  await assert.rejects(() => send('createGroup', { title: 'Grupo', goalDays: 2, ...create }), /Synthetic habit write failure/)
  assert.equal(db.documents.has(7), false)
  await send('createGroup', { title: 'Grupo', goalDays: 2, ...create })
  await send('addActivity', { groupId: 1, title: 'Leer', durationSeconds: 120 })
  const groupActivity = { groupId: 1, activityId: 2 }
  const attempts = await Promise.allSettled([
    send('start', groupActivity), send('archiveActivity', groupActivity),
  ])
  assert.equal(attempts[0].status, 'fulfilled')
  assert.equal(attempts[1].status, 'rejected')
  assert.equal(attempts[1].reason.statusCode, 409)
  assert.equal(db.documents.get(7).groups[0].activities[0].archived, false)
  db.advance(10000)
  await send('pause', { sessionId: 3 })
  db.advance(50000)
  assert.equal((await route('/habits?timezone=UTC')).session.elapsedMs, 10000)
  await rejects(() => send('archiveGroup', { groupId: 1 }), 409)
  await send('resume', { sessionId: 3 })
  db.advance(5000)
  await send('complete', groupActivity)
  await send('archiveGroup', { groupId: 1 })
  const result = await route('/habits?timezone=UTC')
  assert.equal(result.groups.length, 0)
  assert.equal(result.session, null)
  assert.deepEqual(result.report, [])
  assert.deepEqual(result.achieved, [])
  assert.deepEqual(db.documents.get(7).sessions, [])
  assert.deepEqual(db.documents.get(7).completions, [])
  assert.deepEqual(db.documents.get(7).days, [])
  assert.equal(db.tasks.get(1).completed, 0)
})

test('completeGroup and reorder share owner-scoped transactions, rollback, version checks and durable idempotency', async (t) => {
  const db = database(t)
  let key = 300
  const path = '/habits?timezone=UTC'
  const body = (command, version, fields = {}) => ({ command, version, commandId: uuid(++key), timezone: 'UTC', ...fields })
  const post = (payload, user = 7) => route(path, 'POST', payload, user)
  await post(body('createGroup', 0, { title: 'Privado de 8', goalDays: 2 }), 8)
  const foreign = structuredClone(db.documents.get(8))
  await post(body('createGroup', 0, { title: 'Propio', goalDays: 2 }))
  await post(body('addActivity', 1, { groupId: 1, title: 'Leer', durationSeconds: 120 }))
  await post(body('addActivity', 2, { groupId: 1, title: 'Caminar', durationSeconds: 60 }))
  await post(body('start', 3, { groupId: 1, activityId: 2 }))
  db.advance(10000)
  const complete = body('completeGroup', 4, { groupId: 1, userId: 8 })
  const before = structuredClone(db.documents.get(7))
  db.failHabitSave()
  await assert.rejects(() => post(complete), /Synthetic habit write failure/)
  assert.deepEqual(db.documents.get(7), before)
  const completed = await Promise.all([post(complete), post(complete)])
  assert.deepEqual(completed[0], completed[1])
  assert.equal(completed[0].session, null)
  assert.deepEqual(completed[0].report.map((item) => item.elapsedMs), [10000, 0])
  assert.equal(db.documents.get(7).completions.length, 2)
  assert.equal(db.documents.get(7).days.length, 1)
  assert.deepEqual(db.documents.get(8), foreign)
  const reorder = body('reorderActivity', 5, { groupId: 1, activityId: 3, position: 1, userId: 8 })
  const history = structuredClone(db.documents.get(7))
  db.failHabitSave()
  await assert.rejects(() => post(reorder), /Synthetic habit write failure/)
  assert.deepEqual(db.documents.get(7), history)
  await post(reorder)
  await post(complete)
  await post(reorder)
  const reloaded = await route(path)
  assert.deepEqual(reloaded.groups[0].activities.map((item) => [item.id, item.position]), [[3, 1], [2, 2]])
  assert.equal(reloaded.version, 6)
  assert.deepEqual(db.documents.get(7).days, history.days)
  assert.deepEqual(db.documents.get(7).sessions, history.sessions)
  assert.deepEqual(db.documents.get(8), foreign)
  for (const command of ['completeGroup', 'reorderActivity']) {
    await rejects(() => post(body(command, 1, { groupId: 99, activityId: 2, position: 1 }), 8), 404)
    await rejects(() => post(body(command, 0, { groupId: 1, activityId: 2, position: 1 })), 409)
  }
  const race = await Promise.allSettled([
    post(body('reorderActivity', 6, { groupId: 1, activityId: 2, position: 1 })),
    post(body('reorderActivity', 6, { groupId: 1, activityId: 3, position: 1 })),
  ])
  assert.equal(race.filter((item) => item.status === 'fulfilled').length, 1)
  assert.equal(race.find((item) => item.status === 'rejected').reason.statusCode, 409)
  assert.deepEqual((await route(path)).groups[0].activities.map((item) => item.position), [1, 2])
})
