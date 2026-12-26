import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { pool } from './db.js'
import { cachedAdvice } from './ajo-advice-cache.js'
import { installAjoFixtures } from '../saludFinanciera/server/ajo-fixtures.js'

after(() => pool.end())

test('cached provider failures are discarded and a successful retry is cached normally', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.adviceCache[7] = {
    payload: JSON.stringify({ version: 3, status: 'error', message: 'Old HTTP 401' }),
    expiresAt: Date.now() + 1800000,
  }
  let calls = 0
  const failure = await cachedAdvice(7, async () => {
    calls++
    return { status: 'error', message: 'New failure', messages: [] }
  })
  assert.equal(failure.cached, false)
  assert.equal(data.adviceCache[7].payload, null)
  assert.equal(data.adviceCache[7].expiresAt, 0)
  assert.ok(failure.expiresAt <= Date.now() + 30000)
  const success = await cachedAdvice(7, async () => {
    calls++
    return { status: 'ready', messages: ['A synthetic tip'] }
  })
  assert.equal(success.status, 'ready')
  const cached = await cachedAdvice(7, () => assert.fail('Success should be cached'))
  assert.equal(cached.cached, true)
  assert.equal(calls, 2)
})

test('advice from a previous backend process cannot preserve an obsolete configuration result', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.adviceCache[7] = {
    payload: JSON.stringify({ version: 4, runtimeId: 'old-process', status: 'ready', messages: ['Old tip'] }),
    expiresAt: Date.now() + 1800000,
  }
  const result = await cachedAdvice(7, async () => ({ status: 'ready', messages: ['Fresh tip'] }))
  assert.equal(result.cached, false)
  assert.deepEqual(result.messages, ['Fresh tip'])
})
