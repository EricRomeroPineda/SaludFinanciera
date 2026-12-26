import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { backgroundModes } from '../../shared/background.js'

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
const photo = '/api/background-photo/7/ana@example.com/11111111-1111-4111-8111-111111111111.webp'
function text(value) {
  if (Array.isArray(value)) return value.map(text).join('')
  if (value?.strings) return value.strings.reduce((output, part, index) => output + part + text(value.values[index]), '')
  return value == null || typeof value === 'function' || typeof value === 'object' ? '' : String(value)
}
function state() {
  return { user: { id: 7, emailVerified: 1 }, backgroundVersion: 1, background: { photo: null, mode: 'stretched' },
    backgroundMode: 'stretched', backgroundPreview: '', clearBackgroundDraft: inicio.clearBackgroundDraft }
}

test('background controls offer the three presentation modes and restrict uploads to verified users', () => {
  const values = state()
  values.backgroundPreview = photo
  for (const mode of Object.keys(backgroundModes)) {
    values.backgroundMode = mode
    const markup = text(inicio.renderBackgroundControls.call(values))
    for (const label of ['Mosaico', 'Centrado', 'Extendido']) assert.ok(markup.includes(label))
    assert.match(markup, /Guardar fondo/)
    assert.match(markup, /Quitar foto y usar color/)
    assert.match(markup, /Vista previa/)
  }
  values.user.emailVerified = 0
  assert.match(text(inicio.renderBackgroundControls.call(values)), /Verifica tu correo en Mi perfil/)
  assert.equal(backgroundModes.mosaic.repeat, 'repeat')
  assert.equal(backgroundModes.centered.size, 'auto')
  assert.equal(backgroundModes.stretched.size, 'cover')
})

test('extended background uses the live viewport instead of the full scrollable page', async () => {
  const styles = await readFile(new URL('../../src/inicio/appearance.css', import.meta.url), 'utf8')
  assert.match(styles, /isolation: isolate/)
  const layer = styles.match(/:host::before \{([^}]+)\}/)[1]
  assert.match(layer, /position: fixed/)
  assert.match(layer, /inset: 0/)
  assert.match(layer, /height: 100dvh/)
  assert.match(layer, /pointer-events: none/)
  assert.match(layer, /background-size: var\(--user-background-size, auto\)/)
  assert.equal(backgroundModes.stretched.size, 'cover')
  assert.equal(backgroundModes.stretched.position, 'center')
  assert.equal(backgroundModes.stretched.repeat, 'no-repeat')
})

test('opacity has a bounded slider, live preview and persists without uploading a new photo', async (t) => {
  const values = state()
  values.background = { photo, mode: 'centered', opacity: 92 }
  values.backgroundPreview = photo
  values.backgroundMode = 'centered'
  values.backgroundOpacity = 75
  const markup = text(inicio.renderBackgroundControls.call(values))
  assert.match(markup, /Opacidad de las tarjetas · 75%/)
  assert.match(markup, /type="range" min="60" max="100"/)
  const properties = new Map()
  values.style = { setProperty: (key, value) => properties.set(key, value) }
  inicio.updated.call(values, new Map([['backgroundOpacity', 92]]))
  assert.equal(properties.get('--photo-panel-opacity'), '75%')
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.method, 'PUT')
    assert.deepEqual(JSON.parse(options.body), { mode: 'centered', opacity: 75, imageOpacity: 20 })
    return new Response(JSON.stringify({ photo, mode: 'centered', opacity: 75 }))
  })
  await inicio.saveBackground.call(values)
  assert.equal(values.background.opacity, 75)
})

test('background uploads save the raw file, mode changes reuse it and delete restores the color', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    return new Response(JSON.stringify({ photo: options.method === 'DELETE' ? null : photo, mode: 'centered' }))
  })
  const values = state()
  values.backgroundFile = new File(['image'], 'background.png', { type: 'image/png' })
  values.backgroundMode = 'centered'
  await inicio.saveBackground.call(values)
  assert.equal(calls[0].url, '/api/auth/background?section=menu&mode=centered&opacity=92&imageOpacity=20')
  assert.equal(calls[0].options.method, 'POST')
  assert.ok(calls[0].options.body instanceof File)
  assert.equal(values.background.photo, photo)
  assert.equal(values.backgroundFile, null)
  await inicio.saveBackground.call(values)
  assert.equal(calls[1].options.method, 'PUT')
  assert.deepEqual(JSON.parse(calls[1].options.body), { mode: 'centered', opacity: 92, imageOpacity: 20 })
  await inicio.saveBackground.call(values, true)
  assert.equal(calls[2].options.method, 'DELETE')
  assert.equal(values.background.photo, null)
})

test('image opacity previews endpoints, saves independently and restores on closing without saving', async (t) => {
  const values = state()
  values.background = { photo, mode: 'stretched', opacity: 92, imageOpacity: 20 }
  values.backgroundPreview = photo
  const properties = new Map()
  values.style = { setProperty: (key, value) => properties.set(key, value) }
  for (const value of [0, 55, 100]) {
    values.backgroundImageOpacity = value
    const markup = text(inicio.renderBackgroundControls.call(values))
    assert.match(markup, new RegExp(`Opacidad de la imagen de fondo · ${value}%`))
    assert.match(markup, /type="range" min="0" max="100"/)
    inicio.updated.call(values, new Map([['backgroundImageOpacity', 20]]))
    assert.equal(properties.get('--photo-image-veil'), `${100 - value}%`)
    assert.equal(properties.has('--photo-panel-opacity'), false)
  }
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.method, 'PUT')
    assert.deepEqual(JSON.parse(options.body), { mode: 'stretched', opacity: 92, imageOpacity: 100 })
    return new Response(JSON.stringify({ photo, mode: 'stretched', opacity: 92, imageOpacity: 100 }))
  })
  await inicio.saveBackground.call(values)
  assert.equal(values.background.imageOpacity, 100)
  values.backgroundImageOpacity = 0
  values.showThemePicker = false
  values.renderRoot = { querySelector: () => null }
  inicio.updated.call(values, new Map([['showThemePicker', true], ['backgroundImageOpacity', 100]]))
  assert.equal(values.backgroundImageOpacity, 100)
  assert.equal(properties.get('--photo-image-veil'), '0%')
})

test('uploads and presentation changes target the current section, including a separate profile background', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    return new Response(JSON.stringify({ photo, mode: 'centered' }))
  })
  const values = state()
  const section = Object.getOwnPropertyDescriptor(inicio, 'backgroundSection').get
  Object.defineProperty(values, 'backgroundSection', { get: () => section.call(values) })
  for (const [activeSection, activeTab, target] of [
    ['menu', 'overview', 'menu'], ['finance', 'overview', 'finance'], ['finance', 'cards', 'finance'],
    ['finance', 'profile', 'profile'], ['storage', 'overview', 'storage'],
  ]) {
    Object.assign(values, { activeSection, activeTab })
    await inicio.loadBackground.call(values)
    assert.equal(calls.at(-1), `/api/auth/background?section=${target}`)
    await inicio.saveBackground.call(values)
    assert.equal(calls.at(-1), `/api/auth/background?section=${target}`)
  }
})

test('changing section clears the previous image and uncommitted draft before loading the new background', () => {
  const values = state()
  Object.assign(values, { activeSection: 'storage', activeTab: 'overview', loadedBackgroundSection: 'menu',
    background: { photo, mode: 'centered' }, backgroundPreview: 'draft', backgroundFile: {},
    showThemePicker: true, style: { removeProperty() {} }, removeAttribute() {} })
  Object.defineProperty(values, 'backgroundSection', {
    get: () => Object.getOwnPropertyDescriptor(inicio, 'backgroundSection').get.call(values),
  })
  let requestedSection
  values.loadBackground = () => { requestedSection = values.backgroundSection }
  inicio.updated.call(values, new Map([['activeSection', 'menu']]))
  assert.equal(values.background.photo, null)
  assert.equal(values.backgroundFile, null)
  assert.equal(values.backgroundPreview, '')
  assert.equal(values.showThemePicker, false)
  assert.equal(requestedSection, 'storage')
})

test('failed saves preserve the selected draft and restored settings cannot leak across user sessions', async (t) => {
  const values = state()
  const file = new File(['image'], 'background.png', { type: 'image/png' })
  values.backgroundFile = file
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: 'Sin conexión' }), { status: 503 }))
  await inicio.saveBackground.call(values)
  assert.equal(values.backgroundFile, file)
  assert.equal(values.backgroundError, 'Sin conexión')
  assert.equal(values.backgroundBusy, false)
  let release
  t.mock.method(globalThis, 'fetch', () => new Promise((resolve) => { release = resolve }))
  const pending = inicio.loadBackground.call(values)
  values.backgroundVersion++
  release(new Response(JSON.stringify({ photo, mode: 'mosaic' })))
  await pending
  assert.equal(values.background.photo, null)
})

test('unsupported files preserve the current draft and object URLs are released on close', (t) => {
  const values = state()
  values.backgroundPreview = 'blob:old-draft'
  let revoked
  t.mock.method(URL, 'revokeObjectURL', (url) => { revoked = url })
  inicio.selectBackground.call(values, { currentTarget: { files: [new File(['image'], 'bad.txt', { type: 'text/plain' })] } })
  assert.equal(values.backgroundPreview, 'blob:old-draft')
  assert.match(values.backgroundError, /hasta 5 MB/)
  inicio.clearBackgroundDraft.call(values)
  assert.equal(revoked, 'blob:old-draft')
})

test('saved background modes are applied to the actual page and removing the photo restores the palette', () => {
  const properties = new Map()
  const values = state()
  values.style = { setProperty: (key, value) => properties.set(key, value), removeProperty: (key) => properties.delete(key) }
  let photoBackground = false
  values.setAttribute = (name) => { if (name === 'data-photo-background') photoBackground = true }
  values.removeAttribute = (name) => { if (name === 'data-photo-background') photoBackground = false }
  for (const [mode, settings] of Object.entries(backgroundModes)) {
    values.background = { photo, mode }
    inicio.updated.call(values, new Map([['background', null]]))
    assert.equal(properties.get('--user-background-image'), `url("${photo}")`)
    assert.equal(properties.get('--user-background-size'), settings.size)
    assert.equal(properties.get('--user-background-repeat'), settings.repeat)
    assert.equal(properties.get('--user-background-position'), settings.position)
    assert.equal(photoBackground, true)
  }
  values.background.photo = null
  inicio.updated.call(values, new Map([['background', null]]))
  assert.equal(properties.size, 0)
  assert.equal(photoBackground, false)
})

test('photo backgrounds protect text with a veil and translucent panel backgrounds, not element opacity', async () => {
  const appearance = await readFile(new URL('../../src/inicio/appearance.css', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../../src/inicio/styles.css', import.meta.url), 'utf8')
  assert.match(appearance, /var\(--page\) var\(--photo-image-veil, 80%\), transparent/)
  assert.match(appearance, /prefers-reduced-transparency: reduce/)
  assert.match(styles, /:host-context\(\[data-photo-background\]\)/)
  assert.match(styles, /var\(--surface\) var\(--photo-panel-opacity, 92%\), transparent/)
  assert.match(styles, /backdrop-filter: var\(--photo-panel-blur/)
  const scopedStyles = styles.slice(styles.indexOf(':host([data-photo-background])'))
  assert.doesNotMatch(scopedStyles, /(?:^|\s)opacity\s*:/)
  assert.match(scopedStyles, /dialog, .period-popup/)
})

test('open month and year pickers raise their parent above cards with backdrop filters', async () => {
  const styles = await readFile(new URL('./styles.css', import.meta.url), 'utf8')
  const period = styles.match(/\.overview-period \{([^}]+)\}/)[1]
  assert.match(period, /position: relative/)
  assert.match(period, /overflow: visible/)
  const raised = styles.match(/\.overview-period:has\(\.period-picker\[open\]\) \{([^}]+)\}/)[1]
  assert.match(raised, /z-index: 6/)
  assert.match(styles, /\.period-popup \{[^}]*position: absolute; z-index: 5;/)
})
