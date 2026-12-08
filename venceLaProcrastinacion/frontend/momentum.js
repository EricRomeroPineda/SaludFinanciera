import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { microactions, remainingMs, clockLabel, newCommandId } from './momentum-helpers.js'
import './habits.js'
import { actionIcon, actionButtonContent, actionHelpRegion, ActionHelpController, actionIconStyles } from './action-icons.js'
import { EditorDialogController, editorDialogStyles } from './editor-dialog.js'

export class AjoMomentum extends LitElement {
  static properties = {
    tasks: { state: true }, timer: { state: true }, loading: { state: true },
    busy: { state: true }, syncing: { state: true }, error: { state: true }, notice: { state: true },
    title: { state: true }, editingId: { state: true }, selectedId: { state: true },
    action: { state: true }, duration: { state: true }, sos: { state: true },
    now: { state: true }, pendingCommand: { state: true }, uncertainTask: { state: true },
  }
  static styles = css`
    :host { display: block; color: var(--ink); }
    * { box-sizing: border-box; }
    header, section { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: clamp(16px, 3vw, 28px); }
    header { display: flex; align-items: center; gap: 18px; }
    img { width: 84px; height: 84px; object-fit: contain; }
    h1 { margin: 0; font-size: clamp(24px, 4vw, 34px); }
    h2 { font-size: 19px; margin-top: 0; }
    p { line-height: 1.6; }
    .muted, small { color: var(--muted); }
    section, form, label { min-width: 0; }
    label { display: grid; gap: 7px; margin: 14px 0; font-weight: 600; }
    input, select, textarea, button { font: inherit; }
    input, select, textarea { width: 100%; padding: 11px; border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--page); }
    textarea { min-height: 85px; resize: vertical; }
    button { min-height: 44px; padding: 9px 13px; border: 1px solid var(--line); border-radius: 8px; background: var(--soft); color: var(--ink); cursor: pointer; }
    button.primary { background: var(--green); color: var(--on-accent, #fff); border-color: var(--green); font-weight: 700; }
    button:disabled { opacity: .6; cursor: not-allowed; }
    :focus-visible { outline: 3px solid var(--green); outline-offset: 3px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    ul { list-style: none; padding: 0; }
    li { padding: 14px 0; border-top: 1px solid var(--line); }
    .task-title { display: block; margin-bottom: 10px; overflow-wrap: anywhere; }
    .done { text-decoration: line-through; color: var(--muted); }
    .sos { padding: 14px; margin: 14px 0; border: 1px solid var(--line); border-radius: 8px; background: var(--soft); }
    .sos button { text-align: left; width: 100%; margin-top: 8px; background: var(--surface); }
    .time { font-size: clamp(44px, 8vw, 70px); font-variant-numeric: tabular-nums; margin: 10px 0; }
    .error { padding: 12px; border: 1px solid var(--negative-line, var(--line)); background: var(--negative-bg, var(--soft)); color: var(--negative, var(--ink)); border-radius: 8px; }
    .notice { padding: 12px; background: var(--soft); border-radius: 8px; }
    .active-action { overflow-wrap: anywhere; }
    .task-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 220px)); gap: 12px; }
    .task-grid li { display: flex; flex-direction: column; min-height: 260px; padding: 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--soft); }
    .task-grid .task-title { text-align: center; }
    .task-grid .actions { margin-top: auto; justify-content: center; }
    button[slot="task-create"] { display: flex; gap: 12px; align-items: center; padding: 22px; text-align: left; }
    :host-context([data-photo-background]) :is(header, section) {
      background: color-mix(in srgb, var(--surface) var(--photo-panel-opacity, 92%), transparent);
      -webkit-backdrop-filter: var(--photo-panel-blur, blur(12px));
      backdrop-filter: var(--photo-panel-blur, blur(12px));
    }
    @media (max-width: 760px) { header { align-items: flex-start; } img { width: 60px; height: 60px; } }
    @media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto; } }
    ${actionIconStyles}
    button[slot="task-create"] { width: 100%; height: auto; min-height: 240px; padding: 16px; flex-direction: column; justify-content: center; text-align: center; }
    button[slot="task-create"] .action-icon { width: 36px; height: 36px; }
    button[slot="task-create"] .action-label {
      position: static; width: auto; height: auto; margin: 0; overflow: visible; clip-path: none; white-space: normal;
    }
    ${editorDialogStyles}
  `

  constructor() {
    super()
    this.actionHelp = new ActionHelpController(this)
    this.editorDialog = new EditorDialogController(this)
    this.uncertainTask = false
    this.tasks = []
    this.timer = null
    this.loading = true
    this.busy = false
    this.syncing = false
    this.error = ''
    this.notice = ''
    this.title = ''
    this.editingId = null
    this.selectedId = ''
    this.action = ''
    this.duration = 300
    this.sos = false
    this.now = 0
    this.pendingCommand = null
    this.generation = 0
  }

  connectedCallback() {
    super.connectedCallback()
    this.load()
    this.ticks = 0
    this.ticker = setInterval(() => {
      if (this.timer) this.now = this.timer.serverNow + Math.max(0, performance.now() - this.anchor)
      this.ticks++
      const expired = this.timer?.status === 'running' && remainingMs(this.timer, this.now) === 0
      if ((expired || this.ticks % 15 === 0) && document.visibilityState !== 'hidden') this.load()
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

  get active() { return ['running', 'paused'].includes(this.timer?.status) }
  get disabled() { return this.busy || this.loading || this.syncing }

  async refresh() {
    const generation = this.generation
    const before = performance.now()
    const data = await apiRequest('/api/momentum')
    if (!this.isConnected || generation !== this.generation) return
    this.tasks = data.tasks
    this.timer = data.timer
    this.anchor = (before + performance.now()) / 2
    this.now = data.timer.serverNow + Math.max(0, performance.now() - this.anchor)
    if (!this.tasks.some((task) => String(task.id) === this.selectedId && !task.completed)) {
      this.selectTask(String(this.tasks.find((task) => !task.completed)?.id || ''))
    }
  }

  async load() {
    if (this.busy || this.syncing) return
    this.syncing = true
    try {
      await this.refresh()
    } catch (error) {
      if (this.isConnected) this.error = error.message
    } finally {
      this.loading = false
      this.syncing = false
    }
  }

  selectTask(id) {
    this.selectedId = id
    this.action = this.tasks.find((task) => String(task.id) === id)?.title || ''
    this.sos = false
  }

  async mutate(path, method, body, timerCommand = false) {
    if (this.disabled) return
    this.busy = true
    this.error = ''
    this.notice = ''
    try {
      await apiRequest(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
      if (!this.isConnected) return
      if (timerCommand) this.pendingCommand = null
      if (path.includes('/tasks') && body && 'title' in body) {
        this.title = ''
        this.editingId = null
        this.uncertainTask = false
        this.editorDialog.close(null, true)
      }
      this.notice = timerCommand ? 'Temporizador guardado.' : 'Tareas actualizadas.'
    } catch (error) {
      if (!this.isConnected) return
      this.error = error.message
      if (path.includes('/tasks') && body && 'title' in body && (!error.status || error.status >= 500)) {
        this.uncertainTask = true
        this.error += ' No se confirmó el guardado. No se reenviará automáticamente: cierra y revisa la lista actualizada antes de crear o editar otra vez.'
      }
      if (timerCommand) this.pendingCommand = error.status ? null : body
    } finally {
      try {
        if (this.isConnected) await this.refresh()
      } catch {
        if (this.isConnected) this.error ||= 'No se pudo sincronizar. Reintenta actualizar antes de continuar.'
      }
      this.busy = false
    }
  }

  saveTask(event) {
    event.preventDefault()
    if (this.uncertainTask || event.currentTarget?.reportValidity?.() === false) return
    if (this.active && Number(this.timer.taskId) === this.editingId) return
    return this.mutate(`/api/momentum/tasks${this.editingId ? `/${this.editingId}` : ''}`,
      this.editingId ? 'PATCH' : 'POST', { title: this.title })
  }

  openTask(event, task) {
    if (this.uncertainTask) {
      if (!globalThis.confirm('El guardado anterior tiene respuesta incierta. ¿Revisaste la lista actualizada y confirmas que deseas continuar? No repitas una tarea que ya aparece.')) return
      this.uncertainTask = false
    }
    if (task ? this.editingId !== task.id : this.editingId !== null) {
      this.editingId = task?.id ?? null
      this.title = task?.title || ''
    }
    this.editorDialog.open(event)
  }

  renderTaskForm() {
    return html`<form @submit=${this.saveTask}>
      <label>Nombre de la tarea libre
        <input required maxlength="200" .value=${this.title} ?disabled=${this.disabled || this.uncertainTask}
          @input=${(event) => { this.title = event.target.value }} />
      </label>
      <div class="actions">
        <button type="submit" data-action-help aria-label="Guardar tarea" title="Guarda el nombre de la tarea libre."
          ?disabled=${this.disabled || this.uncertainTask || !this.title.trim()}>${actionButtonContent('save', 'Guardar tarea')}</button>
        <button type="button" data-action-help aria-label="Cancelar edición" title="Cierra el formulario sin guardar; conserva el borrador."
          ?disabled=${this.busy} @click=${(event) => this.editorDialog.close(event)}>${actionButtonContent('x', 'Cancelar edición')}</button>
      </div>
    </form>`
  }

  deleteTask(task) {
    if (!globalThis.confirm(`¿Eliminar la tarea «${task.title}»? Esta acción no se puede deshacer.`)) return
    if (this.editingId === task.id) { this.editingId = null; this.title = '' }
    return this.mutate(`/api/momentum/tasks/${task.id}`, 'DELETE')
  }

  sendTimer(command) {
    if (this.disabled || !this.timer) return
    const body = this.pendingCommand || {
      command, commandId: newCommandId(), version: this.timer.version,
      ...(command === 'start' ? { taskId: Number(this.selectedId), action: this.action, durationSeconds: this.duration } : {}),
    }
    return this.mutate('/api/momentum/timer', 'POST', body, true)
  }

  async startFreeTask(id) {
    const task = this.tasks.find((item) => item.id === id && !item.completed)
    if (!task || this.disabled || this.active || this.pendingCommand) {
      this.error = 'No se puede iniciar esta tarea: actualiza los datos o finaliza el enfoque activo.'
      return
    }
    this.selectTask(String(task.id))
    await this.updateComplete
    this.renderRoot.querySelector('#focus-heading')?.scrollIntoView({ block: 'start' })
    await this.sendTimer('start')
  }

  renderTimer() {
    const pending = this.tasks.filter((task) => !task.completed)
    if (this.active) return html`
      <p class="active-action"><strong>${this.tasks.find((task) => task.id === this.timer.taskId)?.title || 'Tarea'}</strong></p>
      <p class="active-action">${this.timer.action}</p>
      <p class="time" role="timer" aria-label="Tiempo restante">${clockLabel(remainingMs(this.timer, this.now))}</p>
      <p role="status">${this.timer.status === 'paused' ? 'En pausa' : 'En enfoque'}</p>
      <div class="actions">
        <button class="primary" data-action-help aria-label=${this.timer.status === 'paused' ? 'Reanudar enfoque' : 'Pausar enfoque'}
          title=${this.timer.status === 'paused' ? 'Reanuda el temporizador de enfoque.' : 'Pausa el temporizador sin sumar tiempo durante la pausa.'} ?disabled=${this.disabled || !!this.pendingCommand}
          @click=${() => this.sendTimer(this.timer.status === 'paused' ? 'resume' : 'pause')}>
          ${actionButtonContent(this.timer.status === 'paused' ? 'play' : 'pause', this.timer.status === 'paused' ? 'Reanudar' : 'Pausar')}</button>
        <button data-action-help aria-label="Finalizar enfoque" title="Detiene el temporizador sin marcar la tarea terminada."
          ?disabled=${this.disabled || !!this.pendingCommand} @click=${() => this.sendTimer('finish')}>${actionButtonContent('stop', 'Finalizar enfoque')}</button>
      </div>
      <p class="muted">Puedes salir o recargar: el tiempo sigue en el servidor. Finalizar no completa la tarea automáticamente.</p>`
    return html`
      ${this.timer?.status === 'finished' ? html`<p class="notice" role="status">Enfoque finalizado. Puedes completar la tarea o dar otro paso.</p>` : ''}
      ${pending.length ? html`<form @submit=${(event) => { event.preventDefault(); this.sendTimer('start') }}>
        <label>Tarea para enfocar
          <select .value=${this.selectedId} ?disabled=${this.disabled} @change=${(event) => this.selectTask(event.target.value)}>
            ${pending.map((task) => html`<option value=${task.id} ?selected=${String(task.id) === this.selectedId}>${task.title}</option>`)}
          </select>
        </label>
        <button type="button" data-action-help aria-label="Ajo SOS · Opcional" title="Muestra u oculta propuestas de primeros pasos; puedes elegir una o usar tu tarea."
          aria-expanded=${this.sos ? 'true' : 'false'} ?disabled=${this.disabled}
          @click=${() => { this.sos = !this.sos }}>${actionButtonContent('help', 'Ajo SOS · Opcional')}</button>
        ${this.sos ? html`<div class="sos">
          <strong>Elige un primer paso y adáptalo</strong>
          <p>Propuestas locales fijas, sin IA externa. No necesitas explicar cómo te sientes.</p>
          ${microactions(this.tasks.find((task) => String(task.id) === this.selectedId)?.title || '').map((action) => html`
            <button type="button" @click=${() => { this.action = action; this.sos = false }}>${actionIcon('check')}${action}</button>`)}
          <button type="button" data-action-help aria-label="Saltar SOS y usar mi tarea" title="Usa el nombre de tu tarea como primer paso editable y cierra las propuestas SOS." @click=${() => {
            this.action = this.tasks.find((task) => String(task.id) === this.selectedId)?.title || ''
            this.sos = false
          }}>${actionButtonContent('right', 'Saltar SOS y usar mi tarea')}</button>
        </div>` : ''}
        <label>Primer paso (editable, sin SOS si prefieres)
          <textarea required maxlength="240" .value=${this.action} ?disabled=${this.disabled}
            @input=${(event) => { this.action = event.target.value }}></textarea>
        </label>
        <label>Duración
          <select .value=${String(this.duration)} ?disabled=${this.disabled} @change=${(event) => { this.duration = Number(event.target.value) }}>
            ${[120, 300, 600, 1500].map((seconds) => html`<option value=${seconds} ?selected=${seconds === this.duration}>${seconds / 60} minutos</option>`)}
          </select>
        </label>
        <button class="primary" type="submit" data-action-help aria-label="Iniciar enfoque" title="Inicia el temporizador de la tarea con el primer paso y la duración elegidos."
          ?disabled=${this.disabled || !!this.pendingCommand || !this.action.trim()}>${actionButtonContent('play', 'Iniciar enfoque')}</button>
      </form>` : html`<p>Crea una tarea pendiente para dar tu primer paso.</p>`}`
  }

  render() {
    return html`
      ${this.editorDialog.active ? '' : actionHelpRegion()}
      <header>
        <img src="/Ajolote financiero mexicano sonriente.png" alt="Ajo, tu compañero de enfoque" />
        <div><h1>Rutinas</h1><p>Un pendiente, un pequeño paso, a tu ritmo.</p><small>Modo local · Sin IA externa · Solo tú ves tus tareas</small></div>
      </header>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
      ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
      ${this.pendingCommand ? html`<p class="notice">No se confirmó la respuesta del servidor.
        <button data-action-help aria-label="Reintentar comando pendiente" title="Reenvía el mismo comando de enfoque cuya respuesta no se confirmó, sin duplicarlo."
          ?disabled=${this.disabled} @click=${() => this.sendTimer()}>${actionButtonContent('retry', 'Reintentar comando pendiente')}</button></p>` : ''}
      ${this.loading ? html`<p role="status">Cargando tus tareas y enfoque…</p>` : ''}
      <ajo-habits .tasks=${this.tasks} .taskStartDisabled=${this.disabled || this.active || !!this.pendingCommand}
        aria-busy=${this.disabled ? 'true' : 'false'}
        @start-free-task=${(event) => this.startFreeTask(event.detail.id)}>
        <button slot="task-create" data-action-help aria-label="Nueva tarea libre" title="Abre el formulario para crear una nueva tarea libre."
          ?disabled=${this.disabled} @click=${(event) => this.openTask(event)}>${actionButtonContent('check', 'Nueva tarea libre')}</button>
        <section slot="task-focus" aria-labelledby="focus-heading">
          <h2 id="focus-heading">Enfoque de tareas libres</h2>
          ${this.timer ? this.renderTimer() : html`<p>Sincroniza para comenzar.</p>`}
          <p><button data-action-help aria-label="Actualizar desde el servidor" title="Sincroniza las tareas y el temporizador con el servidor."
            ?disabled=${this.disabled} @click=${this.load}>${actionButtonContent('retry', 'Actualizar desde el servidor')}</button></p>
        </section>
        <section slot="task-manage" aria-labelledby="tasks-heading">
          <h2 id="tasks-heading">Mis tareas libres</h2>
          <p class="muted">${this.tasks.filter((task) => !task.completed).length} pendientes · ${this.tasks.filter((task) => task.completed).length} completadas</p>
          ${!this.loading && !this.tasks.length ? html`<p>Aún no hay tareas. Agrega algo pequeño para comenzar.</p>` : ''}
          <ul class="task-grid">${this.tasks.map((task) => {
            const locked = this.active && Number(this.timer.taskId) === task.id
            return html`<li>
              <strong class=${task.completed ? 'task-title done' : 'task-title'}>${task.title}</strong>
              <div class="actions">
                <button data-action-help title=${task.completed ? 'Vuelve a marcar esta tarea como pendiente.' : 'Marca esta tarea libre como completada.'}
                  ?disabled=${this.disabled || locked} aria-label=${`${task.completed ? 'Reabrir' : 'Completar'}: ${task.title}`}
                  @click=${() => this.mutate(`/api/momentum/tasks/${task.id}`, 'PATCH', { completed: !task.completed })}>${actionButtonContent(task.completed ? 'retry' : 'check', task.completed ? 'Reabrir' : 'Completar')}</button>
                <button class="action-edit" data-action-help title="Abre el nombre de esta tarea para editarlo." ?disabled=${this.disabled || locked} aria-label=${`Editar: ${task.title}`}
                  @click=${(event) => this.openTask(event, task)}>${actionButtonContent('edit', 'Editar')}</button>
                <button class="action-delete" data-action-help title="Solicita confirmación antes de eliminar esta tarea." ?disabled=${this.disabled || locked} aria-label=${`Eliminar: ${task.title}`} @click=${() => this.deleteTask(task)}>${actionButtonContent('trash', 'Eliminar')}</button>
              </div>
              ${locked ? html`<small>Finaliza el enfoque para modificar esta tarea.</small>` : ''}
            </li>`
          })}</ul>
        </section>
      </ajo-habits>
      <dialog id="editor-dialog" aria-labelledby="task-editor-heading"
        @cancel=${(event) => this.editorDialog.close(event)} @close=${() => { if (this.editorDialog.active) this.editorDialog.close() }}>
        ${this.editorDialog.active ? actionHelpRegion() : ''}
        <div class="dialog-heading">
          <h2 id="task-editor-heading">${this.editingId ? 'Editar tarea libre' : 'Nueva tarea libre'}</h2>
          <button type="button" data-action-help aria-label="Cerrar formulario" title="Cierra el formulario sin guardar; conserva el borrador."
            ?disabled=${this.busy} @click=${(event) => this.editorDialog.close(event)}>${actionButtonContent('x', 'Cerrar')}</button>
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
        ${this.busy ? html`<p role="status">Guardando; espera antes de cerrar.</p>` : ''}
        ${this.renderTaskForm()}
      </dialog>`
  }
}
customElements.define('ajo-momentum', AjoMomentum)
