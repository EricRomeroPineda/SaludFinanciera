import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { getAjoGeminiContext, processAjoMessage } from './ajo-service.js'

test('expense drafts parse multiple amounts and only list the authenticated user’s accounts', async (t) => {
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    if (sql.includes('FROM cuenta')) {
      assert.deepEqual(params, [7])
      return [[
        { id: 2, name: 'BBVA débito', type: 'Tarjeta de débito', available: '900.00' },
        { id: 3, name: 'Efectivo', type: 'Efectivo', available: '100.00' },
      ]]
    }
    assert.deepEqual(params, [7, 7])
    return sql.includes('FROM categorias')
      ? [[{ id: 4, name: 'Transporte', type: 'gasto' }]]
      : [[]]
  })
  const prompt = await processAjoMessage(7, { message: '', action: 'expense' })
  assert.equal(prompt.message, '¿Qué gastaste y cómo pagaste?')
  const result = await processAjoMessage(7, {
    message: 'Ayer gasté 350 en el súper y 80 en taxi',
  }, new Date('2026-11-29T12:00:00'))
  assert.equal(result.intent, 'expense')
  assert.deepEqual(result.drafts.map(({ amount, description, date }) => ({ amount, description, date })), [
    { amount: '350.00', description: 'súper', date: '2026-11-28' },
    { amount: '80.00', description: 'taxi', date: '2026-11-28' },
  ])
  assert.equal(result.drafts[0].originAccountId, null)
  assert.equal(result.accounts.length, 2)
  assert.ok(calls.every(({ sql }) => !/SELECT.*(?:password|correo|evidencia)/i.test(sql)))
})

test('movement searches bind filters and return a choice when a bank name matches several accounts', async (t) => {
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    if (sql.includes('FROM cuenta')) return [[
      { id: 2, name: 'BBVA Débito', type: 'Tarjeta de débito', available: '900' },
      { id: 3, name: 'BBVA Nómina', type: 'Tarjeta de débito', available: '100' },
    ]]
    return [[]]
  })
  const result = await processAjoMessage(7, {
    message: 'Transferencias de más de $500 del mes pasado en BBVA',
  }, new Date('2026-11-29T12:00:00'))
  assert.equal(result.intent, 'search')
  assert.deepEqual(result.accountOptions.map(({ name }) => name), ['BBVA Débito', 'BBVA Nómina'])
  assert.equal(calls.length, 2)
})

test('a search option without a query asks what movement to look for instead of listing a default history', async (t) => {
  t.mock.method(pool, 'execute', async (sql) => sql.includes('FROM cuenta') ? [[]] : [[]])
  const result = await processAjoMessage(7, { message: '', action: 'search' }, new Date('2026-11-29T12:00:00'))
  assert.deepEqual(result, {
    intent: 'search', missingFields: ['query'], movements: [], message: '¿Qué movimiento buscas?',
  })
})

test('explanations compare the active fortnight with an equal elapsed period and stay user-scoped', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.match(sql, /m\.id_usuario = \?/)
    assert.match(sql, /m\.archivo_familiar IS NULL/)
    assert.deepEqual(params, params[1] === '2026-11-16'
      ? [7, '2026-11-16', '2026-11-29'] : [7, '2026-11-01', '2026-11-14'])
    return [[{ category: 'Comida', amount: '300.00', date: params[1], id: 5 }]]
  })
  const result = await processAjoMessage(7, { message: '', action: 'explain' }, new Date('2026-11-29T12:00:00'))
  assert.equal(result.currentTotal, 300)
  assert.equal(result.previousTotal, 300)
  assert.equal(result.categories[0].change, 0)
})

test('Gemini receives only canonical intent labels and missing-field names, never user content or financial values', () => {
  assert.deepEqual(getAjoGeminiContext({
    intent: 'expense', missingFields: ['account', 'amount', 'private-data'],
    message: 'Gasté 20,000 en una tienda', account: 'BBVA Nómina',
  }), { intent: 'expense', missingFields: ['account', 'amount'] })
})
