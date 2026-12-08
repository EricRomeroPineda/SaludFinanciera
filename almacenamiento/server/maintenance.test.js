import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { handleStorageRoute } from './routes.js'

test('maintenance blocks non-admin APIs and shared links before reading bodies or storage data', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.equal(sql, 'SELECT rol FROM usuario WHERE id = ?')
    assert.deepEqual(params, [7])
    return [[{ rol: 'free' }]]
  })
  for (const path of ['/api/storage/dashboard', '/api/storage/prepare', `/api/storage/shared/${'a'.repeat(43)}`]) {
    await assert.rejects(handleStorageRoute({ method: 'POST', headers: {} }, {},
      new URL(path, 'http://localhost'), {
        getUserId: async () => 7,
        readJson: () => assert.fail('Must not read a body during maintenance'),
        sendJson: () => assert.fail('Must reject unauthorized maintenance access'),
      }), { statusCode: 403 })
  }
})

test('admin reaches storage routing while maintenance is enabled', async (t) => {
  t.mock.method(pool, 'execute', async (sql) => {
    assert.equal(sql, 'SELECT rol FROM usuario WHERE id = ?')
    return [[{ rol: 'admin' }]]
  })
  await assert.rejects(handleStorageRoute({ method: 'GET', headers: {} }, {},
    new URL('/api/storage/not-a-route', 'http://localhost'), {
      getUserId: async () => 7, readJson: () => assert.fail(), sendJson: () => assert.fail(),
    }), { statusCode: 404 })
})
