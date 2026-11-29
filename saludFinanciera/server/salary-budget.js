import { pool } from '../../server/db.js'
import { budgetPercentages, isSalaryCategory } from '../salary-budget.js'
import { invalid } from './validation.js'

export const salaryBudgetFields = `b.necesidades AS budgetNeeds, b.gustos AS budgetWants, b.ahorro AS budgetSavings`
export const salaryBudgetJoin = 'LEFT JOIN movimiento_presupuesto AS b ON b.id_movimiento = m.id'

export async function saveSalaryBudget(connection, userId, movementId, movement, input) {
  if (input != null) {
    if (movement.operation !== 'income' || !movement.categoryId || movement.loanId || movement.planId ||
        movement.subscriptionId || movement.familyTransfer) {
      throw invalid('El presupuesto solo está disponible para ingresos de nómina, sueldo o pago de trabajo.')
    }
    const [categories] = await connection.execute(
      `SELECT nombre FROM categorias WHERE id = ? AND tipo = 'ingreso'
       AND (id_usuario IS NULL OR id_usuario = ?)`, [movement.categoryId, userId],
    )
    if (!categories.length || !isSalaryCategory(categories[0].nombre)) {
      throw invalid('Selecciona una categoría de ingreso de nómina, sueldo o pago de trabajo.')
    }
    let percentages
    try { percentages = budgetPercentages(input) } catch (error) { throw invalid(error.message) }
    await connection.execute(
      `INSERT INTO movimiento_presupuesto (id_movimiento, necesidades, gustos, ahorro)
       VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE
       necesidades = VALUES(necesidades), gustos = VALUES(gustos), ahorro = VALUES(ahorro)`,
      [movementId, percentages.needs, percentages.wants, percentages.savings],
    )
  } else {
    await connection.execute('DELETE FROM movimiento_presupuesto WHERE id_movimiento = ?', [movementId])
  }
}

export async function getRecentSalaryBudgets(userId) {
  const [rows] = await pool.execute(
    `SELECT b.id_movimiento AS id, m.monto AS amount, cat.nombre AS category,
            DATE_FORMAT(m.fecha, '%Y-%m-%d') AS date, ${salaryBudgetFields}
     FROM movimiento_presupuesto AS b
     INNER JOIN movimiento AS m ON m.id = b.id_movimiento
     INNER JOIN categorias AS cat ON cat.id = m.id_categoria
     WHERE m.id_usuario = ? AND m.id_cuenta_origen IS NULL AND m.id_cuenta_destino IS NOT NULL
       AND m.id_prestamo IS NULL AND m.id_plan_futuro IS NULL AND m.id_suscripcion IS NULL
       AND m.id_usuario_destino IS NULL AND m.archivo_familiar IS NULL
       AND cat.tipo = 'ingreso' AND (cat.id_usuario IS NULL OR cat.id_usuario = m.id_usuario)
       AND m.fecha <= CURRENT_TIMESTAMP
     ORDER BY m.fecha DESC, m.id DESC LIMIT 3`, [userId],
  )
  return rows
}
