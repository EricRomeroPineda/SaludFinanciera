import assert from 'node:assert/strict'
import { test } from 'node:test'
import { budgetPercentages, calculateSalaryBudget, isSalaryCategory } from './salary-budget.js'

test('salary recognition uses whole words and ignores accents, casing and separators', () => {
  for (const name of ['Nómina', 'PAGO DE NÓMINA', 'Mi sueldo', 'Pago-de-trabajo', 'pago por trabajo', 'Salario mensual']) {
    assert.equal(isSalaryCategory(name), true, name)
  }
  for (const name of ['', 'Venta', 'Préstamo', 'Transferencia', 'nominal', 'sobresueldo', 'trabajo pendiente']) {
    assert.equal(isSalaryCategory(name), false, name)
  }
})

test('editable percentages must total exactly 100 and reject malformed input', () => {
  assert.deepEqual(budgetPercentages({ needs: '55.25', wants: '24.75', savings: 20 }),
    { needs: 55.25, wants: 24.75, savings: 20 })
  for (const input of [null, [], {}, { needs: 50, wants: 30, savings: 30 },
    { needs: -1, wants: 81, savings: 20 }, { needs: '', wants: 80, savings: 20 },
    { needs: '1e2', wants: 0, savings: 0 }, { needs: 50.001, wants: 29.999, savings: 20 }]) {
    assert.throws(() => budgetPercentages(input))
  }
})

test('allocation preserves every cent for default and custom percentages, even tiny amounts', () => {
  for (const percentages of [{ needs: 50, wants: 30, savings: 20 },
    { needs: 33.33, wants: 33.33, savings: 33.34 }, { needs: 100, wants: 0, savings: 0 }]) {
    for (const amount of ['0.01', '0.02', '0.03', '10.03', '12500.99', '9999999999999.99']) {
      const distribution = calculateSalaryBudget(amount, percentages)
      assert.equal(Object.values(distribution).reduce((sum, value) => sum + Math.round(value * 100), 0),
        Math.round(Number(amount) * 100))
      assert.ok(Object.values(distribution).every((value) => value >= 0))
    }
  }
  assert.deepEqual(calculateSalaryBudget(1000, { needs: 50, wants: 30, savings: 20 }),
    { needs: 500, wants: 300, savings: 200 })
})
