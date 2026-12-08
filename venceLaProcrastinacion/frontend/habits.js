import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { clockLabel, newCommandId } from './momentum-helpers.js'
import { renderOverview } from './overview-view.js'
import { renderGroupProgress, groupDurationLabel } from './group-progress.js'
import { actionButtonContent, actionHelpRegion, ActionHelpController, actionIconStyles } from './action-icons.js'
import { EditorDialogController, editorDialogStyles } from './editor-dialog.js'
import { routineFrequencies, routineWeekdays, routineScheduledOn, routineScheduleLabel, validRoutineSchedule } from '../../shared/routine-schedule.js'
import './store.js'

const tabs = [
  ['overview', 'Panorama', 'eye', 'Consulta el panorama, el progreso y el calendario de tus actividades.'],
  ['start', 'Iniciar', 'flag', 'Inicia actividades y consulta o corrige lo completado hoy.'],
  ['manage', 'Agregar y editar', 'plus', 'Agrega y edita tus grupos, actividades y tareas libres.'],
  ['shop', 'Tienda', 'shop', 'Descubre grupos gratuitos y agrégalos a tus hábitos.'],
]

export class AjoHabits extends LitElement {
  static properties = {
    data: { state: true }, busy: { state: true }, syncing: { state: true }, error: { state: true },
    notice: { state: true }, date: { state: true }, now: { state: true }, pending: { state: true },
    groupDraft: { state: true }, activityDraft: { state: true },
    tab: { state: true }, month: { state: true }, tasks: { attribute: false }, moving: { state: true },
    taskStartDisabled: { type: Boolean },
    collapsedGroups: { state: true }, editor: { state: true },
    drag: { state: true },
  }
  static styles = css`
    :host { display: block; margin-top: 20px; color: var(--ink); }
    * { box-sizing: border-box; }
    section, article { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: clamp(14px, 3vw, 24px); margin-bottom: 16px; min-width: 0; }
    article { margin-top: 16px; }
    h2, h3, h4 { margin-top: 0; overflow-wrap: anywhere; }
    p { line-height: 1.6; overflow-wrap: anywhere; }
    small, .muted { color: var(--muted); }
    label { display: grid; gap: 6px; margin: 12px 0; font-weight: 600; }
    input, select, button { font: inherit; }
    input, select { width: 100%; padding: 11px; border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--page); }
    .schedule-weekdays { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; border: 1px solid var(--line); border-radius: 10px; padding: 12px; }
    .schedule-weekdays label { display: flex; align-items: center; gap: 8px; margin: 0; }
    .schedule-weekdays input { width: 22px; height: 22px; }
    button { min-height: 44px; padding: 9px 13px; border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--soft); cursor: pointer; }
    button:disabled { opacity: .6; cursor: not-allowed; }
    .primary { background: var(--green); color: var(--on-accent, #fff); font-weight: 700; }
    :focus-visible { outline: 3px solid var(--green); outline-offset: 3px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .group-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    .group-heading h3 { margin: 0; min-width: 0; }
    .group-photo { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
    .group-heading .actions { flex-shrink: 0; margin-left: auto; }
    .group-heading > button { flex-shrink: 0; margin-left: auto; }
    li { padding: 14px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
    ol, ul { padding-left: 22px; }
    .time { font-size: clamp(36px, 6vw, 60px); font-variant-numeric: tabular-nums; }
    .notice { padding: 12px; background: var(--soft); border-radius: 8px; }
    .error { padding: 12px; color: var(--negative, var(--ink)); background: var(--negative-bg, var(--soft)); border: 1px solid var(--negative-line, var(--line)); border-radius: 8px; }
    [hidden] { display: none !important; }
    [role="tablist"] { display: flex; gap: 6px; overflow-x: auto; margin-bottom: 20px; border-bottom: 1px solid var(--line); }
    [role="tab"] { flex: 0 0 auto; padding: 11px 14px 12px; border: 0; border-radius: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--muted); font-size: 12px; font-weight: 650; }
    [role="tab"]:hover { color: var(--green); }
    [role="tab"][aria-selected="true"] { border-bottom-color: var(--green); color: var(--green); }
    .calendar [aria-pressed="true"] { border: 2px solid var(--green); background: var(--soft); font-weight: bold; }
    @media (max-width: 650px) {
      [role="tab"] { padding-inline: 10px; }
    }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
    .metrics div { padding: 12px; border: 1px solid var(--line); border-radius: 8px; }
    dd { margin: 8px 0 0; font-weight: bold; }
    .chart { width: 100%; max-height: 220px; color: var(--green); border-bottom: 1px solid var(--line); }
    table { width: 100%; border-collapse: collapse; font-size: clamp(11px, 2vw, 15px); }
    th, td { padding: 5px; text-align: left; overflow-wrap: anywhere; }
    .calendar { table-layout: fixed; }
    .calendar th { text-align: center; }
    .calendar td { padding: 2px; }
    .calendar button { width: 100%; padding: 5px 0; }
    .calendar button.day-complete { background: #dcfce7; color: #14532d; border-color: #15803d; }
    .calendar button.day-partial { background: #fef3c7; color: #713f12; border-color: #a16207; }
    .calendar button.day-none { background: #fee2e2; color: #7f1d1d; border-color: #b91c1c; }
    .calendar button[aria-current="date"] { outline: 3px solid var(--green); outline-offset: -3px; font-weight: 800; }
    .calendar button[aria-pressed="true"] { box-shadow: inset 0 0 0 2px currentColor; }
    .today-highlight { padding: 14px; border: 2px solid var(--green); border-radius: 12px; background: var(--soft); }
    .routine-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 250px)); gap: 12px; align-items: start; margin-bottom: 16px; }
    .routine-grid > article { display: flex; flex-direction: column; min-height: 300px; padding: 16px; margin: 0; }
    .routine-grid .group-heading { flex-direction: column; align-items: center; text-align: center; gap: 10px; }
    .routine-grid .group-heading :is(h3, h4) { margin: 0; }
    .routine-grid .group-heading .actions { margin: 0; justify-content: center; gap: 6px; }
    .routine-card > .shortcut-button, .routine-shortcut > .shortcut-button { margin-top: auto; width: 100%; }
    .routine-grid .goal { margin: 12px 0; font-size: 13px; }
    .routine-grid .goal p { line-height: 1.4; }
    .routine-shortcut > h4 { text-align: center; }
    .activity-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 220px)); gap: 10px; padding: 0; list-style: none; }
    .activity-cards > li { display: flex; flex-direction: column; min-height: 240px; padding: 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--soft); font-size: 13px; }
    .activity-cards > li > .actions { margin-top: auto; padding-top: 12px; }
    .activity-order.activity-cards { display: flex; flex-direction: column; }
    .shortcut-button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
    .create-options { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 220px)); gap: 12px; margin: 18px 0; }
    .create-options > button { display: flex; gap: 12px; align-items: center; padding: 22px; text-align: left; }
    :host-context([data-photo-background]) :is(section, article) {
      background: color-mix(in srgb, var(--surface) var(--photo-panel-opacity, 92%), transparent);
      -webkit-backdrop-filter: var(--photo-panel-blur, blur(12px));
      backdrop-filter: var(--photo-panel-blur, blur(12px));
    }
    .calendar small { display: block; font-size: 11px; }
    [aria-current="date"] { text-decoration: underline; }
    progress { display: block; width: 100%; accent-color: var(--green); }
    .goal { margin: 16px 0; }
    .completion-check { display: flex; align-items: center; gap: 8px; min-height: 44px; margin: 0; cursor: pointer; }
    .completion-check input { width: 22px; height: 22px; accent-color: var(--green); }
    .icon { width: 44px; padding: 10px; }
    .icon svg { display: block; width: 22px; height: 22px; fill: currentColor; }
    .reorder { margin-top: 10px; padding: 10px; border: 1px solid var(--line); border-radius: 8px; }
    .grip { touch-action: none; user-select: none; cursor: grab; }
    .grip:active { cursor: grabbing; }
    .activity-order { display: flex; flex-direction: column; }
    .activity-order > li { position: relative; padding-bottom: 40px; }
    .drop-preview { outline: 3px dashed var(--green); background: var(--soft); border-radius: 8px; }
    .drop-label { position: absolute; bottom: 8px; left: 0; font-weight: bold; color: var(--green); }
    .race { position: relative; margin: 44px 24px 12px; }
    .race progress { height: 14px; }
    .daily-race progress { accent-color: #248348; }
    .daily-race progress::-webkit-progress-value { background: #248348; }
    .daily-race progress::-moz-progress-bar { background: #248348; }
    .runner { position: absolute; bottom: 5px; transform: translateX(-50%); transition: left .5s ease; pointer-events: none; }
    .runner img { display: block; object-fit: contain; animation: ajo-run .55s ease-in-out infinite alternate; }
    @keyframes ajo-run { from { transform: translateY(0) rotate(-5deg); } to { transform: translateY(-4px) rotate(5deg); } }
    @media (prefers-reduced-motion: reduce) {
      .runner { transition: none; }
      .runner img { animation: none; }
    }
    ${actionIconStyles}
    .shortcut-button, button.shortcut-button[data-action-help], .create-options > button {
      width: auto; height: auto; min-height: 44px; padding: 14px; display: inline-flex; gap: 8px;
    }
    .shortcut-button .action-label, .create-options .action-label {
      position: static; width: auto; height: auto; margin: 0; overflow: visible; clip-path: none; white-space: normal;
    }
    .create-options > button { flex-direction: column; min-height: 240px; text-align: center; justify-content: center; }
    .create-options > button .action-icon { width: 36px; height: 36px; }
    ${editorDialogStyles}
  `

  constructor() {
    super()
    this.actionHelp = new ActionHelpController(this)
    this.editorDialog = new EditorDialogController(this)
    this.editor = ''
    this.data = null
    this.busy = false
    this.syncing = false
    this.error = ''
    this.notice = ''
    this.date = ''
    this.now = 0
    this.pending = null
    this.groupDraft = { title: '', goalDays: 21 }
    this.activityDraft = null
    this.zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    this.generation = 0
    this.tab = 'overview'
    this.collapsedGroups = []
    this.knownGroups = []
    this.month = ''
    this.tasks = []
    this.moving = null
    this.drag = null
  }

  connectedCallback() {
    super.connectedCallback()
    this.load()
    this.ticks = 0
    this.ticker = setInterval(() => {
      if (this.data) this.now = this.data.serverNow + Math.max(0, performance.now() - this.anchor)
      this.ticks++
      if (document.visibilityState !== 'hidden' && (this.ticks % 15 === 0 ||
          (this.data?.session?.status === 'running' && this.remaining === 0))) this.load()
    }, 1000)
    this.onVisible = () => { if (document.visibilityState !== 'hidden') this.load() }
    document.addEventListener('visibilitychange', this.onVisible)
    window.addEventListener('focus', this.onVisible)
  }

  disconnectedCallback() {
    this.cancelDrag()
    super.disconnectedCallback()
    this.generation++
    clearInterval(this.ticker)
    document.removeEventListener('visibilitychange', this.onVisible)
    window.removeEventListener('focus', this.onVisible)
  }

  get disabled() { return this.busy || this.syncing || !this.data || !!this.pending }
  get remaining() {
    const session = this.data?.session
    return session ? Math.max(0, session.durationSeconds * 1000 - session.elapsedMs -
      (session.status === 'running' ? Math.max(0, this.now - this.data.serverNow) : 0)) : 0
  }

  async refresh() {
    const generation = this.generation
    const before = performance.now()
    const query = new URLSearchParams({ timezone: this.data?.timezone || this.zone, ...(this.date ? { date: this.date } : {}),
      ...(this.month || this.date ? { month: this.month || this.date.slice(0, 7) } : {}) })
    const data = await apiRequest(`/api/momentum/habits?${query}`)
    if (!this.isConnected || generation !== this.generation) return
    const addedGroups = data.groups.filter((group) => !this.knownGroups.includes(group.id))
    this.collapsedGroups = [...this.collapsedGroups, ...addedGroups.flatMap((group) => [group.id, `manage:${group.id}`])]
    this.knownGroups = data.groups.map((group) => group.id)
    this.data = data
    this.date ||= data.today
    this.month ||= data.overview?.month || this.date.slice(0, 7)
    this.anchor = (before + performance.now()) / 2
    this.now = data.serverNow
    try {
      const saved = globalThis.sessionStorage?.getItem(data.storageKey)
      if (!this.pending && saved) this.pending = JSON.parse(saved)
    } catch { /* Storage may be disabled; server idempotency remains authoritative. */ }
  }

  async load() {
    if (this.busy || this.syncing || this.drag) return
    this.syncing = true
    if (!this.editorDialog.active) this.error = ''
    try { await this.refresh() }
    catch (error) { if (this.isConnected) this.error = error.message }
    finally { this.syncing = false }
  }

  selectTab(tab) { this.cancelDrag(); this.tab = tab }

  tabKeydown(event) {
    const index = tabs.findIndex(([id]) => id === this.tab)
    const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    this.selectTab(tabs[next][0])
    this.updateComplete.then(() => this.renderRoot.querySelector(`#tab-${tabs[next][0]}`)?.focus())
  }

  async selectMonth(month) {
    if (this.busy || this.syncing) return
    const previous = { month: this.month, date: this.date }
    this.month = month
    this.date = `${month}-01`
    await this.load()
    if (this.data?.overview?.month !== month) {
      this.month = previous.month
      this.date = previous.date
    }
  }

  async selectDay(date) {
    if (this.busy || this.syncing) return
    if (date.slice(0, 7) !== this.month) {
      await this.selectMonth(date.slice(0, 7))
      if (this.month !== date.slice(0, 7)) return
    }
    this.date = date
  }

  async goToday() {
    await this.selectDay(this.data.today)
    if (this.date !== this.data.today) return
    await this.updateComplete
    const heading = this.renderRoot.querySelector('#selected-day-heading')
    heading?.scrollIntoView({ block: 'start' })
    heading?.focus({ preventScroll: true })
  }

  async startRoutine(group) {
    if (this.disabled || this.data.session) return
    await this.selectDay(this.data.today)
    if (this.date !== this.data.today || this.disabled || this.data.session) return
    group = this.data.groups.find((item) => item.id === group.id)
    if (!group) { this.error = 'La rutina ya no está disponible. Actualiza los datos.'; return }
    if (!routineScheduledOn(group.schedule, this.data.today)) {
      this.error = 'Esta rutina no está programada para hoy.'
      return
    }
    const activity = group.activities.find((item) => !item.archived && !item.completedToday)
    if (!activity) return
    this.selectTab('start')
    this.collapsedGroups = [...this.collapsedGroups.filter((key) => typeof key === 'string'),
      ...this.data.groups.filter((item) => item.id !== group.id).map((item) => item.id)]
    await this.updateComplete
    this.renderRoot.querySelector(`[data-group-id="${group.id}"]`)?.scrollIntoView({ block: 'start' })
    await this.send('start', { groupId: group.id, activityId: activity.id })
  }

  async startFreeTask(task) {
    if (this.taskStartDisabled) return
    this.selectTab('start')
    await this.updateComplete
    this.dispatchEvent(new CustomEvent('start-free-task', { detail: { id: task.id }, bubbles: true, composed: true }))
  }

  clearPending() {
    this.pending = null
    try { globalThis.sessionStorage?.removeItem(this.data.storageKey) } catch { /* Optional browser storage. */ }
  }

  async scrollToRoutineTimer() {
    this.selectTab('start')
    await this.updateComplete
    const timer = this.renderRoot.querySelector('#routine-timer')
    timer?.scrollIntoView({ block: 'start' })
    timer?.focus({ preventScroll: true })
  }

  async send(command, fields = {}, retry = false) {
    if (this.busy || this.syncing || !this.data || (this.pending && !retry)) return
    this.cancelDrag()
    const body = retry ? this.pending : { ...fields, command, commandId: newCommandId(),
      version: this.data.version, timezone: this.data.timezone }
    if (!body) return
    this.busy = true
    this.error = ''
    this.notice = ''
    this.pending = body
    let saved = false
    try { globalThis.sessionStorage?.setItem(this.data.storageKey, JSON.stringify(body)) } catch { /* Optional browser storage. */ }
    try {
      await apiRequest('/api/momentum/habits', { method: 'POST', body: JSON.stringify(body) })
      if (!this.isConnected) return
      this.clearPending()
      saved = true
      if (['createGroup', 'editGroup'].includes(body.command)) this.groupDraft = { title: '', goalDays: 21 }
      if (['addActivity', 'editActivity'].includes(body.command)) this.activityDraft = null
      if (['createGroup', 'editGroup', 'addActivity', 'editActivity'].includes(body.command)) this.editorDialog.close(null, true)
      this.notice = body.command === 'complete'
        ? body.startNext ? 'Actividad terminada. Continúa la siguiente actividad pendiente del grupo, si queda alguna.'
          : 'Actividad terminada. Marcar el checkbox no inicia la siguiente actividad.'
        : body.command === 'completeGroup' ? 'Todas las actividades del grupo están terminadas hoy. Sin tiempo inventado ni logros duplicados.'
          : body.command === 'uncomplete' ? 'Actividad reabierta hoy. Tiempo conservado; solo se ajustó el logro de hoy si dejó de estar completo. Es una corrección, no un castigo.'
          : body.command === 'finish' ? 'Tiempo guardado. Marca Terminada solo si completaste la actividad.'
            : body.command === 'reorderActivity' ? 'Orden guardado. La siguiente actividad respeta este orden.' : 'Guardado.'
    } catch (error) {
      if (!this.isConnected) return
      this.error = body.command === 'reorderActivity'
        ? `No se pudo confirmar el orden. Se descartó la vista previa y se consulta el orden del servidor. ${error.message}`
        : body.command === 'uncomplete' && error.status === 400 && /comando.*no v[aá]lid/i.test(error.message)
          ? 'El backend no reconoce la acción de desmarcar. Actualiza también venceLaProcrastinacion/server/habits.js, reinicia el backend y recarga la página. No se modificaron tus registros.'
        : error.message
      if (error.status && error.status < 500) this.clearPending()
    } finally {
      let refreshed = false
      try { if (this.isConnected) { await this.refresh(); refreshed = true } }
      catch {
        if (this.isConnected) this.error = `${this.error ? `${this.error} ` : ''}No se pudo actualizar. Reintenta sincronizar.`
      }
      this.busy = false
      if (saved && refreshed && this.isConnected && this.data.session &&
        (body.command === 'start' || body.command === 'resume' || body.command === 'complete' && body.startNext)) {
        await this.scrollToRoutineTimer()
      }
    }
  }

  complete(group, activity, startNext = false) {
    const session = this.data.session
    if (!globalThis.confirm(`¿Marcar «${activity.title}» como Terminada hoy? Se guardará el tiempo efectivo medido, sin pausas. Sin temporizador no se añadirá tiempo.${startNext ? ' Se iniciará automáticamente la siguiente actividad pendiente del mismo grupo, si existe.' : ''}`)) return
    return this.send('complete', { groupId: group.id, activityId: activity.id,
      ...(startNext ? { startNext: true, sessionId: session?.id } : {}) })
  }

  completeGroup(group) {
    if (!globalThis.confirm(`¿Marcar TODAS las ${group.activities.length} actividades de «${group.title}» como Terminadas hoy? La bandera completa todo el grupo y puede registrar su logro diario. Solo se guardará el tiempo efectivo del temporizador de este grupo, si existe; no se añadirá tiempo a las demás actividades. Puedes desmarcar una actividad hoy para corregirlo.`)) return
    return this.send('completeGroup', { groupId: group.id })
  }

  uncomplete(group, activity) {
    if (this.disabled || !activity.completedToday) return
    const achievement = group.achievedDays.includes(this.data.today)
      ? ' Se descontará únicamente el día logrado de este grupo hoy al dejar de estar completo; recompletarlo restaurará un solo logro.'
      : ''
    if (!globalThis.confirm(`¿Reabrir «${activity.title}» hoy?${achievement} Se conservan todos los tiempos y sesiones reales y los otros días. Es una corrección voluntaria, no un castigo ni una pérdida por descanso.`)) return
    return this.send('uncomplete', { groupId: group.id, activityId: activity.id, date: this.data.today })
  }

  moveActivity(group, activity, position) {
    if (group.archived || activity.archived || !group.activities.some((item) => item.id === activity.id)) return
    return this.send('reorderActivity', { groupId: group.id, activityId: activity.id, position })
  }

  startDrag(event, group, activity) {
    if (this.disabled || this.drag || this.tab !== 'manage' || group.archived || activity.archived ||
        event.isPrimary === false || event.button !== 0) return
    const currentGroup = this.data.groups.find((item) => item.id === group.id && !item.archived)
    if (!currentGroup?.activities.some((item) => item.id === activity.id && !item.archived)) return
    const grip = event.currentTarget
    const list = grip.closest('ol')
    const rows = [...list.querySelectorAll(':scope > li')]
    const ids = currentGroup.activities.filter((item) => !item.archived).map((item) => item.id)
    const origin = ids.indexOf(activity.id) + 1
    this.suppressGripClick = false
    this.drag = { groupId: group.id, activityId: activity.id, pointerId: event.pointerId,
      grip, list, ids, origin, position: origin, startX: event.clientX, startY: event.clientY,
      rows: rows.map((row) => ({ id: Number(row.dataset.activityId), rect: row.getBoundingClientRect() })),
      scrollY: globalThis.scrollY || 0, active: false, valid: true }
    const move = (e) => this.dragMove(e)
    const finish = (e) => this.finishDrag(e)
    const cancel = (e) => { if (e.pointerId === event.pointerId) this.cancelDrag() }
    const escape = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.cancelDrag() }
    }
    const blur = () => this.cancelDrag()
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', finish)
    grip.addEventListener('pointercancel', cancel)
    grip.addEventListener('lostpointercapture', cancel)
    document.addEventListener('keydown', escape)
    window.addEventListener('blur', blur)
    this.drag.cleanup = () => {
      grip.removeEventListener('pointermove', move)
      grip.removeEventListener('pointerup', finish)
      grip.removeEventListener('pointercancel', cancel)
      grip.removeEventListener('lostpointercapture', cancel)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('blur', blur)
      if (grip.hasPointerCapture(event.pointerId)) grip.releasePointerCapture(event.pointerId)
    }
    try { grip.setPointerCapture(event.pointerId) }
    catch { this.cancelDrag() }
  }

  dragMove(event) {
    const drag = this.drag
    if (!drag || event.pointerId !== drag.pointerId) return
    if (this.disabled || this.tab !== 'manage') { this.cancelDrag(); return }
    const active = drag.active || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 8
    if (!active) return
    event.preventDefault()
    const bounds = drag.list.getBoundingClientRect()
    const valid = event.clientX >= bounds.left && event.clientX <= bounds.right &&
      event.clientY >= bounds.top && event.clientY <= bounds.bottom
    // Keep the captured grip in place in the DOM; only the visual order changes.
    const y = event.clientY + (globalThis.scrollY || 0) - drag.scrollY
    const position = 1 + drag.rows.filter((row) => row.id !== drag.activityId &&
      y > (row.rect.top + row.rect.bottom) / 2).length
    this.drag = { ...drag, active, valid, position }
  }

  finishDrag(event) {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return
    this.dragMove(event)
    const drag = this.drag
    if (!drag) return
    this.cancelDrag()
    if (!drag.active || !drag.valid || drag.position === drag.origin || this.disabled) return
    const group = this.data.groups.find((item) => item.id === drag.groupId && !item.archived)
    const activity = group?.activities.find((item) => item.id === drag.activityId && !item.archived)
    if (!activity || group.activities.filter((item) => !item.archived).map((item) => item.id).join() !== drag.ids.join()) return
    return this.moveActivity(group, activity, drag.position)
  }

  cancelDrag() {
    const drag = this.drag
    if (!drag) return
    this.suppressGripClick = drag.active
    this.drag = null
    drag.cleanup()
  }

  gripClick(group, activity, event) {
    if (this.suppressGripClick && event?.detail !== 0) { this.suppressGripClick = false; return }
    this.suppressGripClick = false
    if (this.disabled || this.drag) return
    this.moving = this.moving?.groupId === group.id && this.moving.activityId === activity.id
      ? null : { groupId: group.id, activityId: activity.id }
  }

  archive(group, activity) {
    const message = activity
      ? `¿Eliminar la actividad «${activity.title}»? Se archivará y conservará sus registros y logros.`
      : `¿Eliminar definitivamente el grupo «${group.title}» y todas sus actividades, sesiones, registros y logros de cualquier fecha? No se puede deshacer.`
    if (!globalThis.confirm(message)) return
    return this.send(activity ? 'archiveActivity' : 'archiveGroup', { groupId: group.id, ...(activity ? { activityId: activity.id } : {}) })
  }

  renderGroupForm() {
    const draft = this.groupDraft
    const schedule = draft.schedule || { frequency: 'daily', startDate: this.data.today }
    const changeSchedule = (fields) => { this.groupDraft = { ...this.groupDraft, schedule: { ...schedule, ...fields } } }
    return html`<form @submit=${(event) => {
      event.preventDefault()
      if (event.currentTarget?.reportValidity?.() === false) return
      if (!validRoutineSchedule(schedule)) {
        this.error = 'Revisa la programación: selecciona los días y completa las fechas.'
        return
      }
      return this.send(draft.id ? 'editGroup' : 'createGroup', { groupId: draft.id, title: draft.title, goalDays: Number(draft.goalDays), schedule })
    }}>
      <label>Nombre del grupo<input required maxlength="120" .value=${draft.title} ?disabled=${this.disabled}
        @input=${(event) => { this.groupDraft = { ...draft, title: event.target.value } }} /></label>
      <label>Meta de días acumulados<input type="number" min="1" max="3650" step="1" required
        .value=${String(draft.goalDays)} ?disabled=${this.disabled}
        @input=${(event) => { this.groupDraft = { ...draft, goalDays: event.target.value } }} /></label>
      <label>Frecuencia de la rutina
        <select .value=${schedule.frequency} ?disabled=${this.disabled} @change=${(event) => {
          this.groupDraft = { ...this.groupDraft, schedule: { frequency: event.target.value,
            startDate: schedule.startDate, weekdays: [], day: 1, month: 1, date: schedule.startDate } }
        }}>
          ${Object.entries(routineFrequencies).map(([value, label]) => html`<option value=${value}>${label}</option>`)}
        </select>
      </label>
      <label>Fecha de inicio<input type="date" required .value=${schedule.startDate}
        ?disabled=${this.disabled} @input=${(event) => changeSchedule({ startDate: event.target.value })} /></label>
      ${schedule.frequency === 'weekly' ? html`<fieldset class="schedule-weekdays" ?disabled=${this.disabled}>
        <legend>Días de la semana · selecciona uno o varios</legend>
        ${routineWeekdays.map((label, index) => html`<label>
          <input type="checkbox" .checked=${schedule.weekdays.includes(index + 1)} @change=${(event) => {
            changeSchedule({ weekdays: event.target.checked ? [...schedule.weekdays, index + 1].sort((a, b) => a - b)
              : schedule.weekdays.filter((day) => day !== index + 1) })
          }} />${label}</label>`)}
      </fieldset>` : ''}
      ${schedule.frequency === 'monthly' ? html`<label>Día del mes
        <input type="number" required min="1" max="31" step="1" .value=${String(schedule.day)}
          ?disabled=${this.disabled} @input=${(event) => changeSchedule({ day: Number(event.target.value) })} />
      </label>` : ''}
      ${schedule.frequency === 'yearly' ? html`<label>Mes y día · el año no se usa para la repetición
        <input type="date" required .value=${`2000-${String(schedule.month).padStart(2, '0')}-${String(schedule.day).padStart(2, '0')}`}
          ?disabled=${this.disabled} @input=${(event) => {
            const [, month, day] = event.target.value.split('-')
            changeSchedule({ month: Number(month), day: Number(day) })
          }} />
      </label>` : ''}
      ${schedule.frequency === 'once' ? html`<label>Fecha de la rutina
        <input type="date" required min=${schedule.startDate} .value=${schedule.date}
          ?disabled=${this.disabled} @input=${(event) => changeSchedule({ date: event.target.value })} />
      </label>` : ''}
      <p class="muted">Solo aparece como pendiente en los días programados, desde la fecha de inicio.
        En meses cortos se usa el último día del mes. No se inicia ni se completa automáticamente.</p>
      <div class="actions"><button type="submit" data-action-help aria-label="Guardar grupo"
        title=${draft.id ? 'Guarda el nombre, la meta y la programación del grupo.' : 'Crea un grupo con el nombre, la meta y la programación indicados.'}
        ?disabled=${this.disabled || !draft.title.trim() || !validRoutineSchedule(schedule)}>${actionButtonContent('save', 'Guardar grupo')}</button>
        <button type="button" data-action-help aria-label="Cancelar edición del grupo" title="Cierra el formulario sin guardar; conserva el borrador." ?disabled=${this.busy}
          @click=${(event) => this.editorDialog.close(event)}>${actionButtonContent('x', 'Cancelar edición')}</button></div>
    </form>`
  }

  renderActivityForm(group) {
    const draft = this.activityDraft
    if (!draft || draft.groupId !== group.id) return ''
    return html`<form @submit=${(event) => {
      event.preventDefault()
      if (event.currentTarget?.reportValidity?.() === false) return
      return this.send(draft.id ? 'editActivity' : 'addActivity', { groupId: group.id, activityId: draft.id,
        title: draft.title, durationSeconds: Number(draft.minutes) * 60, position: Number(draft.position) })
    }}>
      <label>Nombre de actividad<input required maxlength="160" .value=${draft.title} ?disabled=${this.disabled}
        @input=${(event) => { this.activityDraft = { ...draft, title: event.target.value } }} /></label>
      <label>Minutos asignados (1–240)<input type="number" min="1" max="240" step="1" required
        .value=${String(draft.minutes)} ?disabled=${this.disabled}
        @input=${(event) => { this.activityDraft = { ...draft, minutes: event.target.value } }} /></label>
      ${draft.id ? html`<label>Posición en el grupo (desplaza las demás)<input type="number" min="1" max=${group.activities.length} step="1" required
        .value=${String(draft.position)} ?disabled=${this.disabled}
        @input=${(event) => { this.activityDraft = { ...draft, position: event.target.value } }} /></label>` : ''}
      <div class="actions"><button type="submit" data-action-help aria-label="Guardar actividad" title="Guarda el nombre, la duración y la posición indicados para la actividad."
        ?disabled=${this.disabled}>${actionButtonContent('save', 'Guardar actividad')}</button>
        <button type="button" data-action-help aria-label="Cancelar edición de actividad" title="Cierra el formulario de actividad sin guardar el borrador."
          ?disabled=${this.busy} @click=${(event) => this.editorDialog.close(event)}>${actionButtonContent('x', 'Cancelar')}</button></div>
    </form>`
  }

  renderSession() {
    const session = this.data?.session
    if (!session) return html`<p>Sin temporizador de actividad activo. Elige Iniciar en un grupo.</p>`
    const group = this.data.groups.find((item) => item.id === session.groupId)
    const activity = group?.activities.find((item) => item.id === session.activityId)
    const next = group?.activities.slice(group.activities.findIndex((item) => item.id === session.activityId) + 1)
      .find((item) => !item.archived && !item.completedToday)
    return html`<article id="routine-timer" tabindex="-1" aria-label="Temporizador de actividad">
      <h3>${session.groupTitle} · ${session.title}</h3>
      <div class="time" role="timer" aria-label="Tiempo restante de actividad">${clockLabel(this.remaining)}</div>
      <p role="status">${session.status === 'paused' ? 'En pausa; no suma tiempo' : 'En actividad'}</p>
      <p>${next ? `Después: ${next.title} · ${clockLabel(next.durationSeconds * 1000)}`
        : 'No quedan actividades siguientes pendientes en este grupo.'}</p>
      <div class="actions">
        <button data-action-help aria-label=${session.status === 'paused' ? 'Reanudar actividad' : 'Pausar actividad'}
          title=${session.status === 'paused' ? 'Reanuda el temporizador de la actividad.' : 'Pausa el temporizador sin sumar tiempo durante la pausa.'}
          ?disabled=${this.disabled} @click=${() => this.send(session.status === 'paused' ? 'resume' : 'pause', { sessionId: session.id })}>
          ${actionButtonContent(session.status === 'paused' ? 'play' : 'pause', session.status === 'paused' ? 'Reanudar' : 'Pausar')}</button>
        <button data-action-help aria-label="Finalizar solo temporizador" title="Detiene el temporizador sin marcar la actividad terminada."
          ?disabled=${this.disabled} @click=${() => this.send('finish', { sessionId: session.id })}>${actionButtonContent('stop', 'Finalizar solo temporizador')}</button>
        <button class="primary" data-action-help aria-label="Terminada · Guardar y confirmar" title="Confirma la actividad, guarda el tiempo real e inicia la siguiente pendiente del mismo grupo."
          ?disabled=${this.disabled || !activity || !routineScheduledOn(group?.schedule, this.data.today)}
          @click=${() => this.complete(group, activity, true)}>${actionButtonContent('check', 'Terminada · Guardar y confirmar')}</button>
      </div>
      <p>Al confirmar Terminada desde este contador comienza la siguiente actividad pendiente del grupo.
        El checkbox solo marca la actividad; Finalizar solo temporizador no inicia otra.</p>
      ${group && !routineScheduledOn(group.schedule, this.data.today)
        ? html`<p>Hoy no corresponde esta rutina. Puedes finalizar el temporizador para guardar el tiempo medido, sin marcarla completada hoy.</p>` : ''}
    </article>`
  }

  renderGroup(group, manage = false) {
    const activities = group.activities.filter((activity) => !activity.archived)
    const drag = manage && this.drag?.groupId === group.id && this.drag.active && this.drag.valid ? this.drag : null
    const preview = activities.map((activity) => activity.id)
    if (drag) {
      preview.splice(preview.indexOf(drag.activityId), 1)
      preview.splice(drag.position - 1, 0, drag.activityId)
    }
    const next = activities.find((item) => !item.completedToday)
    const unavailableToday = !routineScheduledOn(group.schedule, this.data.today)
    const locked = this.data.session?.groupId === group.id
    const key = manage ? `manage:${group.id}` : group.id
    const collapsed = this.collapsedGroups.includes(key)
    return html`<article class="routine-card" data-group-id=${group.id}>
      <div class="group-heading">
        ${group.imageUrl ? html`<img class="group-photo" src=${group.imageUrl} alt=${`Foto de ${group.title}`} />` : ''}
        <h3>${group.title}</h3>
        <div class="actions">
        <button data-action-help aria-label=${`${collapsed ? 'Desglosar' : 'Agrupar'} grupo: ${group.title}`}
          title=${collapsed ? 'Muestra las actividades y todas las opciones del grupo.' : 'Oculta las actividades y conserva visible el progreso diario.'}
          aria-expanded=${String(!collapsed)} aria-controls=${`group-details-${manage ? 'manage-' : ''}${group.id}`}
          @click=${() => {
            this.cancelDrag()
            this.collapsedGroups = collapsed
              ? this.collapsedGroups.filter((id) => id !== key)
              : [...this.collapsedGroups, key]
          }}>${actionButtonContent(collapsed ? 'expand' : 'collapse', collapsed ? 'Desglosar grupo' : 'Agrupar grupo')}</button>
        ${manage ? html`
          <button data-action-help aria-label=${`Agregar actividad a: ${group.title}`} title="Abre un formulario para agregar una actividad a este grupo." ?disabled=${this.disabled} @click=${(event) => {
            if (this.activityDraft?.id || this.activityDraft?.groupId !== group.id) this.activityDraft = { groupId: group.id, title: '', minutes: 5, position: group.activities.length + 1 }
            this.editor = 'activity'; this.editorDialog.open(event)
          }}>${actionButtonContent('plus', 'Agregar actividad')}</button>
          <button class="action-edit" data-action-help title="Abre el nombre y la meta de días de este grupo para editarlos." ?disabled=${this.disabled} aria-label=${`Editar grupo: ${group.title}`}
            @click=${(event) => {
              if (this.groupDraft.id !== group.id) this.groupDraft = { id: group.id, title: group.title, goalDays: group.goalDays,
                schedule: group.schedule ? structuredClone(group.schedule) : { frequency: 'daily', startDate: this.data.today } }
              this.editor = 'group'; this.editorDialog.open(event)
            }}>${actionButtonContent('edit', 'Editar grupo')}</button>
          <button class="action-delete" data-action-help title="Solicita confirmación para eliminar definitivamente el grupo y todos sus registros y logros." ?disabled=${this.disabled || locked} aria-label=${`Eliminar grupo: ${group.title}`} @click=${() => this.archive(group)}>${actionButtonContent('trash', 'Eliminar grupo')}</button>
        ` : ''}
        </div>
      </div>
      <p class="muted">${routineScheduleLabel(group.schedule)}${unavailableToday ? ' · No corresponde hoy' : ''}</p>
      <p title="Suma de las duraciones configuradas de las actividades vigentes; no incluye pausas ni descansos.">
        <strong>Tiempo estimado: ${groupDurationLabel(group)}</strong>
      </p>
      ${collapsed ? renderGroupProgress(group, true) : ''}
      ${!manage && collapsed ? html`<button class="primary shortcut-button"
        ?disabled=${this.disabled || unavailableToday || !!this.data.session || !next} @click=${() => this.startRoutine(group)}>
        ${actionButtonContent('play', next ? 'Iniciar rutina' : 'Rutina completada')}</button>` : ''}
      <div id=${`group-details-${manage ? 'manage-' : ''}${group.id}`} ?hidden=${collapsed}>
      ${!manage ? html`
        ${renderGroupProgress(group)}
        <div class="actions">
          <button class="icon" data-action-help aria-label="Completar grupo" title=${`Completar grupo: ${group.title}. Marca todas las actividades como terminadas hoy, con confirmación. Sin temporizador no añade tiempo.`}
            aria-describedby=${`complete-group-help-${group.id}`}
            ?disabled=${this.disabled || unavailableToday || !group.activities.length || !next || (!!this.data.session && !locked)}
            @click=${() => this.completeGroup(group)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 2h2v2h14l-3 5 3 5H6v8H4zm2 4v6h10.5l-1.8-3 1.8-3z" /></svg>
          </button>
          <small id=${`complete-group-help-${group.id}`}>Marca todas las actividades de este grupo como terminadas hoy, con confirmación. Sin temporizador no añade tiempo.</small>
        </div>` : ''}
      ${!manage ? html`${next ? html`<p><strong>Siguiente: ${next.title}</strong> · ${next.durationSeconds / 60} min</p>
        <button class="primary" data-action-help aria-label=${`Iniciar siguiente actividad: ${next.title}`} title="Inicia el temporizador de la primera actividad pendiente de este grupo."
          ?disabled=${this.disabled || unavailableToday || !!this.data.session}
          @click=${() => this.send('start', { groupId: group.id, activityId: next.id })}>${actionButtonContent('play', 'Iniciar siguiente actividad')}</button>`
        : html`<p>${group.activities.length ? 'Todas las actividades de hoy están terminadas.' : 'Agrega actividades en Agregar y editar: un grupo vacío no suma días.'}</p>`}` : ''}
      ${manage ? html`<p id=${`reorder-help-${group.id}`}>Mantén presionado y arrastra los cuadritos arriba o abajo dentro del grupo.
        También puedes pulsarlos con clic o Enter/Espacio y usar Subir/Bajar. Escape cancela el arrastre.</p>` : ''}
      <ol class=${manage ? 'activity-order activity-cards' : 'activity-cards'}>${activities.map((activity, index) => {
        const activityLocked = locked && this.data.session?.activityId === activity.id
        const moving = this.moving?.groupId === group.id && this.moving?.activityId === activity.id
        return html`<li data-activity-id=${activity.id} value=${preview.indexOf(activity.id) + 1} style=${`order: ${preview.indexOf(activity.id)}`}
          class=${drag?.activityId === activity.id ? 'drop-preview' : ''}>
          ${drag?.activityId === activity.id ? html`<span class="drop-label">Soltar aquí · Posición ${drag.position}</span>` : ''}
          <strong>${activity.title}</strong> · ${activity.durationSeconds / 60} min · ${activity.completedToday ? 'Terminada hoy' : 'Pendiente hoy'}
          <div class="actions">
            ${!manage ? html`<label class="completion-check"><input type="checkbox" .checked=${activity.completedToday}
              ?disabled=${this.disabled || (!activity.completedToday && (unavailableToday || !!this.data.session && !activityLocked))}
              aria-label=${`Terminada hoy: ${activity.title}`} @change=${(event) => {
                event.target.checked = activity.completedToday
                if (activity.completedToday) this.uncomplete(group, activity)
                else this.complete(group, activity)
              }} />Terminada hoy</label>
            <button data-action-help title="Inicia el temporizador de esta actividad con su duración asignada." ?disabled=${this.disabled || unavailableToday || !!this.data.session || activity.completedToday}
              aria-label=${`Iniciar: ${activity.title}`} @click=${() => this.send('start', { groupId: group.id, activityId: activity.id })}>${actionButtonContent('play', 'Iniciar actividad')}</button>` : html`
            <button class="icon grip" data-action-help ?disabled=${this.disabled || group.archived} aria-label=${`Mover actividad: ${activity.title}. Mantén presionado y arrastra; o pulsa para usar Subir/Bajar`}
              title="Mantén presionado y arrastra para mover dentro del grupo; o pulsa para abrir los controles Subir/Bajar." aria-expanded=${moving ? 'true' : 'false'}
              aria-describedby=${`reorder-help-${group.id}`}
              aria-controls=${`reorder-${group.id}-${activity.id}`}
              @click=${(event) => this.gripClick(group, activity, event)}
              @pointerdown=${(event) => this.startDrag(event, group, activity)}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 3h5v5H5zm9 0h5v5h-5zM5 10h5v5H5zm9 0h5v5h-5zM5 17h5v5H5zm9 0h5v5h-5z" /></svg>
            </button>
            <button class="action-edit" data-action-help title="Abre el nombre, la duración y la posición de esta actividad para editarlos." ?disabled=${this.disabled || activityLocked} aria-label=${`Editar actividad: ${activity.title}`}
              @click=${(event) => {
                if (this.activityDraft?.id !== activity.id) this.activityDraft = { groupId: group.id, id: activity.id, title: activity.title,
                  minutes: activity.durationSeconds / 60, position: index + 1 }
                this.editor = 'activity'; this.editorDialog.open(event)
              }}>${actionButtonContent('edit', 'Editar')}</button>
            <button class="action-delete" data-action-help title="Solicita confirmación para archivar esta actividad conservando registros y logros." ?disabled=${this.disabled || activityLocked} aria-label=${`Eliminar actividad: ${activity.title}`}
              @click=${() => this.archive(group, activity)}>${actionButtonContent('trash', 'Eliminar')}</button>`}
          </div>
          ${manage ? html`<div class="reorder" id=${`reorder-${group.id}-${activity.id}`} ?hidden=${!moving}>
            <p>Mover «${activity.title}» dentro de «${group.title}» · Posición ${index + 1} de ${activities.length}</p>
            <div class="actions">
              <button data-action-help title="Mueve esta actividad una posición hacia arriba dentro del grupo." ?disabled=${this.disabled || index === 0} aria-label=${`Subir: ${activity.title}`}
                @click=${() => this.moveActivity(group, activity, index)}>${actionButtonContent('up', 'Subir')}</button>
              <button data-action-help title="Mueve esta actividad una posición hacia abajo dentro del grupo." ?disabled=${this.disabled || index === activities.length - 1} aria-label=${`Bajar: ${activity.title}`}
                @click=${() => this.moveActivity(group, activity, index + 2)}>${actionButtonContent('down', 'Bajar')}</button>
              <button data-action-help aria-label="Cerrar controles de orden" title="Oculta los controles Subir/Bajar sin cambiar el orden."
                @click=${() => { this.moving = null }}>${actionButtonContent('x', 'Cerrar controles de orden')}</button>
            </div>
          </div>` : ''}</li>`
      })}</ol>
      ${manage && this.drag?.groupId === group.id && this.drag.active ? html`<p role="status">${this.drag.valid
        ? `Posición de destino: ${this.drag.position} de ${activities.length}. Suelta para guardar.`
        : 'Fuera del grupo: suelta para cancelar o vuelve al grupo.'}</p>` : ''}
      </div>
    </article>`
  }

  render() {
    return html`
      ${this.editorDialog.active ? '' : actionHelpRegion()}
      <div role="tablist" aria-label="Secciones de Rutinas" @keydown=${this.tabKeydown}>
        ${tabs.map(([id, label, icon, description]) => html`
          <button role="tab" id=${`tab-${id}`} aria-selected=${this.tab === id ? 'true' : 'false'}
            data-action-help aria-label=${label} title=${description}
            aria-controls=${`panel-${id}`} tabindex=${this.tab === id ? '0' : '-1'}
            @click=${() => this.selectTab(id)}>${actionButtonContent(icon, label)}</button>`)}
      </div>
      ${this.error ? html`<p role="alert" class="error">${this.error}</p>` : ''}
      ${this.notice ? html`<p role="status" class="notice">${this.notice}</p>` : ''}
      ${this.pending ? html`<p class="notice">Hay un comando sin respuesta confirmada. Reintenta el mismo comando, incluso después de recargar.
        <button data-action-help aria-label="Reintentar comando de grupo" title="Reenvía el mismo comando de grupo sin respuesta confirmada, sin duplicarlo."
          ?disabled=${this.busy || this.syncing} @click=${() => this.send(null, {}, true)}>${actionButtonContent('retry', 'Reintentar comando de grupo')}</button></p>` : ''}
      ${!this.data ? html`<p role="status">Cargando grupos…</p>` : ''}
      <section role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" tabindex="0" ?hidden=${this.tab !== 'overview'}>
        ${renderOverview(this)}
      </section>
      <section role="tabpanel" id="panel-start" aria-labelledby="tab-start" tabindex="0" ?hidden=${this.tab !== 'start'}>
        <h2>Iniciar</h2>
        <p>Cada día cuenta solo al marcar Terminadas todas las actividades del grupo. Tú inicias la siguiente.</p>
        <p class="muted">El temporizador de grupos es independiente del de tareas libres.
          Llegar a cero guarda tiempo, pero no confirma Terminada. Cambiar de pestaña no detiene los temporizadores.</p>
        ${this.renderSession()}
        <div class="routine-grid">${this.data?.groups.filter((group) => routineScheduledOn(group.schedule, this.data.today) ||
          this.data.session?.groupId === group.id).map((group) => this.renderGroup(group))}</div>
        ${this.data && !this.data.groups.some((group) => routineScheduledOn(group.schedule, this.data.today))
          ? html`<p>No hay rutinas programadas para hoy. Puedes consultar o cambiar las demás en Agregar y editar.</p>` : ''}
        ${this.data && !this.data.groups.length ? html`<p>Crea grupos y actividades en Agregar y editar.</p>` : ''}
        <slot name="task-focus"></slot>
      </section>
      <section role="tabpanel" id="panel-manage" aria-labelledby="tab-manage" tabindex="0" ?hidden=${this.tab !== 'manage'}>
        <h2>Agregar y editar</h2>
        <p>Crea o modifica tus grupos, actividades y tareas libres.</p>
        <div class="create-options">
          <button data-action-help aria-label="Nuevo grupo" title="Abre el formulario para crear un nuevo grupo." ?disabled=${this.disabled}
            @click=${(event) => {
              if (this.groupDraft.id) this.groupDraft = { title: '', goalDays: 21 }
              this.editor = 'group'; this.editorDialog.open(event)
            }}>${actionButtonContent('flag', 'Nueva rutina / grupo')}</button>
          <slot name="task-create"></slot>
        </div>
        <slot name="task-manage"></slot>
        <div class="routine-grid">${this.data?.groups.map((group) => this.renderGroup(group, true))}</div>
      </section>
      <dialog id="editor-dialog" aria-labelledby="editor-heading"
        @cancel=${(event) => this.editorDialog.close(event)} @close=${() => { if (this.editorDialog.active) this.editorDialog.close() }}>
        ${this.editorDialog.active ? actionHelpRegion() : ''}
        <div class="dialog-heading">
          <h2 id="editor-heading">${this.editor === 'group' ? (this.groupDraft.id ? 'Editar grupo' : 'Nuevo grupo') : (this.activityDraft?.id ? 'Editar actividad' : 'Nueva actividad')}</h2>
          <button type="button" data-action-help aria-label="Cerrar formulario" title="Cierra el formulario sin guardar; conserva el borrador." ?disabled=${this.busy}
            @click=${(event) => this.editorDialog.close(event)}>${actionButtonContent('x', 'Cerrar')}</button>
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
        ${this.pending ? html`<p role="status">Respuesta incierta. Reintenta el mismo comando sin duplicarlo.
          <button type="button" data-action-help aria-label="Reintentar guardado" title="Reenvía exactamente el comando pendiente sin duplicarlo." ?disabled=${this.busy || this.syncing}
            @click=${() => this.send(null, {}, true)}>${actionButtonContent('retry', 'Reintentar')}</button></p>` : ''}
        ${this.busy ? html`<p role="status">Guardando; espera antes de cerrar.</p>` : ''}
        ${this.editor === 'group' ? this.renderGroupForm() : this.data?.groups.filter((group) => group.id === this.activityDraft?.groupId).map((group) => this.renderActivityForm(group))}
      </dialog>
      <section role="tabpanel" id="panel-shop" aria-labelledby="tab-shop" tabindex="0" ?hidden=${this.tab !== 'shop'}>
        ${this.tab === 'shop' ? html`<momentum-store .disabled=${this.disabled}
          .added=${this.data?.groups.filter((group) => group.templateId).map((group) => group.templateId) || []}
          @import-group=${(event) => this.send('importGroup', event.detail)}></momentum-store>` : ''}
      </section>
      <button data-action-help aria-label="Actualizar grupos y registro" title="Sincroniza los grupos, las actividades, el temporizador y el panorama con el servidor."
        ?disabled=${this.busy || this.syncing} @click=${this.load}>${actionButtonContent('retry', 'Actualizar grupos y registro')}</button>
    `
  }

  timeLabel(ms) { return `${Math.floor(ms / 60000)} min ${Math.floor(ms % 60000 / 1000)} s` }
}
customElements.define('ajo-habits', AjoHabits)
