import assert from 'node:assert/strict'
import { test } from 'node:test'
import { annualSavings, buildFinancialClose } from './monthly-close.js'

const record = (entidad, datos) => ({ entidad, datos })
const movement = (id, changes = {}) => record('movement', {
  id, userId: 7, amount: '10.00', date: '2026-12-10 12:00:00', originAccountId: null,
  destinationAccountId: 1, categoryId: null, planId: null, loanId: null, ...changes,
})
const baseline = () => [
  record('account', { id: 1, userId: 7, name: 'Efectivo', type: 'Efectivo', available: '100.50', total: null }),
  record('plan', { id: 2, userId: 7, name: 'Ahorro', goal: '1000.00' }),
  record('category', { id: 1, userId: null, name: 'Ingreso', type: 'ingreso' }),
  record('category', { id: 2, userId: 7, name: 'Gasto', type: 'gasto' }),
  record('subscription', { id: 3, userId: 7, name: 'Servicio', monthlyCost: '50.10', status: 'activa' }),
]

test('annual savings use exact cents and exclude prior years and months after the selected close', () => {
  const rows = [
    { month: '2025-12', investment: '1000.00' },
    { month: '2026-01', investment: '0.10' },
    { month: '2026-02', investment: '0.20' },
    { month: '2026-12', investment: '80.00' },
    { month: '2027-01', investment: '90.00' },
  ]
  assert.equal(annualSavings(rows, '2026-02'), '0.30')
  assert.equal(annualSavings(rows, '2026-12'), '80.30')
  assert.equal(annualSavings(rows, '2027-01'), '90.00')
})

test('monthly close preserves balances and full history without confusing loans or transfers with activity', () => {
  const rows = [
    ...baseline(),
    movement(1, { amount: '100.10', categoryId: 1 }),
    movement(2, { amount: '20.20', originAccountId: 1, destinationAccountId: null, categoryId: 2 }),
    movement(3, { amount: '10.30', originAccountId: 1, destinationAccountId: null, planId: 2 }),
    movement(4, { amount: '40.00', originAccountId: 1, destinationAccountId: 4 }),
    movement(5, { amount: '50.00', loanId: 9 }),
    movement(6, { amount: '60.00', recipientId: 8, originAccountId: 1 }),
    movement(7, { amount: '70.00', date: '2027-01-01 00:00:00' }),
    record('budget', { movementId: 1, savings: 20 }),
    record('budget', { movementId: 999, savings: 90 }),
  ]
  const close = buildFinancialClose(rows, 7, '2026-12')
  assert.deepEqual(close.activity, { month: '2026-12', income: '100.10', expenses: '20.20', investment: '10.30' })
  assert.equal(close.totals.available, 100.5)
  assert.equal(close.totalSavings, '10.30')
  assert.equal(close.annualSavings, '10.30')
  assert.equal(close.monthlySubscriptionTotal, '50.10')
  assert.equal(close.movements.length, 6)
  assert.equal(close.futureMovements.length, 1)
  assert.equal(close.budgets.length, 1)
  assert.equal(close.movements[0].category, 'Ingreso')
  assert.equal(close.movements[1].originAccount, 'Efectivo')
  assert.equal(rows[0].datos.paymentTransfers, undefined)
})

test('available cash and total savings carry into a no-activity month, annual contributions reset in January', () => {
  const rows = [...baseline(), movement(1, {
    amount: '55.00', planId: 2, originAccountId: 1, destinationAccountId: null,
    date: '2026-12-15 12:00:00',
  })]
  const december = buildFinancialClose(rows, 7, '2026-12')
  const january = buildFinancialClose(rows, 7, '2027-01')
  assert.equal(january.totals.available, december.totals.available)
  assert.equal(january.totalSavings, december.totalSavings)
  assert.equal(january.totalSavings, '55.00')
  assert.equal(january.annualSavings, '0.00')
  assert.equal(january.activity.investment, '0.00')
})

test('close isolates owners while keeping the recipient side of a family movement', () => {
  const rows = [
    ...baseline(),
    record('account', { id: 8, userId: 8, name: 'Privada', type: 'Efectivo', available: '999.00' }),
    record('category', { id: 8, userId: 8, name: 'Privada', type: 'gasto' }),
    movement(1, { userId: 8 }),
    movement(2, { userId: 8, recipientId: 7, originAccountId: 8, destinationAccountId: 1 }),
  ]
  const close = buildFinancialClose(rows, 7, '2026-12')
  assert.equal(close.accounts.length, 1)
  assert.ok(close.categories.every((row) => row.userId == null || row.userId === 7))
  assert.equal(close.movements.length, 1)
  assert.equal(close.movements[0].originAccount, null)
  assert.equal(close.activity.income, '0.00')
})

test('close includes all movements, not just the 250 recent dashboard rows', () => {
  const close = buildFinancialClose([
    ...baseline(), ...Array.from({ length: 301 }, (_, index) => movement(index + 1, { amount: '0.10' })),
  ], 7, '2026-12')
  assert.equal(close.movements.length, 301)
  assert.equal(close.activity.income, '30.10')
})
