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
    accounts: [], items: [{ id: 8, name: 'Ana', type: 'me_deben', principal: 100, remaining: 50,
      commitmentDate: '2020-01-01', communicationEnabled: 1, whatsAppPhone: '525512345678' }],
  }
  const markup = text(loans.render.call(state))
  assert.match(markup, /https:\/\/wa.me\/525512345678\?text=/)
  assert.match(markup, /target="_blank" rel="noopener noreferrer"/)
  assert.match(markup, /el compromiso está vencido/)
  assert.doesNotMatch(text(loans.render.call({ ...state, familyView: true })), /https:\/\/wa.me|el compromiso está vencido/)
  assert.doesNotMatch(text(loans.render.call({ ...state, items: [{ ...state.items[0], remaining: 0 }] })), /el compromiso está vencido/)
})
