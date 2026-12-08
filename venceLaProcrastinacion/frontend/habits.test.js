import assert from 'node:assert/strict'
import { test } from 'node:test'
import { habitsOverview } from '../server/overview.js'
import { initialHabits } from '../server/habits.js'
import { calendarOffset, shiftMonth, routineDayStatus } from './overview-view.js'
import { dailyGroupProgress, renderGroupProgress, groupDurationLabel } from './group-progress.js'

test('group estimate sums active activity durations and formats minutes or hours without counting archived items', () => {
  assert.equal(groupDurationLabel({ activities: [] }), '0 min')
  const group = { activities: [
    { durationSeconds: 120, completedToday: true }, { durationSeconds: 300 },
    { durationSeconds: 14400, archived: true },
  ] }
  assert.equal(groupDurationLabel(group), '7 min')
  group.activities.push({ durationSeconds: 3600 })
  assert.equal(groupDurationLabel(group), '1 h 7 min')
  assert.equal(groupDurationLabel({ activities: [{ durationSeconds: 7200 }] }), '2 h')
})

test('calendar outcomes count required completions, not time or additional archived evidence', () => {
  const day = { date: '2026-12-01', elapsedMs: 90000, groups: [
    { activities: [{ required: true, completed: false }, { required: false, completed: true }] },
    { activities: [{ required: true, completed: false }] },
  ] }
  assert.equal(routineDayStatus(day, '2026-12-01'), 'none')
  day.groups[0].activities[0].completed = true
  assert.equal(routineDayStatus(day, '2026-12-01'), 'partial')
  day.groups[1].activities[0].completed = true
  assert.equal(routineDayStatus(day, '2026-12-01'), 'complete')
  assert.equal(routineDayStatus(day, '2026-11-30'), 'future')
  assert.equal(routineDayStatus({ date: day.date, groups: [] }, day.date), 'empty')
})

globalThis.customElements = { define() {} }
const { AjoHabits } = await import('./habits.js')
test('timer confirmation includes continue intent, while checkbox completion does not', (t) => {
  let message, sent
  confirmation(t, (value) => { message = value; return true })
  const host = { data: { session: { id: 8 } }, send: (...args) => { sent = args } }
  const group = { id: 1 }, activity = { id: 2, title: 'Leer' }
  AjoHabits.prototype.complete.call(host, group, activity, true)
  assert.deepEqual(sent, ['complete', { groupId: 1, activityId: 2, startNext: true, sessionId: 8 }])
  assert.match(message, /automáticamente la siguiente/)
  AjoHabits.prototype.complete.call(host, group, activity)
  assert.deepEqual(sent, ['complete', { groupId: 1, activityId: 2 }])
  assert.doesNotMatch(message, /automáticamente la siguiente/)
})

test('Play and continue move to the top routine timer and focus it', async () => {
  let selected, scrolled, focused
  const host = {
    selectTab: (value) => { selected = value },
    renderRoot: { querySelector: (selector) => {
      assert.equal(selector, '#routine-timer')
      return { scrollIntoView: (options) => { scrolled = options }, focus: (options) => { focused = options } }
    } },
  }
  await AjoHabits.prototype.scrollToRoutineTimer.call(host)
  assert.equal(selected, 'start')
  assert.deepEqual(scrolled, { block: 'start' })
  assert.deepEqual(focused, { preventScroll: true })
})

test('confirmed Play and timer continuation scroll only after refresh; checkbox completion does not', async (t) => {
  let scrolls = 0
  t.mock.method(globalThis, 'fetch', async () => json({}))
  const host = {
    isConnected: true, data: { version: 1, timezone: 'UTC', session: { id: 8 }, storageKey: 'test' },
    cancelDrag() {}, clearPending() { this.pending = null },
    refresh: async () => {}, scrollToRoutineTimer: async () => { scrolls++ },
  }
  await AjoHabits.prototype.send.call(host, 'start', { groupId: 1, activityId: 2 })
  assert.equal(scrolls, 1)
  await AjoHabits.prototype.send.call(host, 'complete', { groupId: 1, activityId: 2, startNext: true, sessionId: 8 })
  assert.equal(scrolls, 2)
  await AjoHabits.prototype.send.call(host, 'complete', { groupId: 1, activityId: 2 })
  assert.equal(scrolls, 2)
  host.refresh = async () => { throw new Error('Offline') }
  await AjoHabits.prototype.send.call(host, 'start', { groupId: 1, activityId: 2 })
  assert.equal(scrolls, 2)
  assert.match(host.error, /No se pudo actualizar/)
})

test('routine form offers all frequencies and saves the selected schedule with the group', () => {
  const instance = component()
  instance.data = data()
  let sent
  instance.send = (...args) => { sent = args }
  const schedule = { frequency: 'once', startDate: '2026-12-01', date: '2027-03-14' }
  instance.groupDraft = { title: 'Cumpleaños', goalDays: 1, schedule }
  const markup = flatten(instance.renderGroupForm())
  for (const label of ['Diaria', 'Semanal', 'Mensual', 'Anual', 'Fecha única']) assert.ok(markup.includes(label))
  bindings(instance.renderGroupForm()).find((binding) => binding.event === 'submit')
    .handler({ preventDefault() {}, currentTarget: { reportValidity: () => true } })
  assert.deepEqual(sent, ['createGroup', { groupId: undefined, title: 'Cumpleaños', goalDays: 1, schedule }])
  sent = null
  instance.groupDraft = { ...instance.groupDraft, schedule: { ...schedule, frequency: 'weekly', weekdays: [] } }
  bindings(instance.renderGroupForm()).find((binding) => binding.event === 'submit')
    .handler({ preventDefault() {}, currentTarget: { reportValidity: () => true } })
  assert.equal(sent, null)
  assert.match(instance.error, /Revisa la programación/)
})

test('Panorama and Start show today schedules while management retains all routines', () => {
  const instance = component()
  instance.data = data()
  const group = instance.data.groups[0]
  group.schedule = { frequency: 'once', startDate: '2026-12-01', date: '2026-12-25' }
  const view = flatten(instance.render())
  const overview = view.slice(view.indexOf('id="panel-overview"'), view.indexOf('id="panel-start"'))
  const start = view.slice(view.indexOf('id="panel-start"'), view.indexOf('id="panel-manage"'))
  const manage = view.slice(view.indexOf('id="panel-manage"'), view.indexOf('<dialog'))
  assert.doesNotMatch(overview, /class="routine-shortcut"/)
  assert.doesNotMatch(start, /data-group-id=1/)
  assert.match(manage, /data-group-id=1/)
  assert.match(manage, /Fecha única · 2026-12-25/)
})

test('group deletion explicitly confirms permanent removal of all evidence; cancel sends nothing', (t) => {
  let question, command
  confirmation(t, (message) => { question = message; return false })
  const host = { send: (...args) => { command = args } }
  AjoHabits.prototype.archive.call(host, { id: 1, title: 'Mañana' })
  assert.match(question, /definitivamente.*sesiones, registros y logros.*No se puede deshacer/)
  assert.equal(command, undefined)
  globalThis.confirm = () => true
  AjoHabits.prototype.archive.call(host, { id: 1, title: 'Mañana' })
  assert.deepEqual(command, ['archiveGroup', { groupId: 1 }])
})

test('routine and activity cards keep compact portrait widths without clipping expanded content', () => {
  const styles = AjoHabits.styles.cssText
  assert.match(styles, /repeat\(auto-fill, minmax\(min\(100%, 220px\), 250px\)\)/)
  assert.match(styles, /repeat\(auto-fill, minmax\(min\(100%, 180px\), 220px\)\)/)
  assert.match(styles, /\.routine-grid > article \{[^}]*flex-direction: column;[^}]*min-height: 300px/)
  assert.match(styles, /\.activity-cards > li \{[^}]*flex-direction: column;[^}]*min-height: 240px/)
  assert.match(styles, /\.activity-order\.activity-cards \{ display: flex; flex-direction: column;/)
})

test('starting a routine selects today, expands its card and starts its first active pending activity', async () => {
  const saved = { today: '2026-12-01', session: null, groups: [
    { id: 1, activities: [
      { id: 2, archived: true }, { id: 3, completedToday: true }, { id: 4, completedToday: false },
    ] }, { id: 5, activities: [] },
  ] }
  let command, scrollTarget
  const host = {
    data: saved, disabled: false, date: '2026-11-28', collapsedGroups: [1, 'manage:1'],
    selectDay: async function (date) { this.date = date },
    selectTab: function (tab) { this.tab = tab },
    renderRoot: { querySelector: (selector) => ({ scrollIntoView: () => { scrollTarget = selector } }) },
    send: async (...args) => { command = args },
  }
  await AjoHabits.prototype.startRoutine.call(host, saved.groups[0])
  assert.equal(host.date, saved.today)
  assert.equal(host.tab, 'start')
  assert.deepEqual(host.collapsedGroups, ['manage:1', 5])
  assert.equal(scrollTarget, '[data-group-id="1"]')
  assert.deepEqual(command, ['start', { groupId: 1, activityId: 4 }])
  command = null
  saved.session = { id: 8 }
  await AjoHabits.prototype.startRoutine.call(host, saved.groups[0])
  assert.equal(command, null)
})

test('Today scrolls and focuses the selected-day record only after successful date navigation', async () => {
  let scrolls = 0, focused = false
  const host = { data: { today: '2026-12-01' }, date: '2026-11-28',
    selectDay: async function (date) { this.date = date },
    renderRoot: { querySelector: () => ({
      scrollIntoView: () => { scrolls++ }, focus: () => { focused = true },
    }) },
  }
  await AjoHabits.prototype.goToday.call(host)
  assert.equal(host.date, host.data.today)
  assert.equal(scrolls, 1)
  assert.equal(focused, true)
  host.date = '2026-11-28'
  host.selectDay = async () => {}
  await AjoHabits.prototype.goToday.call(host)
  assert.equal(scrolls, 1)
})

const flatten = (value) => Array.isArray(value) ? value.map(flatten).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
    : value == null || typeof value === 'function' ? '' : String(value)
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const data = (month = '2026-12') => {
  const saved = {
  version: 3, timezone: 'America/Mexico_City', today: '2026-12-01', date: '2026-12-01',
  serverNow: 1000000, storageKey: 'momentum-habits:7', session: null, report: [], achieved: [],
  groups: [{ id: 1, title: 'Mi mañana', goalDays: 30, achievedDays: ['2026-11-28'], activities: [
    { id: 2, title: 'Leer', durationSeconds: 120, position: 1, completedToday: false },
    { id: 3, title: 'Caminar', durationSeconds: 300, position: 2, completedToday: false },
  ] }],
  }
  const state = { ...initialHabits(), groups: saved.groups }
  saved.overview = habitsOverview(state, Date.parse('2026-12-01T16:00:00Z'), saved.timezone, month)
  return saved
}
function component() {
  const instance = new AjoHabits()
  Object.defineProperty(instance, 'isConnected', { value: true, configurable: true })
  return instance
}
function storage(t) {
  const values = new Map()
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor)
    else delete globalThis.sessionStorage
  })
  return values
}
function confirmation(t, accept) {
  const original = globalThis.confirm
  globalThis.confirm = accept
  t.after(() => {
    if (original) globalThis.confirm = original
    else delete globalThis.confirm
  })
}
function bindings(value) {
  if (Array.isArray(value)) return value.flatMap(bindings)
  if (!value?.strings) return []
  const found = value.values.flatMap(bindings)
  value.values.forEach((handler, index) => {
    const event = value.strings[index].match(/@(\w+)=$/)?.[1]
    if (!event || typeof handler !== 'function') return
    const prefix = value.strings.slice(0, index + 1)
      .reduce((output, part, i) => output + (i ? flatten(value.values[i - 1]) : '') + part, '')
    found.push({ event, element: prefix.slice(prefix.lastIndexOf('<')), handler })
  })
  return found
}

test('daily progress counts only current activities and stays distinct from accumulated days in both views', () => {
  const instance = component()
  instance.data = data()
  const group = instance.data.groups[0]
  assert.match(flatten(instance.renderGroup(group)), /Tiempo estimado: 7 min/)
  assert.match(flatten(instance.renderGroup(group, true)), /Tiempo estimado: 7 min/)
  assert.match(flatten(instance.render()), /Tiempo estimado: 7 min/)
  for (let count = 0; count <= 2; count++) {
    group.activities.forEach((item, index) => { item.completedToday = index < count })
    assert.deepEqual(dailyGroupProgress(group), { completed: count, total: 2, pending: 2 - count, percent: count * 50 })
    const views = [flatten(instance.renderGroup(group)), flatten(instance.render())]
    for (const markup of views) {
      assert.ok(markup.includes(`Hoy: ${count}/2 actividades completadas · ${2 - count} pendientes · ${count * 50}%`))
      assert.match(markup, /días logrados acumulados/)
      assert.match(markup, /class="race daily-race"/)
      assert.match(markup, new RegExp(`left: ${count * 50}%`))
      assert.equal((flatten(renderGroupProgress(group)).match(/<img /g) || []).length, 2)
    }
  }
  group.activities.push({ archived: true, completedToday: false })
  assert.equal(dailyGroupProgress(group).percent, 100)
  group.activities = []
  assert.deepEqual(dailyGroupProgress(group), { completed: 0, total: 0, pending: 0, percent: 0 })
  assert.match(flatten(renderGroupProgress(group)), /Hoy: 0\/0 actividades completadas · 0 pendientes · 0%/)
  assert.doesNotMatch(flatten(renderGroupProgress(group)), /100%/)
  assert.match(AjoHabits.styles.cssText, /\.daily-race progress \{ accent-color: #248348;/)
})

test('collapsing a group keeps daily progress and leaves other groups, timers and management untouched', () => {
  const instance = component()
  instance.data = data()
  const group = instance.data.groups[0]
  const toggle = () => bindings(instance.renderGroup(group)).find((item) =>
    item.event === 'click' && item.element.includes('aria-expanded='))
  assert.match(toggle().element, /aria-expanded=true/)
  toggle().handler()
  assert.deepEqual(instance.collapsedGroups, [group.id])
  assert.match(toggle().element, /aria-expanded=false/)
  assert.match(flatten(instance.renderGroup(group)), /group-details-1 \?hidden=true/)
  const compact = flatten(renderGroupProgress(group, true))
  assert.match(compact, /Progreso diario/)
  assert.doesNotMatch(compact, /días logrados de/)
  assert.match(flatten(instance.renderGroup(group, true)), /group-details-manage-1 \?hidden=false/)
  const manageToggle = () => bindings(instance.renderGroup(group, true)).find((item) =>
    item.event === 'click' && item.element.includes('aria-controls=group-details-manage'))
  manageToggle().handler()
  assert.match(flatten(instance.renderGroup(group, true)), /group-details-manage-1 \?hidden=true/)
  assert.deepEqual(instance.collapsedGroups, [group.id, `manage:${group.id}`])
  manageToggle().handler()
  assert.equal(instance.data.session, null)
  toggle().handler()
  assert.deepEqual(instance.collapsedGroups, [])
})

test('management lists contain no inline editors; top actions and free tasks precede groups', () => {
  const instance = component()
  instance.data = data()
  const markup = flatten(instance.render())
  const manage = markup.slice(markup.indexOf('<section role="tabpanel" id="panel-manage"'), markup.indexOf('<dialog'))
  assert.doesNotMatch(manage, /<form|<input|<dialog/)
  assert.ok(manage.indexOf('aria-label="Nuevo grupo"') < manage.indexOf('<article>'))
  assert.ok(manage.indexOf('name="task-create"') < manage.indexOf('name="task-manage"'))
  assert.ok(manage.indexOf('name="task-manage"') < manage.indexOf('<article>'))
  assert.equal((markup.match(/<dialog/g) || []).length, 1)
  const edit = bindings(instance.renderGroup(instance.data.groups[0], true)).find((item) =>
    item.event === 'click' && item.element.includes('aria-label=Editar actividad: Leer'))
  edit.handler({ currentTarget: {} })
  const dialog = flatten(instance.render()).split('<dialog')[1].split('</dialog>')[0]
  assert.match(dialog, /Editar actividad/)
  assert.equal((dialog.match(/<form/g) || []).length, 1)
  assert.match(dialog, /required maxlength="160"/)
  assert.match(dialog, /id="action-help"/)
})

test('new/edit group and activity actions select one semantic dialog with the right draft and command', async () => {
  const instance = component()
  instance.data = data()
  const group = instance.data.groups[0], sent = []
  instance.send = async (command, fields) => { sent.push({ command, fields }) }
  const click = (label) => bindings(instance.render()).find((item) =>
    item.event === 'click' && item.element.includes(label)).handler({ currentTarget: {} })
  for (const [label, heading, command, name] of [
    ['aria-label="Nuevo grupo"', 'Nuevo grupo', 'createGroup', 'Nombre del grupo'],
    ['aria-label=Editar grupo: Mi mañana', 'Editar grupo', 'editGroup', 'Nombre del grupo'],
    ['aria-label=Agregar actividad a: Mi mañana', 'Nueva actividad', 'addActivity', 'Nombre de actividad'],
    ['aria-label=Editar actividad: Leer', 'Editar actividad', 'editActivity', 'Nombre de actividad'],
  ]) {
    click(label)
    const markup = flatten(instance.render())
    const dialog = markup.split('<dialog')[1].split('</dialog>')[0]
    assert.match(dialog, new RegExp(`<h2 id="editor-heading">${heading}</h2>`))
    assert.ok(dialog.includes(name))
    assert.equal((dialog.match(/<form/g) || []).length, 1)
    assert.match(dialog, /type="submit"[\s\S]*data-icon=save/)
    const form = instance.editor === 'group' ? instance.renderGroupForm() : instance.renderActivityForm(group)
    await bindings(form).find((item) => item.event === 'submit').handler({ preventDefault() {} })
    assert.equal(sent.at(-1).command, command)
    if (command === 'editActivity') {
      assert.equal(sent.at(-1).fields.activityId, 2)
      assert.equal(sent.at(-1).fields.durationSeconds, 120)
    }
  }
})

test('group editor keeps drafts and errors through validation, polling, failed saves and exact retries', async (t) => {
  storage(t)
  const instance = component()
  const saved = data(), posts = []
  let failure = 400
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method !== 'POST') return json(saved)
    posts.push(JSON.parse(options.body))
    return failure ? json({ error: 'No se pudo guardar' }, failure) : json(saved)
  })
  await instance.load()
  instance.editor = 'group'
  instance.editorDialog.active = true
  instance.groupDraft = { title: 'Mi borrador', goalDays: '42' }
  const submit = () => bindings(instance.renderGroupForm()).find((item) => item.event === 'submit').handler
  await submit()({ preventDefault() {}, currentTarget: { reportValidity: () => false } })
  assert.equal(posts.length, 0)
  await submit()({ preventDefault() {} })
  assert.equal(instance.editorDialog.active, true)
  assert.equal(instance.pending, null)
  assert.equal(instance.groupDraft.title, 'Mi borrador')
  await instance.load()
  assert.equal(instance.error, 'No se pudo guardar')
  assert.match(flatten(instance.render()).split('<dialog')[1], /role="alert"/)
  failure = 503
  await submit()({ preventDefault() {} })
  assert.ok(instance.pending)
  await submit()({ preventDefault() {} })
  assert.equal(posts.length, 2)
  failure = 0
  await instance.send(null, {}, true)
  assert.deepEqual(posts[1], posts[2])
  assert.equal(instance.editorDialog.active, false)
  assert.equal(instance.groupDraft.title, '')
})

test('unchecking today confirms an achievement correction, keeps cancellation checked, persists and refreshes undo', async (t) => {
  storage(t)
  let accept = false, question = ''
  confirmation(t, (message) => { question = message; return accept })
  const saved = data(), posts = []
  saved.groups[0].activities.forEach((item) => { item.completedToday = true })
  saved.groups[0].achievedDays.push(saved.today)
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version++
      saved.groups[0].activities[0].completedToday = false
      saved.groups[0].achievedDays = ['2026-11-28']
    }
    return json(saved)
  })
  const instance = component()
  await instance.load()
  instance.date = '2026-11-28'
  const check = () => bindings(instance.renderGroup(instance.data.groups[0]))
    .find((item) => item.event === 'change' && item.element.includes('Terminada hoy: Leer'))
  assert.match(check().element, /.checked=true\s+\?disabled=false/)
  const target = { checked: false }
  check().handler({ target })
  assert.equal(target.checked, true)
  assert.equal(posts.length, 0)
  assert.match(question, /Se descontará únicamente el día logrado/)
  assert.match(question, /no un castigo/)
  accept = true
  check().handler({ target })
  while (instance.busy) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(posts.length, 1)
  assert.equal(posts[0].command, 'uncomplete')
  assert.equal(posts[0].date, saved.today, 'historical selection never changes the target day')
  assert.equal(posts[0].version, 3)
  assert.match(check().element, /.checked=false\s+\?disabled=false/)
  const reload = component()
  await reload.load()
  assert.equal(reload.data.groups[0].activities[0].completedToday, false)
  assert.deepEqual(reload.data.groups[0].achievedDays, ['2026-11-28'])
  assert.match(instance.notice, /Tiempo conservado/)
})

test('unsupported uncheck on an old backend reports the update needed without changing completion', async (t) => {
  storage(t)
  confirmation(t, () => true)
  const saved = data()
  saved.groups[0].activities[0].completedToday = true
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) =>
    options.method === 'POST' ? json({ error: 'Comando de hábitos no válido.' }, 400) : json(saved))
  const instance = component()
  await instance.load()
  await instance.uncomplete(instance.data.groups[0], instance.data.groups[0].activities[0])
  assert.match(instance.error, /reinicia el backend/)
  assert.equal(instance.data.groups[0].activities[0].completedToday, true)
  assert.equal(instance.pending, null)
})

test('group actions keep accessible names and use semantic icons without replacing the flag, grip or tabs', () => {
  const instance = component()
  instance.data = data()
  instance.date = instance.data.date
  const group = instance.data.groups[0]
  const markup = flatten(instance.renderGroup(group, true))
  const buttons = markup.match(/<button\b[\s\S]*?<\/button>/g)
  const button = (label) => buttons.find((item) => item.includes(`aria-label=${label}`))
  for (const [label, icon, color] of [
    ['Editar actividad: Leer', 'edit', 'action-edit'],
    ['Eliminar actividad: Leer', 'trash', 'action-delete'],
    ['Editar grupo: Mi mañana', 'edit', 'action-edit'],
    ['Eliminar grupo: Mi mañana', 'trash', 'action-delete'],
  ]) {
    assert.ok(button(label).includes(`class="${color}"`))
    assert.ok(button(label).includes(`data-icon=${icon}`))
    assert.match(button(label), icon === 'edit' ? /class="action-label">Editar(?: grupo)?<\/span><\/button>/ : /class="action-label">Eliminar(?: grupo)?<\/span><\/button>/)
  }
  assert.match(button('Subir: Leer'), /data-icon=up[\s\S]*Subir<\/span><\/button>/)
  assert.match(button('Bajar: Leer'), /data-icon=down[\s\S]*Bajar<\/span><\/button>/)
  assert.match(button('Mover actividad: Leer'), /class="icon grip"[\s\S]*<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"/)
  const start = flatten(instance.renderGroup(group))
  assert.match(start, /aria-label="Completar grupo" title=[\s\S]*<svg viewBox="0 0 24 24"/)
  assert.match(start, /data-icon=play[\s\S]*Iniciar siguiente actividad<\/span><\/button>/)
  assert.match(start, /aria-label=Iniciar: Leer[\s\S]*data-icon=play[\s\S]*Iniciar actividad<\/span><\/button>/)
  instance.data.session = { id: 8, groupId: 1, activityId: 2, status: 'running', elapsedMs: 0, durationSeconds: 120 }
  const session = flatten(instance.renderSession())
  assert.match(session, /data-icon=pause[\s\S]*Pausar<\/span><\/button>/)
  assert.match(session, /data-icon=stop[\s\S]*Finalizar solo temporizador<\/span><\/button>/)
  assert.match(session, /data-icon=check[\s\S]*Terminada · Guardar y confirmar<\/span><\/button>/)
  instance.data.session.status = 'paused'
  assert.match(flatten(instance.renderSession()), /data-icon=play[\s\S]*Reanudar<\/span><\/button>/)
  const rendered = flatten(instance.render())
  assert.match(rendered, /aria-label="Mes anterior"[\s\S]*data-icon=left[\s\S]*Mes anterior<\/span><\/button>/)
  assert.match(rendered, /aria-label="Mes siguiente"[\s\S]*data-icon=right[\s\S]*Mes siguiente<\/span><\/button>/)
  assert.match(rendered, /data-icon=calendar[\s\S]*Ir a hoy<\/span><\/button>/)
  assert.match(rendered, /data-icon=retry[\s\S]*Actualizar grupos y registro<\/span><\/button>/)
  const tabs = rendered.match(/<button role="tab"[\s\S]*?<\/button>/g)
  assert.equal(tabs.length, 4)
  tabs.forEach((tab, index) => {
    assert.match(tab, /data-action-help/)
    assert.ok(tab.includes(`data-icon=${['eye', 'flag', 'plus', 'shop'][index]}`))
  })
  assert.match(AjoHabits.styles.cssText, /button\.action-delete/)
})

test('compact actions retain accessible help; calendar and shortcuts keep visible labels', () => {
  const instance = component()
  instance.data = data()
  instance.date = instance.data.date
  instance.pending = { commandId: 'pending' }
  const views = [instance.render()]
  instance.groupDraft = { id: 1, title: 'Mi mañana', goalDays: 30 }
  instance.activityDraft = { groupId: 1, id: 2, title: 'Leer', minutes: 2, position: 1 }
  for (const status of ['running', 'paused']) {
    instance.data.session = { id: 8, groupId: 1, activityId: 2, status, elapsedMs: 0, durationSeconds: 120 }
    views.push(instance.render())
  }
  let actionCount = 0
  for (const view of views) {
    for (const button of flatten(view).match(/<button\b[\s\S]*?<\/button>/g)) {
      const body = button.slice(button.indexOf('>') + 1, button.lastIndexOf('</button>'))
      if (/shortcut-button/.test(button)) {
        assert.match(body, /action-label/)
        continue
      }
      if (/aria-pressed=/.test(button)) {
        assert.doesNotMatch(button, /data-action-help|action-label/)
        assert.ok(body.replace(/<[^>]*>/g, '').trim(), 'navigation keeps visible text')
        continue
      }
      actionCount++
      const attrs = button.slice(0, button.indexOf('>'))
      assert.match(attrs, /data-action-help/)
      assert.match(attrs, /aria-label=(?:"[^"]+"|[^>\n]+)/)
      assert.match(attrs, /title=(?:"[^"]{20,}"|[^>\n]{20,})/)
      assert.equal(body.replace(/<svg[\s\S]*?<\/svg>|<span class="action-label">[\s\S]*?<\/span>/g, '').trim(), '', attrs)
    }
  }
  assert.ok(actionCount > 60)
  assert.match(flatten(instance.renderSession()), /title="Detiene el temporizador sin marcar la actividad terminada\."/)
})

test('group UI exposes configurable forms, progress semantics and date-selected local reports', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    paths.push(path)
    assert.equal(options.credentials, 'same-origin')
    return json(data(new URL(path, 'http://localhost').searchParams.get('month') || undefined))
  })
  const instance = component()
  instance.zone = 'America/Mexico_City'
  await instance.load()
  await instance.selectDay('2026-11-28')
  assert.equal(new URL(paths[0], 'http://localhost').searchParams.get('timezone'), instance.zone)
  assert.equal(new URL(paths[1], 'http://localhost').searchParams.get('month'), '2026-11')
  assert.equal(instance.date, '2026-11-28')
  const markup = flatten(instance.render())
  assert.match(markup, /Faltan 29 días para tu meta de hábito/)
  assert.match(markup, /no consecutivos/)
  assert.match(markup, /no garantiza formar un hábito/)
  assert.match(markup, /Siguiente: Leer/)
  assert.match(markup, /Calendario mensual/)
  assert.match(markup, /Registro del 2026-11-28/)
  assert.match(markup, /Meta de días acumulados/)
  assert.match(markup, /America\/Mexico_City/)
  assert.match(markup, /Sin temporizador: 0 s/)
  assert.doesNotMatch(markup, /Gemini|<ajo-chat/)
})

test('early Terminada confirms and sends just one completion, next activity waits for a new explicit start', async (t) => {
  storage(t)
  let accept = false
  confirmation(t, () => accept)
  const saved = data(), posts = []
  saved.session = { id: 4, activityId: 2, groupId: 1, groupTitle: 'Mi mañana', title: 'Leer',
    durationSeconds: 120, elapsedMs: 12000, status: 'running' }
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version++
      saved.session = null
      saved.groups[0].activities[0].completedToday = true
    }
    return json(saved)
  })
  const instance = component()
  await instance.load()
  await instance.complete(saved.groups[0], saved.groups[0].activities[0])
  assert.equal(posts.length, 0)
  accept = true
  await Promise.all([instance.complete(saved.groups[0], saved.groups[0].activities[0]),
    instance.complete(saved.groups[0], saved.groups[0].activities[0])])
  assert.equal(posts.length, 1)
  assert.equal(posts[0].command, 'complete')
  assert.equal(posts[0].timezone, 'America/Mexico_City')
  assert.equal(posts[0].activityId, 2)
  assert.equal(posts[0].version, 3)
  assert.equal(instance.data.session, null)
  assert.match(flatten(instance.render()), /Siguiente: Caminar/)
  assert.match(instance.notice, /checkbox no inicia la siguiente/)
})

test('daily checkbox confirms intent, restores cancelled state and only checks after backend synchronization', async (t) => {
  storage(t)
  let accept = false
  confirmation(t, () => accept)
  const saved = data(), posts = []
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version++
      saved.groups[0].activities[0].completedToday = true
    }
    return json(saved)
  })
  const instance = component()
  await instance.load()
  const check = () => bindings(instance.renderGroup(instance.data.groups[0]))
    .find((item) => item.event === 'change' && item.element.includes('Terminada hoy: Leer'))
  assert.match(check().element, /type="checkbox" .checked=false/)
  const target = { checked: true }
  check().handler({ target })
  assert.equal(target.checked, false)
  assert.equal(posts.length, 0)
  assert.equal(instance.data.groups[0].activities[0].completedToday, false)
  accept = true
  check().handler({ target })
  // The confirmation handler returns immediately; send must finish and refresh first.
  while (instance.busy) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(posts.length, 1)
  assert.equal(posts[0].command, 'complete')
  assert.match(check().element, /.checked=true\s+\?disabled=false/)
  const reload = component()
  await reload.load()
  assert.equal(reload.data.groups[0].activities[0].completedToday, true)
  assert.match(flatten(reload.renderGroup(reload.data.groups[0])), /Siguiente: Caminar/)
})

test('group flag has accessible SVG, visible help, explicit confirmation and a single group command', async (t) => {
  storage(t)
  let accept = false, question = ''
  confirmation(t, (message) => { question = message; return accept })
  const saved = data(), posts = []
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version++
      saved.groups[0].activities.forEach((item) => { item.completedToday = true })
      saved.groups[0].achievedDays.push(saved.today)
    }
    return json(saved)
  })
  const instance = component()
  await instance.load()
  let view = instance.renderGroup(instance.data.groups[0])
  const markup = flatten(view)
  assert.match(markup, /aria-label="Completar grupo"/)
  assert.match(markup, /title=Completar grupo: Mi mañana/)
  assert.match(markup, /aria-describedby=complete-group-help-1/)
  assert.match(markup, /id=complete-group-help-1>Marca todas las actividades de este grupo/)
  assert.match(markup, /<svg viewBox="0 0 24 24" aria-hidden="true"/)
  const flag = bindings(view).find((item) => item.element.includes('aria-label="Completar grupo"'))
  await flag.handler()
  assert.equal(posts.length, 0)
  assert.match(question, /TODAS las 2 actividades/)
  assert.match(question, /no se añadirá tiempo a las demás/)
  accept = true
  await flag.handler()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].command, 'completeGroup')
  assert.equal(posts[0].groupId, 1)
  assert.equal('activityId' in posts[0], false)
  assert.match(instance.notice, /Sin tiempo inventado/)
  view = instance.renderGroup(instance.data.groups[0])
  assert.match(bindings(view).find((item) => item.element.includes('aria-label="Completar grupo"')).element, /\?disabled=true/)
  assert.match(flatten(view), /Todas las actividades de hoy están terminadas/)
  instance.data.session = { groupId: 99, activityId: 100 }
  instance.data.groups[0].activities[0].completedToday = false
  assert.match(bindings(instance.renderGroup(instance.data.groups[0]))
    .find((item) => item.element.includes('aria-label="Completar grupo"')).element, /\?disabled=true/)
})

test('clickable grip reveals keyboard-operable same-group move controls and next activity follows saved order', async (t) => {
  storage(t)
  const saved = data(), posts = []
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version++
      saved.groups[0].activities.reverse()
      saved.groups[0].activities.forEach((item, index) => { item.position = index + 1 })
    }
    return json(saved)
  })
  const instance = component()
  await instance.load()
  const view = () => instance.renderGroup(instance.data.groups[0], true)
  const grip = bindings(view()).find((item) => item.element.includes('Mover actividad: Caminar'))
  assert.match(grip.element, /aria-expanded=false/)
  grip.handler()
  assert.deepEqual(instance.moving, { groupId: 1, activityId: 3 })
  assert.match(bindings(view()).find((item) => item.element.includes('Mover actividad: Caminar')).element, /aria-expanded=true/)
  assert.match(flatten(view()), /Mover «Caminar» dentro de «Mi mañana» · Posición 2 de 2/)
  await bindings(view()).find((item) => item.element.includes('Subir: Caminar')).handler()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].command, 'reorderActivity')
  assert.equal(posts[0].groupId, 1)
  assert.equal(posts[0].activityId, 3)
  assert.equal(posts[0].position, 1)
  assert.match(instance.notice, /Orden guardado/)
  assert.match(bindings(view()).find((item) => item.element.includes('Subir: Caminar')).element, /\?disabled=true/)
  assert.match(flatten(instance.renderGroup(instance.data.groups[0])), /Siguiente: Caminar/)
  const reload = component()
  await reload.load()
  assert.equal(reload.data.groups[0].activities[0].id, 3)
  // Old documents may have gapped positions; editing uses the visible ordinal.
  instance.data.groups[0].activities[0].position = 100
  bindings(view()).find((item) => item.element.includes('Editar actividad: Caminar')).handler()
  assert.equal(instance.activityDraft.position, 1)
})

function pointerFixture(t, instance, activityId = 2, pointerType = 'touch') {
  const doc = new EventTarget(), win = new EventTarget()
  for (const [key, value] of [['document', doc], ['window', win]]) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    })
  }
  const bounds = { left: 10, right: 310, top: 100, bottom: 400 }
  const rows = instance.data.groups[0].activities.filter((item) => !item.archived).map((activity, index) => ({
    dataset: { activityId: String(activity.id) },
    getBoundingClientRect: () => ({ top: 100 + index * 100, bottom: 200 + index * 100 }),
  }))
  const list = { querySelectorAll: () => rows, getBoundingClientRect: () => bounds }
  const grip = new EventTarget()
  let captured = false, releases = 0
  grip.closest = (selector) => { assert.equal(selector, 'ol'); return list }
  grip.setPointerCapture = (id) => { assert.equal(id, 17); captured = true }
  grip.hasPointerCapture = () => captured
  grip.releasePointerCapture = () => { captured = false; releases++ }
  const event = (type, x, y, extra = {}) => {
    const e = new Event(type, { cancelable: true })
    Object.assign(e, { pointerId: 17, pointerType, isPrimary: true, button: 0,
      clientX: x, clientY: y, ...extra })
    return e
  }
  const fire = (type, x = 50, y = 150, extra) => {
    const e = event(type, x, y, extra)
    grip.dispatchEvent(e)
    return e
  }
  const start = (extra = {}) => {
    const e = event('pointerdown', 50, activityId === 2 ? 150 : 350, extra)
    Object.defineProperty(e, 'currentTarget', { value: grip })
    const activity = instance.data.groups[0].activities.find((a) => a.id === activityId)
    if (activity.archived) instance.startDrag(e, instance.data.groups[0], activity)
    else bindings(instance.renderGroup(instance.data.groups[0], true))
      .find((item) => item.event === 'pointerdown' && item.element.includes(`Mover actividad: ${activity.title}.`)).handler(e)
  }
  return { start, fire, doc, win, grip, get captured() { return captured }, get releases() { return releases } }
}

function dragComponent() {
  const instance = component()
  instance.data = data()
  instance.tab = 'manage'
  instance.data.groups[0].activities.push({ id: 4, title: 'Descansar', durationSeconds: 60, position: 3 })
  return instance
}

test('grip pointer capture previews down/up for touch, mouse and pen; one drop writes once and preserves drafts and timer', async (t) => {
  storage(t)
  for (const [activityId, pointerType, destinationY, expected] of [[2, 'touch', 380, 3], [4, 'mouse', 110, 1], [4, 'pen', 210, 2]]) {
    const instance = dragComponent(), posts = []
    const fixture = pointerFixture(t, instance, activityId, pointerType)
    const groupDraft = { title: 'Pendiente', goalDays: 99 }
    const activityDraft = { groupId: 1, title: 'Sin guardar', minutes: '15', position: '2' }
    instance.groupDraft = groupDraft
    instance.activityDraft = activityDraft
    instance.data.session = { id: 42, groupId: 1, activityId, status: 'running', elapsedMs: 2000 }
    const saved = structuredClone(instance.data)
    const history = JSON.stringify({ report: saved.report, overview: saved.overview })
    t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
      if (options.method === 'POST') {
        const body = JSON.parse(options.body)
        posts.push(body)
        const activities = saved.groups[0].activities
        activities.splice(body.position - 1, 0, activities.splice(activities.findIndex((a) => a.id === body.activityId), 1)[0])
        saved.version++
      }
      return json(saved)
    })
    fixture.start()
    assert.equal(fixture.captured, true)
    fixture.fire('pointermove', 50, destinationY)
    assert.equal(instance.drag.position, expected)
    assert.match(flatten(instance.renderGroup(instance.data.groups[0], true)), /Soltar aquí · Posición/)
    assert.deepEqual(instance.data.groups[0].activities.map((a) => a.id), [2, 3, 4], 'preview must not mutate saved order')
    fixture.fire('pointerup', 50, destinationY)
    fixture.fire('pointerup', 50, destinationY)
    fixture.fire('pointermove', 50, 150)
    while (instance.busy) await new Promise((resolve) => setImmediate(resolve))
    assert.equal(posts.length, 1)
    assert.equal(posts[0].command, 'reorderActivity')
    assert.equal(posts[0].position, expected)
    assert.equal(posts[0].activityId, activityId)
    assert.equal(posts[0].groupId, 1)
    assert.equal(instance.drag, null)
    assert.equal(fixture.captured, false)
    assert.equal(fixture.releases, 1)
    assert.strictEqual(instance.groupDraft, groupDraft)
    assert.strictEqual(instance.activityDraft, activityDraft)
    assert.deepEqual(instance.data.session, saved.session)
    assert.equal(JSON.stringify({ report: instance.data.report, overview: instance.data.overview }), history)
    // The browser's post-drag click must not open/toggle the fallback controls.
    instance.gripClick(instance.data.groups[0], { id: activityId }, { detail: 1 })
    assert.equal(instance.moving, null)
  }
})

test('click, threshold, same-position drop, Escape, pointercancel and capture loss never write; fallback remains keyboard accessible', (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Cancelled gestures must not write or refresh'))
  for (const reason of ['click', 'threshold', 'same', 'Escape', 'pointercancel', 'lostpointercapture', 'blur', 'tab', 'disconnect']) {
    const instance = dragComponent()
    const fixture = pointerFixture(t, instance)
    fixture.start()
    if (reason === 'click') fixture.fire('pointerup')
    else if (reason === 'threshold') fixture.fire('pointerup', 52, 152)
    else {
      fixture.fire('pointermove', 50, reason === 'same' ? 170 : 380)
      if (reason === 'Escape') {
        const event = new Event('keydown', { cancelable: true })
        Object.defineProperty(event, 'key', { value: 'Escape' })
        fixture.doc.dispatchEvent(event)
        assert.equal(event.defaultPrevented, true)
      } else if (reason === 'blur') fixture.win.dispatchEvent(new Event('blur'))
      else if (reason === 'tab') instance.selectTab('start')
      else if (reason === 'disconnect') instance.disconnectedCallback()
      else fixture.fire(reason === 'same' ? 'pointerup' : reason, 50, reason === 'same' ? 170 : 380)
    }
    fixture.fire('pointerup', 50, 380)
    assert.equal(instance.drag, null)
    assert.equal(fixture.captured, false)
    assert.equal(fixture.releases, 1)
    assert.deepEqual(instance.data.groups[0].activities.map((a) => a.id), [2, 3, 4])
    instance.gripClick(instance.data.groups[0], { id: 2 }, { detail: 0 })
    assert.deepEqual(instance.moving, { groupId: 1, activityId: 2 })
    assert.match(flatten(instance.renderGroup(instance.data.groups[0], true)), /Subir[\s\S]*Bajar/)
  }
  assert.match(AjoHabits.styles.cssText, /\.grip \{ touch-action: none;/)
  assert.equal((AjoHabits.styles.cssText.match(/touch-action:/g) || []).length, 1)
})

test('cross-group/outside drop, archived, busy, pending, syncing and non-primary pointers cannot reorder', (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Invalid gestures must not write'))
  for (const reason of ['outside', 'busy', 'pending', 'syncing', 'archived', 'groupArchived', 'secondary', 'foreign', 'changed']) {
    const instance = dragComponent()
    instance.data.groups.push({ id: 99, activities: [{ id: 100 }] })
    const fixture = pointerFixture(t, instance)
    if (reason === 'archived') instance.data.groups[0].activities[0].archived = true
    if (reason === 'groupArchived') instance.data.groups[0].archived = true
    if (reason === 'busy') instance.busy = true
    if (reason === 'pending') instance.pending = { command: 'start' }
    if (reason === 'syncing') instance.syncing = true
    fixture.start()
    if (['busy', 'pending', 'syncing', 'archived', 'groupArchived'].includes(reason)) {
      assert.equal(instance.drag, null)
      assert.equal(fixture.captured, false)
      continue
    }
    if (reason === 'secondary') {
      fixture.fire('pointermove', 50, 380, { pointerId: 18 })
      assert.equal(instance.drag.active, false)
      instance.cancelDrag()
      continue
    }
    fixture.fire('pointermove', 50, 380)
    if (reason === 'outside') fixture.fire('pointerup', 50, 500)
    else if (reason === 'foreign') fixture.fire('pointerup', 350, 380)
    else {
      instance.data.groups[0].activities.reverse()
      fixture.fire('pointerup', 50, 380)
    }
    assert.equal(instance.drag, null)
    assert.equal(fixture.captured, false)
  }
  const instance = dragComponent(), fixture = pointerFixture(t, instance)
  fixture.start()
  fixture.fire('pointermove', 50, 380)
  instance.busy = true
  fixture.fire('pointerup', 50, 380)
  assert.equal(instance.drag, null)
})

test('only primary grip starts a drag; polling waits and capture failure cleans listeners without writes', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Holding a grip must not fetch'))
  const instance = dragComponent(), fixture = pointerFixture(t, instance)
  assert.equal(bindings(instance.renderGroup(instance.data.groups[0], true))
    .filter((item) => item.event === 'pointerdown').every((item) => item.element.includes('class="icon grip"')), true)
  fixture.start({ isPrimary: false })
  assert.equal(instance.drag, null)
  fixture.start({ button: 2 })
  assert.equal(instance.drag, null)
  fixture.start()
  await instance.load()
  assert.equal(instance.syncing, false)
  instance.cancelDrag()
  fixture.grip.setPointerCapture = () => { throw new Error('Pointer is no longer active') }
  fixture.start()
  assert.equal(instance.drag, null)
  fixture.fire('pointermove', 50, 380)
  fixture.fire('pointerup', 50, 380)
  assert.equal(instance.busy, false)
})

test('failed drag persistence explicitly restores server order, keeps drafts and retains retry identity on lost response', async (t) => {
  storage(t)
  for (const failure of ['conflict', 'lost']) {
    const instance = dragComponent(), fixture = pointerFixture(t, instance)
    const original = structuredClone(instance.data), posts = []
    instance.activityDraft = { groupId: 1, title: 'Borrador intacto' }
    t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
      if (options.method === 'POST') {
        posts.push(JSON.parse(options.body))
        if (failure === 'lost') throw new TypeError('Sin conexión')
        return json({ error: 'Cambió en otra pestaña' }, 409)
      }
      return json(original)
    })
    fixture.start()
    fixture.fire('pointermove', 50, 380)
    fixture.fire('pointerup', 50, 380)
    while (instance.busy) await new Promise((resolve) => setImmediate(resolve))
    assert.equal(posts.length, 1)
    assert.match(instance.error, /No se pudo confirmar el orden.*orden del servidor/)
    assert.deepEqual(instance.data.groups[0].activities, original.groups[0].activities)
    assert.equal(instance.activityDraft.title, 'Borrador intacto')
    assert.equal(instance.drag, null)
    if (failure === 'lost') {
      assert.deepEqual(instance.pending, posts[0])
      await instance.send(null, {}, true)
      assert.deepEqual(posts[1], posts[0])
      instance.clearPending()
    } else assert.equal(instance.pending, null)
  }
})

test('race uses existing mascot and real achieved days, bounds position and disables all motion on reduced motion', () => {
  const group = data().groups[0]
  for (const [days, position] of [[0, 0], [15, 50], [30, 100], [35, 100]]) {
    group.achievedDays = Array(days).fill('2026-12-01')
    const markup = flatten(renderGroupProgress(group))
    assert.match(markup, new RegExp(`left: ${position}%`))
    assert.match(markup, new RegExp(`max=30 value=${Math.min(days, 30)}`))
    assert.match(markup, /Ajolote financiero mexicano sonriente.png/)
    assert.match(markup, /aria-hidden="true"/)
    assert.match(markup, /días logrados acumulados/)
    assert.match(markup, /animación decorativa/)
  }
  assert.match(AjoHabits.styles.cssText, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.runner \{ transition: none; \}\s*\.runner img \{ animation: none;/)
})

test('lost response survives reload under the same owner key and retries UUID/version exactly', async (t) => {
  const savedStorage = storage(t)
  const saved = data(), posts = []
  let fail = true
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      saved.version = 4
      if (fail) throw new TypeError('Respuesta perdida')
    }
    return json(saved)
  })
  const first = component()
  await first.load()
  await first.send('start', { groupId: 1, activityId: 2 })
  assert.ok(first.pending)
  assert.ok(savedStorage.get(saved.storageKey))
  const reload = component()
  await reload.load()
  assert.deepEqual(reload.pending, posts[0])
  assert.equal(reload.disabled, true)
  fail = false
  await reload.send(null, {}, true)
  assert.deepEqual(posts[0], posts[1])
  assert.equal(reload.pending, null)
  assert.equal(savedStorage.size, 0)
})

test('another account never retries a pending body belonging to the previous account', async (t) => {
  const savedStorage = storage(t)
  savedStorage.set('momentum-habits:7', JSON.stringify({ command: 'archiveGroup', groupId: 1 }))
  const saved = data()
  saved.storageKey = 'momentum-habits:8'
  t.mock.method(globalThis, 'fetch', async () => json(saved))
  const instance = component()
  await instance.load()
  assert.equal(instance.pending, null)
})

test('500 keeps retry identity; version conflict refreshes and clears pending, no blind resubmission', async (t) => {
  storage(t)
  let status = 500, posts = 0
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') { posts++; return json({ error: 'Cambió en otra pestaña' }, status) }
    return json({ ...data(), version: 4 })
  })
  const instance = component()
  await instance.load()
  await instance.send('complete', { groupId: 1, activityId: 2 })
  assert.ok(instance.pending)
  status = 409
  await instance.send(null, {}, true)
  assert.equal(instance.pending, null)
  assert.equal(instance.data.version, 4)
  assert.equal(posts, 2)
  assert.match(instance.error, /otra pestaña/)
})

test('timer reconstructs server elapsed time, pause freezes, zero does not create completion or next session', async () => {
  const instance = component()
  instance.data = data()
  instance.data.session = { id: 4, activityId: 2, groupId: 1, groupTitle: 'Mi mañana', title: 'Leer',
    durationSeconds: 120, elapsedMs: 10000, status: 'running' }
  instance.now = instance.data.serverNow + 5000
  assert.equal(instance.remaining, 105000)
  instance.data.session.status = 'paused'
  assert.equal(instance.remaining, 110000)
  instance.data.session.status = 'running'
  instance.now += 999999
  assert.equal(instance.remaining, 0)
  assert.equal(instance.data.groups[0].activities[0].completedToday, false)
  assert.match(flatten(instance.render()), /Terminada · Guardar y confirmar/)
  instance.data.session = null
  assert.match(flatten(instance.render()), /Siguiente: Leer/)
})

test('archive requires confirmation, reports display archived snapshots and real seconds', async (t) => {
  storage(t)
  let accept = false
  confirmation(t, () => accept)
  const posts = [], saved = data()
  saved.report = [{ groupTitle: 'Nombre histórico', title: 'Leer antes', elapsedMs: 12500,
    completed: true, sessions: [{ id: 4, title: 'Leer antes', groupTitle: 'Nombre histórico', elapsedMs: 12500, status: 'finished' }] }]
  saved.overview.days[0].groups[0] = {
    title: 'Nombre histórico', snapshot: false, status: 'partial', elapsedMs: 12500,
    activities: saved.report.map((entry) => ({ ...entry, required: false, durationSeconds: 120 })),
  }
  t.mock.method(globalThis, 'fetch', async (_path, options = {}) => {
    if (options.method === 'POST') posts.push(JSON.parse(options.body))
    return json(saved)
  })
  const instance = component()
  await instance.load()
  await instance.archive(saved.groups[0])
  assert.equal(posts.length, 0)
  accept = true
  await instance.archive(saved.groups[0])
  assert.equal(posts[0].command, 'archiveGroup')
  const markup = flatten(instance.render())
  assert.match(markup, /Nombre histórico · Leer antes/)
  assert.match(markup, /Tiempo efectivo: 0 min 12 s/)
})

test('late fetch cannot change disconnected instance or overwrite form drafts on polling', async (t) => {
  let resolve
  t.mock.method(globalThis, 'fetch', () => new Promise((done) => { resolve = done }))
  const instance = component()
  const loading = instance.load()
  Object.defineProperty(instance, 'isConnected', { value: false })
  resolve(json(data()))
  await loading
  assert.equal(instance.data, null)
  t.mock.method(globalThis, 'fetch', async () => json(data()))
  const connected = component()
  connected.groupDraft = { title: 'Borrador', goalDays: 100 }
  connected.activityDraft = { title: 'Otro borrador', groupId: 1, minutes: 25 }
  await connected.load()
  assert.equal(connected.groupDraft.title, 'Borrador')
  assert.equal(connected.activityDraft.minutes, 25)
})

test('four accessible icon tabs default to Panorama; switching and keyboard navigation preserve running timer and drafts', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Switching tabs must not fetch or restart timers'))
  const instance = component()
  instance.data = data()
  instance.data.session = { id: 4, activityId: 2, groupId: 1, durationSeconds: 120,
    elapsedMs: 12500, status: 'running' }
  instance.now = instance.data.serverNow + 5000
  instance.groupDraft = { title: 'Sin guardar', goalDays: 42 }
  const session = instance.data.session
  const focus = []
  Object.defineProperty(instance, 'updateComplete', { value: Promise.resolve() })
  Object.defineProperty(instance, 'renderRoot', { value: {
    querySelector: (selector) => ({ focus: () => focus.push(selector) }),
  } })
  assert.equal(instance.tab, 'overview')
  const markup = flatten(instance.render())
  assert.equal((markup.match(/role="tab"/g) || []).length, 4)
  assert.equal((markup.match(/role="tabpanel"/g) || []).length, 4)
  const tabMarkup = markup.match(/<button role="tab"[\s\S]*?<\/button>/g)
  for (const [index, label] of ['Panorama', 'Iniciar', 'Agregar y editar', 'Tienda'].entries()) {
    assert.ok(tabMarkup[index].includes(`aria-label=${label}`))
    assert.ok(tabMarkup[index].includes(`class="action-label">${label}</span>`))
    assert.match(tabMarkup[index], /title=/)
    assert.ok(tabMarkup[index].includes(`tabindex=${index === 0 ? '0' : '-1'}`))
  }
  assert.match(markup, /Descubre grupos gratuitos/)
  assert.doesNotMatch(markup, /<momentum-store/)
  instance.selectTab('shop')
  assert.match(flatten(instance.render()), /<momentum-store/)
  instance.selectTab('overview')
  for (const id of ['overview', 'start', 'manage', 'shop']) {
    assert.match(markup, new RegExp(`aria-controls=panel-${id}`))
    assert.match(markup, new RegExp(`id="panel-${id}" aria-labelledby="tab-${id}"`))
  }
  let prevented = 0
  for (const [key, expected] of [['ArrowRight', 'start'], ['ArrowRight', 'manage'],
    ['ArrowRight', 'shop'], ['ArrowRight', 'overview'], ['ArrowLeft', 'shop'], ['Home', 'overview'], ['End', 'shop']]) {
    instance.tabKeydown({ key, preventDefault: () => prevented++ })
    await Promise.resolve()
    assert.equal(instance.tab, expected)
    assert.equal(focus.at(-1), `#tab-${expected}`)
    assert.equal(instance.data.session, session)
    assert.equal(instance.remaining, 102500)
    assert.equal((flatten(instance.render()).match(/role="tabpanel"/g) || []).length, 4)
    const active = flatten(instance.render()).match(/<button role="tab"[\s\S]*?<\/button>/g)
      .filter((button) => button.includes('aria-selected=true'))
    assert.equal(active.length, 1)
    assert.ok(active[0].includes('tabindex=0'))
  }
  instance.tabKeydown({ key: 'Tab', preventDefault: () => assert.fail('Native Tab navigation must remain available') })
  instance.selectTab('overview')
  assert.equal(prevented, 7)
  assert.equal(instance.groupDraft.title, 'Sin guardar')
})

test('calendar selection reuses monthly data, preserves timer and shows exact daily missing activities', async (t) => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    paths.push(path)
    return json(data(new URL(path, 'http://localhost').searchParams.get('month') || undefined))
  })
  const instance = component()
  await instance.load()
  const original = instance.data
  await instance.selectDay('2026-12-03')
  assert.equal(paths.length, 1)
  assert.equal(instance.data, original)
  const markup = flatten(instance.render())
  assert.match(markup, /Registro del 2026-12-03/)
  assert.match(markup, /Pendiente en configuración actual \(sin obligación futura\)/)
  assert.match(markup, /Sin snapshot del día/)
  assert.match(markup, /Tiempo asignado/)
  assert.match(markup, /role="img"/)
  assert.match(markup, /Tabla de datos de la gráfica/)
  assert.match(markup, /2026-12-03: 0 grupos logrados/)
  await instance.selectMonth('2027-01')
  assert.equal(paths.length, 2)
  assert.equal(instance.date, '2027-01-01')
  await instance.selectDay(instance.data.today)
  assert.equal(paths.length, 3)
  assert.equal(instance.date, '2026-12-01')
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.equal(shiftMonth('2027-01', -1), '2026-12')
  assert.equal(calendarOffset('2026-12'), 1)
  assert.equal(calendarOffset('2026-11'), 6)
})

test('failed month navigation retains the previous monthly context and selected day', async (t) => {
  let fail = false
  t.mock.method(globalThis, 'fetch', async () => {
    if (fail) throw new TypeError('Sin conexión')
    return json(data())
  })
  const instance = component()
  await instance.load()
  await instance.selectDay('2026-12-04')
  fail = true
  await instance.selectMonth('2027-01')
  assert.equal(instance.month, '2026-12')
  assert.equal(instance.date, '2026-12-04')
  assert.match(instance.error, /Sin conexión/)
})
