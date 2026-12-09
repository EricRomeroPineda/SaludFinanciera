import { pool } from '../../server/db.js'
import { queueRecordImageRemoval } from '../../server/record-images.js'
import { decimal, invalid, positiveId, requiredDate, requiredText, depositDetails } from './validation.js'
import { saveMovementInTransaction } from './movements.js'
import { normalizeWhatsAppPhone } from '../../shared/loan-whatsapp.js'
import { cents } from './loan-ledger.js'

export async function getLoans(userId) {
  const [rows] = await pool.execute(
    `SELECT p.id, p.persona AS name, p.tipo AS type, p.monto AS principal,
            DATE_FORMAT(p.fecha_inicio, '%Y-%m-%d') AS startDate,
            DATE_FORMAT(p.fecha_compromiso, '%Y-%m-%d') AS commitmentDate,
            p.id_cuenta AS accountId, c.nombre AS accountName, p.anterior AS legacy, p.notas AS notes,
            CASE WHEN p.tipo = 'debo' THEN p.datos_deposito ELSE NULL END AS depositDetails,
            p.comunicacion_whatsapp AS communicationEnabled, p.telefono_whatsapp AS whatsAppPhone,
            p.mensaje_whatsapp AS whatsAppMessage,
            p.notificacion_whatsapp_automatica AS automaticNotification,
            p.hora_notificacion_whatsapp AS notificationTime,
            (SELECT e.estado FROM calendario_whatsapp_envio e
             WHERE e.id_usuario = p.id_usuario AND e.evento = CONCAT('collection-loan-', p.id)
               AND e.fecha_compromiso = p.fecha_compromiso
               AND e.destinatario = p.telefono_whatsapp ORDER BY e.id DESC LIMIT 1) AS notificationStatus,
            (SELECT COALESCE(c.estado, 0) FROM calendario_whatsapp_envio e
             LEFT JOIN whatsapp_confirmacion c ON c.id_mensaje = e.id_mensaje
             WHERE e.id_usuario = p.id_usuario AND e.evento = CONCAT('collection-loan-', p.id)
               AND e.fecha_compromiso = p.fecha_compromiso
               AND e.destinatario = p.telefono_whatsapp ORDER BY e.id DESC LIMIT 1) AS notificationReceipt,
            COALESCE(a.paid, 0) AS paid, p.monto - COALESCE(a.paid, 0) AS remaining
     FROM prestamo p
     LEFT JOIN cuenta c ON c.id = p.id_cuenta AND c.id_usuario = p.id_usuario
     LEFT JOIN (
       SELECT id_prestamo, SUM(monto) AS paid FROM movimiento
       WHERE id_usuario = ? AND clase_prestamo = 'abono' GROUP BY id_prestamo
     ) a ON a.id_prestamo = p.id
     WHERE p.id_usuario = ? ORDER BY p.fecha_compromiso, p.id`, [userId, userId],
  )
  return rows
}

async function transaction(action) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const result = await action(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

function details(input) {
  const name = requiredText(input.name, 'El nombre de la persona', 100)
  const commitmentDate = requiredDate(input.commitmentDate, 'La fecha compromiso')
  const notes = String(input.notes || '').trim()
  if (notes.length > 500) throw invalid('Las notas admiten hasta 500 caracteres.')
  return { name, commitmentDate, notes: notes || null }
}

function communication(input) {
  if (input.communicationMode != null && input.communicationMode !== 'manual') {
    throw invalid('El envío automático de WhatsApp no está disponible; selecciona envío manual.')
  }
  if (input.communicationEnabled != null && typeof input.communicationEnabled !== 'boolean') {
    throw invalid('Indica si deseas comunicación por WhatsApp.')
  }
  if (!input.communicationEnabled) return { enabled: 0, phone: null, message: null }
  const phone = normalizeWhatsAppPhone(input.whatsAppPhone)
  if (!phone) throw invalid('El teléfono debe incluir el código de país y entre 8 y 15 dígitos.')
  if (typeof input.whatsAppMessage !== 'string' || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(input.whatsAppMessage)) {
    throw invalid('El mensaje de WhatsApp debe ser texto válido.')
  }
  const message = requiredText(input.whatsAppMessage, 'El mensaje de WhatsApp', 1000)
  return { enabled: 1, phone, message }
}

async function validateAccount(connection, userId, value) {
  if (value === '' || value == null) return null
  const id = positiveId(value, 'La cuenta')
  const [rows] = await connection.execute('SELECT id FROM cuenta WHERE id = ? AND id_usuario = ? FOR UPDATE', [id, userId])
  if (!rows.length) throw invalid('La cuenta no pertenece a tu usuario.', 404)
  return id
}

export async function createLoan(userId, input) {
  const { name, commitmentDate, notes } = details(input)
  const contact = communication(input)
  if (!['me_deben', 'debo'].includes(input.type)) throw invalid('Selecciona Me deben o Yo debo.')
  if (typeof input.recordDisbursement !== 'boolean') throw invalid('Indica si el préstamo es nuevo o anterior.')
  const principal = decimal(input.principal, 'El monto')
  const deposit = input.type === 'debo' ? depositDetails(input.depositDetails) : null
  const startDate = requiredDate(input.startDate, 'La fecha de inicio')
  if (commitmentDate < startDate) throw invalid('La fecha compromiso no puede ser anterior al inicio.')
  return transaction(async (connection) => {
    const accountId = await validateAccount(connection, userId, input.accountId)
    if (input.recordDisbursement && !accountId) throw invalid('Selecciona la cuenta de salida o destino del dinero.')
    const [result] = await connection.execute(
      `INSERT INTO prestamo (id_usuario, persona, tipo, monto, fecha_inicio, fecha_compromiso, id_cuenta, anterior, notas, datos_deposito,
        comunicacion_whatsapp, telefono_whatsapp, mensaje_whatsapp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, name, input.type, principal, startDate, commitmentDate, accountId, input.recordDisbursement ? 0 : 1, notes, deposit,
        contact.enabled, contact.phone, contact.message],
    )
    let movementId = null
    if (input.recordDisbursement) {
      const { id } = await saveMovementInTransaction(connection, userId, {
        operation: input.type === 'me_deben' ? 'expense' : 'income',
        amount: principal, date: startDate,
        originAccountId: input.type === 'me_deben' ? accountId : null,
        destinationAccountId: input.type === 'debo' ? accountId : null,
        loanId: result.insertId, loanKind: 'desembolso',
      }, null, true)
      movementId = id
    }
    return { id: result.insertId, movementId }
  })
}

export async function updateLoan(userId, id, input) {
  const { name, commitmentDate, notes } = details(input)
  const contact = communication(input)
  const principal = input.principal === undefined ? null : decimal(input.principal, 'El monto')
  return transaction(async (connection) => {
    const [rows] = await connection.execute(
      `SELECT tipo AS type, DATE_FORMAT(fecha_inicio, '%Y-%m-%d') AS startDate
       FROM prestamo WHERE id = ? AND id_usuario = ? FOR UPDATE`, [id, userId],
    )
    if (!rows.length) throw invalid('No se encontró el préstamo de tu usuario.', 404)
    if (commitmentDate < rows[0].startDate) throw invalid('La fecha compromiso no puede ser anterior al inicio.')
    if (principal !== null) {
      const [payments] = await connection.execute(
        `SELECT COALESCE(SUM(monto), 0) AS paid
         FROM movimiento WHERE id_usuario = ? AND id_prestamo = ? AND clase_prestamo = 'abono'`,
        [userId, id],
      )
      if (cents(principal) < cents(payments[0].paid)) throw invalid('El monto del préstamo no puede ser menor a lo ya abonado.', 409)
    }
    const accountId = await validateAccount(connection, userId, input.accountId)
    await connection.execute(
      `UPDATE prestamo SET persona = ?, fecha_compromiso = ?, id_cuenta = ?, notas = ?, datos_deposito = ?,
        comunicacion_whatsapp = ?, telefono_whatsapp = ?, mensaje_whatsapp = ? WHERE id = ? AND id_usuario = ?`,
      [name, commitmentDate, accountId, notes, rows[0].type === 'debo' ? depositDetails(input.depositDetails) : null,
        contact.enabled, contact.phone, contact.message, id, userId],
    )
    if (principal !== null) {
      await connection.execute('UPDATE prestamo SET monto = ? WHERE id = ? AND id_usuario = ?', [principal, id, userId])
    }
    if (!contact.enabled) {
      await connection.execute(
        'UPDATE prestamo SET notificacion_whatsapp_automatica = 0 WHERE id = ? AND id_usuario = ?',
        [id, userId],
      )
    }
    return { ok: true, id }
  })
}

export async function deleteLoan(userId, id) {
  return transaction(async (connection) => {
    const [rows] = await connection.execute('SELECT id FROM prestamo WHERE id = ? AND id_usuario = ? FOR UPDATE', [id, userId])
    if (!rows.length) throw invalid('No se encontró el préstamo de tu usuario.', 404)
    const [references] = await connection.execute('SELECT id FROM movimiento WHERE id_prestamo = ? AND id_usuario = ? LIMIT 1', [id, userId])
    if (references.length) throw invalid('No se puede eliminar un préstamo con movimientos. Se conserva su historial.', 409)
    await queueRecordImageRemoval(connection, userId, 'loan', id)
    await connection.execute('DELETE FROM prestamo WHERE id = ? AND id_usuario = ?', [id, userId])
    return { ok: true, id }
  })
}
