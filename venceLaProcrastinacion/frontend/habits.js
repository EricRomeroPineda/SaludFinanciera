import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { clockLabel, newCommandId } from './momentum-helpers.js'

export class AjoHabits extends LitElement {
  static properties = {
    data: { state: true }, busy: { state: true }, syncing: { state: true }, error: { state: true },
    notice: { state: true }, date: { state: true }, now: { state: true }, pending: { state: true },
    groupDraft: { state: true }, activityDraft: { state: true },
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
    .grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }
    li { padding: 14px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
    ol, ul { padding-left: 22px; }
    .time { font-size: clamp(36px, 6vw, 60px); font-variant-numeric: tabular-nums; }
    .notice { padding: 12px; background: var(--soft); border-radius: 8px; }
    .error { padding: 12px; color: var(--negative, var(--ink)); background: var(--negative-bg, var(--soft)); border: 1px solid var(--negative-line, var(--line)); border-radius: 8px; }
    @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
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
    const query = new URLSearchParams({ timezone: this.data?.timezone || this.zone, ...(this.date ? { date: this.date } : {}) })
    const data = await apiRequest(`/api/momentum/habits?${query}`)
    if (!this.isConnected || generation !== this.generation) return
    this.data = data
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
    try { await this.refresh() }
    catch (error) { if (this.isConnected) this.error = error.message }
    finally { this.syncing = false }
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
        : body.command === 'finish' ? 'Tiempo guardado. Marca Terminada solo si completaste la actividad.' : 'Guardado.'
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
      ${draft.id ? html`<label>Orden (empates por creación)<input type="number" min="1" max="100000" step="1" required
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

  renderGroup(group) {
    const next = group.activities.find((item) => !item.completedToday)
    const locked = this.data.session?.groupId === group.id
    return html`<article>
      <h3>${group.title}</h3>
      <p>${group.achievedDays.length} días logrados de ${group.goalDays} · Faltan ${Math.max(0, group.goalDays - group.achievedDays.length)} días para tu meta de hábito</p>
      <p class="muted">Días acumulados, no consecutivos. Un descanso no borra tu avance. La meta no garantiza formar un hábito.</p>
      <details><summary>Fechas logradas</summary><p>${group.achievedDays.join(', ') || 'Todavía ninguna.'}</p></details>
      ${next ? html`<p><strong>Siguiente: ${next.title}</strong> · ${next.durationSeconds / 60} min</p>
        <button class="primary" ?disabled=${this.disabled || !!this.data.session}
          @click=${() => this.send('start', { groupId: group.id, activityId: next.id })}>Iniciar siguiente actividad</button>`
        : html`<p>${group.activities.length ? 'Todas las actividades de hoy están terminadas.' : 'Agrega actividades: un grupo vacío no suma días.'}</p>`}
      <ol>${group.activities.map((activity) => {
        const activityLocked = this.data.session?.activityId === activity.id
        return html`<li><strong>${activity.title}</strong> · ${activity.durationSeconds / 60} min · ${activity.completedToday ? 'Terminada hoy' : 'Pendiente hoy'}
          <div class="actions">
            <button ?disabled=${this.disabled || activity.completedToday || (!!this.data.session && !activityLocked)}
              aria-label=${`Terminada: ${activity.title}`} @click=${() => this.complete(group, activity)}>Terminada</button>
            <button ?disabled=${this.disabled || !!this.data.session || activity.completedToday}
              aria-label=${`Iniciar: ${activity.title}`} @click=${() => this.send('start', { groupId: group.id, activityId: activity.id })}>Iniciar actividad</button>
            <button ?disabled=${this.disabled || activityLocked} aria-label=${`Editar actividad: ${activity.title}`}
              @click=${() => { this.activityDraft = { groupId: group.id, id: activity.id, title: activity.title,
                minutes: activity.durationSeconds / 60, position: activity.position } }}>Editar</button>
            <button ?disabled=${this.disabled || activityLocked} aria-label=${`Eliminar actividad: ${activity.title}`}
              @click=${() => this.archive(group, activity)}>Eliminar</button>
          </div></li>`
      })}</ol>
      <div class="actions">
        <button ?disabled=${this.disabled} @click=${() => {
          this.activityDraft = { groupId: group.id, title: '', minutes: 5, position: group.activities.length + 1 }
        }}>Agregar actividad</button>
        <button ?disabled=${this.disabled} aria-label=${`Editar grupo: ${group.title}`}
          @click=${() => { this.groupDraft = { id: group.id, title: group.title, goalDays: group.goalDays } }}>Editar grupo</button>
        <button ?disabled=${this.disabled || locked} aria-label=${`Eliminar grupo: ${group.title}`} @click=${() => this.archive(group)}>Eliminar grupo</button>
      </div>
      ${this.renderActivityForm(group)}
    </article>`
  }

  render() {
    return html`<section aria-labelledby="habits-heading">
      <h2 id="habits-heading">Ajo · Mis grupos de actividades</h2>
      <p>Cada día cuenta solo al marcar Terminadas todas las actividades del grupo. Ve una por una; tú inicias la siguiente.</p>
      <p class="muted">Este temporizador pertenece a actividades de grupo, no a las tareas libres de arriba.
        Al llegar a cero se guarda el tiempo, pero la actividad sigue pendiente hasta que confirmes Terminada.</p>
      ${this.error ? html`<p role="alert" class="error">${this.error}</p>` : ''}
      ${this.notice ? html`<p role="status" class="notice">${this.notice}</p>` : ''}
      ${this.pending ? html`<p class="notice">Hay un comando sin respuesta confirmada. Reintenta el mismo comando, incluso después de recargar.
        <button ?disabled=${this.busy || this.syncing} @click=${() => this.send(null, {}, true)}>Reintentar comando de grupo</button></p>` : ''}
      ${!this.data ? html`<p role="status">Cargando grupos…</p>` : html`
        <p>Zona horaria del registro: <strong>${this.data.timezone}</strong> · Hoy: ${this.data.today}</p>
        ${this.renderSession()}
        <div class="grid"><div>${this.renderGroupForm()}${this.data.groups.map((group) => this.renderGroup(group))}</div>
          <section aria-labelledby="daily-heading">
            <h3 id="daily-heading">Registro diario por actividad</h3>
            <label>Fecha del registro<input type="date" .value=${this.date || this.data.today} ?disabled=${this.busy || this.syncing}
              @change=${(event) => { this.date = event.target.value; this.load() }} /></label>
            <p class="muted">Tiempos reales guardados al finalizar el temporizador o confirmar Terminada, nunca los minutos asignados.
              Pausas excluidas; tiempo dividido por día local si cruzó medianoche. Sin temporizador: 0 s.</p>
            <ul>${this.data.report.map((entry) => html`<li>
              <strong>${entry.groupTitle} · ${entry.title}</strong>
              <p>${entry.completed ? 'Terminada' : 'Sin confirmar Terminada'} · Tiempo efectivo: ${this.timeLabel(entry.elapsedMs)}</p>
              ${entry.sessions.length ? html`<details><summary>${entry.sessions.length} sesiones de enfoque</summary>
                <ul>${entry.sessions.map((session) => html`<li>${session.groupTitle} · ${session.title}: ${this.timeLabel(session.elapsedMs)}
                  · ${session.status === 'expired' ? 'Cuenta regresiva agotada' : 'Finalizada'}</li>`)}</ul></details>` : ''}
            </li>`)}</ul>
            ${!this.data.report.length ? html`<p>No hay registros para esta fecha.</p>` : ''}
            <h4>Grupos logrados en esta fecha</h4>
            <ul>${this.data.achieved.map((day) => html`<li>${day.title}
              <details><summary>Actividades del logro (histórico)</summary><ul>${day.activities.map((item) => html`<li>${item.title}</li>`)}</ul></details>
            </li>`)}</ul>
          </section></div>
      `}
      <button ?disabled=${this.busy || this.syncing} @click=${this.load}>Actualizar grupos y registro</button>
    </section>`
  }

  timeLabel(ms) { return `${Math.floor(ms / 60000)} min ${Math.floor(ms % 60000 / 1000)} s` }
}
customElements.define('ajo-habits', AjoHabits)
