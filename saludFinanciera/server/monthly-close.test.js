import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { pool } from '../../server/db.js'
import { getMonthlyClose } from './monthly-close.js'

after(() => pool.end())

function database(changes = {}) {
  const state = {
    currentMonth: '2027-02', firstMonth: '2026-12', saved: null, queries: [],
    committed: false, rolledBack: false, history: [], availableMovements: [], availableActivity: {
      income: '0.00', expenses: '0.00', investment: '0.00',
    }, ...changes,
  }
  const execute = async (sql, params = []) => {
    state.queries.push({ sql, params })
    if (state.fail?.(sql)) throw new Error('Fallo de corte')
    if (sql.includes('FROM finanza_corte_config')) {
      assert.deepEqual(params, [7])
      return [[{ currentMonth: state.currentMonth, firstMonth: state.firstMonth, trackingSince: '2026-12-26 16:00:00' }]]
    }
    if (sql.includes('FROM movimiento AS m') && sql.includes('ORDER BY m.fecha DESC')) {
      return [state.availableMovements]
    }
    if (sql.includes('FROM movimiento AS m') && sql.includes('SUM(CASE')) {
      return [[state.availableActivity]]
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
  assert.equal(db.state.queries.length, 5)
})

test('pre-activation months retrieve every surviving movement and owner totals without saving a fake close', async () => {
  const db = database({ availableMovements: [
    { id: 1, movementOwnerId: 7, amount: '20.00', date: '2026-11-05', description: 'Ingreso noviembre' },
    { id: 2, movementOwnerId: 8, recipientUserId: 7, amount: '10.00', date: '2026-11-01',
      description: 'Transferencia recibida', originAccount: 'Origen', destinationAccount: 'Destino',
      senderName: 'Integrante', recipientName: 'Propietario' },
  ], availableActivity: { income: '20.00', expenses: '0.00', investment: '0.00' } })
  const result = await getMonthlyClose(7, '2026-11', db)
  assert.equal(result.status, 'missing')
  assert.equal(result.close, undefined)
  assert.equal(result.available.movements.length, 2)
  assert.match(result.available.movements[1].originAccount, /Integrante/)
  assert.equal(result.available.activity.income, '20.00')
  const queries = db.state.queries.filter(({ sql }) => sql.includes('FROM movimiento AS m'))
  assert.equal(queries.length, 2)
  assert.deepEqual(queries[0].params, [7, 7, '2026-11-01', '2026-12-01'])
  assert.deepEqual(queries[1].params, [7, '2026-11-01', '2026-12-01'])
  assert.doesNotMatch(queries[0].sql, /LIMIT 250/)
  assert.match(queries[0].sql, /m\.id_usuario = \? OR m\.id_usuario_destino = \?/)
  assert.match(queries[1].sql, /m\.id_usuario = \?/)
  assert.match(queries[1].sql, /m\.archivo_familiar IS NULL/)
  assert.match(queries[1].sql, /m\.id_prestamo IS NULL/)
  assert.equal(db.state.queries.some(({ sql }) => sql.startsWith('INSERT INTO finanza_corte_mensual')), false)
  db.state.availableActivity.income = '35.00'
  assert.equal((await getMonthlyClose(7, '2026-11', db)).available.activity.income, '35.00')
})

test('older annual view queries all months in the selected year without carrying over the next year', async () => {
  const db = database({ firstMonth: '2027-01' })
  const result = await getMonthlyClose(7, '2026-04', db, 'year')
  assert.equal(result.status, 'missing')
  assert.equal(result.period, '2026-12')
  const queries = db.state.queries.filter(({ sql }) => sql.includes('FROM movimiento AS m'))
  assert.deepEqual(queries[0].params, [7, 7, '2026-01-01', '2027-01-01'])
  assert.deepEqual(queries[1].params, [7, '2026-01-01', '2027-01-01'])
})

test('annual views use December for a completed year and the current month for the running year', async () => {
  const db = database()
  assert.equal((await getMonthlyClose(7, '2027-01', db, 'year')).status, 'live')
  const result = await getMonthlyClose(7, '2026-03', db, 'year')
  assert.equal(result.close.period, '2026-12')
  assert.deepEqual(db.state.queries.find(({ sql }) => sql.includes('ROW_NUMBER()')).params, ['2027-01-01'])
  const movementQueries = db.state.queries.filter(({ sql }) => sql.includes('FROM movimiento AS m'))
  assert.deepEqual(movementQueries[0].params, [7, 7, '2026-01-01', '2027-01-01'])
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
  db.state.availableMovements = [
    { id: 8, movementOwnerId: 7, date: '2026-12-05', description: 'Registro posterior', amount: '40.00' },
  ]
  db.state.availableActivity.income = '40.00'
  const second = await getMonthlyClose(7, '2026-12', db)
  assert.deepEqual(second.close, first.close)
  assert.equal(second.available.activity.income, '40.00')
  assert.equal(second.available.movements[0].description, 'Registro posterior')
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
