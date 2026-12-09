import { pool } from '../../server/db.js'
import { normalizeWhatsAppPhone } from '../../shared/loan-whatsapp.js'
import { sendWhatsAppText, whatsAppConfigured } from '../../server/whatsapp.js'
import { cardPaymentStatus } from '../account-summary.js'
import { calendarEvents } from './calendar-events.js'
import { getPlans } from './modules.js'
import { getLoans } from './loans.js'
import { getSubscriptions } from '../suscripciones/service.js'
import { invalid } from './validation.js'

const settingsFields = `whatsapp_calendario_activo AS enabled,
  whatsapp_calendario_telefono AS phone, whatsapp_calendario_hora AS time,
  whatsapp_calendario_zona AS timeZone`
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
  return { enabled: input.enabled, phone, time: input.time, timeZone: input.timeZone }
}

export async function getCalendarWhatsAppSettings(userId) {
  const [rows] = await pool.execute(`SELECT ${settingsFields} FROM usuario WHERE id = ?`, [userId])
  if (!rows.length) throw invalid('No se encontró tu usuario.', 404)
  const [deliveries] = await pool.execute(
    `SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS date, evento AS event,
            estado AS status, error
     FROM calendario_whatsapp_envio WHERE id_usuario = ?
     ORDER BY id DESC LIMIT 10`, [userId],
  )
  return { settings: { ...rows[0], enabled: Boolean(rows[0].enabled) }, configured: whatsAppConfigured(), deliveries }
}

export async function saveCalendarWhatsAppSettings(userId, input) {
  const settings = validateCalendarWhatsAppSettings(input)
  if (settings.enabled && !whatsAppConfigured()) {
    throw invalid('WhatsApp aún no está configurado en el servidor. Puedes guardar la opción desactivada.', 409)
  }
  await pool.execute(
    `UPDATE usuario SET whatsapp_calendario_activo = ?, whatsapp_calendario_telefono = ?,
     whatsapp_calendario_hora = ?, whatsapp_calendario_zona = ? WHERE id = ?`,
    [settings.enabled ? 1 : 0, settings.phone, settings.time, settings.timeZone, userId],
  )
  return getCalendarWhatsAppSettings(userId)
}

export async function handleCalendarWhatsAppRoute(request, response, url, { getUserId, readJson, sendJson }) {
  if (url.pathname !== '/api/calendar/whatsapp' || !['GET', 'PUT'].includes(request.method)) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  sendJson(response, 200, request.method === 'GET'
    ? await getCalendarWhatsAppSettings(userId) : await saveCalendarWhatsAppSettings(userId, await readJson(request)))
  return true
}

export function calendarWhatsAppMessages(date, data) {
  const events = calendarEvents(date.slice(0, 7), data).filter((event) => event.date === date && !event.reference)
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
      if (subscription.paymentType) lines.push(`Forma de pago: ${subscription.paymentType}.`)
    } else {
      const plan = data.plans.find((item) => Number(item.id) === Number(event.planId))
      key = `plan-${plan.id}`
      lines = [`Hoy corresponde aportar a tu plan «${plan.name}».`,
        `Aportación prevista: ${money.format(Math.min(Number(plan.contribution), Math.max(0, Number(plan.goal) - Number(plan.saved))))}.`,
        `Meta: ${money.format(Number(plan.goal))}.`,
        `Ahorro registrado: ${money.format(Number(plan.saved))}.`,
        `Pendiente de la meta: ${money.format(Math.max(0, Number(plan.goal) - Number(plan.saved)))}.`]
    }
    lines.push(`Fecha del evento: ${date}.`)
    if (event.depositDetails) lines.push(`Datos de depósito: ${event.depositDetails}`)
    lines.push('Recordatorio de LifeKit · Salud financiera. No registra ni realiza pagos.')
    return [{ key, text: lines.join('\n') }]
  })
}

async function getNotificationData(userId, date) {
  const [accounts] = await pool.execute(
    `SELECT c.id, c.nombre AS name, c.tipo AS type,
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
      const messages = calendarWhatsAppMessages(clock.date, await loadData(user.id, clock.date))
      for (const message of messages) {
        const [current] = await database.execute(`SELECT ${settingsFields} FROM usuario WHERE id = ?`, [user.id])
        if (!current[0]?.enabled || current[0].phone !== user.phone || current[0].time !== user.time || current[0].timeZone !== user.timeZone) break
        try {
          // Reserve before sending: an uncertain network response must never produce a duplicate.
          await database.execute(
            'INSERT INTO calendario_whatsapp_envio (id_usuario, fecha, evento) VALUES (?, ?, ?)',
            [user.id, clock.date, message.key],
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

export function startCalendarWhatsAppNotifier() {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await processCalendarWhatsAppNotifications()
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
