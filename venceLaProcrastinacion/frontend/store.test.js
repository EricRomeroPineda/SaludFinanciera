import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.customElements = { define() {} }
const { MomentumStore } = await import('./store.js')
const flatten = (value) => Array.isArray(value) ? value.map(flatten).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
    : value == null || typeof value === 'function' ? '' : String(value)
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const group = () => ({ id: 7, title: 'Mi mañana', description: 'Un comienzo amable', goalDays: 21, published: true,
  imageUrl: '/api/momentum/store/7/photo', activities: [{ title: 'Leer', durationSeconds: 300 }] })
function handlers(value) {
  if (Array.isArray(value)) return value.flatMap(handlers)
  if (!value?.strings) return []
  return value.values.flatMap((item, index) => [
    ...(typeof item === 'function' && /@click=$/.test(value.strings[index]) ? [item] : []),
    ...handlers(item),
  ])
}

test('shop loads only the public catalog and emits a template id rather than client-controlled activities', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path) => { paths.push(path); return json({ groups: [group()] }) })
  const instance = new MomentumStore()
  await instance.load()
  assert.deepEqual(paths, ['/api/momentum/store'])
  const markup = flatten(instance.render())
  assert.match(markup, /Agregar a mis rutinas/)
  assert.match(markup, /Gratis/)
  assert.match(markup, /Foto de Mi mañana/)
  assert.doesNotMatch(markup, /<form|Publicar en la tienda|Editar grupo/)
  const events = []
  t.mock.method(instance, 'dispatchEvent', (event) => { events.push(event); return true })
  handlers(instance.renderCard(group()))[0]()
  assert.equal(events[0].type, 'import-group')
  assert.deepEqual(events[0].detail, { templateId: 7 })
  instance.added = [7]
  assert.match(flatten(instance.renderCard(group())), /disabled=true[\s\S]*Ya está en tus rutinas/)
  assert.match(MomentumStore.styles.cssText, /border-radius: 50%/)
  assert.match(MomentumStore.styles.cssText, /object-fit: cover/)
})

test('admin form checks the session role before querying the private catalog', async (t) => {
  const paths = []
  let role = 'free'
  t.mock.method(globalThis, 'fetch', async (path) => {
    paths.push(path)
    return json(path === '/api/auth/me' ? { user: { role } } : { groups: [group()] })
  })
  const instance = new MomentumStore()
  instance.admin = true
  await instance.load()
  assert.deepEqual(paths, ['/api/auth/me'])
  assert.equal(instance.allowed, false)
  assert.doesNotMatch(flatten(instance.render()), /<form/)
  role = 'admin'
  await instance.load()
  assert.deepEqual(paths.slice(1), ['/api/auth/me', '/api/admin/momentum-store'])
  assert.equal(instance.allowed, true)
  assert.match(flatten(instance.render()), /<form/)
  assert.match(flatten(instance.render()), /Publicar en la tienda/)
  instance.edit(group())
  instance.activity(0, { title: 'Otro nombre' })
  assert.equal(instance.groups[0].activities[0].title, 'Leer')
  assert.equal(instance.draft.activities[0].title, 'Otro nombre')
})

test('save persists photo and activities together; uncertain creates cannot be accidentally repeated', async (t) => {
  const posts = []
  let fail = false
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      if (fail) throw new TypeError('Sin conexión')
      return json({ id: 7 }, 201)
    }
    return json(path === '/api/auth/me' ? { user: { role: 'admin' } } : { groups: [group()] })
  })
  const instance = new MomentumStore()
  instance.admin = true
  instance.draft = { ...group(), id: undefined, imageData: 'data:image/png;base64,AAAA' }
  const submit = { preventDefault() {}, currentTarget: { reportValidity: () => true } }
  await instance.save(submit)
  assert.equal(posts[0].imageData, 'data:image/png;base64,AAAA')
  assert.deepEqual(posts[0].activities, group().activities)
  assert.match(instance.notice, /Grupo guardado/)
  fail = true
  instance.draft = { ...group(), id: undefined }
  await instance.save(submit)
  assert.equal(instance.uncertain, true)
  assert.match(instance.error, /No se confirmó el guardado/)
  await instance.save(submit)
  assert.equal(posts.length, 2)
})
