import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { pool } from '../../server/db.js'
import { getMonthlyClose } from './monthly-close.js'

after(() => pool.end())

function database(changes = {}) {
  const state = {
    currentMonth: '2027-02', firstMonth: '2026-12', saved: null, queries: [],
    committed: false, rolledBack: false, history: [], ...changes,
  }
  const execute = async (sql, params = []) => {
    state.queries.push({ sql, params })
    if (state.fail?.(sql)) throw new Error('Fallo de corte')
    if (sql.includes('FROM finanza_corte_config')) {
      assert.deepEqual(params, [7])
      return [[{ currentMonth: state.currentMonth, firstMonth: state.firstMonth, trackingSince: '2026-12-26 16:00:00' }]]
    }
    if (sql.startsWith('SELECT datos FROM finanza_corte_mensual')) return [state.saved ? [{ datos: state.saved }] : []]
    if (sql.includes('FROM cache_apartado_version')) return [[{ apartado: 'finance' }]]
    if (sql.includes('ROW_NUMBER()')) {
      assert.match(sql, /registrado < \?/)
      assert.match(sql, /row_rank = 1 AND datos IS NOT NULL/)
      return [state.history]
    }
    if (sql.startsWith('INSERT INTO finanza_corte_mensual')) {
      assert.equal(params[0], 7)
      state.saved = JSON.parse(params[2])
      return [{ affectedRows: 1 }]
    }
    assert.fail(sql)
  }
  return {
    state, execute,
    async getConnection() {
      return { execute, async beginTransaction() {}, async commit() { state.committed = true },
        async rollback() { state.rolledBack = true }, release() {} }
    },
  }
}

test('current months remain live, previous unavailable months are explicit, and future months never use current balances', async () => {
  const db = database()
  for (const [period, status] of [['2027-02', 'live'], ['2026-11', 'missing'], ['2027-03', 'future']]) {
    const result = await getMonthlyClose(7, period, db)
    assert.equal(result.status, status)
    assert.equal(result.close, undefined)
  }
  assert.equal(db.state.queries.length, 3)
})

test('annual views use December for a completed year and the current month for the running year', async () => {
  const db = database()
  assert.equal((await getMonthlyClose(7, '2027-01', db, 'year')).status, 'live')
  const result = await getMonthlyClose(7, '2026-03', db, 'year')
  assert.equal(result.close.period, '2026-12')
  assert.deepEqual(db.state.queries.find(({ sql }) => sql.includes('ROW_NUMBER()')).params, ['2027-01-01'])
})

test('historical close waits for financial writes and is persisted once, never regenerated from live tables', async () => {
  const db = database({ history: [{ entidad: 'account', datos: {
    id: 1, userId: 7, name: 'Cartera', type: 'Efectivo', available: '125.00',
  } }] })
  const first = await getMonthlyClose(7, '2026-12', db)
  assert.equal(first.status, 'closed')
  assert.equal(first.close.totals.available, 125)
  assert.equal(db.state.committed, true)
  const lock = db.state.queries.findIndex(({ sql }) => sql.includes('FOR UPDATE'))
  const history = db.state.queries.findIndex(({ sql }) => sql.includes('ROW_NUMBER()'))
  assert.ok(lock >= 0 && history > lock)
  db.state.history = []
  const second = await getMonthlyClose(7, '2026-12', db)
  assert.deepEqual(second.close, first.close)
  assert.equal(db.state.queries.filter(({ sql }) => sql.includes('ROW_NUMBER()')).length, 1)
})

test('invalid periods are rejected and failed persistence rolls back with a visible error', async () => {
  const db = database()
  for (const period of ['', '2026-13', '2026-00', '2026-1']) {
    await assert.rejects(getMonthlyClose(7, period, db), { statusCode: 400 })
  }
  assert.equal(db.state.queries.length, 0)
  db.state.fail = (sql) => sql.startsWith('INSERT INTO finanza_corte_mensual')
  await assert.rejects(getMonthlyClose(7, '2026-12', db), /Fallo de corte/)
  assert.equal(db.state.rolledBack, true)
  assert.equal(db.state.committed, false)
})

test('migration captures all supported financial sources and preserves exact monetary values', async () => {
  const sql = await readFile(new URL('../../server/migrations/042-monthly-financial-close.sql', import.meta.url), 'utf8')
  for (const table of ['cuenta', 'plan_futuro', 'suscripciones', 'prestamo', 'movimiento', 'categorias', 'movimiento_presupuesto']) {
    for (const operation of ['INSERT', 'UPDATE', 'DELETE']) {
      assert.ok(sql.includes(`AFTER ${operation} ON ${table} FOR EACH ROW`))
    }
  }
  assert.match(sql, /'available', CAST\(disponible AS CHAR\)/)
  assert.match(sql, /PRIMARY KEY \(id_usuario, periodo\)/)
  assert.match(sql, /REFERENCES usuario\(id\) ON DELETE CASCADE/)
})
