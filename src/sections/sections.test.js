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
})
