import assert from 'node:assert/strict'
import { test } from 'node:test'
import { upcomingSections } from './sections.js'

test('active sections precede inactive sections and storage is temporarily in maintenance', () => {
  let inactiveSeen = false
  for (const section of upcomingSections) {
    if (!section.available) inactiveSeen = true
    else assert.equal(inactiveSeen, false)
  }
  const storage = upcomingSections.find((section) => section.id === 'storage')
  assert.equal(storage.available, false)
  assert.equal(storage.maintenance, true)
  const routine = upcomingSections.find((section) => section.id === 'procrastination')
  assert.equal(routine.available, true)
  assert.ok(upcomingSections.indexOf(routine) < upcomingSections.indexOf(storage))
  const business = upcomingSections.find((section) => section.id === 'business')
  assert.equal(business.available, true)
  assert.ok(upcomingSections.indexOf(business) < upcomingSections.indexOf(storage))
  assert.ok(upcomingSections.filter((section) => !section.available && !section.maintenance)
    .every((section) => upcomingSections.indexOf(storage) < upcomingSections.indexOf(section)))
})
