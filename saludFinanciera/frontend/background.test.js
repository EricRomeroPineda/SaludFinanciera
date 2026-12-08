import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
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
  assert.equal(backgroundModes.stretched.size, '100% 100%')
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
  assert.equal(calls[0].url, '/api/auth/background?mode=centered')
  assert.equal(calls[0].options.method, 'POST')
  assert.ok(calls[0].options.body instanceof File)
  assert.equal(values.background.photo, photo)
  assert.equal(values.backgroundFile, null)
  await inicio.saveBackground.call(values)
  assert.equal(calls[1].options.method, 'PUT')
  assert.deepEqual(JSON.parse(calls[1].options.body), { mode: 'centered' })
  await inicio.saveBackground.call(values, true)
  assert.equal(calls[2].options.method, 'DELETE')
  assert.equal(values.background.photo, null)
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
  for (const [mode, settings] of Object.entries(backgroundModes)) {
    values.background = { photo, mode }
    inicio.updated.call(values, new Map([['background', null]]))
    assert.equal(properties.get('--user-background-image'), `url("${photo}")`)
    assert.equal(properties.get('--user-background-size'), settings.size)
    assert.equal(properties.get('--user-background-repeat'), settings.repeat)
    assert.equal(properties.get('--user-background-position'), settings.position)
  }
  values.background.photo = null
  inicio.updated.call(values, new Map([['background', null]]))
  assert.equal(properties.size, 0)
})
