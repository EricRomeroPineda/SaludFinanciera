import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { microactions, remainingMs, clockLabel, newCommandId } from './momentum-helpers.js'

globalThis.customElements = { define() {} }
const { AjoMomentum } = await import('./momentum.js')
test('free tasks and creation use compact vertical cards', () => {
  const styles = AjoMomentum.styles.cssText
  assert.match(styles, /\.task-grid \{[^}]*repeat\(auto-fill, minmax\(min\(100%, 180px\), 220px\)\)/)
  assert.match(styles, /\.task-grid li \{[^}]*flex-direction: column;[^}]*min-height: 260px/)
  assert.match(styles, /button\[slot="task-create"\] \{[^}]*min-height: 240px;[^}]*flex-direction: column/)
})

test('Panorama task shortcut uses the existing timer and refuses completed tasks or an active focus', async () => {
  let command, scrolled = false
  const host = {
    tasks: [{ id: 1, title: 'Leer', completed: false }, { id: 2, title: 'Dormir', completed: true }],
    disabled: false, active: false, selectTask: AjoMomentum.prototype.selectTask,
    renderRoot: { querySelector: () => ({ scrollIntoView: () => { scrolled = true } }) },
    sendTimer: async (value) => { command = value },
  }
  await AjoMomentum.prototype.startFreeTask.call(host, 1)
  assert.equal(host.selectedId, '1')
  assert.equal(host.action, 'Leer')
  assert.equal(command, 'start')
  assert.equal(scrolled, true)
  for (const [id, active, pendingCommand] of [[2, false, null], [1, true, null], [1, false, { commandId: 'pending' }]]) {
    command = null
    Object.assign(host, { active, pendingCommand })
    await AjoMomentum.prototype.startFreeTask.call(host, id)
    assert.equal(command, null)
    assert.match(host.error, /No se puede iniciar/)
  }
})

const flatten = (value) => Array.isArray(value) ? value.map(flatten).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
    : value == null || typeof value === 'function' ? '' : String(value)
const idle = () => ({ status: 'idle', taskId: null, action: '', elapsedMs: 0,
  durationSeconds: 300, startedAtMs: null, version: 0, serverNow: 1000000 })
const tasks = () => [{ id: 1, title: 'Preparar informe', completed: false },
  { id: 2, title: 'Leer notas', completed: true }]
function component() {
  const instance = new AjoMomentum()
  Object.defineProperty(instance, 'isConnected', { value: true, configurable: true })
  return instance
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })

test('free-task create/edit share one modal, never inline in the slotted list; drafts survive polling and server errors', async (t) => {
  const instance = component()
  let failure = 400, posts = 0
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method) {
      posts++
      return failure ? json({ error: 'Nombre rechazado' }, failure) : json({ ok: true })
    }
    return json({ tasks: tasks(), timer: idle() })
  })
  await instance.load()
  instance.openTask({ currentTarget: {} })
  instance.title = 'Borrador libre'
  let markup = flatten(instance.render())
  assert.equal((markup.match(/<dialog/g) || []).length, 1)
  assert.match(markup, /slot="task-create"[\s\S]*aria-label="Nueva tarea libre"/)
  assert.doesNotMatch(markup.split('<section slot="task-manage"')[1].split('</section>')[0], /<form|<input/)
  assert.match(markup.split('<dialog')[1], /Nueva tarea libre[\s\S]*<form[\s\S]*required maxlength="200"/)
  await instance.saveTask({ preventDefault() {}, currentTarget: { reportValidity: () => false } })
  assert.equal(posts, 0)
  await instance.saveTask({ preventDefault() {} })
  assert.equal(instance.editorDialog.active, true)
  assert.equal(instance.title, 'Borrador libre')
  await instance.load()
  assert.equal(instance.title, 'Borrador libre')
  assert.match(flatten(instance.render()).split('<dialog')[1], /Nombre rechazado/)
  failure = 503
  await instance.saveTask({ preventDefault() {} })
  assert.equal(instance.uncertainTask, true)
  await instance.saveTask({ preventDefault() {} })
  assert.equal(posts, 2, 'uncertain non-idempotent creates must not be replayed')
  instance.uncertainTask = false
  instance.openTask({ currentTarget: {} }, tasks()[0])
  assert.match(flatten(instance.render()).split('<dialog')[1], /Editar tarea libre/)
  instance.title = 'Nombre corregido'
  failure = 0
  await instance.saveTask({ preventDefault() {} })
  assert.equal(instance.editorDialog.active, false)
  assert.equal(instance.title, '')
  assert.equal(instance.editingId, null)
})

test('free-task actions preserve screenreader labels and distinguish editing, deletion, completion and timer controls', () => {
  const instance = component()
  instance.tasks = tasks()
  instance.timer = idle()
  instance.editingId = 1
  const markup = flatten(instance.render())
  const buttons = markup.match(/<button\b[\s\S]*?<\/button>/g)
  const button = (label) => buttons.find((item) => item.includes(`aria-label=${label}`))
  assert.match(button('Editar: Preparar informe'), /class="action-edit"[\s\S]*data-icon=edit[\s\S]*Editar<\/span><\/button>/)
  assert.match(button('Eliminar: Preparar informe'), /class="action-delete"[\s\S]*data-icon=trash[\s\S]*Eliminar<\/span><\/button>/)
  assert.match(button('Completar: Preparar informe'), /data-icon=check[\s\S]*Completar<\/span><\/button>/)
  assert.match(button('Reabrir: Leer notas'), /data-icon=retry[\s\S]*Reabrir<\/span><\/button>/)
  assert.match(markup, /data-icon=save[\s\S]*Guardar tarea<\/span><\/button>/)
  assert.match(markup, /data-icon=x[\s\S]*Cancelar edición<\/span><\/button>/)
  assert.match(flatten(instance.renderTimer()), /data-icon=play[\s\S]*Iniciar enfoque<\/span><\/button>/)
  instance.timer = { ...idle(), status: 'running', taskId: 1 }
  const running = flatten(instance.renderTimer())
  assert.match(running, /data-icon=pause[\s\S]*Pausar<\/span><\/button>/)
  assert.match(running, /data-icon=stop[\s\S]*Finalizar enfoque<\/span><\/button>/)
  assert.match(running, /Finalizar no completa la tarea automáticamente/)
  instance.timer = { ...instance.timer, status: 'paused' }
  assert.match(flatten(instance.renderTimer()), /data-icon=play[\s\S]*Reanudar<\/span><\/button>/)
  assert.match(AjoMomentum.styles.cssText, /button\.action-edit/)
})

test('free-task actions retain names and explanations; creation cards and SOS choices stay readable', () => {
  const instance = component()
  instance.tasks = tasks()
  instance.timer = idle()
  instance.selectedId = '1'
  instance.sos = true
  instance.pendingCommand = { commandId: 'pending' }
  const views = [instance.render()]
  instance.editingId = 1
  views.push(instance.render())
  for (const status of ['running', 'paused']) {
    instance.timer = { ...idle(), taskId: 1, status }
    views.push(instance.render())
  }
  let choices = 0
  let actions = 0
  for (const view of views) {
    for (const button of flatten(view).match(/<button\b[\s\S]*?<\/button>/g)) {
      const body = button.slice(button.indexOf('>') + 1, button.lastIndexOf('</button>'))
      const visible = body.replace(/<svg[\s\S]*?<\/svg>|<span class="action-label">[\s\S]*?<\/span>/g, '').trim()
      if (!button.includes('data-action-help')) {
        assert.ok(microactions('Preparar informe').includes(visible), visible)
        choices++
        continue
      }
      actions++
      const attrs = button.slice(0, button.indexOf('>'))
      assert.match(attrs, /aria-label=(?:"[^"]+"|[^>\n]+)/)
      assert.match(attrs, /title=(?:"[^"]{20,}"|[^>\n]{20,})/)
      assert.equal(visible, '', attrs)
    }
  }
  assert.equal(choices, 6)
  assert.ok(actions > 40)
})

test('local SOS is deterministic, editable and skippable; clock never goes negative', () => {
  assert.deepEqual(microactions('  Informe  '), microactions('Informe'))
  assert.equal(microactions('Informe').length, 3)
  assert.ok(microactions('x'.repeat(200)).every((action) => action.length <= 240))
  const timer = { ...idle(), status: 'running', elapsedMs: 10000 }
  assert.equal(remainingMs(timer, timer.serverNow + 5000), 285000)
  assert.equal(remainingMs({ ...timer, status: 'paused' }, timer.serverNow + 5000), 290000)
  assert.equal(remainingMs(timer, timer.serverNow + 999999), 0)
  assert.equal(remainingMs(timer, timer.serverNow - 5000), 290000)
  assert.equal(clockLabel(120000), '02:00')
  assert.equal(clockLabel(1), '00:01')
  assert.equal(clockLabel(-1000), '00:00')
})

test('command IDs work on both secure origins and plain HTTP LAN origins', () => {
  assert.equal(newCommandId({ randomUUID: () => 'secure-id' }), 'secure-id')
  const id = newCommandId({ getRandomValues: (bytes) => bytes.fill(0) })
  assert.equal(id, '00000000-0000-4000-8000-000000000000')
})

test('reload reconstructs persisted timer and never requests financial Ajo', async (t) => {
  const requests = []
  const saved = { ...idle(), status: 'running', version: 1, taskId: 1, action: 'Abrir informe', elapsedMs: 25000 }
  t.mock.method(globalThis, 'fetch', async (path) => {
    requests.push(path)
    assert.equal(path, '/api/momentum')
    return json({ tasks: tasks(), timer: saved })
  })
  const first = component()
  await first.load()
  const reload = component()
  await reload.load()
  assert.deepEqual(first.timer, reload.timer)
  assert.equal(reload.selectedId, '1')
  assert.equal(reload.active, true)
  assert.ok(remainingMs(reload.timer, reload.now) <= 275000)
  assert.deepEqual(requests, ['/api/momentum', '/api/momentum'])
  const markup = flatten(reload.render())
  assert.match(markup, /Modo local · Sin IA externa/)
  assert.match(markup, /Pausar/)
  assert.match(markup, /Finalizar enfoque/)
  assert.doesNotMatch(markup, /<ajo-chat|Gemini|Usar IA/)
  assert.equal((markup.match(/class="primary"/g) || []).length, 1)
})

test('SOS microaction text and duration can be edited before a versioned start', async (t) => {
  const calls = []
  const instance = component()
  t.mock.method(globalThis, 'fetch', async (path, options = {}) => {
    calls.push({ path, options })
    if (path === '/api/momentum/timer') {
      const body = JSON.parse(options.body)
      assert.equal(body.action, 'Abrir solo la primera página')
      assert.equal(body.durationSeconds, 120)
      assert.equal(body.taskId, 1)
      assert.equal(body.version, 0)
      assert.match(body.commandId, /^[0-9a-f-]{36}$/)
      return json({ timer: { ...idle(), status: 'running', version: 1 } })
    }
    return json({ tasks: tasks(), timer: idle() })
  })
  await instance.load()
  instance.sos = true
  const markup = flatten(instance.render())
  assert.match(markup, /Saltar SOS y usar mi tarea/)
  assert.match(markup, /Propuestas locales fijas/)
  assert.match(markup, /Primer paso \(editable/)
  instance.action = 'Abrir solo la primera página'
  instance.duration = 120
  await instance.sendTimer('start')
  assert.equal(calls.filter(({ options }) => options.method === 'POST').length, 1)
  assert.equal(instance.pendingCommand, null)
  assert.equal(instance.busy, false)
})

test('lost command response retries exactly the same id and version after a server refresh', async (t) => {
  const bodies = []
  let version = 0
  t.mock.method(globalThis, 'fetch', async (path, options = {}) => {
    if (path === '/api/momentum/timer') {
      bodies.push(JSON.parse(options.body))
      version = 1
      if (bodies.length === 1) throw new TypeError('Network response lost')
      return json({ timer: { ...idle(), version, status: 'running' } })
    }
    return json({ tasks: tasks(), timer: { ...idle(), version, status: version ? 'running' : 'idle' } })
  })
  const instance = component()
  await instance.load()
  await instance.sendTimer('start')
  assert.ok(instance.pendingCommand)
  assert.equal(instance.timer.version, 1)
  assert.match(flatten(instance.render()), /Reintentar comando pendiente/)
  await instance.sendTimer()
  assert.deepEqual(bodies[0], bodies[1])
  assert.equal(bodies[1].version, 0)
  assert.equal(instance.pendingCommand, null)
})

test('stale tab conflict refreshes server version and does not retry blindly', async (t) => {
  let posts = 0
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path === '/api/momentum/timer') {
      posts++
      return json({ error: 'Cambió en otra pestaña.' }, 409)
    }
    return json({ tasks: tasks(), timer: { ...idle(), version: posts ? 2 : 0, status: posts ? 'paused' : 'idle' } })
  })
  const instance = component()
  await instance.load()
  await instance.sendTimer('start')
  assert.equal(instance.timer.version, 2)
  assert.equal(instance.pendingCommand, null)
  assert.equal(posts, 1)
  assert.match(instance.error, /otra pestaña/)
})

test('deleting requires confirmation; mutations use shared authenticated API and preserve unrelated drafts', async (t) => {
  const calls = []
  let confirm = false
  const originalConfirm = globalThis.confirm
  globalThis.confirm = () => confirm
  t.after(() => {
    if (originalConfirm) globalThis.confirm = originalConfirm
    else delete globalThis.confirm
  })
  t.mock.method(globalThis, 'fetch', async (path, options = {}) => {
    calls.push({ path, options })
    assert.equal(options.credentials, 'same-origin')
    return json(path === '/api/momentum' ? { tasks: tasks(), timer: idle() } : { ok: true })
  })
  const instance = component()
  await instance.load()
  assert.equal(await instance.deleteTask(tasks()[0]), undefined)
  assert.equal(calls.length, 1)
  confirm = true
  await instance.deleteTask(tasks()[0])
  assert.equal(calls[1].options.method, 'DELETE')
  assert.equal(calls[1].path, '/api/momentum/tasks/1')
  instance.title = 'Borrador sin terminar'
  await instance.mutate('/api/momentum/tasks/2', 'PATCH', { completed: false })
  assert.equal(instance.title, 'Borrador sin terminar')
  assert.equal(instance.disabled, false)
})

test('refresh cannot overwrite a disconnected component and polling preserves editable microactions', async (t) => {
  let resolve
  t.mock.method(globalThis, 'fetch', () => new Promise((done) => { resolve = done }))
  const instance = component()
  const request = instance.load()
  Object.defineProperty(instance, 'isConnected', { value: false })
  resolve(json({ tasks: tasks(), timer: idle() }))
  await request
  assert.equal(instance.timer, null)

  t.mock.method(globalThis, 'fetch', async () => json({ tasks: tasks(), timer: idle() }))
  const connected = component()
  await connected.load()
  connected.action = 'Mi microacción editada'
  await connected.load()
  assert.equal(connected.action, 'Mi microacción editada')
})

test('orchestrator enters Momentum before preview, without mounting financial launcher or rating', async () => {
  const source = await readFile(new URL('../../src/inicio/inicio.js', import.meta.url), 'utf8')
  const branch = source.slice(source.indexOf("if (this.activeSection === 'procrastination')"), source.indexOf('const previewSection ='))
  assert.match(branch, /<ajo-momentum>/)
  assert.match(branch, /Menú principal/)
  assert.match(branch, /keyed\(this.user.id/)
  assert.doesNotMatch(branch, /<ajo-chat|<ajo-rating|<section-preview/)
  const metadata = (await import('./section.js')).default
  assert.equal(metadata.available, true)
  assert.equal(metadata.id, 'procrastination')
})

test('free-task focus and CRUD have separate persistent slots in one habits coordinator', () => {
  const instance = component()
  instance.tasks = tasks()
  instance.timer = { ...idle(), status: 'running', taskId: 1, elapsedMs: 23000 }
  instance.now = instance.timer.serverNow + 2000
  const timer = instance.timer
  const markup = flatten(instance.render())
  assert.equal((markup.match(/<ajo-habits/g) || []).length, 1)
  assert.match(markup, /slot="task-focus"/)
  assert.match(markup, /slot="task-manage"/)
  assert.equal(instance.timer, timer)
  assert.equal(remainingMs(instance.timer, instance.now), 275000)
})
