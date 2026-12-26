import { pool } from '../../server/db.js'
import { invalid } from './validation.js'
import { buildFinancialClose } from '../monthly-close.js'

const parse = (value) => Buffer.isBuffer(value) ? JSON.parse(value.toString('utf8'))
  : typeof value === 'string' ? JSON.parse(value) : value
const clockQuery = `SELECT DATE_FORMAT(CURRENT_DATE, '%Y-%m') AS currentMonth,
  DATE_FORMAT(inicio, '%Y-%m') AS firstMonth, DATE_FORMAT(inicio, '%Y-%m-%d %H:%i:%s.%f') AS trackingSince
  FROM finanza_corte_config WHERE id_usuario = ?`

export async function getMonthlyClose(userId, period, database = pool, scope = 'month') {
  if (!/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/.test(period || '')) throw invalid('Selecciona un mes válido.')
  if (!['month', 'year'].includes(scope)) throw invalid('Selecciona un periodo mensual o anual.')
  const [clock] = await database.execute(clockQuery, [userId])
  if (!clock.length) throw invalid('Falta instalar la migración 042 de cortes mensuales.', 503)
  if (scope === 'year') {
    period = period.slice(0, 4) === clock[0].currentMonth.slice(0, 4)
      ? clock[0].currentMonth : `${period.slice(0, 4)}-12`
  }
  const metadata = { period, currentMonth: clock[0].currentMonth, trackingSince: clock[0].trackingSince }
  if (period >= metadata.currentMonth) return { ...metadata, status: period === metadata.currentMonth ? 'live' : 'future' }
  if (period < clock[0].firstMonth) return { ...metadata, status: 'missing' }
  const [existing] = await database.execute(
    'SELECT datos FROM finanza_corte_mensual WHERE id_usuario = ? AND periodo = ?', [userId, period],
  )
  if (existing.length) return { ...metadata, status: 'closed', close: parse(existing[0].datos) }
  const [year, month] = period.split('-').map(Number)
  const cutoff = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
  const connection = await database.getConnection()
  try {
    await connection.beginTransaction()
    // Migration 041 takes this same lock before every financial audit trigger.
    // Wait for pending financial transactions before fixing an immutable close.
    const [versions] = await connection.execute(
      "SELECT apartado FROM cache_apartado_version WHERE apartado = 'finance' FOR UPDATE",
    )
    if (!versions.length) throw invalid('Falta instalar la migración 041 de versiones.', 503)
    const [current] = await connection.execute(clockQuery, [userId])
    if (!current.length || current[0].trackingSince !== metadata.trackingSince) {
      throw invalid('El seguimiento financiero cambió durante la consulta. Vuelve a consultar el periodo.', 409)
    }
    const [saved] = await connection.execute(
      'SELECT datos FROM finanza_corte_mensual WHERE id_usuario = ? AND periodo = ?', [userId, period],
    )
    let close
    if (saved.length) close = parse(saved[0].datos)
    else {
      const [history] = await connection.execute(
        `SELECT entidad, datos FROM (
           SELECT entidad, datos,
             ROW_NUMBER() OVER (PARTITION BY entidad, id_registro ORDER BY registrado DESC, revision DESC) AS row_rank
           FROM finanza_historial WHERE registrado < ?
         ) versions WHERE row_rank = 1 AND datos IS NOT NULL`, [cutoff],
      )
      close = buildFinancialClose(history.map((row) => ({ ...row, datos: parse(row.datos) })), userId, period)
      await connection.execute(
        'INSERT INTO finanza_corte_mensual (id_usuario, periodo, datos) VALUES (?, ?, ?)',
        [userId, period, JSON.stringify(close)],
      )
    }
    await connection.commit()
    return { ...metadata, status: 'closed', close }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally { connection.release() }
}

export function startMonthlyCloseWorker(database = pool) {
  let running = false
  let stopped = false
  const run = async () => {
    if (running || stopped) return
    running = true
    try {
      const [users] = await database.execute(
        `SELECT u.id, DATE_FORMAT(c.inicio, '%Y-%m') AS firstMonth,
          DATE_FORMAT(CURRENT_DATE, '%Y-%m') AS currentMonth
         FROM usuario u INNER JOIN finanza_corte_config c ON c.id_usuario = u.id`,
      )
      for (const user of users) {
        let period = user.firstMonth
        while (!stopped && period < user.currentMonth) {
          await getMonthlyClose(user.id, period, database)
          const [year, month] = period.split('-').map(Number)
          period = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`
        }
      }
    } catch (error) {
      console.error('[CORTE MENSUAL] No se pudieron guardar los cortes:', error.code || error.message)
    } finally { running = false }
  }
  const timer = setInterval(run, 60000)
  void run()
  return () => { stopped = true; clearInterval(timer) }
}
