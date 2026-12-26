import assert from 'node:assert/strict'
import { test } from 'node:test'

let Component
globalThis.customElements = { define: (_, component) => { Component = component } }
await import('../../src/inicio/photo-editor.js')
const methods = Component.prototype

test('circular crop covers the output at every rotation, zoom and position limit', () => {
  for (const [width, height] of [[1000, 500], [500, 1000], [600, 600]]) {
    for (const angle of [0, 90, 180, 270]) {
      for (const zoom of [1, 4]) {
        for (const position of [-100, 100]) {
          let translation
          let scaling
          let rotation
          const context = {
            clearRect() {}, save() {}, restore() {},
            translate(...args) { translation = args },
            rotate(value) { rotation = value },
            scale(...args) { scaling = args },
            drawImage(image, x, y) {
              assert.equal(x, -image.naturalWidth / 2)
              assert.equal(y, -image.naturalHeight / 2)
            },
          }
          methods.draw.call({
            renderRoot: { querySelector: () => ({ width: 600, height: 600, getContext: () => context }) },
            image: { naturalWidth: width, naturalHeight: height },
            angle, zoom, positionX: position, positionY: position, flipX: true, flipY: false,
          })
          assert.ok(scaling[0] < 0 && scaling[1] > 0)
          assert.equal(rotation, angle * Math.PI / 180)
          const outputWidth = (angle % 180 ? height : width) * Math.abs(scaling[0])
          const outputHeight = (angle % 180 ? width : height) * scaling[1]
          assert.ok(translation[0] - outputWidth / 2 <= 0)
          assert.ok(translation[0] + outputWidth / 2 >= 600)
          assert.ok(translation[1] - outputHeight / 2 <= 0)
          assert.ok(translation[1] + outputHeight / 2 >= 600)
        }
      }
    }
  }
})

test('reset restores all transforms without replacing the selected image', () => {
  const image = {}
  const state = { image, zoom: 4, angle: 90, flipX: true, flipY: true, positionX: 100, positionY: -100 }
  methods.reset.call(state)
  assert.deepEqual(state, { image, zoom: 1, angle: 0, flipX: false, flipY: false, positionX: 0, positionY: 0 })
})

test('selection rejects unsupported files and files over five megabytes without discarding the draft', async () => {
  for (const file of [{ type: 'text/html', size: 10 }, { type: 'image/png', size: 5 * 1024 * 1024 + 1 }]) {
    const state = { source: 'existing-draft', load: () => assert.fail('Must reject before decoding') }
    const target = { files: [file], value: 'file' }
    await methods.select.call(state, { target })
    assert.match(state.error, /hasta 5 MB/)
    assert.equal(state.source, 'existing-draft')
    assert.equal(target.value, '')
  }
})

test('failed decoding reports an error instead of applying an unreadable image', async (t) => {
  const previous = globalThis.Image
  t.after(() => {
    if (previous === undefined) delete globalThis.Image
    else globalThis.Image = previous
  })
  globalThis.Image = function () {
    this.decode = async () => { throw new Error('Decode failed') }
  }
  const state = {}
  await methods.load.call(state, 'bad-image')
  assert.match(state.error, /No se pudo abrir la imagen/)
  assert.equal(state.image, undefined)
  assert.equal(state.busy, false)
})

function text(value) {
  if (Array.isArray(value)) return value.map(text).join('')
  if (value?.strings) return value.strings.reduce((output, part, index) => output + part + text(value.values[index]), '')
  return value == null || typeof value === 'function' ? '' : String(value)
}

test('card editor keeps the profile tools, uses square cropping and previews the actual 80px card size', () => {
  const markup = text(methods.render.call({ variant: 'card', label: 'Viaje', zoom: 1, restorePhoto() {} }))
  assert.match(markup, /Ajustar imagen de Viaje/)
  assert.match(markup, /class=square width=600 height=600/)
  assert.match(markup, /id="card-preview" class=square width=80 height=80/)
  assert.match(markup, /Zoom/)
  assert.match(markup, /Posición horizontal/)
  assert.match(markup, /Posición vertical/)
  assert.match(markup, /Girar 90°/)
  assert.match(markup, /Usar imagen del administrador/)
  assert.match(markup, /Guardar imagen/)
  assert.match(text(methods.render.call({ zoom: 1 })), /Ajustar foto de perfil/)
})

test('business images can restore their default icon without referring to the admin catalogue', () => {
  const markup = text(methods.render.call({
    variant: 'card', label: 'Mi negocio', zoom: 1, restorePhoto() {}, restoreLabel: 'Usar icono predeterminado',
  }))
  assert.match(markup, /Usar icono predeterminado/)
  assert.doesNotMatch(markup, /Usar imagen del administrador/)
})

test('failed card uploads keep the adjustment open for retry and do not emit profile events', async () => {
  const blob = new Blob(['webp'], { type: 'image/webp' })
  let closed = false
  let attempts = 0
  const canvas = { toBlob: (callback) => callback(blob) }
  const state = {
    variant: 'card', image: {}, generation: 1, busy: false,
    draw() {}, dispatchEvent() { assert.fail('Must not emit profile events') },
    renderRoot: { querySelector: (selector) => selector === 'canvas' ? canvas : { close() { closed = true } } },
    savePhoto: async (saved) => { assert.equal(saved, blob); attempts++; if (attempts === 1) throw new Error('Sin conexión') },
  }
  await methods.apply.call(state)
  assert.equal(closed, false)
  assert.equal(state.busy, false)
  assert.equal(state.error, 'Sin conexión')
  assert.ok(state.image)
  await methods.apply.call(state)
  assert.equal(closed, true)
  assert.equal(attempts, 2)
})

test('the card preview renders the same cropped canvas at its actual displayed size', () => {
  const context = {
    clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, drawImage() {},
  }
  let previewDraw
  const canvas = { width: 600, height: 600, getContext: () => context }
  const preview = { width: 80, height: 80, getContext: () => ({
    clearRect() {}, drawImage(...args) { previewDraw = args },
  }) }
  methods.draw.call({
    variant: 'card', image: { naturalWidth: 1200, naturalHeight: 800 }, angle: 90,
    zoom: 2, positionX: 25, positionY: -25, flipX: false, flipY: false,
    renderRoot: { querySelector: (selector) => selector === 'canvas' ? canvas : preview },
  })
  assert.deepEqual(previewDraw, [canvas, 0, 0, 80, 80])
})

test('rectangle selection uses matching 3:2 output and preview without a CSS square constraint', () => {
  const markup = text(methods.render.call({ variant: 'card', shape: 'rectangle', zoom: 1 }))
  assert.match(markup, /Formato de la imagen/)
  assert.match(markup, /Cuadrado · 1:1/)
  assert.match(markup, /Rectángulo horizontal · 3:2/)
  assert.match(markup, /class=rectangle width=900 height=600/)
  assert.match(markup, /id="card-preview" class=rectangle width=120 height=80/)
  const styles = Component.styles.cssText
  assert.match(styles, /canvas\.square \{ aspect-ratio: 1 \/ 1;/)
  assert.match(styles, /canvas\.rectangle \{ aspect-ratio: 3 \/ 2;/)
  assert.match(styles, /\.card-preview canvas\.rectangle \{ flex: 0 0 120px; width: 120px; height: 80px; aspect-ratio: 3 \/ 2;/)
})

test('card opening fits the whole image and centers using both canvas dimensions at every rotation', () => {
  for (const [outputWidth, outputHeight] of [[600, 600], [900, 600]]) {
    for (const [width, height] of [[1200, 800], [800, 1200]]) {
      for (const angle of [0, 90, 180, 270]) {
        let translation
        let scale
        const context = {
          clearRect() {}, save() {}, restore() {}, rotate() {}, drawImage() {},
          translate(...args) { translation = args },
          scale(x) { scale = x },
        }
        methods.draw.call({
          variant: 'card', image: { naturalWidth: width, naturalHeight: height }, angle,
          zoom: 1, positionX: 0, positionY: 0, flipX: false, flipY: false,
          renderRoot: { querySelector: (selector) => selector === 'canvas'
            ? { width: outputWidth, height: outputHeight, getContext: () => context } : null },
        })
        assert.deepEqual(translation, [outputWidth / 2, outputHeight / 2])
        assert.ok((angle % 180 ? height : width) * scale <= outputWidth)
        assert.ok((angle % 180 ? width : height) * scale <= outputHeight)
      }
    }
  }
})
