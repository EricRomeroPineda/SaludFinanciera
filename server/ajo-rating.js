import { pool } from './db.js'

const dateText = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

export function ratingPeriod(now = new Date()) {
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const eligible = now.getDate() === monthEnd.getDate()
  const start = new Date(now.getFullYear(), now.getMonth() - (eligible ? 0 : 1), 1)
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1)
  const next = eligible ? new Date(now.getFullYear(), now.getMonth() + 2, 0) : monthEnd
  const days = Math.round((Date.UTC(next.getFullYear(), next.getMonth(), next.getDate())
    - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
  return { month: dateText(start), end: dateText(end), nextEvaluation: dateText(next), days }
}

export function monthlyScore(income, expenses) {
  const earned = Math.round(Number(income) * 100)
  const spent = Math.round(Number(expenses) * 100)
  if (!Number.isFinite(earned) || !Number.isFinite(spent) || earned <= 0) return null
  return Math.max(0, Math.min(100, Math.round((earned - spent) / earned * 100)))
}

export async function getMonthlyRating(userId, now = new Date()) {
  const period = ratingPeriod(now)
  const read = () => pool.execute(
    `SELECT DATE_FORMAT(mes, '%Y-%m') AS month, calificacion AS score,
            ingresos AS income, gastos AS expenses,
            DATE_FORMAT(fecha_evaluacion, '%Y-%m-%d %H:%i:%s') AS evaluatedAt
     FROM ajo_evaluacion_mensual WHERE id_usuario = ? AND mes = ?`, [userId, period.month],
  )
  let [rows] = await read()
  if (!rows.length) {
    const [totals] = await pool.execute(
      `SELECT
         COALESCE(SUM(CASE WHEN id_cuenta_origen IS NULL AND id_cuenta_destino IS NOT NULL THEN monto ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN id_cuenta_origen IS NOT NULL AND id_cuenta_destino IS NULL THEN monto ELSE 0 END), 0) AS expenses
       FROM movimiento WHERE id_usuario = ? AND fecha >= ? AND fecha < ?
         AND archivo_familiar IS NULL AND id_usuario_destino IS NULL
         AND id_prestamo IS NULL AND id_plan_futuro IS NULL`,
      [userId, period.month, period.end],
    )
    const { income, expenses } = totals[0]
    await pool.execute(
      `INSERT INTO ajo_evaluacion_mensual (id_usuario, mes, calificacion, ingresos, gastos)
       VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE mes = mes`,
      [userId, period.month, monthlyScore(income, expenses), income, expenses],
    )
    ;[rows] = await read()
  }
  const rating = rows[0]
  return { ...rating, score: rating.score == null ? null : Number(rating.score),
    nextEvaluation: period.nextEvaluation, days: period.days }
}
