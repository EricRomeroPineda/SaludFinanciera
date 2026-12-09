import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  previewLoanWhatsAppNotification, sendLoanWhatsAppNotification, handleLoanWhatsAppNotificationRoute,
  saveLoanWhatsAppAutomatic, processLoanWhatsAppAutomatic, deleteLoanWhatsAppMessage,
} from './loan-whatsapp-notification.js'
import { handleFinanceRoute } from './routes.js'
import { pool } from '../../server/db.js'
import { getLoanWhatsAppHistory } from './loan-whatsapp-notification.js'

function fixture() {
  const loan = { id: 8, name: 'Ana', type: 'me_deben', remaining: '800',
    commitmentDate: '2026-12-09', communicationEnabled: 1, whatsAppPhone: '525511111111', accountId: 3 }
  const owner = { name: 'Carlos', phone: '525522222222', timeZone: 'America/Mexico_City' }
  const statements = []
  const sends = []
  const claimed = new Set()
  const options = {
    configured: () => true, now: new Date('2026-12-09T15:00:00Z'),
    loadLoans: async (userId) => { assert.equal(userId, 7); return [loan] },
    database: { async execute(sql, params) {
      statements.push({ sql, params })
      if (sql.startsWith('SELECT p.id')) return [[{ id: loan.id, userId: 7,
        time: loan.notificationTime, commitmentDate: loan.commitmentDate, timeZone: owner.timeZone, recipient: loan.whatsAppPhone }]]
      if (sql.startsWith('SELECT id FROM calendario_whatsapp_envio')) return [claimed.has(params[3]) ? [{ id: 1 }] : []]
      if (sql.startsWith('SELECT nombre')) {
        assert.deepEqual(params, [7])
        return [[owner]]
      }
      if (sql.startsWith('SELECT datos_deposito')) {
        assert.deepEqual(params, [3, 7])
        return [[{ depositDetails: 'CLABE: 012345678901234567' }]]
      }
      if (sql.startsWith('INSERT')) {
        if (claimed.has(params[6])) throw Object.assign(new Error('Duplicate'), { code: 'ER_DUP_ENTRY' })
        claimed.add(params[6])
      }
      return [{ affectedRows: 1 }]
    } },
    send: async (phone, text) => { sends.push({ phone, text }) },
  }
  return { loan, owner, statements, sends, options }
}

test('preview includes current commitment, collecting user, saved WhatsApp, deposit and app attribution without sending', async () => {
  const state = fixture()
  const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
  assert.equal(preview.recipient, state.loan.whatsAppPhone)
  assert.match(preview.text, /\*LIFEKIT\*/)
  assert.match(preview.text, /tu pago es el día de hoy/)
  assert.match(preview.text, /Persona que solicita el pago: Carlos/)
  assert.match(preview.text, /https:\/\/wa.me\/525522222222/)
  assert.ok(preview.text.includes('\nCLABE: 012345678901234567\n'))
  assert.match(preview.text, /únicamente una notificación/)
  assert.match(preview.text, /Eric Romero Pineda/)
  assert.match(preview.text, /https?:\/\//)
  assert.equal(state.sends.length, 0)
})

test('notice uses the actual date rather than claiming every commitment is today', async () => {
  const state = fixture()
  state.loan.commitmentDate = '2026-12-10'
  assert.match((await previewLoanWhatsAppNotification(7, 8, state.options)).text, /tu pago es el 2026-12-10/)
  state.loan.commitmentDate = '2026-12-08'
  assert.match((await previewLoanWhatsAppNotification(7, 8, state.options)).text, /fue el 2026-12-08/)
})

test('confirmation sends only to saved debtor, records exact message and cannot repeat the same day', async () => {
  const state = fixture()
  const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
  const result = await sendLoanWhatsAppNotification(7, 8, {
    confirm: true, token: preview.token, recipient: '19999999999', text: 'Forged',
  }, state.options)
  assert.equal(result.ok, true)
  assert.deepEqual(state.sends, [{ phone: state.loan.whatsAppPhone, text: preview.text }])
  const insert = state.statements.find(({ sql }) => sql.startsWith('INSERT'))
  assert.deepEqual(insert.params, [7, '2026-12-09', 'collection-loan-8', preview.text, '2026-12-09', state.loan.whatsAppPhone, state.loan.whatsAppPhone])
  await assert.rejects(sendLoanWhatsAppNotification(7, 8, { confirm: true, token: preview.token }, state.options), { statusCode: 409 })
  assert.equal(state.sends.length, 1)
})

test('changed balance, recipient or owner contact invalidates the displayed preview', async () => {
  for (const change of [(state) => { state.loan.remaining = '700' },
    (state) => { state.loan.whatsAppPhone = '525533333333' },
    (state) => { state.owner.phone = '525544444444' }]) {
    const state = fixture()
    const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
    change(state)
    await assert.rejects(sendLoanWhatsAppNotification(7, 8, { confirm: true, token: preview.token }, state.options), { statusCode: 409 })
    assert.equal(state.sends.length, 0)
    assert.ok(state.statements.every(({ sql }) => !sql.startsWith('INSERT')))
  }
})

test('ownership, communication consent, pending balance and collector contact are required', async () => {
  for (const change of [(state) => { state.loan.id = 99 }, (state) => { state.loan.type = 'debo' },
    (state) => { state.loan.communicationEnabled = 0 }, (state) => { state.loan.remaining = 0 },
    (state) => { state.owner.phone = null }]) {
    const state = fixture()
    change(state)
    await assert.rejects(previewLoanWhatsAppNotification(7, 8, state.options))
    assert.equal(state.sends.length, 0)
  }
  const state = fixture()
  await assert.rejects(sendLoanWhatsAppNotification(7, 8, {}, state.options), { statusCode: 400 })
})

test('routes authenticate and family view cannot send collection notices', async () => {
  for (const method of ['GET', 'POST', 'PUT']) {
    assert.equal(await handleLoanWhatsAppNotificationRoute({ method }, {}, new URL('http://localhost/api/loans/8/whatsapp-notification'), {
      getUserId: async () => null, readJson: () => assert.fail('Must not read'), sendJson: () => assert.fail('Must not send'),
    }), true)
  }
  await assert.rejects(handleFinanceRoute({ method: 'POST' }, {}, new URL('http://localhost/api/loans/8/whatsapp-notification?view=family'), {
    getUserId: async () => 7, readJson: () => assert.fail('Must not read'), sendJson: () => assert.fail('Must not send'),
  }), { statusCode: 403 })
})

test('automatic notice saves independent time only with explicit consent and an unchanged preview', async () => {
  const state = fixture()
  const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
  const result = await saveLoanWhatsAppAutomatic(7, 8,
    { enabled: true, time: '13:45', confirm: true, token: preview.token }, state.options)
  assert.equal(result.automaticNotification, true)
  assert.equal(result.notificationTime, '13:45')
  assert.equal(state.sends.length, 0)
  assert.deepEqual(state.statements.at(-1).params, [1, '13:45', 8, 7])
  for (const input of [{ enabled: 1, time: '09:00' }, { enabled: true, time: '24:00' },
    { enabled: true, time: '09:00' }, { enabled: true, time: '09:00', confirm: true, token: 'invalid' }]) {
    await assert.rejects(saveLoanWhatsAppAutomatic(7, 8, input, state.options))
  }
})

test('automatic notice can be disabled without an eligible preview or provider', async () => {
  const state = fixture()
  state.options.configured = () => false
  const result = await saveLoanWhatsAppAutomatic(7, 8, { enabled: false, time: '13:45' }, state.options)
  assert.equal(result.automaticNotification, false)
  assert.deepEqual(state.statements.at(-1).params, [0, '13:45', 8, 7])
})

test('automatic notice uses the loan time on commitment day and never repeats on later ticks or days', async () => {
  const state = fixture()
  Object.assign(state.loan, { automaticNotification: 1, notificationTime: '10:30' })
  const errors = []
  const options = { ...state.options, logger: { error: (text) => errors.push(text) } }
  await processLoanWhatsAppAutomatic(new Date('2026-12-09T16:29:00Z'), options)
  assert.equal(state.sends.length, 0)
  await processLoanWhatsAppAutomatic(new Date('2026-12-09T16:30:00Z'), options)
  assert.equal(state.sends.length, 1)
  assert.equal(state.sends[0].phone, state.loan.whatsAppPhone)
  await processLoanWhatsAppAutomatic(new Date('2026-12-09T17:00:00Z'), options)
  await processLoanWhatsAppAutomatic(new Date('2026-12-10T17:00:00Z'), options)
  assert.equal(state.sends.length, 1)
  assert.deepEqual(errors, [])
})

test('manual and automatic collection notices share the same persistent daily reservation', async () => {
  const state = fixture()
  Object.assign(state.loan, { automaticNotification: 1, notificationTime: '09:00' })
  const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
  await sendLoanWhatsAppNotification(7, 8, { confirm: true, token: preview.token }, state.options)
  await processLoanWhatsAppAutomatic(state.options.now, state.options)
  assert.equal(state.sends.length, 1)
})

test('paid or disabled loans never send automatically, even if present in an earlier candidate query', async () => {
  for (const change of [(loan) => { loan.remaining = 0 }, (loan) => { loan.automaticNotification = 0 },
    (loan) => { loan.communicationEnabled = 0 }]) {
    const state = fixture()
    Object.assign(state.loan, { automaticNotification: 1, notificationTime: '09:00' })
    change(state.loan)
    await processLoanWhatsAppAutomatic(state.options.now, {
      ...state.options, logger: { error() {} },
    })
    assert.equal(state.sends.length, 0)
  }
})

test('enabling automation for a past commitment is rejected instead of silently never sending', async () => {
  const state = fixture()
  state.loan.commitmentDate = '2026-12-08'
  const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
  await assert.rejects(saveLoanWhatsAppAutomatic(7, 8,
    { enabled: true, time: '09:00', confirm: true, token: preview.token }, state.options), { statusCode: 409 })
})

test('failed sends are recorded and an uncertain result is never retried', async (t) => {
  const state = fixture()
  const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
  let attempts = 0
  state.options.send = async () => { attempts++; throw new Error('No se pudo confirmar el envío.') }
  t.mock.method(console, 'error', () => {})
  await assert.rejects(sendLoanWhatsAppNotification(7, 8, { confirm: true, token: preview.token }, state.options),
    { statusCode: 502, expose: true })
  assert.ok(state.statements.some(({ sql }) => sql.includes("estado = 'fallido'")))
  await assert.rejects(sendLoanWhatsAppNotification(7, 8, { confirm: true, token: preview.token }, state.options),
    { statusCode: 409 })
  assert.equal(attempts, 1)
})

test('history authenticates ownership and returns exact message with commitment and receipt', async (t) => {
  const calls = []
  const row = { message: 'Texto original', commitmentDate: '2026-12-09', receipt: 3 }
  let owned = true
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    if (sql.includes('FROM prestamo WHERE id')) return [owned ? [{ id: 8, phone: '525511111111' }] : []]
    return [[row]]
  })
  assert.deepEqual((await getLoanWhatsAppHistory(7, 8)).messages, [{ ...row, isCurrentRecipient: false }])
  assert.deepEqual(calls[0].params, [8, 7])
  assert.deepEqual(calls[1].params, [7, 'collection-loan-8'])
  assert.match(calls[1].sql, /LEFT JOIN whatsapp_confirmacion/)
  assert.match(calls[1].sql, /e\.fecha_compromiso/)
  owned = false
  await assert.rejects(getLoanWhatsAppHistory(7, 8), { statusCode: 404 })
})

test('collection send persists provider message id for delivery correlation', async () => {
  const state = fixture()
  const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
  state.options.send = async () => ({ messageId: 'provider-message-1' })
  await sendLoanWhatsAppNotification(7, 8, { confirm: true, token: preview.token }, state.options)
  const update = state.statements.find(({ sql }) => sql.includes('id_mensaje = ?'))
  assert.deepEqual(update.params, ['provider-message-1', 7, '2026-12-09', 'collection-loan-8', state.loan.whatsAppPhone])
})

test('changing debtor number allows a new manual or automatic attempt without modifying the old recipient', async () => {
  for (const automatic of [false, true]) {
    const state = fixture()
    Object.assign(state.loan, { automaticNotification: 1, notificationTime: '09:00' })
    const preview = await previewLoanWhatsAppNotification(7, 8, state.options)
    await sendLoanWhatsAppNotification(7, 8, { confirm: true, token: preview.token }, state.options)
    state.loan.whatsAppPhone = '525533333333'
    if (automatic) await processLoanWhatsAppAutomatic(state.options.now, state.options)
    else {
      const next = await previewLoanWhatsAppNotification(7, 8, state.options)
      await sendLoanWhatsAppNotification(7, 8, { confirm: true, token: next.token }, state.options)
    }
    assert.deepEqual(state.sends.map((send) => send.phone), ['525511111111', '525533333333'])
    const updates = state.statements.filter(({ sql }) => sql.startsWith('UPDATE calendario_whatsapp_envio'))
    assert.ok(updates.every(({ sql }) => sql.includes('clave_destinatario = ?')))
    assert.deepEqual(updates.map(({ params }) => params.at(-1)), ['525511111111', '525533333333'])
  }
})

test('history distinguishes current, old and unknown recipients', async (t) => {
  t.mock.method(pool, 'execute', async (sql) => {
    if (sql.includes('FROM prestamo WHERE id')) return [[{ id: 8, phone: '525511111111' }]]
    return [[{ recipient: '525511111111' }, { recipient: '525533333333' }, { recipient: null }]]
  })
  const history = await getLoanWhatsAppHistory(7, 8)
  assert.deepEqual(history.messages.map((message) => message.isCurrentRecipient), [true, false, false])
})

test('message deletion requires confirmation, ownership and a finished attempt', async () => {
  const calls = []
  let rows = []
  const options = { database: { async execute(sql, params) {
    calls.push({ sql, params })
    return sql.startsWith('SELECT') ? [rows] : [{ affectedRows: 1 }]
  } } }
  await assert.rejects(deleteLoanWhatsAppMessage(7, 8, 12, {}, options), { statusCode: 400 })
  assert.equal(calls.length, 0)
  await assert.rejects(deleteLoanWhatsAppMessage(7, 8, 12, { confirm: true }, options), { statusCode: 404 })
  rows = [{ status: 'pendiente' }]
  await assert.rejects(deleteLoanWhatsAppMessage(7, 8, 12, { confirm: true }, options), { statusCode: 409 })
  assert.ok(calls.every(({ sql }) => sql.startsWith('SELECT')))
  rows = [{ status: 'enviado' }]
  assert.deepEqual(await deleteLoanWhatsAppMessage(7, 8, 12, { confirm: true }, options), { ok: true })
  assert.deepEqual(calls.at(-1).params, [8, 12, 7, 'collection-loan-8'])
  assert.match(calls.at(-1).sql, /INNER JOIN prestamo/)
  assert.match(calls.at(-1).sql, /e.estado <> 'pendiente'/)
})

test('history deletion route authenticates before reading confirmation and rejects family mutations', async () => {
  const url = new URL('http://localhost/api/loans/8/whatsapp-history/12')
  assert.equal(await handleLoanWhatsAppNotificationRoute({ method: 'DELETE' }, {}, url, {
    getUserId: async () => null, readJson: () => assert.fail('Must not read'), sendJson: () => assert.fail('Must not send'),
  }), true)
  url.searchParams.set('view', 'family')
  await assert.rejects(handleFinanceRoute({ method: 'DELETE' }, {}, url, {
    getUserId: async () => 7, readJson: () => assert.fail('Must not read'), sendJson: () => assert.fail('Must not send'),
  }), { statusCode: 403 })
})
