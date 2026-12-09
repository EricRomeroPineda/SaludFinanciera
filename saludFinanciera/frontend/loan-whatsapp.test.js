import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { loanWhatsAppTemplates } from '../../shared/loan-whatsapp.js'

registerHooks({
  load(url, context, next) {
    if (url.endsWith('.css?inline')) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})
const components = new Map()
globalThis.customElements = { define: (name, component) => components.set(name, component) }
await import('./prestamos.js')
const loans = components.get('finance-loans').prototype
function text(value) {
  if (Array.isArray(value)) return value.map(text).join('')
  if (value?.strings) return value.strings.reduce((output, part, index) => output + part + text(value.values[index]), '')
  return value == null || typeof value === 'function' ? '' : String(value)
}

test('communication is optional and automatic mode remains visibly disabled', () => {
  const state = { accounts: [], mode: 'legacy' }
  loans.openForm.call(state)
  assert.equal(state.communicationEnabled, false)
  assert.doesNotMatch(text(loans.renderForm.call(state)), /name="whatsAppPhone"/)
  for (const type of ['me_deben', 'debo']) {
    loans.openForm.call(state, { id: 8, type, communicationEnabled: 1, whatsAppPhone: '525512345678' })
    assert.equal(state.whatsAppMessage, loanWhatsAppTemplates[type])
    const markup = text(loans.renderForm.call(state))
    assert.match(markup, /name="whatsAppPhone"/)
    assert.match(markup, /value="automatic" disabled/)
    assert.match(markup, /Vista previa del mensaje/)
    assert.match(markup, /No se envían mensajes automáticamente/)
  }
})

test('WhatsApp opens separately from history, due notices are owner-only and disappear after payoff', () => {
  const state = {
    renderCommunicationDialog: loans.renderCommunicationDialog,
    renderMessageHistory: loans.renderMessageHistory,
    messageHistory: [],
    accounts: [], items: [{ id: 8, name: 'Ana', type: 'me_deben', principal: 100, remaining: 50,
      commitmentDate: '2020-01-01', communicationEnabled: 1, whatsAppPhone: '525512345678' }],
  }
  const markup = text(loans.render.call(state))
  assert.match(markup, /Opciones de WhatsApp con Ana/)
  assert.doesNotMatch(markup, /https:\/\/wa.me\/525512345678\?text=/)
  const dialog = text(loans.renderCommunicationDialog.call({ communicationLoan: state.items[0] }))
  assert.match(dialog, /https:\/\/wa.me\/525512345678\?text=/)
  assert.match(dialog, /target="_blank" rel="noopener noreferrer"/)
  assert.match(dialog, /Mensaje personal desde mi cuenta/)
  assert.match(dialog, /Aviso de cobro desde Notificaciones/)
  assert.match(markup, /el compromiso está vencido/)
  assert.doesNotMatch(text(loans.render.call({ ...state, familyView: true })), /https:\/\/wa.me|el compromiso está vencido/)
  assert.doesNotMatch(text(loans.render.call({ ...state, items: [{ ...state.items[0], remaining: 0 }] })), /el compromiso está vencido/)
})

test('notification preview never sends until the user confirms the displayed recipient and message', async (t) => {
  const preview = { recipient: '525512345678', text: 'Aviso de cobro', token: 'preview-token' }
  const state = { ...loans, communicationLoan: { id: 8 }, notificationVersion: 0 }
  let sent = false
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/loans/8/whatsapp-notification')
    if (options?.method === 'POST') {
      sent = true
      assert.deepEqual(JSON.parse(options.body), { confirm: true, token: 'preview-token' })
      return new Response(JSON.stringify({ notice: 'Aceptado' }))
    }
    return new Response(JSON.stringify(preview))
  })
  await loans.previewNotification.call(state)
  assert.equal(sent, false)
  assert.deepEqual(state.notificationPreview, preview)
  await loans.sendNotification.call(state)
  assert.equal(sent, true)
  assert.equal(state.notificationNotice, 'Aceptado')
  assert.equal(state.notificationPreview, null)
})

test('automatic checkbox and personalized time are saved without sending an immediate notification', async (t) => {
  const state = { communicationLoan: { id: 8, type: 'me_deben' }, notificationVersion: 0,
    automaticNotification: true, notificationTime: '13:45',
    notificationPreview: { token: 'preview-token' }, dispatchEvent() {} }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/loans/8/whatsapp-notification')
    assert.equal(options.method, 'PUT')
    assert.deepEqual(JSON.parse(options.body), { enabled: true, time: '13:45', confirm: true, token: 'preview-token' })
    return new Response(JSON.stringify({ notice: 'Guardado', automaticNotification: true, notificationTime: '13:45' }))
  })
  await loans.saveAutomaticNotification.call(state, { preventDefault() {} })
  assert.equal(state.notificationNotice, 'Guardado')
  assert.equal(state.communicationLoan.notificationTime, '13:45')
  const dialog = text(loans.renderCommunicationDialog.call({ ...state, notificationPreview: null,
    communicationLoan: { ...state.communicationLoan, communicationEnabled: 1, whatsAppPhone: '525512345678' } }))
  assert.match(dialog, /Aviso automático al deudor/)
  assert.match(dialog, /Hora personalizada para este deudor/)
  assert.match(dialog, /No se repite los días siguientes/)
})

test('automation cannot be activated without the preview but can be switched off', async (t) => {
  const state = { communicationLoan: { id: 8 }, automaticNotification: true, notificationTime: '09:00',
    dispatchEvent() {} }
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(JSON.parse(options.body).enabled, false)
    return new Response(JSON.stringify({ notice: 'Desactivado', automaticNotification: false, notificationTime: '09:00' }))
  })

  await loans.saveAutomaticNotification.call(state, { preventDefault() {} })
  assert.match(state.notificationError, /vista previa/)
  state.automaticNotification = false
  await loans.saveAutomaticNotification.call(state, { preventDefault() {} })
  assert.equal(state.notificationNotice, 'Desactivado')
})

test('clicking a card indicator loads exact sent messages and preserves previous commitments', async (t) => {
  const state = Object.assign(Object.create(loans), {
    historyVersion: 0, historyLoan: null, familyView: false, messageHistory: [{ message: 'Otro deudor' }],
  })
  const message = { id: 1, date: '2026-12-09', commitmentDate: '2026-12-09',
    message: 'Mensaje exacto enviado', recipient: '525512345678', status: 'enviado', receipt: 3 }
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, '/api/loans/8/whatsapp-history?page=0')
    assert.deepEqual(state.messageHistory, [])
    return new Response(JSON.stringify({ messages: [message], page: 0, hasMore: false }))
  })
  await state.openMessageHistory({ id: 8, name: 'Ana', commitmentDate: '2026-12-15' })
  const markup = text(state.renderMessageHistory())
  assert.match(markup, /Mensaje exacto enviado/)
  assert.match(markup, /Compromiso anterior/)
  assert.match(markup, /Leído/)
  assert.match(markup, /receipt-read/)
  assert.equal(state.historyLoan.commitmentDate, '2026-12-15')
})

test('receipt refresh updates card data and never queries in family mode', async (t) => {
  const state = Object.assign(Object.create(loans), {
    historyVersion: 0, familyView: false, busy: false, items: [],
  })
  const loan = { id: 8, commitmentDate: '2026-12-15', notificationStatus: null, notificationReceipt: null }
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests++
    assert.equal(url, '/api/loans')
    return new Response(JSON.stringify({ loans: [loan] }))
  })
  await state.refreshNotificationStatuses()
  assert.deepEqual(state.items, [loan])
  state.familyView = true
  await state.refreshNotificationStatuses()
  assert.equal(requests, 1)
})
