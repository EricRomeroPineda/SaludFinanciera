import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { themes, themeHues } from '../../shared/profile.js'
import { accountThemeStyle } from './account-theme.js'

registerHooks({
  load(url, context, next) {
    if (url.endsWith('.css?inline') || url.endsWith('.svg')) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})
const components = new Map()
globalThis.customElements = { define: (name, component) => components.set(name, component) }
await import('../../src/inicio/inicio.js')
const inicio = components.get('inicio-app').prototype
const finance = components.get('salud-financiera').prototype
function text(value) {
  if (Array.isArray(value)) return value.map(text).join('')
  if (value?.strings) return value.strings.reduce((output, part, index) => output + part + text(value.values[index]), '')
  return value == null || typeof value === 'function' ? '' : String(value)
}
function context(values) {
  const state = { user: { id: 7, name: 'Ana', email: 'ana@example.com', emailVerified: 1 }, ...values }
  Object.defineProperty(state, 'sectionNotifications', { get: () => Object.getOwnPropertyDescriptor(inicio, 'sectionNotifications').get.call(state) })
  return state
}

test('bell sits beside the palette and day/night exists inside the palette rather than in the header', () => {
  const state = context({
    renderThemeToggle: () => 'PALETTE', renderNotificationsToggle: () => 'BELL',
    renderThemePicker: () => '', renderNotificationsDialog: () => '',
    renderAppearanceToggle: () => assert.fail('No standalone appearance toggle in authenticated header'),
  })
  assert.match(text(inicio.renderHeader.call(state)), /PALETTE\s+BELL/)
  assert.match(text(inicio.renderThemePicker.call({ user: {}, renderAppearanceToggle: () => 'DAY-NIGHT',
    renderBackgroundControls: () => '' })), /palette-appearance[\s\S]*DAY-NIGHT/)
})

test('financial notifications are scoped to the active section and current user; unavailable data is not an empty success', () => {
  const notification = { kind: 'loan', title: 'Hoy es tu día de pago', message: 'Ana', whatsAppUrl: 'https://wa.me/525512345678?text=Hola' }
  const state = context({ activeSection: 'finance', activeTab: 'overview',
    financeNotificationsState: { userId: 7, items: [notification], loading: false, error: '' } })
  const modal = text(inicio.renderNotificationsDialog.call(state))
  assert.match(modal, /Hoy es tu día de pago/)
  assert.match(modal, /Ir a Deudores/)
  assert.match(modal, /https:\/\/wa.me\/525512345678/)
  assert.match(modal, /rel="noopener noreferrer"/)
  assert.match(modal, /No se envía automáticamente/)
  for (const section of ['menu', 'storage', 'procrastination']) {
    state.activeSection = section
    assert.deepEqual(state.sectionNotifications, [])
    assert.doesNotMatch(text(inicio.renderNotificationsDialog.call(state)), /Hoy es tu día de pago|wa.me/)
  }
  state.activeSection = 'finance'
  state.financeNotificationsState = { userId: 8, items: [notification] }
  assert.deepEqual(state.sectionNotifications, [])
  assert.match(text(inicio.renderNotificationsDialog.call(state)), /Cargando notificaciones/)
  state.financeNotificationsState = { userId: 7, items: [], error: 'Sin conexión' }
  assert.match(text(inicio.renderNotificationsDialog.call(state)), /Sin conexión/)
  assert.doesNotMatch(text(inicio.renderNotificationsDialog.call(state)), /No tienes notificaciones importantes/)
})

test('financial child publishes fresh notifications as balances, dates and view change', () => {
  let detail
  const state = { dashboard: { loans: [{ id: 2, name: 'Ana', type: 'debo', remaining: 50, commitmentDate: '2026-12-07' }] },
    today: new Date(2026, 11, 7), loading: false, dashboardError: '',
    dispatchEvent: (event) => { detail = event.detail } }
  finance.updated.call(state, new Set(['today']))
  assert.equal(detail.items.length, 1)
  state.dashboard.loans[0].remaining = 0
  finance.updated.call(state, new Set(['dashboard']))
  assert.equal(detail.items.length, 0)
  state.familyView = true
  finance.updated.call(state, new Set(['familyView']))
  assert.equal(detail.familyView, true)
})

test('notifications from another section or a detached financial child are ignored', () => {
  const child = {}
  const state = context({ activeSection: 'finance', activeTab: 'overview',
    renderRoot: { querySelector: () => child } })
  const event = { composedPath: () => [child], detail: { items: [{ title: 'Hoy' }], loading: false } }
  inicio.handleFinanceNotifications.call(state, event)
  assert.equal(state.financeNotificationsState.userId, 7)
  state.financeNotificationsState = null
  inicio.handleFinanceNotifications.call(state, { ...event, composedPath: () => [{}] })
  assert.equal(state.financeNotificationsState, null)
  state.activeSection = 'storage'
  inicio.handleFinanceNotifications.call(state, event)
  assert.equal(state.financeNotificationsState, null)
})

test('leaving finance clears the financial snapshot and closes the notification dialog', () => {
  let closed = false
  const state = context({ activeSection: 'menu', activeTab: 'overview', showNotifications: true,
    financeNotificationsState: { userId: 7, items: [{ title: 'Privada' }] },
    renderRoot: { querySelector: () => ({ open: true, close() { closed = true } }) } })
  inicio.updated.call(state, new Map([['activeSection', 'finance'], ['showNotifications', false]]))
  assert.equal(state.showNotifications, false)
  assert.equal(state.financeNotificationsState, null)
  assert.equal(closed, true)
})

test('notification navigation selects the corresponding record and refuses stale views or missing records', async () => {
  let scrolled = false
  const record = { scrollIntoView() { scrolled = true }, focus() {} }
  const loan = { id: 2, name: 'Ana' }
  const plan = { id: 3, name: 'Meta' }
  const account = { id: 4, name: 'Tarjeta' }
  const subscription = { id: 5, name: 'Internet' }
  const loans = { updateComplete: Promise.resolve(), renderRoot: { querySelector: () => record } }
  const subscriptions = { items: [subscription], refresh: async () => {}, updateComplete: Promise.resolve(),
    renderRoot: { querySelector: () => record } }
  const state = {
    dashboard: { loans: [loan], plans: [plan], accounts: [account], subscriptions: [subscription] }, familyView: false,
    updateComplete: Promise.resolve(), renderRoot: { querySelector: (selector) => selector === 'finance-loans' ? loans
      : selector === 'finance-subscriptions' ? subscriptions : record },
  }
  for (const [kind, item, tab] of [['loan', loan, 'debtors'], ['plan', plan, 'plans'], ['account', account, 'cards'], ['subscription', subscription, 'subscriptions']]) {
    await finance.navigateFromNotification.call(state, { kind, recordId: item.id, familyView: false })
    assert.equal(state.activeTab, tab)
  }
  assert.equal(loans.selectedId, loan.id)
  assert.equal(state.selectedPlan, plan)
  assert.equal(state.selectedCard, account)
  assert.equal(subscriptions.selectedSubscription, subscription)
  assert.equal(scrolled, true)
  await assert.rejects(finance.navigateFromNotification.call(state, { kind: 'loan', recordId: 999 }), /ya no está disponible/)
  await assert.rejects(finance.navigateFromNotification.call(state, { kind: 'loan', recordId: 2, familyView: true }), /otra vista/)
})

test('notification navigation errors remain visible in the dialog', async () => {
  const state = { updateComplete: Promise.resolve(), renderRoot: { querySelector: () => ({
    navigateFromNotification: async () => { throw new Error('Registro eliminado') },
  }) } }
  await inicio.navigateFromNotification.call(state, { kind: 'loan' })
  assert.equal(state.notificationError, 'Registro eliminado')
  assert.equal(state.showNotifications, true)
})

test('every new palette color has application, swatch, family and server validation definitions', async () => {
  const appearance = await readFile(new URL('../../src/inicio/appearance.css', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../../src/inicio/styles.css', import.meta.url), 'utf8')
  for (const id of ['cian', 'lima', 'coral', 'indigo', 'cafe']) {
    assert.ok(themes.some((theme) => theme.id === id))
    assert.ok(appearance.includes(`:host([data-theme="${id}"]) { --palette-hue: ${themeHues[id]};`))
    assert.ok(styles.includes(`.theme-option[data-color="${id}"] .theme-swatch`))
    assert.ok(accountThemeStyle({ ownerTheme: id }).includes(`hsl(${themeHues[id]}`))
    assert.ok(accountThemeStyle({ ownerTheme: id, ownerAppearance: 'night' }).includes(`hsl(${themeHues[id]}`))
  }
})
