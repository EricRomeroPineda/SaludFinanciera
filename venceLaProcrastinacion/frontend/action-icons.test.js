import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionIcon, actionIconStyles } from './action-icons.js'

const flatten = (value) => Array.isArray(value) ? value.map(flatten).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
    : value == null ? '' : String(value)

test('shared action icons are decorative, non-focusable SVGs with distinct semantic shapes', () => {
  const names = ['edit', 'trash', 'play', 'pause', 'stop', 'save', 'check', 'x', 'plus',
    'retry', 'calendar', 'left', 'right', 'up', 'down', 'help']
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
  assert.doesNotMatch(styles, /background:|display: none/)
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
