import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyHabitCommand, dailySpans, expireHabitSession, habitsSnapshot, initialHabits, localDate,
  purgeArchivedGroups, reportDate, sessionElapsed, timezone } from './habits.js'

function fixture(zone = 'America/Mexico_City', start = '2026-12-01T16:00:00Z') {
  let state = initialHabits(), now = Date.parse(start), count = 0
  const body = (command, fields = {}) => ({ command, timezone: zone, version: state.version,
    commandId: `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}`, ...fields })
  const send = (command, fields = {}) => {
    // Match transaction semantics: errors never persist partial mutations.
    const next = structuredClone(state)
    applyHabitCommand(next, body(command, fields), now)
    state = next
  }
  const read = (date) => { expireHabitSession(state, now); return habitsSnapshot(state, now, zone, date) }
  send('createGroup', { title: 'Mi mañana', goalDays: 21 })
  send('addActivity', { groupId: 1, title: 'Leer', durationSeconds: 120 })
  send('addActivity', { groupId: 1, title: 'Caminar', durationSeconds: 300 })
  return { send, read, body, get state() { return state }, get now() { return now },
    advance: (ms) => { now += ms }, at: (date) => { now = Date.parse(date) } }
}
const activity = (activityId = 2) => ({ groupId: 1, activityId })

test('timer completion starts the next activity atomically with measured time and idempotent replay', () => {
  const f = fixture()
  f.send('start', activity())
  const sessionId = f.read().session.id
  f.advance(12000)
  const body = f.body('complete', { ...activity(), startNext: true, sessionId })
  applyHabitCommand(f.state, body, f.now)
  assert.equal(f.state.sessions[0].elapsedMs, 12000)
  assert.equal(f.state.sessions[0].status, 'finished')
  assert.equal(f.read().session.activityId, 3)
  assert.equal(f.read().session.durationSeconds, 300)
  assert.equal(f.read().session.elapsedMs, 0)
  assert.equal(f.read().groups[0].activities[0].completedToday, true)
  const snapshot = structuredClone(f.state)
  applyHabitCommand(f.state, body, f.now)
  assert.deepEqual(f.state, snapshot)
  f.send('complete', { ...activity(3), startNext: true, sessionId: f.read().session.id })
  assert.equal(f.read().session, null)
  assert.equal(f.state.days.length, 1)
})

test('checkbox completion and timer stop never start another activity; stale continue requests are rejected', () => {
  const f = fixture()
  f.send('start', activity())
  const sessionId = f.read().session.id
  assert.throws(() => f.send('complete', { ...activity(), startNext: true, sessionId: sessionId + 1 }), { statusCode: 409 })
  assert.throws(() => f.send('complete', { ...activity(), startNext: 'true', sessionId }), { statusCode: 400 })
  f.send('complete', activity())
  assert.equal(f.read().session, null)
  assert.equal(f.state.sessions.length, 1)
  assert.throws(() => f.send('complete', { ...activity(), startNext: true, sessionId }), { statusCode: 409 })
  f.send('start', activity(3))
  f.send('finish', { sessionId: f.read().session.id })
  assert.equal(f.read().session, null)
  assert.equal(f.state.completions.length, 1)
})

test('continue follows group order and skips archived or already completed following activities', () => {
  const f = fixture()
  f.send('addActivity', { groupId: 1, title: 'Última', durationSeconds: 60 })
  f.send('complete', activity(3))
  f.send('start', activity())
  f.send('pause', { sessionId: f.read().session.id })
  f.send('complete', { ...activity(), startNext: true, sessionId: f.read().session.id })
  assert.equal(f.read().session.title, 'Última')
  assert.equal(f.read().session.elapsedMs, 0)
})

test('routine schedules persist and disallow starts or completions outside scheduled local dates', () => {
  const f = fixture()
  const schedule = { frequency: 'yearly', startDate: '2026-12-01', month: 12, day: 2 }
  f.send('editGroup', { groupId: 1, title: 'Cumpleaños', goalDays: 1, schedule })
  assert.deepEqual(f.state.groups[0].schedule, schedule)
  assert.equal(f.read().groups[0].scheduledToday, false)
  for (const command of ['start', 'complete', 'completeGroup']) {
    assert.throws(() => f.send(command, activity()), { statusCode: 409 })
  }
  f.advance(86400000)
  assert.equal(f.read().groups[0].scheduledToday, true)
  f.send('completeGroup', { groupId: 1 })
  assert.deepEqual(f.read().groups[0].achievedDays, ['2026-12-02'])
  assert.throws(() => f.send('editGroup', { groupId: 1, title: 'Mal', goalDays: 1,
    schedule: { ...schedule, month: 13 } }), { statusCode: 400 })
})

test('creating a scheduled group validates input and cannot change its schedule during an active timer', () => {
  const f = fixture()
  const schedule = { frequency: 'daily', startDate: '2026-12-01' }
  f.send('createGroup', { title: 'Diaria nueva', goalDays: 21, schedule })
  assert.deepEqual(f.state.groups[1].schedule, schedule)
  f.send('start', activity())
  assert.throws(() => f.send('editGroup', { groupId: 1, title: 'Mi mañana', goalDays: 21,
    schedule: { frequency: 'once', startDate: '2026-12-01', date: '2026-12-05' } }), { statusCode: 409 })
})

test('uncomplete revokes only today, preserves real sessions and other snapshots, and recompletion restores one achievement', () => {
  const f = fixture()
  f.send('completeGroup', { groupId: 1 })
  const yesterday = structuredClone(f.state.days[0])
  const previousCompletions = structuredClone(f.state.completions)
  f.advance(86400000)
  f.send('createGroup', { title: 'Otro', goalDays: 2 })
  f.send('addActivity', { groupId: 4, title: 'Otra', durationSeconds: 60 })
  f.send('completeGroup', { groupId: 4 })
  f.send('start', activity())
  f.advance(11000)
  f.send('completeGroup', { groupId: 1 })
  const sessions = structuredClone(f.state.sessions)
  const otherDay = structuredClone(f.state.days.find((item) => item.groupId === 4))
  const undo = f.body('uncomplete', { ...activity(), date: '2026-12-02' })
  applyHabitCommand(f.state, undo, f.now)
  assert.equal(f.read().groups[0].activities[0].completedToday, false)
  assert.deepEqual(f.read().groups[0].achievedDays, ['2026-12-01'])
  assert.deepEqual(f.state.days, [yesterday, otherDay])
  assert.deepEqual(f.state.sessions, sessions)
  assert.deepEqual(f.state.completions.filter((item) => item.date === '2026-12-01'), previousCompletions)
  assert.equal(f.read().report.find((item) => item.activityId === 2).elapsedMs, 11000)
  f.send('uncomplete', activity())
  assert.deepEqual(f.state.days, [yesterday, otherDay])
  f.send('complete', activity())
  f.send('complete', activity())
  assert.deepEqual(f.read().groups[0].achievedDays, ['2026-12-01', '2026-12-02'])
  assert.equal(f.state.days.filter((item) => item.groupId === 1 && item.date === '2026-12-02').length, 1)
  const reloaded = JSON.parse(JSON.stringify(f.state))
  applyHabitCommand(reloaded, undo, f.now)
  assert.deepEqual(reloaded, f.state, 'replaying the old undo must not undo the later recompletion')
  assert.throws(() => applyHabitCommand(reloaded, { ...undo, activityId: 3 }, f.now), { statusCode: 409 })
  assert.throws(() => f.send('uncomplete', { ...activity(), version: 0 }), { statusCode: 409 })
  assert.throws(() => f.send('uncomplete', { ...activity(), date: '2026-12-01' }), { statusCode: 409 })
  f.advance(3 * 86400000)
  applyHabitCommand(reloaded, undo, f.now)
  assert.deepEqual(reloaded, f.state)
})

test('uncomplete leaves an unrelated running or paused timer untouched and never creates missing achievements', () => {
  for (const paused of [false, true]) {
    const f = fixture()
    f.send('complete', activity())
    f.send('start', activity(3))
    if (paused) f.send('pause', { sessionId: 4 })
    const sessions = structuredClone(f.state.sessions)
    f.send('uncomplete', activity())
    assert.deepEqual(f.state.sessions, sessions)
    assert.equal(f.state.days.length, 0)
  }
})

test('goals/durations/names/order/timezone and calendar dates are validated', () => {
  const f = fixture()
  for (const goalDays of [0, 3651, 1.5, '21']) {
    assert.throws(() => f.send('editGroup', { groupId: 1, title: 'Nombre', goalDays }), { statusCode: 400 })
  }
  for (const durationSeconds of [0, 59, 14401, 60.1, '120']) {
    assert.throws(() => f.send('addActivity', { groupId: 1, title: 'Leer', durationSeconds }), { statusCode: 400 })
  }
  assert.throws(() => f.send('editActivity', { ...activity(), title: '', durationSeconds: 60, position: 1 }), { statusCode: 400 })
  assert.throws(() => f.send('editActivity', { ...activity(), title: 'Válida', durationSeconds: 60, position: 0 }), { statusCode: 400 })
  for (const zone of ['', 'Mars/Base', '+06:00', 123, null]) assert.throws(() => timezone(zone), { statusCode: 400 })
  for (const date of ['2026-02-30', '2026-13-01', '2026-1-01', 'x', null]) assert.throws(() => reportDate(date), { statusCode: 400 })
  assert.equal(reportDate('2024-02-29'), '2024-02-29')
  assert.equal(timezone('UTC'), 'UTC')
  assert.throws(() => f.send('complete', { ...activity(), timezone: 'UTC' }), { statusCode: 409 })
})

test('pause/resume excludes paused time, finish records real time but never completion; multiple sessions total once', () => {
  const f = fixture()
  f.send('start', activity())
  f.advance(10000)
  f.send('pause', { sessionId: 4 })
  f.advance(900000)
  assert.equal(f.read().session.elapsedMs, 10000)
  f.send('resume', { sessionId: 4 })
  f.advance(5000)
  f.send('finish', { sessionId: 4 })
  assert.equal(f.read().session, null)
  assert.equal(f.read().report[0].elapsedMs, 15000)
  assert.equal(f.read().report[0].completed, false)
  f.send('start', activity())
  f.advance(8000)
  f.send('complete', activity())
  assert.equal(f.read().report[0].elapsedMs, 23000)
  assert.equal(f.read().report[0].sessions.length, 2)
  assert.equal(f.read().report[0].completed, true)
  assert.equal(f.read().groups[0].achievedDays.length, 0)
  assert.equal(f.state.completions.length, 1)
  assert.equal(sessionElapsed({ durationSeconds: 60, elapsedMs: 0, status: 'running', startedAtMs: f.now }, f.now - 1000), 0)
})

test('expiry is bounded, attributed to actual end, never auto-completes or starts the next activity', () => {
  const f = fixture('America/Mexico_City', '2026-12-02T05:55:00Z')
  f.send('start', activity())
  f.advance(5 * 86400000)
  const view = f.read('2026-12-01')
  assert.equal(view.session, null)
  assert.equal(view.report[0].elapsedMs, 120000)
  assert.equal(view.report[0].completed, false)
  assert.equal(view.report[0].sessions[0].status, 'expired')
  assert.equal(f.state.completions.length, 0)
  assert.equal(f.state.days.length, 0)
  assert.equal(f.state.sessions.length, 1)
  assert.equal(f.state.sessions[0].date, '2026-12-01')
  assert.equal(expireHabitSession(f.state, f.now), false)
})

test('all activities required, no invented time, idempotent completions and nonconsecutive accumulated days', () => {
  const f = fixture()
  f.send('complete', activity())
  f.send('complete', activity())
  assert.equal(f.state.completions.length, 1)
  assert.equal(f.read().groups[0].achievedDays.length, 0)
  f.send('complete', activity(3))
  assert.equal(f.read().groups[0].achievedDays.length, 1)
  assert.ok(f.read().report.every((row) => row.elapsedMs === 0 && row.sessions.length === 0))
  f.advance(4 * 86400000)
  assert.equal(f.read().groups[0].achievedDays.length, 1)
  f.send('complete', activity())
  assert.equal(f.read().groups[0].achievedDays.length, 1)
  f.send('complete', activity(3))
  assert.deepEqual(f.read().groups[0].achievedDays, ['2026-12-01', '2026-12-05'])
  assert.equal(f.read().report.length, 2)
})

test('activity changes preserve snapshots and sessions until the group is deleted', () => {
  const f = fixture()
  f.send('start', activity())
  f.advance(6000)
  f.send('complete', activity())
  f.send('complete', activity(3))
  const snapshot = structuredClone(f.state.days[0])
  f.send('editGroup', { groupId: 1, title: 'Nuevo nombre', goalDays: 60 })
  f.send('editActivity', { ...activity(), title: 'Leer otra cosa', durationSeconds: 600, position: 4 })
  f.send('addActivity', { groupId: 1, title: 'Nueva', durationSeconds: 60 })
  assert.equal(f.read().groups[0].achievedDays.length, 1)
  assert.equal(f.read().groups[0].activities[0].id, 3)
  assert.deepEqual(f.state.days[0], snapshot)
  assert.equal(f.read().report[0].title, 'Leer')
  assert.equal(f.read().report[0].groupTitle, 'Mi mañana')
  f.send('archiveActivity', activity())
  f.send('archiveGroup', { groupId: 1 })
  assert.equal(f.read().groups.length, 0)
  assert.deepEqual(f.read().report, [])
  assert.deepEqual(f.state.days, [])
  assert.deepEqual(f.read().achieved, [])
  assert.deepEqual(f.state.sessions, [])
  assert.deepEqual(f.state.completions, [])
})

test('group deletion removes every date, preserves other groups and remains idempotent after reload', () => {
  const f = fixture()
  f.send('completeGroup', { groupId: 1 })
  f.advance(86400000)
  f.send('start', activity())
  f.advance(10000)
  f.send('completeGroup', { groupId: 1 })
  f.send('createGroup', { title: 'Conservar', goalDays: 2 })
  const other = f.state.groups.find((group) => group.title === 'Conservar')
  f.send('addActivity', { groupId: other.id, title: 'Seguir', durationSeconds: 60 })
  f.send('completeGroup', { groupId: other.id })
  const remaining = Object.fromEntries(['groups', 'sessions', 'completions', 'days'].map((key) =>
    [key, structuredClone(f.state[key].filter((item) => (key === 'groups' ? item.id : item.groupId) === other.id))]))
  const deletion = f.body('archiveGroup', { groupId: 1 })
  applyHabitCommand(f.state, deletion, f.now)
  for (const key of Object.keys(remaining)) assert.deepEqual(f.state[key], remaining[key])
  const saved = structuredClone(f.state)
  applyHabitCommand(f.state, deletion, f.now)
  assert.deepEqual(f.state, saved)
})

test('legacy archived groups and their evidence are purged once, without touching active groups', () => {
  const f = fixture()
  f.send('completeGroup', { groupId: 1 })
  f.state.groups[0].archived = true
  assert.equal(purgeArchivedGroups(f.state), true)
  for (const key of ['groups', 'sessions', 'completions', 'days']) assert.deepEqual(f.state[key], [])
  assert.equal(purgeArchivedGroups(f.state), false)
})

test('active/paused sessions prevent archive and activity edits; another activity cannot steal the running timer', () => {
  const f = fixture()
  f.send('start', activity())
  for (const status of ['running', 'paused']) {
    if (status === 'paused') f.send('pause', { sessionId: 4 })
    for (const [command, fields] of [['archiveGroup', { groupId: 1 }], ['archiveActivity', activity()],
      ['editActivity', { ...activity(), title: 'Otro', durationSeconds: 60, position: 1 }],
      ['start', activity(3)], ['complete', activity(3)]]) {
      assert.throws(() => f.send(command, fields), { statusCode: 409 })
    }
  }
  f.send('finish', { sessionId: 4 })
  f.send('archiveActivity', activity())
  assert.equal(f.state.sessions[0].status, 'finished')
  assert.equal(f.read().groups[0].activities.length, 1)
})

test('replays remain idempotent after other writes and reload, payload reuse/stale versions rejected', () => {
  const f = fixture()
  const start = f.body('start', activity())
  applyHabitCommand(f.state, start, f.now)
  f.advance(9000)
  f.send('pause', { sessionId: 4 })
  const reloaded = JSON.parse(JSON.stringify(f.state))
  applyHabitCommand(reloaded, start, f.now)
  assert.equal(reloaded.sessions.length, 1)
  assert.equal(reloaded.sessions[0].status, 'paused')
  assert.equal(reloaded.sessions[0].elapsedMs, 9000)
  assert.throws(() => applyHabitCommand(reloaded, { ...start, activityId: 3 }, f.now), { statusCode: 409 })
  assert.throws(() => f.send('complete', { ...activity(), version: 0 }), { statusCode: 409 })
})

test('local dates, cross-midnight measured time and DST do not use UTC calendar day', () => {
  const f = fixture('America/Mexico_City', '2026-12-02T05:59:30Z')
  assert.equal(f.read().today, '2026-12-01')
  f.send('start', activity())
  f.advance(60000)
  f.send('complete', activity())
  assert.equal(f.read().today, '2026-12-02')
  assert.equal(f.read('2026-12-01').report[0].elapsedMs, 30000)
  assert.equal(f.read('2026-12-01').report[0].completed, false)
  assert.equal(f.read('2026-12-02').report[0].elapsedMs, 30000)
  assert.equal(f.read('2026-12-02').report[0].completed, true)
  assert.equal(localDate(Date.parse('2026-12-01T12:00:00Z'), 'Pacific/Kiritimati'), '2026-12-02')
  const split = dailySpans(Date.parse('2026-03-08T05:00:00Z'), Date.parse('2026-03-10T04:00:00Z'), 'America/New_York')
  assert.deepEqual(split, [{ date: '2026-03-08', elapsedMs: 23 * 3600000 }, { date: '2026-03-09', elapsedMs: 24 * 3600000 }])
})

test('removing uncompleted activities does not retrospectively create a habit day and empty groups never count', () => {
  const f = fixture()
  f.send('complete', activity())
  f.send('archiveActivity', activity(3))
  assert.equal(f.read().groups[0].achievedDays.length, 0)
  f.advance(86400000)
  f.send('complete', activity())
  assert.deepEqual(f.read().groups[0].achievedDays, ['2026-12-02'])
  assert.equal(f.state.days[0].activities.length, 1)
  f.send('createGroup', { title: 'Vacío', goalDays: 1 })
  assert.equal(f.read().groups[1].achievedDays.length, 0)
})

test('completeGroup completes active activities once per local day with zero invented time and durable replay identity', () => {
  const f = fixture()
  f.send('addActivity', { groupId: 1, title: 'Archivada', durationSeconds: 60 })
  f.send('archiveActivity', activity(4))
  f.send('complete', activity())
  const body = f.body('completeGroup', { groupId: 1 })
  applyHabitCommand(f.state, body, f.now)
  const snapshot = structuredClone(f.state.days[0])
  f.send('completeGroup', { groupId: 1 })
  assert.equal(f.state.completions.length, 2)
  assert.equal(f.state.days.length, 1)
  assert.equal(f.state.sessions.length, 0)
  assert.ok(f.read().report.every((row) => row.completed && row.elapsedMs === 0 && !row.sessions.length))
  f.advance(86400000)
  const reloaded = JSON.parse(JSON.stringify(f.state))
  applyHabitCommand(reloaded, body, f.now)
  assert.equal(reloaded.days.length, 1)
  assert.equal(reloaded.completions.length, 2)
  f.send('completeGroup', { groupId: 1 })
  assert.equal(f.state.completions.length, 4)
  assert.deepEqual(f.read().groups[0].achievedDays, ['2026-12-01', '2026-12-02'])
  assert.deepEqual(f.state.days[0], snapshot)
  assert.throws(() => applyHabitCommand(reloaded, { ...body, groupId: 99 }, f.now), { statusCode: 409 })
  assert.throws(() => f.send('completeGroup', { groupId: 1, version: 0 }), { statusCode: 409 })
})

test('completeGroup saves only its related running/paused session, excludes pauses and splits midnight correctly', () => {
  for (const paused of [false, true]) {
    const f = fixture('America/Mexico_City', '2026-12-02T05:59:30Z')
    f.send('start', activity())
    f.advance(60000)
    if (paused) {
      f.send('pause', { sessionId: 4 })
      f.advance(60000)
    }
    f.send('completeGroup', { groupId: 1 })
    assert.equal(f.read().session, null)
    assert.equal(f.state.sessions.length, 1)
    assert.equal(f.state.sessions[0].elapsedMs, 60000)
    assert.equal(f.read('2026-12-01').report[0].elapsedMs, 30000)
    assert.equal(f.read('2026-12-01').report[0].completed, false)
    const today = f.read()
    assert.equal(today.report.find((row) => row.activityId === 2).elapsedMs, 30000)
    assert.equal(today.report.find((row) => row.activityId === 3).elapsedMs, 0)
    assert.ok(today.groups[0].activities.every((item) => item.completedToday))
    assert.deepEqual(today.groups[0].achievedDays, ['2026-12-02'])
  }
})

test('completeGroup cannot claim another group timer, unknown/archived groups or an empty group', () => {
  const f = fixture()
  f.send('createGroup', { title: 'Otro', goalDays: 2 })
  const before = structuredClone(f.state)
  assert.throws(() => f.send('completeGroup', { groupId: 4 }), { statusCode: 409 })
  assert.throws(() => f.send('completeGroup', { groupId: 99 }), { statusCode: 404 })
  assert.deepEqual(f.state, before)
  f.send('addActivity', { groupId: 4, title: 'Otra actividad', durationSeconds: 120 })
  f.send('start', { groupId: 4, activityId: 5 })
  for (const paused of [false, true]) {
    if (paused) f.send('pause', { sessionId: 6 })
    const snapshot = structuredClone(f.state)
    assert.throws(() => f.send('completeGroup', { groupId: 1 }), { statusCode: 409 })
    assert.deepEqual(f.state, snapshot)
  }
  f.send('finish', { sessionId: 6 })
  f.send('archiveGroup', { groupId: 4 })
  assert.throws(() => f.send('completeGroup', { groupId: 4 }), { statusCode: 404 })
  f.send('completeGroup', { groupId: 1 })
  assert.ok(f.state.completions.every((item) => item.groupId === 1))
})

test('completeGroup after countdown expiry preserves measured limit without creating another session', () => {
  const f = fixture()
  f.send('start', activity())
  f.advance(999999)
  f.read()
  f.send('completeGroup', { groupId: 1 })
  assert.equal(f.state.sessions[0].status, 'expired')
  assert.equal(f.state.sessions[0].elapsedMs, 120000)
  assert.equal(f.state.sessions.length, 1)
  assert.equal(f.state.days.length, 1)
})

test('reorder normalizes legacy ties/gaps atomically, persists next order and never rewrites snapshots or sessions', () => {
  const f = fixture()
  f.send('addActivity', { groupId: 1, title: 'Tercera', durationSeconds: 60 })
  f.send('completeGroup', { groupId: 1 })
  const history = structuredClone({ days: f.state.days, completions: f.state.completions })
  f.advance(86400000)
  f.send('start', activity())
  const session = structuredClone(f.state.sessions[0])
  f.state.groups[0].activities.forEach((item) => { item.position = 10 })
  const reorder = f.body('reorderActivity', { ...activity(4), position: 1 })
  applyHabitCommand(f.state, reorder, f.now)
  assert.deepEqual(f.read().groups[0].activities.map((item) => [item.id, item.position]), [[4, 1], [2, 2], [3, 3]])
  f.send('reorderActivity', { ...activity(), position: 100000 })
  assert.deepEqual(f.read().groups[0].activities.map((item) => item.id), [4, 3, 2])
  const reload = JSON.parse(JSON.stringify(f.state))
  applyHabitCommand(reload, reorder, f.now)
  assert.deepEqual(reload, f.state)
  assert.deepEqual(f.state.sessions[0], session)
  assert.deepEqual({ days: f.state.days, completions: f.state.completions }, history)
  f.send('finish', { sessionId: 5 })
  f.send('editActivity', { ...activity(3), title: 'Caminar', durationSeconds: 300, position: 1 })
  assert.deepEqual(f.read().groups[0].activities.map((item) => [item.id, item.position]), [[3, 1], [4, 2], [2, 3]])
  f.send('archiveActivity', activity(4))
  f.send('addActivity', { groupId: 1, title: 'Nueva', durationSeconds: 60 })
  assert.deepEqual(f.read().groups[0].activities.map((item) => item.position), [1, 2, 3])
  assert.deepEqual(f.state.days, history.days)
})

test('reorder rejects invalid positions, foreign activity ids, archived activities and stale versions', () => {
  const f = fixture()
  f.send('createGroup', { title: 'Otro', goalDays: 1 })
  f.send('addActivity', { groupId: 4, title: 'Ajena', durationSeconds: 60 })
  for (const position of [0, -1, 1.5, '1', 100001]) {
    assert.throws(() => f.send('reorderActivity', { ...activity(), position }), { statusCode: 400 })
  }
  assert.throws(() => f.send('reorderActivity', { ...activity(5), position: 1 }), { statusCode: 404 })
  assert.throws(() => f.send('reorderActivity', { ...activity(), position: 1, version: 0 }), { statusCode: 409 })
  f.send('archiveActivity', activity())
  assert.throws(() => f.send('reorderActivity', { ...activity(), position: 1 }), { statusCode: 404 })
})
