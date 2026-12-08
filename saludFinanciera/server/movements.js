import { pool } from '../../server/db.js'
import { lockSubscriptions, syncMonetized } from '../suscripciones/service.js'
import { lockPlans, syncPlanSavings } from './modules.js'
import { lockLoans, validateLoanMovement } from './loan-ledger.js'
import { removeEvidenceFiles } from '../../server/evidence-files.js'
import { movementSharingFields, describeSharedMovement } from './movement-sharing.js'
import { isCreditAccount, isMoneyAccount } from '../account-types.js'
import { salaryBudgetFields, salaryBudgetJoin, saveSalaryBudget } from './salary-budget.js'

function invalid(message, statusCode = 400) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function normalizeId(value, label) {
  if (value === '' || value == null) return null
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id <= 0) throw invalid(`${label} no es válido.`)
  return id
}

export async function classifyExpense(userId, movementId, categoryId) {
  const id = normalizeId(movementId, 'El movimiento')
  const category = normalizeId(categoryId, 'La categoría')
  if (!id || !category) throw invalid('Selecciona el gasto y su categoría.')
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute(
      `SELECT m.id, m.id_categoria AS categoryId FROM movimiento m
       INNER JOIN cuenta c ON c.id = m.id_cuenta_origen AND c.id_usuario = m.id_usuario
       WHERE m.id = ? AND m.id_usuario = ? AND m.archivo_familiar IS NULL
         AND m.id_cuenta_destino IS NULL AND m.id_prestamo IS NULL
         AND m.id_plan_futuro IS NULL AND m.id_suscripcion IS NULL FOR UPDATE`, [id, userId],
    )
    if (!rows.length) throw invalid('No se encontró un gasto editable de tu usuario.', 404)
    const [categories] = await connection.execute(
      "SELECT id FROM categorias WHERE id = ? AND tipo = 'gasto' AND (id_usuario IS NULL OR id_usuario = ?)",
      [category, userId],
    )
    if (!categories.length) throw invalid('La categoría de gasto no está disponible para tu usuario.', 404)
    if (rows[0].categoryId != null && Number(rows[0].categoryId) !== category) {
      throw invalid('La categoría del gasto cambió. Actualiza la conversación antes de confirmar.', 409)
    }
    const duplicate = Number(rows[0].categoryId) === category
    if (!duplicate) await connection.execute(
      'UPDATE movimiento SET id_categoria = ? WHERE id = ? AND id_usuario = ?', [category, id, userId],
    )
    await connection.commit()
    return { ok: true, id, categoryId: category, duplicate }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function getRelatedMovements(userId, relation, value) {
  if (!['account', 'subscription', 'plan', 'loan'].includes(relation)) {
    throw invalid('La relación de movimientos no es válida.')
  }
  const id = normalizeId(value, 'El identificador')
  if (!id) throw invalid('El identificador es obligatorio.')
  const condition = relation === 'account'
    ? '(m.id_cuenta_origen = ? OR m.id_cuenta_destino = ?)'
    : relation === 'plan' ? 'm.id_plan_futuro = ?'
      : relation === 'loan' ? 'm.id_prestamo = ?' : 'm.id_suscripcion = ?'
  const [movements] = await pool.execute(
    `SELECT m.id, m.monto AS amount, m.descripcion AS description, ${movementSharingFields},
            EXISTS(SELECT 1 FROM movimiento_evidencia AS e WHERE e.id_movimiento = m.id) AS hasEvidence,
            DATE_FORMAT(m.fecha, '%Y-%m-%d') AS date,
            cat.nombre AS category, cat.tipo AS categoryType, m.id_categoria AS categoryId,
            m.id_suscripcion AS subscriptionId,
            m.id_plan_futuro AS planId, plan.nombre AS planName, ${salaryBudgetFields},
            origin.nombre AS originAccount, destination.nombre AS destinationAccount,
            sub.nombre AS subscriptionName,
            m.id_prestamo AS loanId, m.clase_prestamo AS loanKind, loan.persona AS loanName,
            m.id_cuenta_origen AS originAccountId,
            m.id_cuenta_destino AS destinationAccountId
     FROM movimiento AS m
     ${salaryBudgetJoin}
     LEFT JOIN categorias AS cat ON cat.id = m.id_categoria
     LEFT JOIN plan_futuro AS plan ON plan.id = m.id_plan_futuro AND plan.id_usuario = m.id_usuario
     LEFT JOIN cuenta AS origin
       ON origin.id = m.id_cuenta_origen AND origin.id_usuario = m.id_usuario
     LEFT JOIN cuenta AS destination
       ON destination.id = m.id_cuenta_destino
         AND destination.id_usuario = COALESCE(m.id_usuario_destino, m.id_usuario)
     LEFT JOIN suscripciones AS sub
       ON sub.id = m.id_suscripcion AND sub.id_usuario = m.id_usuario
     LEFT JOIN prestamo AS loan ON loan.id = m.id_prestamo AND loan.id_usuario = m.id_usuario
     WHERE (m.id_usuario = ? OR m.id_usuario_destino = ?) AND ${condition}
     ORDER BY m.fecha DESC, m.id DESC`,
    relation === 'account' ? [userId, userId, id, id] : [userId, userId, id],
  )
  return { movements: movements.map((movement) => describeSharedMovement(movement, userId)) }
}

function normalizeAmount(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,13}(?:\.\d{1,2})?$/.test(text)) {
    throw invalid('El monto debe ser positivo y tener hasta dos decimales.')
  }

  const [whole, fraction = ''] = text.split('.')
  const amount = `${BigInt(whole)}.${fraction.padEnd(2, '0')}`
  if (Number(amount) <= 0) throw invalid('El monto debe ser mayor que cero.')
  return amount
}

function normalizeDate(value) {
  if (value === '' || value == null) return null
  const text = String(value).trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) throw invalid('La fecha debe tener formato AAAA-MM-DD.')
  const [, year, month, day] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    throw invalid('La fecha no existe.')
  }
  return `${text} 00:00:00`
}

async function lockAndValidateReferences(connection, userId, movement) {
  const { operation, amount, originId, destinationId, categoryId, planId, subscriptionId } = movement
  if (!['expense', 'income', 'transfer'].includes(operation)) {
    throw invalid('Selecciona un tipo de operación válido.')
  }
  if (operation === 'expense' && (!originId || destinationId)) {
    throw invalid('Un gasto requiere únicamente una cuenta de origen.')
  }
  if (operation === 'income' && (!destinationId || originId)) {
    throw invalid('Un ingreso requiere únicamente una cuenta de destino.')
  }
  if (operation === 'transfer' && (!originId || !destinationId || originId === destinationId)) {
    throw invalid('Una transferencia requiere dos cuentas distintas.')
  }
  if (operation !== 'expense' && planId) {
    throw invalid('Una aportación a un plan debe registrarse como gasto desde una cuenta.')
  }
  if (subscriptionId && operation !== 'expense') {
    throw invalid('Una suscripción relacionada debe registrarse como gasto desde una cuenta.')
  }
  if ([categoryId, planId, subscriptionId].filter(Boolean).length > 1) {
    throw invalid('Selecciona solo una relación: categoría, plan o suscripción.')
  }
  if (operation === 'transfer' && categoryId) {
    throw invalid('Una transferencia no debe llevar categoría de ingreso o gasto.')
  }

  const accountIds = [...new Set([originId, destinationId].filter(Boolean))].sort((a, b) => a - b)
  const accountById = new Map()
  if (movement.familyTransfer) {
    if (operation !== 'transfer' || categoryId || planId || subscriptionId || movement.loanId || movement.loanKind) {
      throw invalid('El movimiento familiar requiere una transferencia sin otras relaciones.')
    }
    const [members] = await connection.execute(
      `SELECT recipient.id_usuario AS userId
       FROM familia_integrante sender
       INNER JOIN familia_integrante recipient ON recipient.id_familia = sender.id_familia
       WHERE sender.id_usuario = ? ORDER BY recipient.id_usuario FOR UPDATE`, [userId],
    )
    movement.familyMemberIds = members.map((member) => Number(member.userId))
  }
  if (accountIds.length) {
    const placeholders = accountIds.map(() => '?').join(', ')
    const [accounts] = await connection.execute(
      `SELECT id, disponible, tipo${movement.familyTransfer ? ', id_usuario' : ''} FROM cuenta
       WHERE ${movement.familyTransfer ? '' : 'id_usuario = ? AND '}id IN (${placeholders})
       ORDER BY id FOR UPDATE`,
      movement.familyTransfer ? accountIds : [userId, ...accountIds],
    )
    for (const account of accounts) accountById.set(Number(account.id), account)
    if (accountById.size !== accountIds.length) {
      throw invalid('Una de las cuentas no pertenece a tu usuario.', 404)
    }
    if (movement.familyTransfer) {
      const originOwner = Number(accountById.get(originId).id_usuario)
      const destinationOwner = Number(accountById.get(destinationId).id_usuario)
      if (originOwner !== Number(userId) || destinationOwner === Number(userId)
        || !movement.familyMemberIds.includes(destinationOwner)) {
        throw invalid('El origen debe ser tuyo y el destino debe pertenecer a otro integrante de tu familia actual.', 403)
      }
      movement.destinationOwnerId = destinationOwner
    }
    if (originId && !isMoneyAccount(accountById.get(originId).tipo) && !isCreditAccount(accountById.get(originId).tipo)) {
      throw invalid('Selecciona una cuenta de débito, efectivo o crédito como origen.')
    }
  }

  if (categoryId) {
    const [categories] = await connection.execute(
      'SELECT tipo FROM categorias WHERE id = ? AND (id_usuario IS NULL OR id_usuario = ?)',
      [categoryId, userId],
    )
    if (!categories.length) throw invalid('La categoría no existe.', 404)
    const expectedType = operation === 'income' ? 'ingreso' : 'gasto'
    if (categories[0].tipo !== expectedType) {
      throw invalid('La categoría no corresponde al tipo de operación.')
    }
  }

  if (planId) {
    const [plans] = await connection.execute(
      'SELECT id FROM plan_futuro WHERE id = ? AND id_usuario = ? FOR UPDATE',
      [planId, userId],
    )
    if (!plans.length) throw invalid('El plan no pertenece a tu usuario.', 404)
  }

  if (subscriptionId) {
    const [subscriptions] = await connection.execute(
      'SELECT id FROM suscripciones WHERE id = ? AND id_usuario = ? FOR UPDATE',
      [subscriptionId, userId],
    )
    if (!subscriptions.length) throw invalid('La suscripción no pertenece a tu usuario.', 404)
  }

  if (originId && Number(accountById.get(originId).disponible) < Number(amount)) {
    throw invalid('La cuenta de origen no tiene saldo disponible suficiente.', 409)
  }
}

async function adjustBalance(connection, userId, accountId, amount, direction) {
  const operator = direction === 'add' ? '+' : '-'
  const condition = direction === 'subtract' ? ' AND disponible >= ?' : ''
  const params = direction === 'subtract'
    ? [amount, accountId, userId, amount]
    : [amount, accountId, userId]
  const [result] = await connection.execute(
    `UPDATE cuenta SET disponible = disponible ${operator} ?
     WHERE id = ? AND id_usuario = ?${condition}`,
    params,
  )
  if (result.affectedRows !== 1) {
    throw invalid('El saldo de la cuenta cambió o no es suficiente para esta operación.', 409)
  }
}

async function reverseMovement(connection, userId, oldMovement) {
  const amount = String(oldMovement.monto)
  if (oldMovement.id_cuenta_origen) {
    await adjustBalance(connection, userId, oldMovement.id_cuenta_origen, amount, 'add')
  }
  if (oldMovement.id_cuenta_destino) {
    await adjustBalance(connection, oldMovement.id_usuario_destino || userId, oldMovement.id_cuenta_destino, amount, 'subtract')
  }
}

async function applyMovement(connection, userId, movement) {
  await lockAndValidateReferences(connection, userId, movement)

  if (movement.originId) {
    await adjustBalance(connection, userId, movement.originId, movement.amount, 'subtract')
  }
  if (movement.destinationId) {
    await adjustBalance(connection, movement.destinationOwnerId || userId, movement.destinationId, movement.amount, 'add')
  }
}

function parseMovement(input) {
  const description = String(input.description || '').trim()
  if (description.length > 150 || /[\u0000-\u001f\u007f]/.test(description)) {
    throw invalid('La descripción admite hasta 150 caracteres de texto.')
  }
  return {
    operation: String(input.operation || ''),
    amount: normalizeAmount(input.amount),
    date: normalizeDate(input.date),
    originId: normalizeId(input.originAccountId, 'La cuenta de origen'),
    destinationId: normalizeId(input.destinationAccountId, 'La cuenta de destino'),
    categoryId: normalizeId(input.categoryId, 'La categoría'),
    planId: normalizeId(input.planId, 'El plan'),
    subscriptionId: normalizeId(input.subscriptionId, 'La suscripción'),
    loanId: normalizeId(input.loanId, 'El préstamo'),
    loanKind: input.loanId ? String(input.loanKind || 'abono') : input.loanKind || null,
    familyTransfer: input.familyTransfer === true,
    description: description || null,
  }
}

export async function saveMovementInTransaction(connection, userId, input, movementId = null, allowDisbursement = false) {
  const movement = parseMovement(input || {})
  const hasDescription = input?.description !== undefined
  let oldSubscriptionId = null
  let oldPlanId = null

  if (movementId) {
    const [oldRows] = await connection.execute(
      'SELECT id, id_suscripcion, id_plan_futuro, id_prestamo, clase_prestamo, id_cuenta_origen, id_cuenta_destino, id_usuario_destino, monto, archivo_familiar FROM movimiento WHERE id = ? AND id_usuario = ? FOR UPDATE',
      [movementId, userId],
    )
    if (!oldRows.length) throw invalid('No se encontró el movimiento de tu usuario.', 404)
    if (oldRows[0].archivo_familiar) throw invalid('Este historial familiar conservado es de solo lectura.', 403)
    if (oldRows[0].clase_prestamo === 'desembolso') {
      throw invalid('El desembolso inicial es fijo y no se puede editar desde movimientos.', 409)
    }
    const loans = await lockLoans(connection, userId, [oldRows[0].id_prestamo, movement.loanId])
    await validateLoanMovement(connection, userId, movement, loans, movementId, allowDisbursement)
    oldSubscriptionId = oldRows[0].id_suscripcion
    oldPlanId = oldRows[0].id_plan_futuro
    await lockSubscriptions(connection, userId, [oldSubscriptionId, movement.subscriptionId])
    await lockPlans(connection, userId, [oldPlanId, movement.planId])
    await reverseMovement(connection, userId, oldRows[0])
  } else {
    const loans = await lockLoans(connection, userId, [movement.loanId])
    await validateLoanMovement(connection, userId, movement, loans, null, allowDisbursement)
    await lockSubscriptions(connection, userId, [movement.subscriptionId])
    await lockPlans(connection, userId, [movement.planId])
  }

  await applyMovement(connection, userId, movement)
  const values = [
    userId,
    movement.planId,
    movement.subscriptionId,
    movement.categoryId,
    movement.originId,
    movement.destinationId,
    movement.amount,
  ]

  let id
  if (movementId) {
    const updateSql = hasDescription
      ? `UPDATE movimiento
         SET id_plan_futuro = ?, id_suscripcion = ?, id_categoria = ?,
             id_cuenta_origen = ?, id_cuenta_destino = ?, monto = ?,
             fecha = COALESCE(?, CURRENT_TIMESTAMP), id_prestamo = ?, clase_prestamo = ?, id_usuario_destino = ?,
             descripcion = ?
         WHERE id = ? AND id_usuario = ?`
      : `UPDATE movimiento
         SET id_plan_futuro = ?, id_suscripcion = ?, id_categoria = ?,
             id_cuenta_origen = ?, id_cuenta_destino = ?, monto = ?,
             fecha = COALESCE(?, CURRENT_TIMESTAMP), id_prestamo = ?, clase_prestamo = ?, id_usuario_destino = ?
         WHERE id = ? AND id_usuario = ?`
    const updateValues = [
      movement.planId,
      movement.subscriptionId,
      movement.categoryId,
      movement.originId,
      movement.destinationId,
      movement.amount,
      movement.date,
      movement.loanId,
      movement.loanKind,
      movement.destinationOwnerId || null,
      ...(hasDescription ? [movement.description] : []),
      movementId,
      userId,
    ]
    await connection.execute(updateSql, updateValues)
    id = movementId
  } else {
    const insertSql = hasDescription
      ? `INSERT INTO movimiento
           (id_usuario, id_plan_futuro, id_suscripcion, id_categoria,
            id_cuenta_origen, id_cuenta_destino, monto, fecha, id_prestamo, clase_prestamo, id_usuario_destino, descripcion)
           VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), ?, ?, ?, ?)`
      : `INSERT INTO movimiento
           (id_usuario, id_plan_futuro, id_suscripcion, id_categoria,
            id_cuenta_origen, id_cuenta_destino, monto, fecha, id_prestamo, clase_prestamo, id_usuario_destino)
         VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), ?, ?, ?)`
    const insertValues = [
      ...values, movement.date, movement.loanId, movement.loanKind, movement.destinationOwnerId || null,
      ...(hasDescription ? [movement.description] : []),
    ]
    const [result] = await connection.execute(insertSql, insertValues)
    id = result.insertId
  }

  if (movementId || input.budget != null) {
    await saveSalaryBudget(connection, userId, id, movement, input.budget)
  }
  await syncMonetized(connection, userId, [oldSubscriptionId, movement.subscriptionId])
  await syncPlanSavings(connection, userId, [oldPlanId, movement.planId])
  return { ok: true, id }
}

export async function saveMovement(userId, input, movementId = null) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const result = await saveMovementInTransaction(connection, userId, input, movementId)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function deleteMovement(userId, movementId) {
  const connection = await pool.getConnection()
  let evidenceFiles = []

  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute(
      'SELECT id, id_suscripcion, id_plan_futuro, id_prestamo, clase_prestamo, id_cuenta_origen, id_cuenta_destino, id_usuario_destino, monto, archivo_familiar FROM movimiento WHERE id = ? AND id_usuario = ? FOR UPDATE',
      [movementId, userId],
    )
    if (!rows.length) throw invalid('No se encontró el movimiento de tu usuario.', 404)
    if (rows[0].archivo_familiar) throw invalid('Este historial familiar conservado es de solo lectura.', 403)
    if (rows[0].clase_prestamo === 'desembolso') {
      throw invalid('El desembolso inicial es fijo y no se puede eliminar desde movimientos.', 409)
    }

    await lockLoans(connection, userId, [rows[0].id_prestamo])
    await lockSubscriptions(connection, userId, [rows[0].id_suscripcion])
    await lockPlans(connection, userId, [rows[0].id_plan_futuro])
    await reverseMovement(connection, userId, rows[0])
    const [evidence] = await connection.execute(
      'SELECT archivo FROM movimiento_evidencia WHERE id_movimiento = ?', [movementId],
    )
    evidenceFiles = evidence.map((item) => item.archivo)
    await connection.execute(
      'DELETE FROM movimiento WHERE id = ? AND id_usuario = ?',
      [movementId, userId],
    )
    await syncMonetized(connection, userId, [rows[0].id_suscripcion])
    await syncPlanSavings(connection, userId, [rows[0].id_plan_futuro])
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
  await removeEvidenceFiles(evidenceFiles)
  return { ok: true, id: movementId }
}
