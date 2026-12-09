import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { calendarWhatsAppTypes } from '../../shared/calendar-whatsapp.js'

registerHooks({
  load(url, context, next) {
    if (url.endsWith('.css?inline')) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})
const components = new Map()
globalThis.customElements = { define: (name, component) => components.set(name, component) }
await import('./calendario.js')
const notifier = components.get('calendar-whatsapp').prototype
const calendar = components.get('financial-calendar').prototype
const settings = { enabled: true, phone: '525555555555', time: '08:30', timeZone: 'America/Mexico_City' }
const response = (payload, status = 200) => new Response(JSON.stringify(payload), { status })

function text(value) {
  if (Array.isArray(value)) return value.map(text).join('')
  if (value?.strings) return value.strings.reduce((output, part, index) => output + part + text(value.values[index]), '')
  return value == null || typeof value === 'function' ? '' : String(value)
}

function instance() {
  return Object.assign(Object.create(notifier), {
    familyView: false, busy: false, loading: false, opened: false, version: 0,
    settings: null, error: '', notice: '', deliveries: [],
  })
}

test('calendar places WhatsApp configuration next to the existing calendar controls', () => {
  const view = {
    month: '2026-12', selectedDay: '2026-12-09', data: null, familyView: false,
    renderMonthlyTable: () => '', formatMoney: () => '',
  }
  assert.match(text(calendar.render.call(view)), /calendar-whatsapp/)
})

test('opening retrieves saved settings and history, without sending messages', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/calendar/whatsapp')
    assert.notEqual(options?.method, 'POST')
    return response({ settings, configured: true, deliveries: [{ date: '2026-12-09', event: 'card-1', status: 'enviado' }] })
  })
  const component = instance()
  await component.open()
  assert.equal(component.opened, true)
  assert.deepEqual(component.settings, settings)
  assert.equal(component.editingNumber, false)
  assert.equal(component.draft.country, 'MX')
  assert.equal(component.draft.localPhone, '5555555555')
  assert.equal(component.deliveries.length, 1)
  assert.match(text(component.render()), /tu número/)
  assert.match(text(component.render()), /No se envían mensajes a tus deudores/)
})

test('saving sends consent, recipient, time and timezone to the authenticated settings endpoint', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/calendar/whatsapp')
    assert.equal(options.method, 'PUT')
    assert.deepEqual(JSON.parse(options.body), { ...settings, country: 'MX', templates:
      Object.fromEntries(Object.entries(calendarWhatsAppTypes).map(([key, value]) => [key, value.template])) })
    return response({ settings, configured: true, deliveries: [] })
  })
  const component = instance()
  component.settings = settings
  component.resetDraft()
  await component.save({ preventDefault() {}, currentTarget: {} })
  assert.equal(component.busy, false)
  assert.match(component.notice, /08:30/)
  assert.match(component.notice, /America\/Mexico_City/)
})

test('family mode does not load or save settings; a closed dialog ignores a late response', async (t) => {
  const component = instance()
  component.familyView = true
  t.mock.method(globalThis, 'fetch', () => assert.fail('Family mode must not request settings'))
  await component.open()
  await component.save({ preventDefault() {} })
  assert.equal(component.opened, false)
  t.mock.restoreAll()
  let resolve
  t.mock.method(globalThis, 'fetch', () => new Promise((done) => { resolve = done }))
  component.familyView = false
  const pending = component.open()
  component.close()
  resolve(response({ settings, configured: true, deliveries: [] }))
  await pending
  assert.equal(component.settings, null)
  assert.equal(component.opened, false)
})

test('settings failures are visible instead of claiming successful configuration', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => response({ error: 'No se pudo guardar' }, 400))
  const component = instance()
  await component.open()
  assert.equal(component.error, 'No se pudo guardar')
  assert.match(text(component.render()), /Reintentar/)
})

test('number and messages start locked with pencil controls, a country selector and all type previews', () => {
  const component = instance()
  component.settings = settings
  component.resetDraft()
  const view = text(component.render())
  assert.equal(component.editingNumber, false)
  assert.equal(component.editingType, null)
  assert.match(view, /País de mi número/)
  assert.match(view, /Editar mi número de WhatsApp/)
  assert.match(view, /Perfil → WhatsApp en mi perfil/)
  for (const definition of Object.values(calendarWhatsAppTypes)) {
    assert.match(view, new RegExp(definition.label))
  }
  assert.match(view, /Vista previa de prueba/)
  component.profile = true
  assert.match(text(component.render()), /WhatsApp en mi perfil/)
})

test('editing country, number and a template persists the personalized configuration', async (t) => {
  const component = instance()
  component.settings = settings
  component.resetDraft()
  component.updateDraft('country', 'ES')
  component.updateDraft('localPhone', '612 345 678')
  component.updateDraft('templates', { ...component.draft.templates, card: 'Recuerda {nombre} el {fecha}.' })
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const saved = JSON.parse(options.body)
    assert.equal(saved.country, 'ES')
    assert.equal(saved.phone, '34612345678')
    assert.equal(saved.templates.card, 'Recuerda {nombre} el {fecha}.')
    return response({ settings: saved, configured: true, deliveries: [], hasMore: false })
  })
  await component.save({ preventDefault() {} })
  assert.equal(component.editingNumber, false)
  assert.equal(component.editingType, null)
  assert.equal(component.draft.localPhone, '612345678')
})

test('test buttons send only a selected saved type after confirmation and refresh the history', async (t) => {
  const component = instance()
  component.settings = settings
  component.resetDraft()
  component.updateDraft('localPhone', '0000000000')
  const previousConfirm = globalThis.confirm
  globalThis.confirm = (message) => {
    assert.match(message, new RegExp(settings.phone))
    return true
  }
  t.after(() => {
    if (previousConfirm === undefined) delete globalThis.confirm
    else globalThis.confirm = previousConfirm
  })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    if (url.endsWith('/test')) {
      assert.deepEqual(JSON.parse(options.body), { type: 'card', confirm: true })
      return response({ ok: true, notice: 'Prueba aceptada' })
    }
    return response({ deliveries: [{ event: 'test-card-1', message: 'Mensaje de prueba' }], page: 0, hasMore: false })
  })
  await component.testMessage('card')
  assert.deepEqual(calls, ['/api/calendar/whatsapp/test', '/api/calendar/whatsapp?page=0'])
  assert.equal(component.notice, 'Prueba aceptada')
  assert.equal(component.deliveries.length, 1)
})
