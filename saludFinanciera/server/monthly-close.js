import { pool } from '../../server/db.js'
import { invalid } from './validation.js'
import { buildFinancialClose } from '../monthly-close.js'
import { movementSharingFields, describeSharedMovement } from './movement-sharing.js'

const parse = (value) => Buffer.isBuffer(value) ? JSON.parse(value.toString('utf8'))
  : typeof value === 'string' ? JSON.parse(value) : value
const clockQuery = `SELECT DATE_FORMAT(CURRENT_DATE, '%Y-%m') AS currentMonth,
  DATE_FORMAT(inicio, '%Y-%m') AS firstMonth, DATE_FORMAT(inicio, '%Y-%m-%d %H:%i:%s.%f') AS trackingSince
  FROM finanza_corte_config WHERE id_usuario = ?`

async function getAvailableHistory(userId, period, scope, database) {
  const start = scope === 'year' ? `${period.slice(0, 4)}-01-01` : `${period}-01`
  const [year, month] = period.split('-').map(Number)
  const end = scope === 'year' ? `${year + 1}-01-01`
    : month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
  const [movements] = await database.execute(
    `SELECT m.id, m.monto AS amount, m.descripcion AS description, ${movementSharingFields},
            DATE_FORMAT(m.fecha, '%Y-%m-%d') AS date,
            cat.nombre AS category, cat.tipo AS categoryType,
            m.id_categoria AS categoryId, m.id_plan_futuro AS planId,
            m.id_suscripcion AS subscriptionId, m.id_prestamo AS loanId,
            m.clase_prestamo AS loanKind, m.id_cuenta_origen AS originAccountId,
            m.id_cuenta_destino AS destinationAccountId,
            origin.nombre AS originAccount, destination.nombre AS destinationAccount,
            plan.nombre AS planName, sub.nombre AS subscriptionName, loan.persona AS loanName
     FROM movimiento AS m
     LEFT JOIN categorias AS cat ON cat.id = m.id_categoria
     LEFT JOIN cuenta AS origin ON origin.id = m.id_cuenta_origen AND origin.id_usuario = m.id_usuario
     LEFT JOIN cuenta AS destination ON destination.id = m.id_cuenta_destino
       AND destination.id_usuario = COALESCE(m.id_usuario_destino, m.id_usuario)
     LEFT JOIN plan_futuro AS plan ON plan.id = m.id_plan_futuro AND plan.id_usuario = m.id_usuario
     LEFT JOIN suscripciones AS sub ON sub.id = m.id_suscripcion AND sub.id_usuario = m.id_usuario
     LEFT JOIN prestamo AS loan ON loan.id = m.id_prestamo AND loan.id_usuario = m.id_usuario
     WHERE (m.id_usuario = ? OR m.id_usuario_destino = ?) AND m.fecha >= ? AND m.fecha < ?
     ORDER BY m.fecha DESC, m.id DESC`,
    [userId, userId, start, end],
  )
  const [totals] = await database.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN m.archivo_familiar IS NULL AND m.id_prestamo IS NULL
         AND (cat.tipo = 'ingreso' OR (m.id_cuenta_origen IS NULL AND m.id_cuenta_destino IS NOT NULL))
         THEN m.monto ELSE 0 END), 0) AS income,
       COALESCE(SUM(CASE WHEN m.archivo_familiar IS NULL AND m.id_prestamo IS NULL
         AND m.id_plan_futuro IS NULL
         AND (cat.tipo = 'gasto' OR (m.id_cuenta_origen IS NOT NULL AND m.id_cuenta_destino IS NULL))
         THEN m.monto ELSE 0 END), 0) AS expenses,
       COALESCE(SUM(CASE WHEN m.id_plan_futuro IS NOT NULL AND m.id_prestamo IS NULL
         AND m.id_cuenta_origen IS NOT NULL AND m.id_cuenta_destino IS NULL
         THEN m.monto ELSE 0 END), 0) AS investment
     FROM movimiento AS m
     LEFT JOIN categorias AS cat ON cat.id = m.id_categoria
     WHERE m.id_usuario = ? AND m.fecha >= ? AND m.fecha < ?`,
    [userId, start, end],
  )
  return { movements: movements.map((row) => describeSharedMovement(row, userId)), activity: totals[0] }
}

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
  if (period < clock[0].firstMonth) {
    return { ...metadata, status: 'missing', available: await getAvailableHistory(userId, period, scope, database) }
  }
  const [existing] = await database.execute(
    'SELECT datos FROM finanza_corte_mensual WHERE id_usuario = ? AND periodo = ?', [userId, period],
  )
  if (existing.length) return { ...metadata, status: 'closed', close: parse(existing[0].datos),
    available: await getAvailableHistory(userId, period, scope, database) }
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
    return { ...metadata, status: 'closed', close,
      available: await getAvailableHistory(userId, period, scope, database) }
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
