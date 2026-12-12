import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import {
  calendarNotificationClock, calendarWhatsAppMessages, getCalendarWhatsAppSettings,
  handleCalendarWhatsAppRoute, processCalendarWhatsAppNotifications,
  saveCalendarWhatsAppSettings, validateCalendarWhatsAppSettings,
  sendCalendarWhatsAppTest, getCalendarWhatsAppHistory,
} from './calendar-whatsapp.js'
import { handleFinanceRoute } from './routes.js'

const settings = { enabled: true, phone: '525555555555', time: '09:00', timeZone: 'America/Mexico_City' }
const date = '2026-12-09'
const fixtures = () => ({
  accounts: [{ id: 1, name: 'Tarjeta BBVA', type: 'Tarjeta de crédito', paymentDueDate: date,
    paymentToAvoidInterest: '1500', paymentTransfers: '300', depositDetails: 'Referencia tarjeta' }],
  loans: [{ id: 2, name: 'Ana', type: 'me_deben', commitmentDate: date, principal: '1000',
    paid: '200', remaining: '800', accountName: 'Débito', startDate: '2026-12-01', notes: 'Pago acordado' }],
  subscriptions: [{ id: 3, name: 'Internet', type: 'servicio', status: 'activa', cost: '500',
    frequency: 'Mensual', billingDay: 9, startDate: '2026-12-01', paymentType: 'Transferencia', depositDetails: 'Referencia internet' }],
  plans: [],
})

test('each event of today produces its own detailed message with a stable identity', () => {
  const messages = calendarWhatsAppMessages(date, fixtures())
  assert.equal(messages.length, 3)
  const byKey = Object.fromEntries(messages.map((item) => [item.key, item.text]))
  assert.match(byKey['card-1'], /Tarjeta BBVA/)
  assert.match(byKey['card-1'], /1,500\.00/)
  assert.match(byKey['card-1'], /Abonos registrados:.*300\.00/)
  assert.match(byKey['card-1'], /Pendiente por pagar:.*1,200\.00/)
  assert.match(byKey['card-1'], /Referencia tarjeta/)
  assert.match(byKey['loan-2'], /fecha de compromiso.*Ana.*quien te debe/)
  assert.match(byKey['loan-2'], /Importe original:.*1,000\.00/)
  assert.match(byKey['loan-2'], /800\.00/)
  assert.match(byKey['loan-2'], /Débito/)
  assert.match(byKey['loan-2'], /Pago acordado/)
  assert.match(byKey['subscription-3'], /día de pago.*servicio.*Internet/)
  assert.match(byKey['subscription-3'], /500\.00/)
  assert.match(byKey['subscription-3'], /Mensual/)
  assert.match(byKey['subscription-3'], /Transferencia/)
  assert.match(byKey['subscription-3'], /Referencia internet/)
  for (const message of messages) assert.match(message.text, /Fecha del evento: 2026-12-09/)
  assert.deepEqual(calendarWhatsAppMessages('2026-12-10', fixtures()), [])
})

test('paid cards, settled loans, inactive subscriptions and reference dates are not notified', () => {
  const data = fixtures()
  data.accounts[0].confirmedPaymentDueDate = date
  data.accounts[0].confirmedPaymentAmount = '1500'
  data.loans[0].remaining = 0
  data.subscriptions[0].status = 'cancelada'
  assert.deepEqual(calendarWhatsAppMessages(date, data), [])
  data.subscriptions[0] = { ...data.subscriptions[0], status: 'activa', frequency: 'Anual', startDate: null }
  assert.deepEqual(calendarWhatsAppMessages(date, data), [])
  data.accounts[0].confirmedPaymentDueDate = null
  data.accounts[0].paymentTransfers = '1500'
  assert.deepEqual(calendarWhatsAppMessages(date, data), [])
})

test('statement date sends an independent customizable notice even when the previous payment is covered', () => {
  const data = fixtures()
  data.accounts[0].statementDate = date
  const templates = { card_statement: 'Revisa el corte de {nombre} del {fecha}.' }
  const messages = calendarWhatsAppMessages(date, data, templates)
  assert.ok(messages.some((item) => item.key === 'card-1'))
  const statement = messages.find((item) => item.key === 'card-statement-1')
  assert.match(statement.text, /Corte de tarjeta/)
  assert.match(statement.text, /Revisa el corte de Tarjeta BBVA del 2026-12-09/)
  assert.match(statement.text, /no es la fecha límite de pago/)
  assert.doesNotMatch(statement.text, /Pendiente por pagar|Referencia tarjeta/)
  for (const payment of [{ paymentTransfers: '1500' }, { paymentToAvoidInterest: '0' },
    { paymentToAvoidInterest: null }, { confirmedPaymentDueDate: date, confirmedPaymentAmount: '1500' }]) {
    const paidData = { ...data, accounts: [{ ...fixtures().accounts[0], statementDate: date, ...payment }] }
    assert.ok(calendarWhatsAppMessages(date, paidData).some((item) => item.key === statement.key))
  }
  data.accounts[0].statementDate = '2026-12-08'
  assert.ok(calendarWhatsAppMessages(date, data).every((item) => item.key !== statement.key))
  data.accounts[0].statementDate = date
  data.accounts[0].type = 'Efectivo'
  assert.ok(calendarWhatsAppMessages(date, data).every((item) => item.key !== statement.key))
})

test('messages prominently identify LifeKit and preserve deposit data verbatim and domiciliation', () => {
  const data = fixtures()
  data.subscriptions[0].paymentType = 'automatico'
  data.subscriptions[0].depositDetails = 'CLABE: 012345678901234567\nTitular: Ejemplo'
  const message = calendarWhatsAppMessages(date, data).find((item) => item.key === 'subscription-3').text
  assert.match(message, /\*LIFEKIT\*/)
  assert.match(message, /Automático \(domiciliado\)/)
  assert.ok(message.includes('\nCLABE: 012345678901234567\nTitular: Ejemplo\n'))
  data.subscriptions[0].paymentType = 'manual'
  assert.match(calendarWhatsAppMessages(date, data).find((item) => item.key === 'subscription-3').text,
    /Manual \(no domiciliado\)/)
})

test('plans cap contributions at the remaining goal and loans distinguish money owed by the user', () => {
  const data = fixtures()
  data.plans = [{ id: 4, name: 'Vacaciones', configured: true, completed: false, scheduleEnabled: true,
    periodUnit: 'mes', contributionDay: 9, contribution: 200, goal: 1000, saved: 950, startDate: '2026-12-01' }]
  data.loans[0].type = 'debo'
  data.loans[0].depositDetails = 'Referencia deuda'
  const messages = calendarWhatsAppMessages(date, data)
  assert.match(messages.find((item) => item.key === 'plan-4').text, /Aportación prevista:.*50\.00/)
  assert.match(messages.find((item) => item.key === 'loan-2').text, /tu fecha de compromiso de pago con «Ana»/)
  assert.match(messages.find((item) => item.key === 'loan-2').text, /Referencia deuda/)
  data.plans[0].scheduleEnabled = false
  assert.equal(calendarWhatsAppMessages(date, data).length, 3)
})

test('clock respects user timezone including midnight, year boundaries and daylight savings', () => {
  assert.deepEqual(calendarNotificationClock(new Date('2026-12-09T15:00:00Z'), settings.timeZone),
    { date, time: '09:00' })
  assert.deepEqual(calendarNotificationClock(new Date('2027-01-01T05:59:00Z'), settings.timeZone),
    { date: '2026-12-31', time: '23:59' })
  assert.deepEqual(calendarNotificationClock(new Date('2027-01-01T06:00:00Z'), settings.timeZone),
    { date: '2027-01-01', time: '00:00' })
  assert.deepEqual(calendarNotificationClock(new Date('2026-07-01T13:00:00Z'), 'America/New_York'),
    { date: '2026-07-01', time: '09:00' })
})

test('settings require explicit consent, an international phone, time and a valid timezone', () => {
  assert.deepEqual(validateCalendarWhatsAppSettings({ ...settings, phone: '+52 (555) 555-5555' }),
    { ...settings, country: null, templates: {} })
  assert.equal(validateCalendarWhatsAppSettings({ ...settings, enabled: false, phone: '' }).phone, null)
  assert.equal(validateCalendarWhatsAppSettings({ ...settings, timeZone: 'UTC' }).timeZone, 'UTC')
  for (const invalid of [
    { enabled: 1 }, { phone: '123' }, { time: '24:00' }, { time: '9:00' }, { timeZone: 'America/Invalid' },
  ]) assert.throws(() => validateCalendarWhatsAppSettings({ ...settings, ...invalid }), { statusCode: 400 })
})

function notifierDatabase() {
  const user = { id: 7, ...settings }
  const deliveries = new Map()
  const errors = []
  const sends = []
  let loads = 0
  const database = {
    async execute(sql, params) {
      if (sql.startsWith('SELECT id,')) return [[{ ...user }]]
      if (sql.startsWith('SELECT whatsapp')) return [[{ ...user }]]
      const key = (sql.startsWith('INSERT') ? params.slice(0, 3) : params.slice(-3)).join('/')
      if (sql.startsWith('INSERT')) {
        if (deliveries.has(key)) throw Object.assign(new Error('Duplicate'), { code: 'ER_DUP_ENTRY' })
        deliveries.set(key, 'pendiente')
        return [{ affectedRows: 1 }]
      }
      if (sql.includes("estado = 'enviado'")) deliveries.set(key, 'enviado')
      else if (sql.includes("estado = 'fallido'")) deliveries.set(key, 'fallido')
      else assert.fail(sql)
      return [{ affectedRows: 1 }]
    },
  }
  const options = {
    database, configured: () => true, loadData: async (id, day) => {
      loads++
      assert.equal(id, user.id)
      assert.equal(day, date)
      return fixtures()
    },
    send: async (phone, text) => { sends.push({ phone, text }) },
    logger: { error: (message) => errors.push(message) },
  }
  return { user, deliveries, sends, errors, options, loads: () => loads }
}

test('notifier sends all three separately at the chosen time and never duplicates after ticks or restarts', async () => {
  const state = notifierDatabase()
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T14:59:00Z'), state.options)
  assert.equal(state.sends.length, 0)
  assert.equal(state.loads(), 0)
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options)
  assert.equal(state.sends.length, 3)
  assert.ok(state.sends.every(({ phone }) => phone === settings.phone))
  assert.deepEqual([...state.deliveries.values()], ['enviado', 'enviado', 'enviado'])
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T18:00:00Z'), state.options)
  assert.equal(state.sends.length, 3)
  assert.equal(state.errors.length, 0)
})

test('concurrent notifier processes claim each event before sending without duplicates', async () => {
  const state = notifierDatabase()
  await Promise.all([
    processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options),
    processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options),
  ])
  assert.equal(state.sends.length, 3)
})

test('statement and payment messages share the configured clock but have separate duplicate reservations', async () => {
  const state = notifierDatabase()
  state.options.loadData = async () => {
    const data = fixtures()
    data.accounts[0].statementDate = date
    return data
  }
  // Still the previous day in the user's timezone.
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T05:59:00Z'), state.options)
  assert.equal(state.sends.length, 0)
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T14:59:00Z'), state.options)
  assert.equal(state.sends.length, 0)
  await Promise.all([
    processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options),
    processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options),
  ])
  assert.equal(state.sends.length, 4)
  assert.equal(state.deliveries.get(`7/${date}/card-1`), 'enviado')
  assert.equal(state.deliveries.get(`7/${date}/card-statement-1`), 'enviado')
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T18:00:00Z'), state.options)
  assert.equal(state.sends.length, 4)
})

test('failed sends are explicit, do not block other events and are not automatically repeated', async () => {
  const state = notifierDatabase()
  state.options.send = async (_phone, text) => {
    state.sends.push(text)
    if (text.includes('tarjeta')) throw new Error('Evolution API rejected the message')
  }
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options)
  assert.equal(state.sends.length, 3)
  assert.equal([...state.deliveries.values()].filter((value) => value === 'fallido').length, 1)
  assert.equal(state.errors.length, 1)
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T15:01:00Z'), state.options)
  assert.equal(state.sends.length, 3)
})

test('disabling during a tick stops sends and missing server configuration performs no queries', async () => {
  const state = notifierDatabase()
  state.options.loadData = async () => { state.user.enabled = false; return fixtures() }
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options)
  assert.equal(state.sends.length, 0)
  assert.equal(state.deliveries.size, 0)
  await processCalendarWhatsAppNotifications(new Date(), {
    configured: () => false, database: { execute: () => assert.fail('Must not query') },
  })
})

test('the production data loader reads only owned resources and card payments through the user date', async (t) => {
  const state = notifierDatabase()
  const data = fixtures()
  data.accounts[0].statementDate = date
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    if (sql.startsWith('SELECT id,')) return [[{ ...state.user }]]
    if (sql.startsWith('SELECT whatsapp')) return [[{ ...state.user }]]
    if (sql.includes('FROM cuenta c WHERE')) {
      assert.deepEqual(params, [date, 7])
      assert.match(sql, /m\.fecha < DATE_ADD\(\?, INTERVAL 1 DAY\)/)
      assert.match(sql, /DATE_FORMAT\(c.fecha_corte, '%Y-%m-%d'\) AS statementDate/)
      return [data.accounts]
    }
    if (sql.includes('FROM suscripciones AS s')) { assert.deepEqual(params, [7]); return [data.subscriptions] }
    if (sql.includes('FROM plan_futuro AS p')) { assert.deepEqual(params, [7, 7]); return [[]] }
    if (sql.includes('FROM prestamo p')) { assert.deepEqual(params, [7, 7]); return [data.loans] }
    if (sql.startsWith('INSERT') || sql.startsWith('UPDATE calendario_whatsapp_envio')) return [{ affectedRows: 1 }]
    assert.fail(sql)
  })
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), {
    configured: () => true, send: state.options.send, logger: state.options.logger,
  })
  assert.equal(state.sends.length, 4)
  assert.equal(state.errors.length, 0)
  assert.equal(calls.filter(({ sql }) => sql.startsWith('INSERT')).length, 4)
})

test('settings are persisted to the session user and exposed without provider credentials', async (t) => {
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    if (sql.startsWith('UPDATE')) return [{ affectedRows: 1 }]
    if (sql.startsWith('SELECT whatsapp')) return [[{ ...settings, enabled: 0 }]]
    return [[{ date, event: 'card-1', status: 'enviado', error: null }]]
  })
  const result = await saveCalendarWhatsAppSettings(7, { ...settings, enabled: false, id: 99 })
  assert.deepEqual(calls[0].params, [0, settings.phone, settings.time, settings.timeZone, null, '{}', 7])
  assert.deepEqual(result.settings, { ...settings, enabled: false, country: null, templates: {} })
  assert.ok(calls.slice(1).every(({ params }) => params[0] === 7))
  assert.deepEqual(Object.keys(await getCalendarWhatsAppSettings(7)).sort(), ['configured', 'deliveries', 'hasMore', 'page', 'settings'])
})

test('settings routes authenticate writes and family mode stays read-only', async () => {
  for (const method of ['GET', 'PUT']) {
    assert.equal(await handleCalendarWhatsAppRoute({ method }, {}, new URL('http://localhost/api/calendar/whatsapp'), {
      getUserId: async () => null, readJson: () => assert.fail('Must not read'), sendJson: () => assert.fail('Must not succeed'),
    }), true)
  }
  assert.equal(await handleCalendarWhatsAppRoute({ method: 'POST' }, {}, new URL('http://localhost/api/calendar/whatsapp/test'), {
    getUserId: async () => null, readJson: () => assert.fail('Must not read'), sendJson: () => assert.fail('Must not succeed'),
  }), true)
  await assert.rejects(handleFinanceRoute({ method: 'PUT' }, {}, new URL('http://localhost/api/calendar/whatsapp?view=family'), {
    getUserId: async () => 7, readJson: () => assert.fail('Must not read'), sendJson: () => assert.fail('Must not succeed'),
  }), { statusCode: 403 })
})

test('the daily notifier applies saved per-type messages and records the exact text', async () => {
  const state = notifierDatabase()
  state.user.templates = JSON.stringify({ card: 'No olvides {nombre}. Fecha: {fecha}.' })
  await processCalendarWhatsAppNotifications(new Date('2026-12-09T15:00:00Z'), state.options)
  assert.equal(state.sends.length, 3)
  assert.match(state.sends.find(({ text }) => text.includes('Pago de tarjeta')).text,
    /No olvides Tarjeta BBVA\. Fecha: 2026-12-09/)
})

test('country and per-type templates are validated and kept in user settings', () => {
  const personalized = { ...settings, country: 'MX', templates: { card: 'Mi tarjeta {nombre} vence el {fecha}.' } }
  assert.deepEqual(validateCalendarWhatsAppSettings(personalized), personalized)
  for (const input of [
    { country: 'XX' }, { country: 'US' }, { templates: { unknown: 'Hola' } },
    { templates: { card: '' } }, { templates: { card: '{importe}' } },
    { templates: { card: '{nombre' } }, { templates: { card: 'a'.repeat(501) } },
  ]) assert.throws(() => validateCalendarWhatsAppSettings({ ...settings, ...input }), { statusCode: 400 })
  const messages = calendarWhatsAppMessages(date, fixtures(), personalized.templates)
  assert.match(messages.find((item) => item.key === 'card-1').text, /Mi tarjeta Tarjeta BBVA vence el 2026-12-09/)
  assert.match(messages.find((item) => item.key === 'card-1').text, /Pendiente por pagar:.*1,200\.00/)
})

test('all supported types can send a personalized explicit test only to the saved number', async () => {
  for (const type of ['card', 'card_statement', 'loan_receivable', 'loan_payable', 'subscription', 'plan']) {
    const calls = []
    const sends = []
    const result = await sendCalendarWhatsAppTest(7, { type, confirm: true, phone: '19999999999' }, {
      configured: () => true, now: new Date('2026-12-09T15:00:00Z'),
      database: { async execute(sql, params) {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT')) return [[{ ...settings, templates: { [type]: 'Mi aviso de {nombre} del {fecha}.' } }]]
        return [{ affectedRows: 1 }]
      } },
      send: async (phone, text) => sends.push({ phone, text }),
    })
    assert.equal(result.ok, true)
    assert.equal(sends.length, 1)
    assert.equal(sends[0].phone, settings.phone)
    assert.match(sends[0].text, /PRUEBA/)
    assert.match(sends[0].text, /Mi aviso de/)
    assert.match(sends[0].text, /2026-12-09/)
    assert.deepEqual(calls[1].params, [7])
    assert.equal(calls[2].params[0], 7)
    assert.equal(calls[2].params[3], sends[0].text)
    assert.match(calls[3].sql, /estado = 'enviado'/)
  }
})

test('tests require consent and a known type and rate-limit persisted attempts before sending', async () => {
  const send = () => assert.fail('Must not send')
  for (const input of [{ type: 'card' }, { type: 'unknown', confirm: true }]) {
    await assert.rejects(sendCalendarWhatsAppTest(7, input, { send }), { statusCode: 400 })
  }
  await assert.rejects(sendCalendarWhatsAppTest(7, { type: 'card', confirm: true }, {
    configured: () => true, send,
    database: { async execute(sql) {
      return sql.startsWith('SELECT') ? [[settings]] : [{ affectedRows: 0 }]
    } },
  }), { statusCode: 429 })
})

test('history paginates all attempts while keeping the authenticated user scope', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.deepEqual(params, [7])
    assert.match(sql, /mensaje AS message/)
    assert.match(sql, /LIMIT 51 OFFSET 100/)
    return [Array.from({ length: 51 }, (_, id) => ({ id }))]
  })
  const history = await getCalendarWhatsAppHistory(7, 2)
  assert.equal(history.deliveries.length, 50)
  assert.equal(history.hasMore, true)
  assert.equal(history.page, 2)
  await assert.rejects(getCalendarWhatsAppHistory(7, -1), { statusCode: 400 })
})
