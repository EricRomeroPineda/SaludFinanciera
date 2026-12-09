import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { deleteCategory, updateCategory } from './categories.js'
import { handleFinanceRoute } from './routes.js'

test('category update changes only the authenticated user category name', async (t) => {
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    if (sql.startsWith('SELECT id, tipo')) return [[{ id: 8, type: 'gasto' }]]
    if (sql.startsWith('SELECT id FROM categorias')) return [[]]
    return [{ affectedRows: 1 }]
  })

  assert.deepEqual(await updateCategory(7, '8', { name: '  Supermercado  ' }), {
    category: { id: 8, name: 'Supermercado', type: 'gasto', isPersonal: true },
  })
  assert.deepEqual(calls.map(({ params }) => params), [
    [8, 7],
    [7, 'Supermercado', 'gasto', 8],
    ['Supermercado', 8, 7],
  ])
  await assert.rejects(updateCategory(7, 8, { name: '' }), { statusCode: 400 })
})

test('category update rejects another category name and categories not owned by the user', async (t) => {
  let owned = true
  t.mock.method(pool, 'execute', async (sql) => {
    if (sql.startsWith('SELECT id, tipo')) return [owned ? [{ id: 8, type: 'gasto' }] : []]
    return [[{ id: 9 }]]
  })
  await assert.rejects(updateCategory(7, 8, { name: 'Comida' }), { statusCode: 409 })
  owned = false
  await assert.rejects(updateCategory(7, 8, { name: 'Comida' }), { statusCode: 404 })
})

test('category deletion removes its movement references transactionally', async (t) => {
  const calls = []
  const connection = {
    async beginTransaction() { calls.push('begin') },
    async execute(sql, params) {
      calls.push({ sql, params })
      return sql.startsWith('SELECT') ? [[{ id: 8 }]] : [{ affectedRows: 1 }]
    },
    async commit() { calls.push('commit') },
    async rollback() { calls.push('rollback') },
    release() { calls.push('release') },
  }
  t.mock.method(pool, 'getConnection', async () => connection)

  assert.deepEqual(await deleteCategory(7, 8), { ok: true, id: 8 })
  assert.deepEqual(calls.map((call) => typeof call === 'string' ? call : call.params), [
    'begin', [8, 7], [8, 7], [8, 7], 'commit', 'release',
  ])
  assert.match(calls[2].sql, /UPDATE movimiento SET id_categoria = NULL/)
})

test('category routes require authentication and use the session owner', async (t) => {
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    return sql.startsWith('SELECT id, tipo') ? [[{ id: 8, type: 'gasto' }]] : [[]]
  })
  assert.equal(await handleFinanceRoute(
    { method: 'DELETE' }, {}, new URL('http://localhost/api/categories/8'),
    {
      getUserId: async () => null,
      readJson: async () => assert.fail('Unauthenticated requests must not read a body'),
      sendJson: () => assert.fail('Unauthenticated requests must not claim success'),
    },
  ), true)
  let result
  const handled = await handleFinanceRoute(
    { method: 'PUT' }, {}, new URL('http://localhost/api/categories/8'),
    {
      getUserId: async () => 7,
      readJson: async () => ({ name: 'Cafetería' }),
      sendJson: (_response, status, payload) => { result = { status, payload } },
    },
  )
  assert.equal(handled, true)
  assert.equal(result.status, 200)
  assert.deepEqual(calls[0].params, [8, 7])
})
