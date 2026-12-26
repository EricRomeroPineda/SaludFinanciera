import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.customElements ||= { define() {} }
const { BusinessHome } = await import('./business-home.js')

function flatten(value) {
  return Array.isArray(value) ? value.map(flatten).join('')
    : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
      : value == null || typeof value === 'function' ? '' : String(value)
}

test('business home presents the two business types and updates the selected option', () => {
  const home = new BusinessHome()
  let markup = flatten(home.render())
  assert.match(markup, /Inversión clásica/)
  assert.match(markup, /Punto de venta/)
  assert.match(markup, /cuánto has vendido hasta el momento/)
  assert.doesNotMatch(markup, /Seleccionaste/)

  home.selectType('point-of-sale')
  markup = flatten(home.render())
  assert.match(markup, /aria-pressed=true/)
  assert.match(markup, /Seleccionaste <strong>Punto de venta<\/strong>/)
})
