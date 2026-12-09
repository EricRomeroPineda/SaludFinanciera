import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'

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
  assert.equal(component.deliveries.length, 1)
  assert.match(text(component.render()), /tu número/)
  assert.match(text(component.render()), /No se envían mensajes a tus deudores/)
})

test('saving sends consent, recipient, time and timezone to the authenticated settings endpoint', async (t) => {
  t.mock.method(globalThis, 'FormData', function () { return new Map(Object.entries({ ...settings, enabled: 'on' })) })
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/calendar/whatsapp')
    assert.equal(options.method, 'PUT')
    assert.deepEqual(JSON.parse(options.body), settings)
    return response({ settings, configured: true, deliveries: [] })
  })
  const component = instance()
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
