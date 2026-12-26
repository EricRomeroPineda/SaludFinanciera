import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.customElements ||= { define() {} }
const { BusinessHome } = await import('./business-home.js')

function flatten(value) {
  return Array.isArray(value) ? value.map(flatten).join('')
    : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
      : value == null || typeof value === 'function' ? '' : String(value)
}

test('business home starts empty and business types appear only in the registration form', () => {
  const home = new BusinessHome()
  home.loading = false
  let markup = flatten(home.render())
  assert.match(markup, /Aún no tienes negocios registrados/)
  assert.match(markup, /Agregar negocio/)
  assert.doesNotMatch(markup, /<article|Inversión clásica|Punto de venta|<form/)
  home.formOpen = true
  markup = flatten(home.render())
  assert.match(markup, /Inversión clásica/)
  assert.match(markup, /Punto de venta/)
  assert.match(markup, /Nombre del negocio/)
  assert.match(markup, /Cuenta exclusiva del negocio/)
  assert.match(markup, /Usar una cuenta de mi usuario/)
  assert.match(markup, /<photo-editor variant="card"/)
  home.moneyMode = 'personal'
  home.accounts = [{ id: 12, name: 'Mi débito', type: 'Débito' }]
  markup = flatten(home.render())
  assert.match(markup, /value=12>Mi débito/)
  assert.match(markup, /sin modificar su saldo/)
  home.moneyMode = 'business'
  assert.match(flatten(home.render()), /saldo inicial de \$0\.00/)
})

test('business list shows only saved businesses, their account and the shared image component', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    businesses: [{ id: 1, name: 'Mi tienda', type: 'point-of-sale', accountId: 12, accountName: 'Mi débito', balance: '123.50' }],
    accounts: [{ id: 12, name: 'Mi débito' }], canCustomizeImage: true,
  })))
  const home = new BusinessHome()
  await home.load()
  const markup = flatten(home.render())
  assert.match(markup, /Mi tienda/)
  assert.match(markup, /Cuenta del usuario: Mi débito/)
  assert.match(markup, /\$123\.50/)
  assert.match(markup, /<card-catalog-image[\s\S]*\.relation=business/)
  assert.equal(home.canCustomizeImage, true)
})

test('failed registration preserves the form and does not add a fictitious business', async (t) => {
  t.mock.method(globalThis, 'FormData', function () {
    return { get: (key) => ({ name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'personal', accountId: '12' })[key] }
  })
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.deepEqual(JSON.parse(options.body), {
      name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'personal', accountId: '12',
    })
    return new Response(JSON.stringify({ error: 'No se pudo registrar' }), { status: 503 })
  })
  const home = new BusinessHome()
  home.moneyMode = 'personal'
  home.formOpen = true
  await home.saveBusiness({ preventDefault() {}, currentTarget: {} })
  assert.equal(home.error, 'No se pudo registrar')
  assert.equal(home.formOpen, true)
  assert.deepEqual(home.businesses, [])
  assert.equal(home.saving, false)
})

test('successful registration reloads saved businesses and closes the form', async (t) => {
  t.mock.method(globalThis, 'FormData', function () {
    return { get: (key) => ({ name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' })[key] }
  })
  const methods = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    methods.push(options.method || 'GET')
    return new Response(JSON.stringify(options.method === 'POST' ? { id: 1 } : {
      businesses: [{ id: 1, name: 'Mi tienda', type: 'point-of-sale', accountId: null, balance: '0.00' }],
      accounts: [], canCustomizeImage: false,
    }))
  })
  const home = new BusinessHome()
  home.moneyMode = 'business'
  home.formOpen = true
  await home.saveBusiness({ preventDefault() {}, currentTarget: {} })
  assert.deepEqual(methods, ['POST', 'GET'])
  assert.equal(home.formOpen, false)
  assert.equal(home.businesses.length, 1)
  assert.equal(home.notice, 'Negocio registrado.')
})

test('the edited image remains a draft until it is submitted with the business', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'FileReader')
  Object.defineProperty(globalThis, 'FileReader', {
    configurable: true,
    value: class {
      readAsDataURL(blob) {
        assert.equal(blob.type, 'image/webp')
        this.result = 'data:image/webp;base64,d2VicA=='
        this.onload()
      }
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'FileReader', original)
    else delete globalThis.FileReader
  })
  t.mock.method(globalThis, 'FormData', function () {
    return { get: (key) => ({ name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' })[key] }
  })
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    requests++
    if (options.method === 'POST') {
      assert.equal(JSON.parse(options.body).image, 'd2VicA==')
      return new Response(JSON.stringify({ id: 9 }))
    }
    return new Response(JSON.stringify({ businesses: [], accounts: [], canCustomizeImage: true }))
  })
  const home = new BusinessHome()
  home.renderRoot = { querySelector: () => ({ shape: 'rectangle' }) }
  home.setImage(new Blob(['webp'], { type: 'image/webp' }))
  assert.equal(home.imageShape, 'rectangle')
  assert.ok(home.imagePreview.startsWith('blob:'))
  assert.equal(requests, 0)
  await home.saveBusiness({ preventDefault() {}, currentTarget: {} })
  assert.equal(requests, 2)
  assert.equal(home.imagePreview, '')
  assert.equal(home.imageBlob, null)
})

test('loading errors stay visible instead of presenting an empty success state', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ error: 'Base de datos no disponible' }), { status: 503 }))
  const home = new BusinessHome()
  await home.load()
  const markup = flatten(home.render())
  assert.match(markup, /role="alert">Base de datos no disponible/)
  assert.doesNotMatch(markup, /Aún no tienes negocios registrados/)
  assert.match(markup, /Reintentar/)
})
