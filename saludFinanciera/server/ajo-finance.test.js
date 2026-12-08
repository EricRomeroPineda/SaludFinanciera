import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { installAjoFixtures } from './ajo-fixtures.js'
import { processAjoMessage } from './ajo-service.js'
import { answerAjoFinance, buildAjoSuggestion, compareAjoFortnights, loadAjoSnapshot, previewAjoClassification } from './ajo-finance.js'
import { classifyExpense } from './movements.js'

const now = new Date(2026, 10, 29, 12)

test('natural monthly review summarizes only the signed-in user and separates transfers from expenses', async (t) => {
  const data = installAjoFixtures(t, pool)
  const result = await processAjoMessage(7, { message: 'como ves mis registro de este mes' }, now)
  assert.equal(result.intent, 'review')
  assert.deepEqual(result.period, { start: '2026-11-01', end: '2026-11-29' })
  const ownRows = data.movements[7].filter((row) => row.date >= result.period.start && row.date <= result.period.end)
  assert.deepEqual(result.movements.map((row) => row.id), ownRows.map((row) => row.id))
  assert.ok(result.review.commentary.includes('gastos'))
  assert.equal(result.review.net, result.review.income - result.review.expenses)
  const other = await processAjoMessage(8, { message: 'Revisa mis movimientos de este mes' }, now)
  assert.ok(other.movements.every((row) => !result.movements.some((own) => own.id === row.id)))
  data.movements[7] = []
  const empty = await processAjoMessage(7, { message: 'Resumen de este mes' }, now)
  assert.match(empty.review.commentary, /No hay movimientos registrados/)
})

test('balances reuse account rules, separate credit/debt/savings and preserve missing balances', async (t) => {
  const data = installAjoFixtures(t, pool)
  const balance = await processAjoMessage(7, { message: '¿Cuánto dinero tengo?' }, now)
  assert.equal(balance.available, 2000)
  assert.equal(balance.savings, 300)
  assert.equal(balance.creditAvailable, 8000)
  assert.equal(balance.debt, 2000)
  assert.equal(balance.accounts.length, 3)
  data.accounts[7][0].available = null
  const incomplete = await processAjoMessage(7, { message: '¿Cuánto dinero tengo?' }, now)
  assert.equal(incomplete.available, null)
  assert.equal(incomplete.knownAvailable, 400)
  assert.equal(incomplete.accounts[0].available, null)
})

test('account choice → esa cuenta → largest expense retains account and fortnight', async (t) => {
  installAjoFixtures(t, pool)
  const choose = await processAjoMessage(7, { message: '¿Cuánto tengo en BBVA?' }, now)
  assert.equal(choose.intent, 'account-choice')
  assert.deepEqual(choose.accountOptions.map((row) => row.name), ['BBVA Nómina', 'BBVA Viajes'])
  const balance = await processAjoMessage(7, { ...choose.resume, context: choose.context, accountId: 71 }, now)
  assert.equal(balance.available, 1600)
  const spending = await processAjoMessage(7, { message: '¿Y cuánto gasté de esa cuenta esta quincena?', context: balance.context }, now)
  assert.equal(spending.intent, 'spending')
  assert.equal(spending.total, 201.99)
  const largest = await processAjoMessage(7, { message: 'Muéstrame el gasto más grande', context: spending.context }, now)
  assert.deepEqual(largest.movements.map((row) => row.id), [701])
  assert.deepEqual(largest.context.period, { start: '2026-11-16', end: '2026-11-29' })
  assert.equal(largest.context.accountId, 71)
  assert.equal(largest.context.movementId, 701)
})

test('two users cannot read another account, classification preview, or update another movement/category', async (t) => {
  const data = installAjoFixtures(t, pool)
  for (const [userId, ownName, foreignId, foreignMovement, foreignCategory] of [
    [7, 'BBVA Nómina', 81, 801, 22], [8, 'Cuenta privada de B', 71, 701, 21],
  ]) {
    const balance = await processAjoMessage(userId, { message: '¿Cuánto dinero tengo?', userId: userId === 7 ? 8 : 7 }, now)
    assert.ok(balance.accounts.some((row) => row.name === ownName))
    assert.ok(!balance.accounts.some((row) => row.id === foreignId))
    await assert.rejects(processAjoMessage(userId, { message: '¿Cuánto tengo?', context: { accountId: foreignId } }, now), { statusCode: 404 })
    await assert.rejects(previewAjoClassification(userId, foreignMovement), { statusCode: 404 })
    await assert.rejects(classifyExpense(userId, foreignMovement, foreignCategory), { statusCode: 404 })
  }
  await assert.rejects(classifyExpense(7, 701, 22), { statusCode: 404 })
  assert.equal(data.updates, 0)
})

test('family reads require live membership and never enable editing', async (t) => {
  const data = installAjoFixtures(t, pool)
  await assert.rejects(processAjoMessage(7, { message: 'Mis cuentas familiares' }, now), { statusCode: 403 })
  data.family = true
  const balance = await processAjoMessage(7, { message: 'Mis cuentas familiares' }, now)
  assert.ok(balance.accounts.some((row) => row.name === 'Cuenta privada de B · B'))
  assert.ok(balance.accounts.every((row) => row.canEdit === false))
  assert.equal(balance.available, 11000)
  await assert.rejects(processAjoMessage(7, { message: '', action: 'classify', context: { view: 'family' }, movementId: 801 }, now), { statusCode: 403 })
  await assert.rejects(classifyExpense(7, 801, 21), { statusCode: 404 })
  data.family = false
  await assert.rejects(processAjoMessage(7, { message: '¿Cuánto tengo?', context: balance.context }, now), { statusCode: 403 })
})

test('suggestion → preview → confirmed classification changes no balance, is idempotent and refreshes comparison', async (t) => {
  const data = installAjoFixtures(t, pool)
  const snapshot = await loadAjoSnapshot(7, 'individual', now)
  const suggestion = buildAjoSuggestion(snapshot, now)
  assert.equal(suggestion.kind, 'classification')
  assert.match(suggestion.message, /201\.99/)
  const preview = await previewAjoClassification(7, suggestion.action.movementId)
  assert.equal(preview.movement.accountName, 'BBVA Nómina')
  assert.deepEqual(preview.categories, [{ id: 21, name: 'Comida' }])
  assert.equal(data.updates, 0)
  assert.equal((await classifyExpense(7, preview.movement.id, 21)).duplicate, false)
  assert.equal((await classifyExpense(7, preview.movement.id, 21)).duplicate, true)
  assert.equal(data.updates, 1)
  assert.equal(data.accounts[7][0].available, '1600.00')
  const fresh = await loadAjoSnapshot(7, 'individual', now)
  const next = buildAjoSuggestion(fresh, now)
  assert.notEqual(next.id, suggestion.id)
  assert.notEqual(next.kind, 'classification')
  const comparison = compareAjoFortnights(fresh, now)
  assert.equal(comparison.currentTotal, 901.99)
  assert.equal(comparison.categories.find((row) => row.name === 'Comida').current, 901.99)
})

test('suggestions prioritize insufficient upcoming payments and change fingerprint when the situation changes', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.accounts[7][0].available = '100'
  data.accounts[7][1].available = '50'
  const snapshot = await loadAjoSnapshot(7, 'individual', now)
  const suggestion = buildAjoSuggestion(snapshot, now)
  assert.equal(suggestion.kind, 'payment')
  assert.match(suggestion.evidence, /600\.00/)
  assert.equal(suggestion.action.accountId, 73)
  assert.equal(buildAjoSuggestion(snapshot, now).id, suggestion.id)
  snapshot.accounts[0].available = 101
  assert.notEqual(buildAjoSuggestion(snapshot, now).id, suggestion.id)
  const preview = await processAjoMessage(7, { message: '', action: 'payment', accountId: 73 }, now)
  assert.equal(preview.drafts[0].amount, '600.00')
  assert.ok(preview.accounts.every((row) => row.type !== 'Tarjeta de crédito'))
  await assert.rejects(processAjoMessage(8, { message: '', action: 'payment', accountId: 73 }, now), { statusCode: 404 })
})

test('affordability includes real cash accounts, card partial payments, subscriptions, goals and debts', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.loans[7] = [{ id: 1, name: 'Préstamo ficticio', type: 'debo', remaining: '100', commitmentDate: '2026-12-05' }]
  data.subscriptions[7] = [{ id: 5, name: 'Servicio ficticio', cost: '50', frequency: 'mensual', billingDay: 2, status: 'activa', startDate: '2026-11-02' }]
  const result = await processAjoMessage(7, { message: 'Si aparto $100 hoy, ¿cuánto me queda hasta el día 15?' }, now)
  assert.equal(result.available, 2000)
  assert.equal(result.payments.find((row) => row.kind === 'card').amount, 600)
  assert.equal(result.payments.find((row) => row.kind === 'loan').amount, 100)
  assert.equal(result.payments.find((row) => row.kind === 'subscription').amount, 50)
  assert.equal(result.payments.find((row) => row.kind === 'plan').amount, 200)
  assert.equal(result.estimatedRemaining, 950)
  data.accounts[7][0].available = null
  const pending = await processAjoMessage(7, { message: 'Si aparto $100 hasta el día 15, ¿me alcanza?' }, now)
  assert.equal(pending.estimatedRemaining, null)
  assert.match(pending.message, /pendientes/)
})

test('free plans do not appear as missing schedule data or expected payments in Ajo', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.plans[7] = [{ id: 88, name: 'Meta libre', goal: '1000', saved: '100', remaining: '900',
    scheduleEnabled: 0, startDate: '2026-11-01', contribution: null, periodUnit: null }]
  const snapshot = await loadAjoSnapshot(7, 'individual', now)
  assert.equal(snapshot.plans[0].scheduleEnabled, false)
  const goals = answerAjoFinance(snapshot, { message: '' }, 'goals', now)
  assert.equal(goals.plans[0].scheduleEnabled, false)
  const result = await processAjoMessage(7, { message: 'Si aparto $100 hoy, ¿cuánto me queda hasta el día 15?' }, now)
  assert.equal(result.payments.some((row) => row.kind === 'plan'), false)
  assert.equal(result.pendingData.some((message) => message.includes('Meta libre')), false)
})

test('comparison distinguishes no prior records from recorded zero without a percentage', async (t) => {
  installAjoFixtures(t, pool)
  const snapshot = await loadAjoSnapshot(7, 'individual', now)
  snapshot.movements = snapshot.movements.filter((row) => row.date >= '2026-11-16')
  let result = answerAjoFinance(snapshot, { message: '' }, 'explain', now)
  assert.equal(result.previousState, 'no-records')
  assert.equal(result.percentageChange, null)
  snapshot.movements.push({ id: 909, amount: 0, date: '2026-11-01', originAccountId: 71 })
  result = answerAjoFinance(snapshot, { message: '' }, 'explain', now)
  assert.equal(result.previousState, 'zero')
  assert.equal(result.previousCount, 1)
  assert.equal(result.percentageChange, null)
})

test('searching descriptions still uses the calendar service and never reveals another user’s records', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.movements[7][0].description = 'Taxi ficticio'
  data.movements[8][0].description = 'Taxi privado'
  const result = await processAjoMessage(7, { message: 'Buscar taxi' }, now)
  assert.deepEqual(result.movements.map((row) => row.id), [701])
  assert.ok(data.queries.some(({ sql }) => sql.includes('m.descripcion AS description')))
  assert.equal((await processAjoMessage(7, { message: 'Gasté 20 en taxi con BBVA' }, now)).intent, 'expense')
})
