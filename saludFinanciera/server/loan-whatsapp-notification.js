import { createHash } from 'node:crypto'
import { pool } from '../../server/db.js'
import { normalizeWhatsAppPhone } from '../../shared/loan-whatsapp.js'
import { sendWhatsAppText, whatsAppConfigured } from '../../server/whatsapp.js'
import { calendarNotificationClock } from './calendar-whatsapp.js'
import { getLoans } from './loans.js'
import { invalid, positiveId } from './validation.js'

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })

export async function previewLoanWhatsAppNotification(userId, idValue, {
  database = pool, loadLoans = getLoans, configured = whatsAppConfigured, now = new Date(),
} = {}) {
  const id = positiveId(idValue, 'El préstamo')
  if (!configured()) throw invalid('WhatsApp no está configurado en el servidor.', 409)
  const loan = (await loadLoans(userId)).find((item) => Number(item.id) === id)
  if (!loan) throw invalid('No se encontró el préstamo de tu usuario.', 404)
  if (loan.type !== 'me_deben') throw invalid('El aviso de cobro está disponible únicamente para personas que te deben.')
  if (Number(loan.remaining) <= 0) throw invalid('El préstamo ya está liquidado.', 409)
  if (!Number(loan.communicationEnabled) || !normalizeWhatsAppPhone(loan.whatsAppPhone)) {
    throw invalid('Activa la comunicación del préstamo y guarda el WhatsApp del deudor.')
  }
  const [users] = await database.execute(
    `SELECT nombre AS name, whatsapp_calendario_telefono AS phone,
            whatsapp_calendario_zona AS timeZone FROM usuario WHERE id = ?`, [userId],
  )
  if (!users.length) throw invalid('No se encontró tu usuario.', 404)
  const owner = users[0]
  const phone = normalizeWhatsAppPhone(owner.phone)
  if (!phone) throw invalid('Guarda tu WhatsApp de contacto en Perfil o en el calendario antes de enviar un aviso.')
  const date = calendarNotificationClock(now, owner.timeZone).date
  const timing = loan.commitmentDate === date
    ? 'De acuerdo con la fecha de compromiso registrada, tu pago es el día de hoy.'
    : loan.commitmentDate < date ? `La fecha de compromiso de tu pago fue el ${loan.commitmentDate}.`
      : `De acuerdo con la fecha de compromiso registrada, tu pago es el ${loan.commitmentDate}.`
  let deposit = null
  if (loan.accountId) {
    const [accounts] = await database.execute(
      'SELECT datos_deposito AS depositDetails FROM cuenta WHERE id = ? AND id_usuario = ?',
      [loan.accountId, userId],
    )
    deposit = accounts[0]?.depositDetails || null
  }
  const url = new URL(process.env.APP_BASE_URL || 'https://lifekit.work')
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw invalid('La URL pública de la app no es válida.', 409)
  }
  url.search = ''
  url.hash = ''
  const text = ['🌟 *LIFEKIT* 🌟', '*🤝 Aviso de cobro · Notificación de compromiso*', '',
    `Hola ${loan.name}.`, timing,
    `📅 Fecha de compromiso: ${loan.commitmentDate}.`,
    `💰 Saldo pendiente registrado: ${money.format(Number(loan.remaining))}.`,
    `👤 Persona que solicita el pago: ${owner.name}.`,
    `📱 WhatsApp de contacto: +${phone}`, `https://wa.me/${phone}`,
    ...(deposit ? ['🏦 Datos de depósito (para copiar y pegar):', deposit] : []),
    '', '🔔 Este mensaje es únicamente una notificación enviada a solicitud de la persona indicada. No registra ni realiza pagos.',
    'Para aclaraciones o coordinar el pago, contacta directamente a esa persona por su WhatsApp; no respondas a la cuenta de notificaciones.',
    '', '🌐 Si gustas conocer más de LifeKit, app creada por Eric Romero Pineda:',
    url.href].join('\n')
  const recipient = normalizeWhatsAppPhone(loan.whatsAppPhone)
  const token = createHash('sha256').update(JSON.stringify([userId, id, date, recipient, text])).digest('hex')
  return { id, date, recipient, text, token, commitmentDate: loan.commitmentDate,
    automaticNotification: Boolean(Number(loan.automaticNotification)),
    notificationTime: loan.notificationTime || '09:00', timeZone: owner.timeZone }
}

export async function sendLoanWhatsAppNotification(userId, id, input, {
  database = pool, send = sendWhatsAppText, automaticTime = null, ...previewOptions
} = {}) {
  if (input.confirm !== true) throw invalid('Confirma el envío del aviso de cobro.')
  const preview = await previewLoanWhatsAppNotification(userId, id, { database, ...previewOptions })
  if (input.token !== preview.token) throw invalid('Los datos del aviso cambiaron. Abre nuevamente la vista previa antes de confirmar.', 409)
  if (automaticTime !== null) {
    const clock = calendarNotificationClock(previewOptions.now || new Date(), preview.timeZone)
    if (!preview.automaticNotification || preview.notificationTime !== automaticTime
      || preview.commitmentDate !== clock.date || clock.time < preview.notificationTime) {
      throw invalid('El aviso automático cambió o ya no corresponde enviarlo.', 409)
    }
  }
  const event = `collection-loan-${preview.id}`
  try {
    await database.execute(
      `INSERT INTO calendario_whatsapp_envio (id_usuario, fecha, evento, mensaje, fecha_compromiso, destinatario, clave_destinatario)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, preview.date, event, preview.text, preview.commitmentDate, preview.recipient, preview.recipient],
    )
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw invalid('Este aviso de cobro ya se intentó hoy para este número. Consulta el historial; no se reenviará para evitar duplicados.', 409)
    throw error
  }
  let accepted
  try {
    accepted = await send(preview.recipient, preview.text)
  } catch (error) {
    await database.execute(
      "UPDATE calendario_whatsapp_envio SET estado = 'fallido', error = ? WHERE id_usuario = ? AND fecha = ? AND evento = ? AND clave_destinatario = ?",
      [error.message.slice(0, 255), userId, preview.date, event, preview.recipient],
    )
    console.error(`[WHATSAPP] Falló el aviso de cobro ${preview.id} del usuario ${userId}: ${error.message}`)
    throw Object.assign(invalid(error.message, 502), { expose: true })
  }
  await database.execute(
    `UPDATE calendario_whatsapp_envio SET estado = 'enviado', error = NULL, id_mensaje = ?
     WHERE id_usuario = ? AND fecha = ? AND evento = ? AND clave_destinatario = ?`,
    [accepted?.messageId || null, userId, preview.date, event, preview.recipient],
  )
  return { ok: true, notice: 'Evolution API aceptó el aviso de cobro. Esto no confirma su entrega ni lectura.' }
}

export async function getLoanWhatsAppHistory(userId, idValue, page = 0) {
  const id = positiveId(idValue, 'El préstamo')
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000) throw invalid('La página no es válida.')
  const [loans] = await pool.execute('SELECT id, telefono_whatsapp AS phone FROM prestamo WHERE id = ? AND id_usuario = ?', [id, userId])
  if (!loans.length) throw invalid('No se encontró el préstamo de tu usuario.', 404)
  const [rows] = await pool.execute(
    `SELECT e.id, e.mensaje AS message, e.estado AS status, e.error, e.destinatario AS recipient,
            DATE_FORMAT(e.fecha, '%Y-%m-%d') AS date,
            DATE_FORMAT(e.fecha_compromiso, '%Y-%m-%d') AS commitmentDate,
            COALESCE(c.estado, 0) AS receipt
     FROM calendario_whatsapp_envio e LEFT JOIN whatsapp_confirmacion c ON c.id_mensaje = e.id_mensaje
     WHERE e.id_usuario = ? AND e.evento = ? ORDER BY e.id DESC LIMIT 51 OFFSET ${page * 50}`,
    [userId, `collection-loan-${id}`],
  )
  const currentPhone = normalizeWhatsAppPhone(loans[0].phone)
  return { messages: rows.slice(0, 50).map((row) => ({ ...row,
    isCurrentRecipient: Boolean(currentPhone && row.recipient === currentPhone),
  })), page, hasMore: rows.length > 50 }
}

export async function deleteLoanWhatsAppMessage(userId, idValue, messageValue, input, { database = pool } = {}) {
  const id = positiveId(idValue, 'El préstamo')
  const messageId = positiveId(messageValue, 'El mensaje')
  if (input.confirm !== true) throw invalid('Confirma la eliminación del mensaje del historial.')
  const [messages] = await database.execute(
    `SELECT e.estado AS status FROM calendario_whatsapp_envio e
     INNER JOIN prestamo p ON p.id = ? AND p.id_usuario = e.id_usuario
     WHERE e.id = ? AND e.id_usuario = ? AND e.evento = ?`,
    [id, messageId, userId, `collection-loan-${id}`],
  )
  if (!messages.length) throw invalid('No se encontró el mensaje de este préstamo de tu usuario.', 404)
  if (messages[0].status === 'pendiente') throw invalid('El aviso aún está en proceso. Espera antes de eliminarlo.', 409)
  const [result] = await database.execute(
    `DELETE e FROM calendario_whatsapp_envio e
     INNER JOIN prestamo p ON p.id = ? AND p.id_usuario = e.id_usuario
     WHERE e.id = ? AND e.id_usuario = ? AND e.evento = ? AND e.estado <> 'pendiente'`,
    [id, messageId, userId, `collection-loan-${id}`],
  )
  if (!result.affectedRows) throw invalid('El mensaje cambió o ya fue eliminado. Actualiza el historial.', 409)
  return { ok: true }
}

export async function saveLoanWhatsAppAutomatic(userId, idValue, input, options = {}) {
  const id = positiveId(idValue, 'El préstamo')
  if (typeof input.enabled !== 'boolean') throw invalid('Indica si deseas activar el aviso automático.')
  if (typeof input.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) {
    throw invalid('Selecciona una hora válida para notificar al deudor.')
  }
  const database = options.database || pool
  if (input.enabled) {
    if (input.confirm !== true) throw invalid('Confirma que autorizas el aviso automático al deudor.')
    const preview = await previewLoanWhatsAppNotification(userId, id, options)
    if (preview.token !== input.token) throw invalid('Los datos cambiaron. Actualiza la vista previa antes de activar el aviso.', 409)
    if (preview.commitmentDate < preview.date) {
      throw invalid('La fecha de compromiso ya pasó. Actualízala antes de activar el aviso automático.', 409)
    }
  }
  const [result] = await database.execute(
    `UPDATE prestamo SET notificacion_whatsapp_automatica = ?, hora_notificacion_whatsapp = ?
     WHERE id = ? AND id_usuario = ? AND tipo = 'me_deben'`,
    [input.enabled ? 1 : 0, input.time, id, userId],
  )
  if (!result.affectedRows) throw invalid('No se encontró un préstamo por cobrar de tu usuario.', 404)
  return { ok: true, automaticNotification: input.enabled, notificationTime: input.time,
    notice: input.enabled
      ? `Aviso automático guardado a las ${input.time}, solo en la fecha de compromiso. No se ha enviado ningún mensaje al guardar.`
      : 'Aviso automático desactivado. No se enviarán nuevos avisos programados.' }
}

export async function processLoanWhatsAppAutomatic(now = new Date(), {
  database = pool, configured = whatsAppConfigured, loadLoans = getLoans, send = sendWhatsAppText, logger = console,
} = {}) {
  if (!configured()) return
  const [loans] = await database.execute(
    `SELECT p.id, p.id_usuario AS userId, p.hora_notificacion_whatsapp AS time,
            DATE_FORMAT(p.fecha_compromiso, '%Y-%m-%d') AS commitmentDate,
            u.whatsapp_calendario_zona AS timeZone, p.telefono_whatsapp AS recipient
     FROM prestamo p INNER JOIN usuario u ON u.id = p.id_usuario
     WHERE p.notificacion_whatsapp_automatica = 1 AND p.comunicacion_whatsapp = 1
       AND p.tipo = 'me_deben'`,
  )
  for (const loan of loans) {
    try {
      const clock = calendarNotificationClock(now, loan.timeZone)
      if (clock.date !== loan.commitmentDate || clock.time < loan.time) continue
      const [attempts] = await database.execute(
        'SELECT id FROM calendario_whatsapp_envio WHERE id_usuario = ? AND fecha = ? AND evento = ? AND clave_destinatario = ?',
        [loan.userId, clock.date, `collection-loan-${loan.id}`, normalizeWhatsAppPhone(loan.recipient)],
      )
      if (attempts.length) continue
      const options = { database, configured, loadLoans, send, now }
      const preview = await previewLoanWhatsAppNotification(loan.userId, loan.id, options)
      if (!preview.automaticNotification || preview.notificationTime !== loan.time
        || preview.commitmentDate !== clock.date) continue
      await sendLoanWhatsAppNotification(loan.userId, loan.id,
        { confirm: true, token: preview.token }, { ...options, automaticTime: loan.time })
    } catch (error) {
      logger.error(`[WHATSAPP] No se pudo enviar el aviso automático del préstamo ${loan.id}, usuario ${loan.userId}: ${error.message}`)
    }
  }
}

export async function handleLoanWhatsAppNotificationRoute(request, response, url, { getUserId, readJson, sendJson }) {
  const message = /^\/api\/loans\/(\d+)\/whatsapp-history\/(\d+)$/.exec(url.pathname)
  if (message && request.method === 'DELETE') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 200, await deleteLoanWhatsAppMessage(userId, message[1], message[2], await readJson(request)))
    return true
  }
  const history = /^\/api\/loans\/(\d+)\/whatsapp-history$/.exec(url.pathname)
  if (history && request.method === 'GET') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const page = url.searchParams.get('page') || '0'
    if (!/^\d+$/.test(page)) throw invalid('La página no es válida.')
    sendJson(response, 200, await getLoanWhatsAppHistory(userId, history[1], Number(page)))
    return true
  }
  const match = /^\/api\/loans\/(\d+)\/whatsapp-notification$/.exec(url.pathname)
  if (!match || !['GET', 'POST', 'PUT'].includes(request.method)) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  if (request.method === 'PUT') {
    sendJson(response, 200, await saveLoanWhatsAppAutomatic(userId, match[1], await readJson(request)))
    return true
  }
  sendJson(response, 200, request.method === 'GET'
    ? await previewLoanWhatsAppNotification(userId, match[1])
    : await sendLoanWhatsAppNotification(userId, match[1], await readJson(request)))
  return true
}
