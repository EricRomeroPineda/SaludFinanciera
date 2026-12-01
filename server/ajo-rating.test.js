import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from './db.js'
import { monthlyScore, ratingPeriod, getMonthlyRating } from './ajo-rating.js'

test('monthly score uses unspent income, clamps losses and distinguishes missing income', () => {
  for (const [income, expenses, expected] of [[1000, 800, 20], [1000, 900, 10], [1000, 950, 5],
    [1000, 1500, 0], [1000, 0, 100], [0, 100, null], [0, 0, null]]) {
    assert.equal(monthlyScore(income, expenses), expected)
  }
})

test('evaluation targets month end or previous month and counts calendar days across years', () => {
  assert.deepEqual(ratingPeriod(new Date(2026, 10, 30)), {
    month: '2026-11-01', end: '2026-12-01', nextEvaluation: '2026-12-31', days: 31,
  })
  assert.deepEqual(ratingPeriod(new Date(2027, 0, 1)), {
    month: '2026-12-01', end: '2027-01-01', nextEvaluation: '2027-01-31', days: 30,
  })
  assert.equal(ratingPeriod(new Date(2028, 1, 28)).month, '2028-01-01')
  assert.equal(ratingPeriod(new Date(2028, 1, 29)).month, '2028-02-01')
})

test('existing rating never queries movements; new rating is unique and always owner scoped', async (t) => {
  let saved = false
  let analyses = 0
  const record = { month: '2026-11', score: 20, income: '1000', expenses: '800', evaluatedAt: '2026-11-30' }
  t.mock.method(pool, 'execute', async (sql, params) => {
    if (sql.includes('FROM ajo_evaluacion_mensual')) {
      assert.deepEqual(params, [7, '2026-11-01'])
      return [saved ? [record] : []]
    }
    if (sql.includes('FROM movimiento')) {
      analyses++
      assert.deepEqual(params, [7, '2026-11-01', '2026-12-01'])
      assert.match(sql, /id_prestamo IS NULL AND id_plan_futuro IS NULL/)
      assert.match(sql, /id_usuario_destino IS NULL/)
      return [[{ income: '1000', expenses: '800' }]]
    }
    assert.match(sql, /ON DUPLICATE KEY UPDATE mes = mes/)
    assert.deepEqual(params, [7, '2026-11-01', 20, '1000', '800'])
    saved = true
    return [{ affectedRows: 1 }]
  })
  const now = new Date(2026, 10, 30)
  assert.equal((await getMonthlyRating(7, now)).score, 20)
  assert.equal((await getMonthlyRating(7, now)).evaluatedAt, record.evaluatedAt)
  assert.equal(analyses, 1)
})
