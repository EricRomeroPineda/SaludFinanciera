import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { getAjoGeminiContext, processAjoMessage } from './ajo-service.js'
import { installAjoFixtures } from './ajo-fixtures.js'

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

test('movement searches preserve the query while offering real names for ambiguous accounts', async (t) => {
  installAjoFixtures(t, pool)
  const result = await processAjoMessage(7, {
    message: 'Transferencias de más de $500 del mes pasado en BBVA',
  }, new Date('2026-11-29T12:00:00'))
  assert.equal(result.intent, 'account-choice')
  assert.deepEqual(result.accountOptions.map(({ name }) => name), ['BBVA Nómina', 'BBVA Viajes'])
  assert.equal(result.resume.action, 'search')
  const selected = await processAjoMessage(7, { ...result.resume, context: result.context, accountId: 71 }, new Date('2026-11-29T12:00:00'))
  assert.deepEqual(selected.context.period, { start: '2026-10-01', end: '2026-10-31' })
  assert.equal(selected.context.amountGreaterThan, 500)
  assert.equal(selected.context.transfer, true)
  assert.deepEqual(selected.movements, [])
})

test('a search option without a query asks what movement to look for instead of listing a default history', async (t) => {
  t.mock.method(pool, 'execute', async (sql) => sql.includes('FROM cuenta') ? [[]] : [[]])
  const result = await processAjoMessage(7, { message: '', action: 'search' }, new Date('2026-11-29T12:00:00'))
  assert.deepEqual({ intent: result.intent, missingFields: result.missingFields, movements: result.movements, message: result.message }, {
    intent: 'search', missingFields: ['query'], movements: [], message: '¿Qué movimiento buscas?',
  })
})

test('explanations compare the active fortnight with an equal elapsed period and stay user-scoped', async (t) => {
  const data = installAjoFixtures(t, pool)
  const result = await processAjoMessage(7, { message: '', action: 'explain' }, new Date('2026-11-29T12:00:00'))
  assert.equal(result.currentTotal, 901.99)
  assert.equal(result.previousTotal, 1000)
  assert.deepEqual(result.periods, { current: { start: '2026-11-16', end: '2026-11-29' }, previous: { start: '2026-11-01', end: '2026-11-14' } })
  assert.ok(data.queries.every(({ params }) => params[0] === 7))
})

test('Gemini receives only canonical intent labels and missing-field names, never user content or financial values', () => {
  assert.deepEqual(getAjoGeminiContext({
    intent: 'expense', missingFields: ['account', 'amount', 'private-data'],
    message: 'Gasté 20,000 en una tienda', account: 'BBVA Nómina',
  }), { intent: 'expense', missingFields: ['account', 'amount'] })
})
