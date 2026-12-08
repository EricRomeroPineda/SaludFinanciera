import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validRoutineSchedule, routineScheduledOn } from './routine-schedule.js'

test('legacy routines remain daily; new schedules respect start dates and selected weekdays', () => {
  assert.equal(routineScheduledOn(undefined, '2026-12-01'), true)
  const daily = { frequency: 'daily', startDate: '2026-12-07' }
  assert.equal(routineScheduledOn(daily, '2026-12-06'), false)
  assert.equal(routineScheduledOn(daily, '2026-12-07'), true)
  const weekly = { ...daily, frequency: 'weekly', weekdays: [1, 7] }
  assert.equal(routineScheduledOn(weekly, '2026-12-07'), true)
  assert.equal(routineScheduledOn(weekly, '2026-12-08'), false)
  assert.equal(routineScheduledOn(weekly, '2026-12-13'), true)
})

test('monthly and annual dates clamp at month end and recover the configured day', () => {
  const monthly = { frequency: 'monthly', startDate: '2026-01-01', day: 31 }
  for (const date of ['2026-02-28', '2026-04-30', '2026-05-31']) assert.equal(routineScheduledOn(monthly, date), true)
  assert.equal(routineScheduledOn(monthly, '2026-05-30'), false)
  const yearly = { frequency: 'yearly', startDate: '2026-01-01', month: 2, day: 29 }
  assert.equal(routineScheduledOn(yearly, '2027-02-28'), true)
  assert.equal(routineScheduledOn(yearly, '2028-02-29'), true)
  assert.equal(routineScheduledOn(yearly, '2028-02-28'), false)
  assert.equal(routineScheduledOn(yearly, '2028-03-29'), false)
})

test('single dates do not repeat and malformed schedules are rejected', () => {
  const once = { frequency: 'once', startDate: '2026-12-07', date: '2027-03-14' }
  assert.equal(routineScheduledOn(once, '2027-03-14'), true)
  assert.equal(routineScheduledOn(once, '2028-03-14'), false)
  for (const schedule of [
    null, {}, { ...once, date: '2026-12-06' }, { ...once, startDate: '2026-02-30' },
    { ...once, frequency: 'invalid' },
    { ...once, frequency: 'weekly', weekdays: [] }, { ...once, frequency: 'weekly', weekdays: [1, 1] },
    { ...once, frequency: 'weekly', weekdays: [8] }, { ...once, frequency: 'monthly', day: 0 },
    { ...once, frequency: 'monthly', day: 32 }, { ...once, frequency: 'yearly', month: 4, day: 31 },
  ]) assert.equal(validRoutineSchedule(schedule), false)
})
