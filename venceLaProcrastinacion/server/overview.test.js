import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyHabitCommand, initialHabits } from './habits.js'
import { habitsOverview, reportMonth } from './overview.js'

function fixture(start = '2026-12-01T16:00:00Z') {
  const state = initialHabits()
  let now = Date.parse(start), count = 0
  const send = (command, fields = {}) => applyHabitCommand(state, {
    command, version: state.version, timezone: 'America/Mexico_City',
    commandId: `00000000-0000-4000-8000-${String(++count).padStart(12, '0')}`, ...fields,
  }, now)
  send('createGroup', { title: 'Mañana', goalDays: 21 })
  send('addActivity', { groupId: 1, title: 'Leer', durationSeconds: 120 })
  send('addActivity', { groupId: 1, title: 'Caminar', durationSeconds: 300 })
  return { state, send, advance: (ms) => { now += ms }, at: (date) => { now = Date.parse(date) },
    read: (month = '2026-12', zone = 'UTC') => habitsOverview(state, now, zone, month) }
}
const activity = { groupId: 1, activityId: 2 }

test('calendar evaluates only scheduled dates, leaves off days neutral and preserves recorded snapshots after schedule changes', () => {
  const f = fixture()
  f.send('editGroup', { groupId: 1, title: 'Los martes', goalDays: 21,
    schedule: { frequency: 'weekly', startDate: '2026-12-01', weekdays: [2] } })
  let overview = f.read()
  assert.equal(overview.days[0].groups.length, 1)
  assert.equal(overview.days[1].groups.length, 0)
  assert.equal(overview.days[7].groups.length, 1)
  f.send('completeGroup', { groupId: 1 })
  f.send('editGroup', { groupId: 1, title: 'Otra fecha', goalDays: 21,
    schedule: { frequency: 'once', startDate: '2026-12-01', date: '2026-12-25' } })
  overview = f.read()
  assert.equal(overview.days[0].groups[0].snapshot, true)
  assert.equal(overview.days[0].groups[0].title, 'Los martes')
  assert.equal(overview.days[7].groups.length, 0)
  assert.equal(overview.days[24].groups.length, 1)
})

test('monthly projection counts exact partial time, excludes pauses and lists every missing activity/group', () => {
  const f = fixture()
  f.send('createGroup', { title: 'Sin registros', goalDays: 3 })
  f.send('start', activity)
  f.advance(12500)
  f.send('pause', { sessionId: 5 })
  f.advance(900000)
  let result = f.read()
  assert.deepEqual(result.totals, { elapsedMs: 12500, completed: 0, achieved: 0 })
  let day = result.days[0]
  assert.equal(day.groups[0].status, 'partial')
  assert.equal(day.groups[0].snapshot, false)
  assert.deepEqual(day.groups[0].activities.map((item) => [item.completed, item.elapsedMs, item.durationSeconds]),
    [[false, 12500, 120], [false, 0, 300]])
  assert.equal(day.groups[1].status, 'none')
  assert.equal(day.groups[1].activities.length, 0)
  f.send('resume', { sessionId: 5 })
  f.advance(5000)
  assert.equal(f.read().totals.elapsedMs, 17500)
  f.send('finish', { sessionId: 5 })
  f.send('complete', activity)
  result = f.read()
  assert.deepEqual(result.totals, { elapsedMs: 17500, completed: 1, achieved: 0 })
  assert.equal(result.days[0].groups[0].activities[0].sessions.length, 1)
  assert.equal(result.days[0].groups[0].activities[0].sessions[0].status, 'finished')
  assert.equal(result.days[1].groups[0].status, 'none')
  assert.equal(result.comparison, null)
})

test('snapshots remain authoritative after edits but group deletion removes historical evidence', () => {
  const f = fixture()
  f.send('start', activity)
  f.advance(7000)
  f.send('complete', activity)
  f.send('complete', { groupId: 1, activityId: 3 })
  const snapshot = structuredClone(f.state.days[0])
  f.send('editGroup', { groupId: 1, title: 'Nuevo nombre', goalDays: 10 })
  f.send('editActivity', { ...activity, title: 'Otro libro', durationSeconds: 600, position: 2 })
  f.send('addActivity', { groupId: 1, title: 'Nueva', durationSeconds: 60 })
  const before = structuredClone(f.state)
  let result = f.read()
  assert.deepEqual(f.state, before)
  assert.deepEqual(f.state.days[0], snapshot)
  assert.equal(result.days[0].groups[0].title, 'Mañana')
  assert.equal(result.days[0].groups[0].status, 'complete')
  assert.deepEqual(result.days[0].groups[0].activities.map((item) => [item.title, item.durationSeconds]), [['Leer', 120], ['Caminar', 300]])
  assert.deepEqual(result.totals, { elapsedMs: 7000, completed: 2, achieved: 1 })
  f.send('archiveGroup', { groupId: 1 })
  result = f.read()
  assert.ok(result.days.every((day) => day.groups.length === 0))
  assert.deepEqual(result.totals, { elapsedMs: 0, completed: 0, achieved: 0 })
  assert.deepEqual(f.state.days, [])
})

test('archived partial evidence survives, but missing history uses only current activities without invented achievements', () => {
  const f = fixture()
  f.send('complete', activity)
  f.send('archiveActivity', { groupId: 1, activityId: 3 })
  f.send('addActivity', { groupId: 1, title: 'Nueva', durationSeconds: 60 })
  const result = f.read()
  assert.equal(result.days[0].groups[0].status, 'partial')
  assert.equal(result.totals.achieved, 0)
  assert.equal(result.days[0].groups[0].activities[1].title, 'Nueva')
  f.send('archiveActivity', activity)
  const records = f.read().days[0].groups[0].activities
  assert.equal(records.find((item) => item.activityId === 2).required, false)
  f.send('archiveGroup', { groupId: 1 })
  assert.deepEqual(f.read().days[0].groups, [])
})

test('month boundaries use fixed account timezone and distribute an active span over local midnight exactly once', () => {
  const f = fixture('2026-12-01T05:59:30Z')
  f.send('start', activity)
  f.advance(60000)
  const november = f.read('2026-11', 'Asia/Tokyo')
  const december = f.read('2026-12', 'UTC')
  assert.equal(november.days.at(-1).date, '2026-11-30')
  assert.equal(november.totals.elapsedMs, 30000)
  assert.equal(december.totals.elapsedMs, 30000)
  assert.equal(december.days[0].groups[0].activities[0].completed, false)
  f.advance(900000)
  // Even before persistence of expiry, no time beyond the assigned countdown.
  assert.equal(f.read().totals.elapsedMs, 90000)
  f.send('finish', { sessionId: 4 })
  assert.equal(f.read().totals.elapsedMs, 90000)
})

test('comparison uses equal completed calendar windows and requires evidence covering both periods', () => {
  const f = fixture('2026-11-17T16:00:00Z')
  f.send('complete', activity)
  f.at('2026-12-15T16:00:00Z')
  assert.equal(f.read().comparison, null)
  f.at('2026-12-01T16:00:00Z')
  f.send('complete', activity)
  f.at('2026-12-15T16:00:00Z')
  const result = f.read()
  assert.deepEqual(result.comparison, {
    from: '2026-11-17', to: '2026-11-30', currentFrom: '2026-12-01', currentTo: '2026-12-14', days: 14,
    previous: { elapsedMs: 0, completed: 1, achieved: 0 },
    current: { elapsedMs: 0, completed: 1, achieved: 0 },
  })
  assert.deepEqual(result.totals, { elapsedMs: 0, completed: 1, achieved: 0 })
  f.send('complete', activity)
  assert.equal(f.read().totals.completed, 2)
  assert.equal(f.read().comparison.current.completed, 1)
  assert.equal(f.read('2027-01').comparison, null)
})

test('month validation and leap calendar context', () => {
  for (const month of ['', '2026-1', '2026-13', '2026-00', '0000-01', '2026-01-01', null]) {
    assert.throws(() => reportMonth(month), { statusCode: 400 })
  }
  const f = fixture()
  assert.equal(f.read('2024-02').days.length, 29)
  assert.equal(f.read('2026-02').days.length, 28)
})
