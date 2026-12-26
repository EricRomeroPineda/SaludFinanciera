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

const deletionPreview = (changes = {}) => ({
  id: 9, name: 'Mi tienda', type: 'point-of-sale', accountId: null,
  accountName: null, balance: '125.50', profit: null,
  historyNote: 'Todavía no se registran ventas, inversiones ni movimientos propios del negocio; no se pueden calcular ganancias.',
  ...changes,
})

test('opening a business exposes deletion with two choices and an explicit financial warning', () => {
  const home = new BusinessHome()
  home.loading = false
  const business = deletionPreview()
  home.businesses = [business]
  assert.match(flatten(home.render()), /Gestionar negocio: Mi tienda/)
  assert.doesNotMatch(flatten(home.render()), /Abrir negocio/)
  assert.match(flatten(home.render()), /class="danger delete-business"/)
  home.openBusiness(business)
  assert.match(flatten(home.render()), /Eliminar negocio/)
  home.deletionPreview = business
  let markup = flatten(home.render())
  assert.match(markup, /Transferir a cuenta personal y descargar reporte/)
  assert.match(markup, /Eliminar sin conservar registros/)
  assert.match(markup, /Ganancias: no disponibles/)
  assert.match(markup, /Escribe aceptar para confirmar la eliminación/)
  assert.match(markup, /pattern="aceptar"/)
  home.deletionMode = 'discard'
  assert.match(flatten(home.render()), /Se descartará el saldo de \$125\.50 sin transferirlo/)
  home.deletionMode = 'transfer'
  home.accounts = [
    { id: 12, name: 'Mi débito', type: 'Débito' },
    { id: 13, name: 'Mi crédito', type: 'Crédito' },
  ]
  markup = flatten(home.render())
  assert.match(markup, /Mi débito/)
  assert.doesNotMatch(markup, /Mi crédito/)
  assert.match(markup, /Descargar reporte/)
  home.closeBusiness()
  assert.equal(home.deletionPreview, null)
  assert.equal(home.activeBusinessId, null)
})

test('business cards place the trash action and type icon separately from the custom image', () => {
  const home = new BusinessHome()
  home.loading = false
  for (const [type, icon, label] of [
    ['classic-investment', '📈', 'Inversión clásica'],
    ['point-of-sale', '🧾', 'Punto de venta'],
  ]) {
    const markup = flatten(home.renderBusiness(deletionPreview({ type })))
    assert.match(markup, /aria-label=Eliminar negocio: Mi tienda/)
    assert.match(markup, /class="danger delete-business"/)
    assert.match(markup, /<card-catalog-image/)
    assert.match(markup, /class="business-type-icon" aria-hidden="true"/)
    assert.ok(markup.includes(`>${icon}</span>`))
    assert.ok(markup.includes(`<span>${label}</span>`))
    assert.ok(markup.indexOf('delete-business') < markup.indexOf('<h2>'))
    assert.match(markup, /class="card-top"/)
    assert.doesNotMatch(markup, /Abrir negocio/)
  }
  const styles = String(BusinessHome.styles)
  assert.match(styles, /\.card-top\s*\{[^}]*justify-content: space-between; align-items: flex-start;/)
  assert.match(styles, /\.business-type\s*\{[^}]*align-items: center;/)
  assert.doesNotMatch(styles, /\.delete-business\s*\{[^}]*position: absolute/)
  assert.doesNotMatch(styles, /article:has\(card-catalog-image\[loaded\]\)/)
})

test('clicking the card opens a white workspace with an emphasized name and exclusive account details', () => {
  const home = new BusinessHome()
  home.loading = false
  const business = deletionPreview()
  home.businesses = [business]
  home.handleCardClick({ composedPath: () => [{ tagName: 'P' }, { tagName: 'ARTICLE' }] }, business)
  assert.equal(home.activeBusinessId, 9)
  const markup = flatten(home.render())
  assert.match(markup, /class="business-workspace"/)
  assert.match(markup, /Gestión de negocio/)
  assert.match(markup, /class="workspace-name">Mi tienda/)
  assert.match(markup, /Detalle de la cuenta/)
  assert.match(markup, /Apartado independiente/)
  assert.match(markup, /Saldo exclusivo del negocio/)
  assert.match(markup, /class="business-navigation"[\s\S]*slot name="main-menu"[\s\S]*← Volver a mis negocios/)
  assert.doesNotMatch(markup, /class="businesses"|Agregar negocio|Abrir negocio/)
  assert.match(String(BusinessHome.styles), /\.business-workspace\s*\{[^}]*background: #fff;/)
})

test('personal workspace shows the registered account and distinguishes its shared balance', () => {
  const home = new BusinessHome()
  home.accounts = [{ id: 12, name: 'Mi débito', type: 'Débito' }]
  const markup = flatten(home.renderWorkspace(deletionPreview({ accountId: 12, accountName: 'Mi débito' })))
  assert.match(markup, /Cuenta personal vinculada/)
  assert.match(markup, /Mi débito/)
  assert.match(markup, /Débito/)
  assert.match(markup, /Saldo de la cuenta personal/)
  assert.match(markup, /no es un saldo separado ni exclusivo/)
})

test('card clicks do not hijack deletion, image editing, or a busy registration form', () => {
  const home = new BusinessHome()
  home.loading = false
  for (const tagName of ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A', 'PHOTO-EDITOR']) {
    home.handleCardClick({ composedPath: () => [{ tagName }, { tagName: 'ARTICLE' }] }, deletionPreview())
    assert.equal(home.activeBusinessId, null)
  }
  home.formOpen = true
  home.openBusiness(deletionPreview())
  assert.equal(home.activeBusinessId, null)
})

test('linked personal accounts are explicitly preserved in both deletion choices', () => {
  const home = new BusinessHome()
  home.deletionPreview = deletionPreview({ accountId: 12, accountName: 'Mi débito' })
  for (const mode of ['transfer', 'discard']) {
    home.deletionMode = mode
    const markup = flatten(home.renderDeletion())
    assert.match(markup, /NO se eliminarán/)
    assert.doesNotMatch(markup, /name="accountId"/)
    assert.doesNotMatch(markup, /Se descartará el saldo/)
  }
})

test('deletion confirmation uses a red native modal and focuses the safe cancel action', () => {
  const home = new BusinessHome()
  home.deletionPreview = deletionPreview()
  const markup = flatten(home.renderDeletion())
  assert.match(markup, /<dialog class="delete-modal" aria-labelledby="delete-business-heading"/)
  assert.match(markup, /aria-describedby="delete-business-warning"/)
  assert.match(markup, /autofocus[^>]*>Cancelar/)
  const styles = String(BusinessHome.styles)
  assert.match(styles, /\.delete-modal\s*\{[^}]*background: #fff1f1;/)
  assert.match(styles, /\.delete-modal::backdrop/)
  let opened = 0
  let closed = 0
  const dialog = { open: false, showModal() { opened++; this.open = true }, close() { closed++ } }
  home.renderRoot = { querySelector: () => dialog }
  home.updated(new Map([['deletionPreview', null]]))
  assert.equal(opened, 1)
  home.updated(new Map([['deletionPreview', null]]))
  assert.equal(opened, 1)
  home.saving = true
  home.closeDeletion()
  assert.equal(closed, 0)
  assert.ok(home.deletionPreview)
  home.saving = false
  home.closeDeletion()
  assert.equal(closed, 1)
  assert.equal(home.deletionPreview, null)
})

test('permanent deletion is enabled only with a fully valid form and the required report', () => {
  const home = new BusinessHome()
  let valid = false
  home.renderRoot = { querySelector: () => ({ checkValidity: () => valid }) }
  home.deletionPreview = deletionPreview()
  assert.equal(home.deletionValid, false)
  home.updateDeletionValidity()
  assert.equal(home.deletionValid, false)
  home.deletionMode = 'discard'
  home.updateDeletionValidity()
  assert.equal(home.deletionValid, false)
  valid = true
  home.updateDeletionValidity()
  assert.equal(home.deletionValid, true)
  valid = false
  home.updateDeletionValidity()
  assert.equal(home.deletionValid, false)
  valid = true
  home.deletionMode = 'transfer'
  home.updateDeletionValidity()
  assert.equal(home.deletionValid, false)
  home.reportDownloaded = true
  home.updateDeletionValidity()
  assert.equal(home.deletionValid, true)
  home.saving = true
  home.updateDeletionValidity()
  assert.equal(home.deletionValid, false)
})

test('deletion preview bypasses cache and ignores a response after leaving the business', async (t) => {
  let finish
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(path, '/api/businesses/9/deletion-preview')
    assert.equal(options.cache, 'no-store')
    return new Promise((resolve) => { finish = resolve })
  })
  const home = new BusinessHome()
  home.activeBusinessId = 9
  const pending = home.openDeletion()
  home.closeBusiness()
  finish(new Response(JSON.stringify(deletionPreview())))
  await pending
  assert.equal(home.deletionPreview, null)
  assert.equal(home.previewLoading, false)
})

test('discard sends explicit confirmation and the displayed balance before removing the business', async (t) => {
  t.mock.method(globalThis, 'FormData', function () {
    return { get: (key) => ({ confirm: 'on', confirmationText: 'aceptar' })[key] ?? null }
  })
  const methods = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    methods.push(options.method || 'GET')
    if (options.method === 'DELETE') {
      assert.equal(path, '/api/businesses/9')
      assert.deepEqual(JSON.parse(options.body), {
        mode: 'discard', confirm: true, confirmationText: 'aceptar',
        expectedBalance: '125.50', expectedAccountId: null, accountId: null,
      })
      return new Response(JSON.stringify({ ok: true, personalAccountPreserved: false }))
    }
    return new Response(JSON.stringify({ businesses: [], accounts: [], canCustomizeImage: false }))
  })
  const home = new BusinessHome()
  home.businesses = [deletionPreview()]
  home.activeBusinessId = 9
  home.deletionPreview = deletionPreview()
  home.deletionMode = 'discard'
  await home.confirmDeletion({ preventDefault() {}, currentTarget: {} })
  assert.deepEqual(methods, ['DELETE', 'GET'])
  assert.deepEqual(home.businesses, [])
  assert.equal(home.activeBusinessId, null)
  assert.equal(home.deletionPreview, null)
  assert.equal(home.saving, false)
  assert.match(home.notice, /sin transferir el saldo/)
})

test('transfer requires the downloaded report and includes the selected personal account', async (t) => {
  t.mock.method(globalThis, 'FormData', function () {
    return { get: (key) => ({ confirm: 'on', confirmationText: 'aceptar', reportSaved: 'on', accountId: '12' })[key] }
  })
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    requests++
    assert.equal(JSON.parse(options.body).mode, 'transfer')
    assert.equal(JSON.parse(options.body).accountId, '12')
    return new Response(JSON.stringify({ error: 'La cuenta de destino no está disponible.' }), { status: 404 })
  })
  const home = new BusinessHome()
  home.deletionMode = 'transfer'
  home.deletionPreview = deletionPreview()
  home.businesses = [deletionPreview()]
  await home.confirmDeletion({ preventDefault() {}, currentTarget: {} })
  assert.equal(requests, 0)
  assert.match(home.error, /Descarga y guarda el reporte/)
  home.reportDownloaded = true
  await home.confirmDeletion({ preventDefault() {}, currentTarget: {} })
  assert.equal(requests, 1)
  assert.equal(home.businesses.length, 1)
  assert.equal(home.deletionPreview, null)
  assert.equal(home.saving, false)
  assert.match(home.error, /cuenta de destino/)
})

test('a stale balance requires a new preview instead of silently retrying deletion', async (t) => {
  t.mock.method(globalThis, 'FormData', function () {
    return { get: (key) => ({ confirm: 'on', confirmationText: 'aceptar' })[key] }
  })
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    error: 'El saldo cambió. Vuelve a abrir la confirmación.',
  }), { status: 409 }))
  const home = new BusinessHome()
  home.deletionMode = 'discard'
  home.deletionPreview = deletionPreview()
  home.businesses = [deletionPreview()]
  await home.confirmDeletion({ preventDefault() {}, currentTarget: {} })
  assert.equal(home.deletionPreview, null)
  assert.equal(home.businesses.length, 1)
  assert.match(home.error, /saldo cambió/)
})

test('the downloadable report distinguishes the balance from profits and is not a deletion receipt', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  let clicked = false
  let removed = false
  let blob
  const link = { click() { clicked = true }, remove() { removed = true } }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => link, body: { append() {} },
  } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else delete globalThis.document
  })
  t.mock.method(URL, 'createObjectURL', (value) => { blob = value; return 'blob:report' })
  t.mock.method(globalThis, 'setTimeout', () => 0)
  const home = new BusinessHome()
  home.deletionPreview = deletionPreview()
  home.downloadDeletionReport()
  assert.equal(clicked, true)
  assert.equal(removed, true)
  assert.equal(home.reportDownloaded, true)
  assert.equal(link.download, 'negocio-9-reporte.txt')
  const text = await blob.text()
  assert.match(text, /Saldo consultado: \$125\.50/)
  assert.match(text, /el saldo no equivale a ganancias/)
  assert.match(text, /no acredita que la eliminación o transferencia se haya completado/)
})
