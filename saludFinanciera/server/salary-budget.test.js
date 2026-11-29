import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { getRecentSalaryBudgets, saveSalaryBudget } from './salary-budget.js'
import { saveMovement } from './movements.js'

const income = { operation: 'income', amount: '1000', destinationAccountId: 2, categoryId: 9 }
const budget = { needs: 50, wants: 30, savings: 20 }

test('budget validation requires an owned salary income, and opt-out deletes only its linked suggestion', async () => {
  const calls = []
  const connection = { execute: async (sql, params) => {
    calls.push({ sql, params })
    if (sql.startsWith('SELECT')) {
      assert.deepEqual(params, [9, 7])
      assert.match(sql, /tipo = 'ingreso'/)
      assert.match(sql, /id_usuario IS NULL OR id_usuario = \?/)
      return [[{ nombre: 'Nómina' }]]
    }
    return [{ affectedRows: 1 }]
  } }
  await saveSalaryBudget(connection, 7, 42, income, budget)
  assert.deepEqual(calls.at(-1).params, [42, 50, 30, 20])
  assert.match(calls.at(-1).sql, /ON DUPLICATE KEY UPDATE/)
  await saveSalaryBudget(connection, 7, 42, income, null)
  assert.equal(calls.at(-1).sql, 'DELETE FROM movimiento_presupuesto WHERE id_movimiento = ?')
  assert.deepEqual(calls.at(-1).params, [42])
  for (const changes of [{ operation: 'expense' }, { categoryId: null }, { planId: 8 },
    { loanId: 1 }, { subscriptionId: 3 }, { familyTransfer: true }]) {
    await assert.rejects(saveSalaryBudget(connection, 7, 42, { ...income, ...changes }, budget), { statusCode: 400 })
  }
  await assert.rejects(saveSalaryBudget(connection, 7, 42, income, { ...budget, needs: 60 }), { statusCode: 400 })
  for (const rows of [[], [{ nombre: 'Venta' }]]) {
    await assert.rejects(saveSalaryBudget({ execute: async () => [rows] }, 7, 42, income, budget), { statusCode: 400 })
  }
})

test('recent budgets query is owner-scoped, past-only and capped at three outside the general history', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.match(sql, /WHERE m.id_usuario = \?/)
    assert.match(sql, /m.fecha <= CURRENT_TIMESTAMP/)
    assert.match(sql, /ORDER BY m.fecha DESC, m.id DESC LIMIT 3/)
    assert.match(sql, /m.id_cuenta_origen IS NULL AND m.id_cuenta_destino IS NOT NULL/)
    assert.match(sql, /m.id_prestamo IS NULL AND m.id_plan_futuro IS NULL/)
    assert.deepEqual(params, [7])
    return [[{ id: 42, amount: '1000', budgetNeeds: 50, budgetWants: 30, budgetSavings: 20 }]]
  })
  assert.equal((await getRecentSalaryBudgets(7))[0].id, 42)
})

test('movement and suggestion commit together; invalid distribution rolls back the full income', async (t) => {
  let committed = false
  let rolledBack = false
  const calls = []
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => {},
    commit: async () => { committed = true },
    rollback: async () => { rolledBack = true },
    release() {},
    execute: async (sql, params) => {
      calls.push({ sql, params })
      if (sql.includes('FROM cuenta') && sql.startsWith('SELECT')) {
        return [[{ id: 2, disponible: '100', tipo: 'Tarjeta de débito' }]]
      }
      if (sql.startsWith('SELECT tipo FROM categorias')) return [[{ tipo: 'ingreso' }]]
      if (sql.startsWith('SELECT nombre FROM categorias')) return [[{ nombre: 'Sueldo' }]]
      return [{ insertId: 42, affectedRows: 1 }]
    },
  }))
  assert.equal((await saveMovement(7, { ...income, budget })).id, 42)
  assert.equal(committed, true)
  assert.equal(rolledBack, false)
  assert.deepEqual(calls.find(({ sql }) => sql.startsWith('INSERT INTO movimiento_presupuesto')).params, [42, 50, 30, 20])
  committed = false
  await assert.rejects(saveMovement(7, { ...income, budget: { ...budget, savings: 21 } }), { statusCode: 400 })
  assert.equal(committed, false)
  assert.equal(rolledBack, true)
})
