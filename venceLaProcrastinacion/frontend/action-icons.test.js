import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionIcon, actionButtonContent, actionHelpRegion, ActionHelpController, actionIconStyles } from './action-icons.js'

const flatten = (value) => Array.isArray(value) ? value.map(flatten).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
    : value == null ? '' : String(value)

test('shared action icons are decorative, non-focusable SVGs with distinct semantic shapes', () => {
  const names = ['edit', 'trash', 'play', 'pause', 'stop', 'save', 'check', 'x', 'plus',
    'retry', 'calendar', 'left', 'right', 'up', 'down', 'help', 'eye', 'flag', 'shop']
  const shapes = names.map((name) => {
    const markup = flatten(actionIcon(name))
    assert.match(markup, /<svg class="action-icon"/)
    assert.ok(markup.includes(`data-icon=${name}`))
    assert.match(markup, /aria-hidden="true" focusable="false"/)
    assert.match(markup, /stroke="currentColor"/)
    assert.doesNotMatch(markup, /<title|role="img"|undefined/)
    return markup.match(/<(?:path|circle)[\s\S]*<\/svg>/)[0]
  })
  assert.equal(new Set(shapes).size, names.length)
})

test('module colors follow inherited light/dark scheme and SVG children never intercept drag/click targets', () => {
  const styles = actionIconStyles.cssText
  assert.match(styles, /button\.action-edit\s*\{\s*color: var\(--momentum-edit, light-dark\(#705200, #ffe082\)\)/)
  assert.match(styles, /button\.action-delete\s*\{\s*color: var\(--momentum-delete, light-dark\(#982f2b, #ffc9c4\)\)/)
  assert.match(styles, /button svg, button svg \*\s*\{\s*pointer-events: none;/)
  assert.doesNotMatch(styles.match(/button\.action-(?:edit|delete)\s*\{[^}]*\}/g).join(''), /background:|display: none/)
})

test('action content contains only a decorative icon and visually hidden name; help is a separate live region', () => {
  const content = flatten(actionButtonContent('stop', 'Finalizar solo temporizador'))
  assert.match(content, /data-icon=stop/)
  assert.match(content, /<span class="action-label">Finalizar solo temporizador<\/span>/)
  assert.equal(content.replace(/<svg[\s\S]*?<\/svg>|<span class="action-label">[\s\S]*?<\/span>/g, ''), '')
  assert.match(actionIconStyles.cssText, /\.action-label\s*\{[^}]*clip-path: inset\(50%\)/)
  assert.match(actionIconStyles.cssText, /button\[data-action-help\] \.action-icon\s*\{[^}]*margin: 0/)
  assert.match(flatten(actionHelpRegion()), /role="status" aria-live="polite" popover="manual" hidden/)
  assert.match(actionIconStyles.cssText, /max-width: min\(32rem, calc\(100vw - 16px\)\)/)
  assert.match(actionIconStyles.cssText, /overflow-wrap: anywhere/)
})

test('help responds to focus, hover and first touch click without swallowing the action; stays in viewport', async (t) => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    documentElement: { clientWidth: 320, clientHeight: 480 },
  } })
  t.after(() => {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
    else delete globalThis.document
  })
  let open = false
  const region = {
    id: 'action-help', hidden: true, style: {}, textContent: '',
    matches: (selector) => selector === ':popover-open' && open,
    showPopover: () => { open = true }, hidePopover: () => { open = false },
    getBoundingClientRect: () => ({ width: 250, height: 80 }),
  }
  const root = { querySelector: () => region }
  const listeners = new Map()
  const host = { renderRoot: root, addController() {}, addEventListener: (type, handler) => listeners.set(type, handler) }
  const controller = new ActionHelpController(host)
  const button = {
    title: 'Detiene el temporizador sin marcar la actividad terminada.', disabled: false, isConnected: true,
    matches: (selector) => selector === 'button[data-action-help]', getRootNode: () => root, contains: () => false,
    getBoundingClientRect: () => ({ top: 20, bottom: 64, left: 290 }),
  }
  const emit = (type, extra = {}) => listeners.get(type)({
    type, target: button, composedPath: () => [button, host],
    preventDefault: () => assert.fail('help must never prevent an action or require another tap'),
    stopPropagation: () => assert.fail('help must preserve click and drag propagation'), ...extra,
  })
  emit('focusin')
  assert.equal(region.textContent, button.title)
  assert.equal(region.hidden, false)
  assert.equal(open, true)
  assert.equal(region.style.left, '62px')
  assert.equal(region.style.top, '72px')
  emit('pointerover')
  emit('pointerout')
  assert.equal(region.hidden, false, 'keyboard focus keeps help visible')
  emit('keydown', { key: 'Escape' })
  assert.equal(region.hidden, true)
  emit('focusout')
  emit('click', { pointerType: 'touch' })
  assert.equal(region.hidden, false, 'one touch click both shows help and allows the original click')
  emit('focusout')
  await new Promise((resolve) => setTimeout(resolve, 180))
  assert.equal(region.hidden, true)
  emit('pointerover')
  emit('pointerout')
  emit('pointerover', { target: region, composedPath: () => [region, host] })
  await new Promise((resolve) => setTimeout(resolve, 180))
  assert.equal(region.hidden, false, 'help remains hoverable across the small pointer gap')
  emit('pointerout', { target: region, composedPath: () => [region, host] })
  await new Promise((resolve) => setTimeout(resolve, 180))
  assert.equal(region.hidden, true)
  button.getBoundingClientRect = () => ({ top: 440, bottom: 484, left: -20 })
  emit('focusin')
  assert.equal(region.style.top, '352px')
  assert.equal(region.style.left, '8px')
  button.disabled = true
  controller.hostUpdated()
  assert.equal(region.hidden, true)
  button.disabled = false
  emit('pointerover')
  controller.dismiss()
  assert.equal(region.hidden, true)
  emit('click', { pointerType: 'touch' })
  button.isConnected = false
  controller.hostUpdated()
  assert.equal(region.hidden, false, 'selection explanation survives the action replacing its button')
  emit('click', { target: { id: 'tab-overview' }, composedPath: () => [host] })
  assert.equal(region.hidden, true, 'navigation clears the previous selection explanation')
  button.isConnected = true
  emit('pointerover')
  controller.hostDisconnected()
  assert.equal(open, false)
  assert.equal(region.hidden, true)
  assert.equal(listeners.has('pointerdown'), false, 'drag pointer capture is never intercepted')
})

test('yellow and red labels meet 4.5:1 contrast on light/night button backgrounds across palette hues', () => {
  const luminance = (rgb) => rgb.map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0)
  const hexLuminance = (color) => luminance(color.match(/[a-f\d]{2}/gi).map((part) => parseInt(part, 16) / 255))
  const hslLuminance = (hue, saturation, lightness) => {
    const amplitude = saturation * Math.min(lightness, 1 - lightness)
    return luminance([0, 8, 4].map((offset) => {
      const channel = (offset + hue / 30) % 12
      return lightness - amplitude * Math.max(-1, Math.min(channel - 3, 9 - channel, 1))
    }))
  }
  const colors = [...actionIconStyles.cssText.matchAll(/light-dark\((#[a-f\d]{6}), (#[a-f\d]{6})\)/g)]
  assert.equal(colors.length, 2)
  for (const [, light, dark] of colors) {
    for (const [color, saturation, lightness] of [[light, .54, .87], [dark, .48, .24], [dark, .05, .24]]) {
      const foreground = hexLuminance(color)
      for (let hue = 0; hue < 360; hue++) {
        const background = hslLuminance(hue, saturation, lightness)
        const ratio = (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05)
        assert.ok(ratio >= 4.5, `${color} on hue ${hue}: ${ratio.toFixed(2)}:1`)
      }
    }
  }
})
