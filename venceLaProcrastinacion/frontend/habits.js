import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { clockLabel, newCommandId } from './momentum-helpers.js'
import { renderOverview } from './overview-view.js'
import { renderGroupProgress } from './group-progress.js'

export class AjoHabits extends LitElement {
  static properties = {
    data: { state: true }, busy: { state: true }, syncing: { state: true }, error: { state: true },
    notice: { state: true }, date: { state: true }, now: { state: true }, pending: { state: true },
    groupDraft: { state: true }, activityDraft: { state: true },
    tab: { state: true }, month: { state: true }, tasks: { attribute: false }, moving: { state: true },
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
    input, button { font: inherit; }
    input { width: 100%; padding: 11px; border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--page); }
    button { min-height: 44px; padding: 9px 13px; border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--soft); cursor: pointer; }
    button:disabled { opacity: .6; cursor: not-allowed; }
    .primary { background: var(--green); color: var(--on-accent, #fff); font-weight: 700; }
    :focus-visible { outline: 3px solid var(--green); outline-offset: 3px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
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
    .calendar small { display: block; font-size: 11px; }
    [aria-current="date"] { text-decoration: underline; }
    progress { display: block; width: 100%; accent-color: var(--green); }
    .goal { margin: 16px 0; }
    .completion-check { display: flex; align-items: center; gap: 8px; min-height: 44px; margin: 0; cursor: pointer; }
    .completion-check input { width: 22px; height: 22px; accent-color: var(--green); }
    .icon { width: 44px; padding: 10px; }
    .icon svg { display: block; width: 22px; height: 22px; fill: currentColor; }
    .reorder { margin-top: 10px; padding: 10px; border: 1px solid var(--line); border-radius: 8px; }
    .race { position: relative; margin: 44px 24px 12px; }
    .race progress { height: 14px; }
    .runner { position: absolute; bottom: 5px; transform: translateX(-50%); transition: left .5s ease; pointer-events: none; }
    .runner img { display: block; object-fit: contain; animation: ajo-run .55s ease-in-out infinite alternate; }
    @keyframes ajo-run { from { transform: translateY(0) rotate(-5deg); } to { transform: translateY(-4px) rotate(5deg); } }
    @media (prefers-reduced-motion: reduce) {
      .runner { transition: none; }
      .runner img { animation: none; }
    }
  `

  constructor() {
    super()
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
    this.month = ''
    this.tasks = []
    this.moving = null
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
    if (this.busy || this.syncing) return
    this.syncing = true
    this.error = ''
    try { await this.refresh() }
    catch (error) { if (this.isConnected) this.error = error.message }
    finally { this.syncing = false }
  }

  selectTab(tab) { this.tab = tab }

  tabKeydown(event) {
    const tabs = ['overview', 'start', 'manage']
    const index = tabs.indexOf(this.tab)
    const next = { ArrowRight: (index + 1) % 3, ArrowLeft: (index + 2) % 3, Home: 0, End: 2 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    this.selectTab(tabs[next])
    this.updateComplete.then(() => this.renderRoot.querySelector(`#tab-${tabs[next]}`)?.focus())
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

  clearPending() {
    this.pending = null
    try { globalThis.sessionStorage?.removeItem(this.data.storageKey) } catch { /* Optional browser storage. */ }
  }

  async send(command, fields = {}, retry = false) {
    if (this.busy || this.syncing || !this.data || (this.pending && !retry)) return
    const body = retry ? this.pending : { ...fields, command, commandId: newCommandId(),
      version: this.data.version, timezone: this.data.timezone }
    if (!body) return
    this.busy = true
    this.error = ''
    this.notice = ''
    this.pending = body
    try { globalThis.sessionStorage?.setItem(this.data.storageKey, JSON.stringify(body)) } catch { /* Optional browser storage. */ }
    try {
      await apiRequest('/api/momentum/habits', { method: 'POST', body: JSON.stringify(body) })
      if (!this.isConnected) return
      this.clearPending()
      if (['createGroup', 'editGroup'].includes(body.command)) this.groupDraft = { title: '', goalDays: 21 }
      if (['addActivity', 'editActivity'].includes(body.command)) this.activityDraft = null
      this.notice = body.command === 'complete'
        ? 'Actividad terminada. La siguiente espera a que pulses Iniciar; nunca arranca automáticamente.'
        : body.command === 'completeGroup' ? 'Todas las actividades del grupo están terminadas hoy. Sin tiempo inventado ni logros duplicados.'
          : body.command === 'finish' ? 'Tiempo guardado. Marca Terminada solo si completaste la actividad.'
            : body.command === 'reorderActivity' ? 'Orden guardado. La siguiente actividad respeta este orden.' : 'Guardado.'
    } catch (error) {
      if (!this.isConnected) return
      this.error = error.message
      if (error.status && error.status < 500) this.clearPending()
    } finally {
      try { if (this.isConnected) await this.refresh() }
      catch { if (this.isConnected) this.error ||= 'No se pudo actualizar. Reintenta sincronizar.' }
      this.busy = false
    }
  }

  complete(group, activity) {
    if (!globalThis.confirm(`¿Marcar «${activity.title}» como Terminada hoy? Se guardará el tiempo efectivo medido, sin pausas. Sin temporizador no se añadirá tiempo.`)) return
    return this.send('complete', { groupId: group.id, activityId: activity.id })
  }

  completeGroup(group) {
    if (!globalThis.confirm(`¿Marcar TODAS las ${group.activities.length} actividades de «${group.title}» como Terminadas hoy? La bandera completa todo el grupo y puede registrar su logro diario. Solo se guardará el tiempo efectivo del temporizador de este grupo, si existe; no se añadirá tiempo a las demás actividades. No se puede deshacer.`)) return
    return this.send('completeGroup', { groupId: group.id })
  }

  moveActivity(group, activity, position) {
    return this.send('reorderActivity', { groupId: group.id, activityId: activity.id, position })
  }

  archive(group, activity) {
    if (!globalThis.confirm(`¿Eliminar ${activity ? `la actividad «${activity.title}»` : `el grupo «${group.title}»`}? Se archivará y conservará sus registros y logros.`)) return
    return this.send(activity ? 'archiveActivity' : 'archiveGroup', { groupId: group.id, ...(activity ? { activityId: activity.id } : {}) })
  }

  renderGroupForm() {
    const draft = this.groupDraft
    return html`<form @submit=${(event) => {
      event.preventDefault()
      this.send(draft.id ? 'editGroup' : 'createGroup', { groupId: draft.id, title: draft.title, goalDays: Number(draft.goalDays) })
    }}>
      <h3>${draft.id ? 'Editar grupo' : 'Nuevo grupo'}</h3>
      <label>Nombre del grupo<input required maxlength="120" .value=${draft.title} ?disabled=${this.disabled}
        @input=${(event) => { this.groupDraft = { ...draft, title: event.target.value } }} /></label>
      <label>Meta de días acumulados<input type="number" min="1" max="3650" step="1" required
        .value=${String(draft.goalDays)} ?disabled=${this.disabled}
        @input=${(event) => { this.groupDraft = { ...draft, goalDays: event.target.value } }} /></label>
      <div class="actions"><button type="submit" ?disabled=${this.disabled}>${draft.id ? 'Guardar grupo' : 'Crear grupo'}</button>
        ${draft.id ? html`<button type="button" ?disabled=${this.disabled}
          @click=${() => { this.groupDraft = { title: '', goalDays: 21 } }}>Cancelar edición</button>` : ''}</div>
    </form>`
  }

  renderActivityForm(group) {
    const draft = this.activityDraft
    if (!draft || draft.groupId !== group.id) return ''
    return html`<form @submit=${(event) => {
      event.preventDefault()
      this.send(draft.id ? 'editActivity' : 'addActivity', { groupId: group.id, activityId: draft.id,
        title: draft.title, durationSeconds: Number(draft.minutes) * 60, position: Number(draft.position) })
    }}>
      <h4>${draft.id ? 'Editar actividad' : 'Nueva actividad'}</h4>
      <label>Nombre de actividad<input required maxlength="160" .value=${draft.title} ?disabled=${this.disabled}
        @input=${(event) => { this.activityDraft = { ...draft, title: event.target.value } }} /></label>
      <label>Minutos asignados (1–240)<input type="number" min="1" max="240" step="1" required
        .value=${String(draft.minutes)} ?disabled=${this.disabled}
        @input=${(event) => { this.activityDraft = { ...draft, minutes: event.target.value } }} /></label>
      ${draft.id ? html`<label>Posición en el grupo (desplaza las demás)<input type="number" min="1" max=${group.activities.length} step="1" required
        .value=${String(draft.position)} ?disabled=${this.disabled}
        @input=${(event) => { this.activityDraft = { ...draft, position: event.target.value } }} /></label>` : ''}
      <div class="actions"><button type="submit" ?disabled=${this.disabled}>Guardar actividad</button>
        <button type="button" ?disabled=${this.disabled} @click=${() => { this.activityDraft = null }}>Cancelar</button></div>
    </form>`
  }

  renderSession() {
    const session = this.data?.session
    if (!session) return html`<p>Sin temporizador de actividad activo. Elige Iniciar en un grupo.</p>`
    const group = this.data.groups.find((item) => item.id === session.groupId)
    const activity = group?.activities.find((item) => item.id === session.activityId)
    return html`<article aria-label="Temporizador de actividad">
      <h3>${session.groupTitle} · ${session.title}</h3>
      <div class="time" role="timer" aria-label="Tiempo restante de actividad">${clockLabel(this.remaining)}</div>
      <p role="status">${session.status === 'paused' ? 'En pausa; no suma tiempo' : 'En actividad'}</p>
      <div class="actions">
        <button ?disabled=${this.disabled} @click=${() => this.send(session.status === 'paused' ? 'resume' : 'pause', { sessionId: session.id })}>
          ${session.status === 'paused' ? 'Reanudar' : 'Pausar'}</button>
        <button ?disabled=${this.disabled} @click=${() => this.send('finish', { sessionId: session.id })}>Finalizar solo temporizador</button>
        <button class="primary" ?disabled=${this.disabled || !activity} @click=${() => this.complete(group, activity)}>Terminada · Guardar y confirmar</button>
      </div>
    </article>`
  }

  renderGroup(group, manage = false) {
    const next = group.activities.find((item) => !item.completedToday)
    const locked = this.data.session?.groupId === group.id
    return html`<article>
      <h3>${group.title}</h3>
      ${!manage ? html`
        ${renderGroupProgress(group)}
        <div class="actions">
          <button class="icon" aria-label="Completar grupo" title=${`Completar grupo: ${group.title}. Marca todas las actividades como terminadas hoy.`}
            aria-describedby=${`complete-group-help-${group.id}`}
            ?disabled=${this.disabled || !group.activities.length || !next || (!!this.data.session && !locked)}
            @click=${() => this.completeGroup(group)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 2h2v2h14l-3 5 3 5H6v8H4zm2 4v6h10.5l-1.8-3 1.8-3z" /></svg>
          </button>
          <small id=${`complete-group-help-${group.id}`}>Marca todas las actividades de este grupo como terminadas hoy, con confirmación. Sin temporizador no añade tiempo.</small>
        </div>` : ''}
      ${!manage ? html`${next ? html`<p><strong>Siguiente: ${next.title}</strong> · ${next.durationSeconds / 60} min</p>
        <button class="primary" ?disabled=${this.disabled || !!this.data.session}
          @click=${() => this.send('start', { groupId: group.id, activityId: next.id })}>Iniciar siguiente actividad</button>`
        : html`<p>${group.activities.length ? 'Todas las actividades de hoy están terminadas.' : 'Agrega actividades en Agregar y editar: un grupo vacío no suma días.'}</p>`}` : ''}
      <ol>${group.activities.map((activity, index) => {
        const activityLocked = locked && this.data.session?.activityId === activity.id
        const moving = this.moving?.groupId === group.id && this.moving?.activityId === activity.id
        return html`<li><strong>${activity.title}</strong> · ${activity.durationSeconds / 60} min · ${activity.completedToday ? 'Terminada hoy' : 'Pendiente hoy'}
          <div class="actions">
            ${!manage ? html`<label class="completion-check"><input type="checkbox" .checked=${activity.completedToday}
              ?disabled=${this.disabled || activity.completedToday || (!!this.data.session && !activityLocked)}
              aria-label=${`Terminada hoy: ${activity.title}`} @change=${(event) => {
                event.target.checked = activity.completedToday
                this.complete(group, activity)
              }} />Terminada hoy</label>
            <button ?disabled=${this.disabled || !!this.data.session || activity.completedToday}
              aria-label=${`Iniciar: ${activity.title}`} @click=${() => this.send('start', { groupId: group.id, activityId: activity.id })}>Iniciar actividad</button>` : html`
            <button class="icon" ?disabled=${this.disabled} aria-label=${`Mover actividad: ${activity.title}`}
              title="Mover actividad dentro de su grupo" aria-expanded=${moving ? 'true' : 'false'}
              aria-controls=${`reorder-${group.id}-${activity.id}`}
              @click=${() => { this.moving = moving ? null : { groupId: group.id, activityId: activity.id } }}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 3h5v5H5zm9 0h5v5h-5zM5 10h5v5H5zm9 0h5v5h-5zM5 17h5v5H5zm9 0h5v5h-5z" /></svg>
            </button>
            <button ?disabled=${this.disabled || activityLocked} aria-label=${`Editar actividad: ${activity.title}`}
              @click=${() => { this.activityDraft = { groupId: group.id, id: activity.id, title: activity.title,
                minutes: activity.durationSeconds / 60, position: index + 1 } }}>Editar</button>
            <button ?disabled=${this.disabled || activityLocked} aria-label=${`Eliminar actividad: ${activity.title}`}
              @click=${() => this.archive(group, activity)}>Eliminar</button>`}
          </div>
          ${manage ? html`<div class="reorder" id=${`reorder-${group.id}-${activity.id}`} ?hidden=${!moving}>
            <p>Mover «${activity.title}» dentro de «${group.title}» · Posición ${index + 1} de ${group.activities.length}</p>
            <div class="actions">
              <button ?disabled=${this.disabled || index === 0} aria-label=${`Subir: ${activity.title}`}
                @click=${() => this.moveActivity(group, activity, index)}>Subir</button>
              <button ?disabled=${this.disabled || index === group.activities.length - 1} aria-label=${`Bajar: ${activity.title}`}
                @click=${() => this.moveActivity(group, activity, index + 2)}>Bajar</button>
              <button @click=${() => { this.moving = null }}>Cerrar controles de orden</button>
            </div>
          </div>` : ''}</li>`
      })}</ol>
      ${manage ? html`<div class="actions">
        <button ?disabled=${this.disabled} @click=${() => {
          this.activityDraft = { groupId: group.id, title: '', minutes: 5, position: group.activities.length + 1 }
        }}>Agregar actividad</button>
        <button ?disabled=${this.disabled} aria-label=${`Editar grupo: ${group.title}`}
          @click=${() => { this.groupDraft = { id: group.id, title: group.title, goalDays: group.goalDays } }}>Editar grupo</button>
        <button ?disabled=${this.disabled || locked} aria-label=${`Eliminar grupo: ${group.title}`} @click=${() => this.archive(group)}>Eliminar grupo</button>
      </div>
      ${this.renderActivityForm(group)}` : ''}
    </article>`
  }

  render() {
    return html`
      <div role="tablist" aria-label="Secciones de Ajo Momentum" @keydown=${this.tabKeydown}>
        ${[['overview', 'Panorama'], ['start', 'Iniciar'], ['manage', 'Agregar y editar']].map(([id, label]) => html`
          <button role="tab" id=${`tab-${id}`} aria-selected=${this.tab === id ? 'true' : 'false'}
            aria-controls=${`panel-${id}`} tabindex=${this.tab === id ? '0' : '-1'}
            @click=${() => this.selectTab(id)}>${label}</button>`)}
      </div>
      ${this.error ? html`<p role="alert" class="error">${this.error}</p>` : ''}
      ${this.notice ? html`<p role="status" class="notice">${this.notice}</p>` : ''}
      ${this.pending ? html`<p class="notice">Hay un comando sin respuesta confirmada. Reintenta el mismo comando, incluso después de recargar.
        <button ?disabled=${this.busy || this.syncing} @click=${() => this.send(null, {}, true)}>Reintentar comando de grupo</button></p>` : ''}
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
        ${this.data?.groups.map((group) => this.renderGroup(group))}
        ${this.data && !this.data.groups.length ? html`<p>Crea grupos y actividades en Agregar y editar.</p>` : ''}
        <slot name="task-focus"></slot>
      </section>
      <section role="tabpanel" id="panel-manage" aria-labelledby="tab-manage" tabindex="0" ?hidden=${this.tab !== 'manage'}>
        <h2>Agregar y editar</h2>
        <p>Crea o modifica tus grupos, actividades y tareas libres.</p>
        ${this.data ? html`${this.renderGroupForm()}${this.data.groups.map((group) => this.renderGroup(group, true))}` : ''}
        <slot name="task-manage"></slot>
      </section>
      <button ?disabled=${this.busy || this.syncing} @click=${this.load}>Actualizar grupos y registro</button>
    `
  }

  timeLabel(ms) { return `${Math.floor(ms / 60000)} min ${Math.floor(ms % 60000 / 1000)} s` }
}
customElements.define('ajo-habits', AjoHabits)
