import { pool } from '../../server/db.js'
import { randomUUID } from 'node:crypto'
import { normalizeWhatsAppPhone } from '../../shared/loan-whatsapp.js'
import { sendWhatsAppText, whatsAppConfigured } from '../../server/whatsapp.js'
import { cardPaymentStatus } from '../account-summary.js'
import { isCreditAccount } from '../account-types.js'
import { calendarEvents } from './calendar-events.js'
import { getPlans } from './modules.js'
import { getLoans } from './loans.js'
import { getSubscriptions } from '../suscripciones/service.js'
import { invalid } from './validation.js'
import {
  whatsAppCountries, calendarWhatsAppTypes, calendarWhatsAppTemplateError,
  renderCalendarWhatsAppMessage, calendarWhatsAppTestMessage,
} from '../../shared/calendar-whatsapp.js'

const settingsFields = `whatsapp_calendario_activo AS enabled,
  whatsapp_calendario_telefono AS phone, whatsapp_calendario_hora AS time,
  whatsapp_calendario_zona AS timeZone, whatsapp_calendario_pais AS country,
  whatsapp_calendario_mensajes AS templates`
const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })

export function calendarNotificationClock(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const value = (type) => parts.find((part) => part.type === type).value
  return { date: `${value('year')}-${value('month')}-${value('day')}`, time: `${value('hour')}:${value('minute')}` }
}

export function validateCalendarWhatsAppSettings(input) {
  if (typeof input.enabled !== 'boolean') throw invalid('Indica si deseas activar las notificaciones.')
  const phone = normalizeWhatsAppPhone(input.phone)
  if ((input.enabled || input.phone) && !phone) throw invalid('Escribe tu número de WhatsApp con código de país (8 a 15 dígitos).')
  if (typeof input.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) {
    throw invalid('Selecciona una hora válida para tus notificaciones.')
  }
  if (typeof input.timeZone !== 'string' || input.timeZone.length > 64
    || (input.timeZone !== 'UTC' && !/^[A-Za-z_]+(?:\/[A-Za-z_+-]+)+$/.test(input.timeZone))) {
    throw invalid('Selecciona una zona horaria válida.')
  }
  try {
    calendarNotificationClock(new Date(), input.timeZone)
  } catch {
    throw invalid('Selecciona una zona horaria válida.')
  }
  const country = input.country == null ? null : whatsAppCountries.find((item) => item.code === input.country)
  if (input.country != null && !country) throw invalid('Selecciona un país disponible.')
  if (phone && country && !phone.startsWith(country.dial)) throw invalid('El número no coincide con el código del país seleccionado.')
  const templates = input.templates ?? {}
  if (!templates || typeof templates !== 'object' || Array.isArray(templates)
    || Object.keys(templates).some((key) => !Object.hasOwn(calendarWhatsAppTypes, key))) {
    throw invalid('Selecciona tipos de notificación válidos.')
  }
  for (const template of Object.values(templates)) {
    const error = calendarWhatsAppTemplateError(template)
    if (error) throw invalid(error)
  }
  return { enabled: input.enabled, phone, time: input.time, timeZone: input.timeZone,
    country: country?.code || null, templates }
}

function readSettings(row) {
  const templates = typeof row.templates === 'string' ? JSON.parse(row.templates) : row.templates || {}
  return { ...row, country: row.country || null, templates, enabled: Boolean(row.enabled) }
}

export async function getCalendarWhatsAppHistory(userId, page = 0) {
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000) throw invalid('La página del historial no es válida.')
  const [rows] = await pool.execute(
    `SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS date, evento AS event,
            estado AS status, error, mensaje AS message
     FROM calendario_whatsapp_envio WHERE id_usuario = ?
     ORDER BY id DESC LIMIT 51 OFFSET ${page * 50}`, [userId],
  )
  return { deliveries: rows.slice(0, 50), hasMore: rows.length > 50, page }
}

export async function getCalendarWhatsAppSettings(userId) {
  const [rows] = await pool.execute(`SELECT ${settingsFields} FROM usuario WHERE id = ?`, [userId])
  if (!rows.length) throw invalid('No se encontró tu usuario.', 404)
  return { settings: readSettings(rows[0]), configured: whatsAppConfigured(),
    ...await getCalendarWhatsAppHistory(userId) }
}

export async function saveCalendarWhatsAppSettings(userId, input) {
  const settings = validateCalendarWhatsAppSettings(input)
  if (settings.enabled && !whatsAppConfigured()) {
    throw invalid('WhatsApp aún no está configurado en el servidor. Puedes guardar la opción desactivada.', 409)
  }
  await pool.execute(
    `UPDATE usuario SET whatsapp_calendario_activo = ?, whatsapp_calendario_telefono = ?,
     whatsapp_calendario_hora = ?, whatsapp_calendario_zona = ?,
     whatsapp_calendario_pais = ?, whatsapp_calendario_mensajes = ? WHERE id = ?`,
    [settings.enabled ? 1 : 0, settings.phone, settings.time, settings.timeZone,
      settings.country, JSON.stringify(settings.templates), userId],
  )
  return getCalendarWhatsAppSettings(userId)
}

export async function handleCalendarWhatsAppRoute(request, response, url, { getUserId, readJson, sendJson }) {
  if (url.pathname === '/api/calendar/whatsapp/test' && request.method === 'POST') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 200, await sendCalendarWhatsAppTest(userId, await readJson(request)))
    return true
  }
  if (url.pathname !== '/api/calendar/whatsapp' || !['GET', 'PUT'].includes(request.method)) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  if (request.method === 'GET' && url.searchParams.has('page')) {
    const pageText = url.searchParams.get('page')
    if (!/^\d+$/.test(pageText)) throw invalid('La página del historial no es válida.')
    sendJson(response, 200, await getCalendarWhatsAppHistory(userId, Number(pageText)))
    return true
  }
  sendJson(response, 200, request.method === 'GET'
    ? await getCalendarWhatsAppSettings(userId) : await saveCalendarWhatsAppSettings(userId, await readJson(request)))
  return true
}

export async function sendCalendarWhatsAppTest(userId, input, {
  database = pool, send = sendWhatsAppText, configured = whatsAppConfigured, now = new Date(),
} = {}) {
  if (input.confirm !== true) throw invalid('Confirma el envío de prueba a tu número guardado.')
  if (typeof input.type !== 'string' || !Object.hasOwn(calendarWhatsAppTypes, input.type)) {
    throw invalid('Selecciona un tipo de notificación válido.')
  }
  if (!configured()) throw invalid('WhatsApp no está configurado en el servidor.', 409)
  const [rows] = await database.execute(`SELECT ${settingsFields} FROM usuario WHERE id = ?`, [userId])
  if (!rows.length) throw invalid('No se encontró tu usuario.', 404)
  const settings = readSettings(rows[0])
  if (!normalizeWhatsAppPhone(settings.phone)) throw invalid('Guarda primero tu número de WhatsApp.')
  const [claim] = await database.execute(
    `UPDATE usuario SET whatsapp_calendario_ultima_prueba = UTC_TIMESTAMP()
     WHERE id = ? AND (whatsapp_calendario_ultima_prueba IS NULL
       OR whatsapp_calendario_ultima_prueba <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE))`, [userId],
  )
  if (!claim.affectedRows) throw invalid('Espera un minuto antes de enviar otra prueba.', 429)
  const date = calendarNotificationClock(now, settings.timeZone).date
  const text = calendarWhatsAppTestMessage(input.type, settings.templates[input.type], date)
  const event = `test-${input.type}-${randomUUID()}`
  await database.execute(
    'INSERT INTO calendario_whatsapp_envio (id_usuario, fecha, evento, mensaje) VALUES (?, ?, ?, ?)',
    [userId, date, event, text],
  )
  try {
    await send(settings.phone, text)
  } catch (error) {
    await database.execute(
      "UPDATE calendario_whatsapp_envio SET estado = 'fallido', error = ? WHERE id_usuario = ? AND fecha = ? AND evento = ?",
      [error.message.slice(0, 255), userId, date, event],
    )
    console.error(`[WHATSAPP] Falló la prueba del usuario ${userId}: ${error.message}`)
    throw Object.assign(invalid(error.message, 502), { expose: true })
  }
  await database.execute(
    "UPDATE calendario_whatsapp_envio SET estado = 'enviado', error = NULL WHERE id_usuario = ? AND fecha = ? AND evento = ?",
    [userId, date, event],
  )
  return { ok: true, notice: 'Evolution API aceptó la prueba. Revisa tu WhatsApp; esto no confirma su entrega ni lectura.' }
}

export function calendarWhatsAppMessages(date, data, templates = {}) {
  const statements = data.accounts.filter((account) => isCreditAccount(account.type) && account.statementDate === date)
    .map((account) => ({ kind: 'card_statement', date, label: account.name, destinationAccountId: account.id }))
  const events = [...calendarEvents(date.slice(0, 7), data).filter((event) => event.date === date && !event.reference), ...statements]
  return events.flatMap((event) => {
    let key
    let lines
    if (event.kind === 'card') {
      const account = data.accounts.find((item) => Number(item.id) === Number(event.destinationAccountId))
      const status = cardPaymentStatus(account)
      if (status?.remaining === 0) return []
      key = `card-${account.id}`
      lines = [`Hoy es la fecha límite de pago de tu tarjeta «${account.name}».`,
        `Pago para no generar intereses: ${account.paymentToAvoidInterest == null ? 'Sin importe configurado' : money.format(Number(account.paymentToAvoidInterest))}.`]
      if (status) lines.push(`Abonos registrados: ${money.format(status.paid)}.`, `Pendiente por pagar: ${money.format(status.remaining)}.`)
    } else if (event.kind === 'card_statement') {
      const account = data.accounts.find((item) => Number(item.id) === Number(event.destinationAccountId))
      key = `card-statement-${account.id}`
      lines = [`Hoy es la fecha de corte de tu tarjeta «${account.name}».`,
        'Revisa tu estado de cuenta y actualiza el pago para no generar intereses y la fecha límite de pago.',
        'La fecha de corte no es la fecha límite de pago. Este aviso no solicita un pago hoy.']
    } else if (event.kind === 'loan') {
      const loan = data.loans.find((item) => Number(item.id) === Number(event.loanId))
      key = `loan-${loan.id}`
      lines = [loan.type === 'me_deben'
        ? `Hoy es la fecha de compromiso de «${loan.name}», quien te debe.`
        : `Hoy es tu fecha de compromiso de pago con «${loan.name}».`,
      `Importe original: ${money.format(Number(loan.principal))}.`,
      `Abonos registrados: ${money.format(Number(loan.paid))}.`,
      `Saldo pendiente: ${money.format(Number(loan.remaining))}.`]
      if (loan.accountName) lines.push(`Cuenta vinculada: ${loan.accountName}.`)
      if (loan.startDate) lines.push(`Fecha de inicio: ${loan.startDate}.`)
      if (loan.notes) lines.push(`Notas: ${loan.notes}`)
    } else if (event.kind === 'subscription') {
      const subscription = data.subscriptions.find((item) => Number(item.id) === Number(event.subscriptionId))
      key = `subscription-${subscription.id}`
      lines = [`Hoy es el día de pago de ${subscription.type === 'servicio' ? 'tu servicio' : 'tu suscripción'} «${subscription.name}».`,
        `Importe: ${money.format(Number(subscription.cost))}.`,
        `Frecuencia: ${subscription.frequency}.`]
      lines.push(`Forma de pago: ${subscription.paymentType === 'automatico' ? 'Automático (domiciliado)'
        : subscription.paymentType === 'manual' ? 'Manual (no domiciliado)' : subscription.paymentType || 'Sin definir'}.`)
    } else {
      const plan = data.plans.find((item) => Number(item.id) === Number(event.planId))
      key = `plan-${plan.id}`
      lines = [`Hoy corresponde aportar a tu plan «${plan.name}».`,
        `Aportación prevista: ${money.format(Math.min(Number(plan.contribution), Math.max(0, Number(plan.goal) - Number(plan.saved))))}.`,
        `Meta: ${money.format(Number(plan.goal))}.`,
        `Ahorro registrado: ${money.format(Number(plan.saved))}.`,
        `Pendiente de la meta: ${money.format(Math.max(0, Number(plan.goal) - Number(plan.saved)))}.`]
    }
    const type = event.kind === 'loan' ? (event.loanType === 'me_deben' ? 'loan_receivable' : 'loan_payable') : event.kind
    const name = event.kind === 'loan' ? data.loans.find((item) => Number(item.id) === Number(event.loanId)).name : event.label
    const [introduction, ...details] = lines
    const decorated = details.map((line) => `${line.startsWith('Abonos') || line.startsWith('Ahorro') ? '✅'
      : line.startsWith('Cuenta') || line.startsWith('Forma') ? '🏦'
        : line.startsWith('Fecha') ? '📅' : line.startsWith('Notas') ? '📝'
          : line.startsWith('Frecuencia') ? '🔄' : line.startsWith('Meta') ? '🎯'
            : event.kind === 'card_statement' ? 'ℹ️' : '💰'} ${line}`)
    if (event.depositDetails) decorated.push('🏦 Datos de depósito (para copiar y pegar):', event.depositDetails)
    return [{ key, text: renderCalendarWhatsAppMessage(type,
      templates[type] || introduction, name, date, decorated) }]
  })
}

async function getNotificationData(userId, date) {
  const [accounts] = await pool.execute(
    `SELECT c.id, c.nombre AS name, c.tipo AS type,
            DATE_FORMAT(c.fecha_corte, '%Y-%m-%d') AS statementDate,
            DATE_FORMAT(c.fecha_limite_pago, '%Y-%m-%d') AS paymentDueDate,
            c.pago_para_no_generar_intereses AS paymentToAvoidInterest, c.datos_deposito AS depositDetails,
            DATE_FORMAT(c.fecha_pago_confirmado, '%Y-%m-%d') AS confirmedPaymentDueDate,
            c.monto_pago_confirmado AS confirmedPaymentAmount,
            (SELECT COALESCE(SUM(m.monto), 0) FROM movimiento m
             WHERE (m.id_usuario = c.id_usuario OR m.id_usuario_destino = c.id_usuario)
               AND m.id_cuenta_destino = c.id
               AND (m.id_cuenta_origen IS NOT NULL OR m.archivo_familiar = 'recibida')
               AND m.id_categoria IS NULL AND m.id_prestamo IS NULL
               AND m.fecha > DATE_SUB(c.fecha_limite_pago, INTERVAL 1 MONTH)
               AND m.fecha < DATE_ADD(?, INTERVAL 1 DAY)) AS paymentTransfers
     FROM cuenta c WHERE c.id_usuario = ?`, [date, userId],
  )
  return { accounts, subscriptions: await getSubscriptions(userId), plans: await getPlans(userId), loans: await getLoans(userId) }
}

export async function processCalendarWhatsAppNotifications(now = new Date(), {
  database = pool, configured = whatsAppConfigured, loadData = getNotificationData,
  send = sendWhatsAppText, logger = console,
} = {}) {
  if (!configured()) return
  const [users] = await database.execute(
    `SELECT id, ${settingsFields} FROM usuario WHERE whatsapp_calendario_activo = 1`,
  )
  for (const user of users) {
    try {
      const clock = calendarNotificationClock(now, user.timeZone)
      if (clock.time < user.time) continue
      const messages = calendarWhatsAppMessages(clock.date, await loadData(user.id, clock.date), readSettings(user).templates)
      for (const message of messages) {
        const [current] = await database.execute(`SELECT ${settingsFields} FROM usuario WHERE id = ?`, [user.id])
        if (!current[0]?.enabled || current[0].phone !== user.phone || current[0].time !== user.time || current[0].timeZone !== user.timeZone) break
        try {
          // Reserve before sending: an uncertain network response must never produce a duplicate.
          await database.execute(
            'INSERT INTO calendario_whatsapp_envio (id_usuario, fecha, evento, mensaje) VALUES (?, ?, ?, ?)',
            [user.id, clock.date, message.key, message.text],
          )
        } catch (error) {
          if (error.code === 'ER_DUP_ENTRY') continue
          throw error
        }
        try {
          if (!normalizeWhatsAppPhone(user.phone)) throw new Error('El número de WhatsApp guardado no es válido.')
          await send(user.phone, message.text)
        } catch (error) {
          await database.execute(
            "UPDATE calendario_whatsapp_envio SET estado = 'fallido', error = ? WHERE id_usuario = ? AND fecha = ? AND evento = ?",
            [error.message.slice(0, 255), user.id, clock.date, message.key],
          )
          logger.error(`[WHATSAPP] Falló el evento ${message.key} del usuario ${user.id}: ${error.message}`)
          continue
        }
        await database.execute(
          "UPDATE calendario_whatsapp_envio SET estado = 'enviado', error = NULL WHERE id_usuario = ? AND fecha = ? AND evento = ?",
          [user.id, clock.date, message.key],
        )
      }
    } catch (error) {
      logger.error(`[WHATSAPP] No se pudieron procesar los eventos del usuario ${user.id}: ${error.code || error.message}`)
    }
  }
}

export function startCalendarWhatsAppNotifier(processNotifications = processCalendarWhatsAppNotifications) {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await processNotifications()
    } catch (error) {
      console.error(`[WHATSAPP] No se pudo ejecutar el notificador: ${error.code || error.message}`)
    } finally {
      running = false
    }
  }
  const timer = setInterval(tick, 60000)
  timer.unref()
  tick()
  return () => clearInterval(timer)
}
