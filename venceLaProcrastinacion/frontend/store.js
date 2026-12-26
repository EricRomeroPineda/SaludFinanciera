import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { watchApiCache } from '../../src/api-cache.js'
import { actionIcon, actionIconStyles } from './action-icons.js'
import { groupDurationLabel } from './group-progress.js'

const emptyDraft = () => ({ title: '', description: '', goalDays: 21, published: false,
  activities: [{ title: '', durationSeconds: 300 }] })

export class MomentumStore extends LitElement {
  static properties = {
    admin: { type: Boolean }, groups: { state: true }, draft: { state: true },
    loading: { state: true }, busy: { state: true }, error: { state: true }, notice: { state: true },
    allowed: { state: true }, preview: { state: true }, uncertain: { state: true },
    added: { attribute: false }, disabled: { type: Boolean },
  }
  static styles = css`
    :host { display: block; color: var(--ink); }
    * { box-sizing: border-box; }
    h1 { font-size: clamp(24px, 4vw, 34px); margin-bottom: 10px; }
    h2 { font-size: 20px; } h3, p { overflow-wrap: anywhere; }
    p { line-height: 1.6; } small, .muted { color: var(--muted); }
    .hero { padding: clamp(20px, 4vw, 36px); border-radius: 24px; background: var(--soft); margin-bottom: 24px; }
    .eyebrow { color: var(--green); font-weight: 750; letter-spacing: .06em; font-size: 12px; text-transform: uppercase; }
    .layout { display: grid; gap: 24px; align-items: start; }
    .layout.admin { grid-template-columns: minmax(0, 1fr) minmax(300px, 1fr); }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 250px)); gap: 12px; align-items: start; }
    .card, form { min-width: 0; border: 1px solid var(--line); background: var(--surface); padding: 24px; border-radius: 24px; }
    .card { display: flex; flex-direction: column; align-items: center; text-align: center; min-height: 340px; padding: 16px; border-radius: 14px; }
    .avatar { display: grid; place-items: center; width: 112px; height: 112px; flex-shrink: 0; border-radius: 50%;
      object-fit: cover; background: var(--soft); border: 5px solid var(--surface); outline: 1px solid var(--line);
      color: var(--green); font-size: 36px; font-weight: 750; margin: 0 auto 16px; }
    .card h3 { margin: 0 0 8px; } .card p { margin: 8px 0; }
    .card .avatar { width: 80px; height: 80px; margin-bottom: 12px; }
    .badge { display: inline-block; padding: 5px 10px; background: var(--soft); color: var(--green); border-radius: 30px; font-size: 12px; font-weight: 700; }
    details { text-align: left; width: 100%; margin: 16px 0; }
    summary { cursor: pointer; min-height: 32px; } li { padding: 5px 0; overflow-wrap: anywhere; }
    .card > button { margin-top: auto; width: 100%; }
    button, input, textarea { font: inherit; }
    button { min-height: 44px; padding: 10px 16px; border: 1px solid var(--line); border-radius: 12px;
      background: var(--soft); color: var(--ink); cursor: pointer; }
    .primary { background: var(--green); color: var(--on-accent, #fff); border-color: var(--green); font-weight: 700; }
    button:disabled { opacity: .6; cursor: not-allowed; }
    input, textarea { min-width: 0; width: 100%; border: 1px solid var(--line); border-radius: 10px; padding: 10px; background: var(--page); color: var(--ink); }
    textarea { min-height: 90px; resize: vertical; }
    label { display: grid; gap: 7px; margin: 16px 0; font-weight: 600; }
    .check { display: flex; align-items: center; } .check input { width: 22px; height: 22px; }
    fieldset { min-width: 0; border: 0; padding: 0; margin: 0; }
    .activity { border-top: 1px solid var(--line); padding: 8px 0 16px; }
    .activity { padding: 16px; margin: 12px 0; border: 1px solid var(--line); border-radius: 14px; background: var(--soft); }
    .store-activities { display: grid; gap: 10px; list-style: none; padding: 0; }
    .store-activities li { padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--soft); }
    button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
    :host-context([data-photo-background]) :is(.card, .hero) {
      background: color-mix(in srgb, var(--surface) var(--photo-panel-opacity, 92%), transparent);
      -webkit-backdrop-filter: var(--photo-panel-blur, blur(12px));
      backdrop-filter: var(--photo-panel-blur, blur(12px));
    }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 16px; }
    .error { color: var(--negative, var(--ink)); padding: 14px; background: var(--negative-bg, var(--soft)); border-radius: 12px; }
    .notice { padding: 14px; background: var(--soft); border-radius: 12px; }
    :focus-visible { outline: 3px solid var(--green); outline-offset: 3px; }
    @media (max-width: 850px) { .layout.admin { grid-template-columns: 1fr; } }
    ${actionIconStyles}
  `
  constructor() {
    super()
    this.admin = false
    this.groups = []
    this.draft = emptyDraft()
    this.loading = true
    this.busy = false
    this.allowed = false
    this.error = ''
    this.notice = ''
    this.preview = ''
    this.added = []
    this.disabled = false
    this.uncertain = false
  }
  connectedCallback() {
    super.connectedCallback()
    this.stopCacheWatch = watchApiCache(['momentum', 'admin'], () => this.busy || this.loading ? false : this.load(), this)
    this.load()
  }
  disconnectedCallback() {
    super.disconnectedCallback()
    this.stopCacheWatch?.()
  }
  get root() { return this.admin ? '/api/admin/momentum-store' : '/api/momentum/store' }
  async load() {
    if (this.busy) return
    this.loading = true
    this.error = ''
    try {
      if (this.admin) {
        const { user } = await apiRequest('/api/auth/me')
        this.allowed = user.role === 'admin'
        if (!this.allowed) throw new Error('Solo un administrador puede gestionar los grupos de la tienda.')
      }
      this.groups = (await apiRequest(this.root)).groups
    } catch (error) {
      this.error = error.message
      if (this.admin && [401, 403].includes(error.status)) this.allowed = false
    }
    finally { this.loading = false }
  }
  edit(group = null) {
    this.draft = group ? { ...group, activities: group.activities.map((item) => ({ ...item })) } : emptyDraft()
    this.preview = group?.imageUrl ? `${group.imageUrl}?v=${Date.now()}` : ''
    this.uncertain = false
    this.error = ''
    this.notice = ''
  }
  change(fields) { this.draft = { ...this.draft, ...fields } }
  activity(index, fields) {
    this.change({ activities: this.draft.activities.map((item, i) => i === index ? { ...item, ...fields } : item) })
  }
  async choosePhoto(event) {
    const file = event.currentTarget.files[0]
    event.currentTarget.value = ''
    if (!file) return
    this.error = ''
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      this.error = 'Selecciona una foto JPG, PNG o WebP de hasta 5 MB.'
      return
    }
    this.busy = true
    try {
      const imageData = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('No se pudo leer la foto. Vuelve a seleccionarla.'))
        reader.readAsDataURL(file)
      })
      this.change({ imageData })
      this.preview = imageData
    } catch (error) { this.error = error.message }
    finally { this.busy = false }
  }
  async save(event) {
    event.preventDefault()
    if (this.busy || this.uncertain || !event.currentTarget.reportValidity()) return
    this.busy = true
    this.error = ''
    this.notice = ''
    try {
      await apiRequest(`${this.root}${this.draft.id ? `/${this.draft.id}` : ''}`, {
        method: this.draft.id ? 'PUT' : 'POST', body: JSON.stringify(this.draft),
      })
      this.edit()
      this.notice = 'Grupo guardado. Solo los grupos publicados aparecen en la tienda.'
    } catch (error) {
      this.error = error.message
      if (!error.status || error.status >= 500) {
        this.uncertain = true
        this.error += ' No se confirmó el guardado. Actualiza el catálogo y revisa si aparece antes de volver a crear el grupo.'
      }
    } finally { this.busy = false }
    // Keep a save failure visible if refreshing the catalog succeeds.
    const saveError = this.error
    await this.load()
    if (saveError) this.error = [saveError, this.error].filter(Boolean).join(' ')
  }
  avatar(title, image) {
    return image ? html`<img class="avatar" src=${image} alt=${`Foto de ${title || 'tu grupo'}`} />`
      : html`<span class="avatar" aria-hidden="true">${(title || 'A').slice(0, 1).toLocaleUpperCase()}</span>`
  }
  renderCard(group) {
    const added = this.added.includes(group.id)
    return html`<article class="card">
      ${this.avatar(group.title, group.imageUrl)}
      <h3>${group.title}</h3>
      <span class="badge">${this.admin ? (group.published ? 'Publicado' : 'Borrador') : 'Gratis'}</span>
      <p>${group.description}</p>
      <p class="muted">${group.activities.length} actividades · Meta de ${group.goalDays} días</p>
      <p title="Suma de las duraciones configuradas; no incluye pausas ni descansos.">
        <strong>Tiempo estimado: ${groupDurationLabel(group)}</strong>
      </p>
      <details><summary>Conoce las actividades</summary><ol class="store-activities">${group.activities.map((activity) =>
        html`<li>${actionIcon('check')}${activity.title} · ${activity.durationSeconds / 60} min</li>`)}</ol></details>
      ${this.admin ? html`<button ?disabled=${this.busy} @click=${() => this.edit(group)}>${actionIcon('edit')}Editar grupo</button>`
        : html`<button class="primary" ?disabled=${this.disabled || added}
          @click=${() => this.dispatchEvent(new CustomEvent('import-group', { detail: { templateId: group.id }, bubbles: true, composed: true }))}>
          ${actionIcon(added ? 'check' : 'plus')}${added ? 'Ya está en tus rutinas' : 'Agregar a mis rutinas'}</button>`}
    </article>`
  }
  renderForm() {
    const draft = this.draft
    return html`<form @submit=${this.save}>
      <h2>${draft.id ? 'Editar grupo' : 'Crea un nuevo comienzo'}</h2>
      <p class="muted">Una foto cercana y pequeños pasos hacen más fácil empezar.</p>
      <fieldset ?disabled=${this.busy || this.uncertain}>
        ${this.avatar(draft.title, this.preview)}
        <label>Foto del grupo<input type="file" accept="image/jpeg,image/png,image/webp" @change=${this.choosePhoto} /></label>
        <small>Opcional · JPG, PNG o WebP, hasta 5 MB. Se recorta al centro y se muestra circular.</small>
        <label>Nombre del grupo<input required maxlength="120" .value=${draft.title} @input=${(event) => this.change({ title: event.target.value })} /></label>
        <label>Descripción<textarea maxlength="600" .value=${draft.description} @input=${(event) => this.change({ description: event.target.value })}></textarea></label>
        <label>Meta de días<input type="number" min="1" max="3650" required .value=${String(draft.goalDays)}
          @input=${(event) => this.change({ goalDays: Number(event.target.value) })} /></label>
        <h3>Actividades · ${draft.activities.length}/50</h3>
        ${draft.activities.map((activity, index) => html`<div class="activity">
          <label>Actividad ${index + 1}<input required maxlength="160" .value=${activity.title}
            @input=${(event) => this.activity(index, { title: event.target.value })} /></label>
          <label>Duración en minutos<input required type="number" min="1" max="240" step="1" .value=${String(activity.durationSeconds / 60)}
            @input=${(event) => this.activity(index, { durationSeconds: Number(event.target.value) * 60 })} /></label>
          <button type="button" ?disabled=${draft.activities.length === 1} aria-label=${`Quitar actividad ${index + 1}`}
            @click=${() => this.change({ activities: draft.activities.filter((_, i) => i !== index) })}>${actionIcon('trash')}Quitar actividad</button>
        </div>`)}
        <button type="button" ?disabled=${draft.activities.length >= 50}
          @click=${() => this.change({ activities: [...draft.activities, { title: '', durationSeconds: 300 }] })}>${actionIcon('plus')}Agregar actividad</button>
        <label class="check"><input type="checkbox" .checked=${draft.published}
          @change=${(event) => this.change({ published: event.target.checked })} />Publicar en la tienda</label>
        <small>Desmarca para ocultarlo. Los hábitos que los usuarios ya agregaron no se eliminan.</small>
        <div class="actions"><button class="primary" type="submit">${actionIcon('save')}Guardar grupo</button></div>
      </fieldset>
      <div class="actions"><button type="button" ?disabled=${this.busy} @click=${() => this.edit()}>Nuevo grupo / Descartar</button></div>
    </form>`
  }
  render() {
    return html`<header class="hero">
      <span class="eyebrow">${this.admin ? 'Solo administración' : 'Pequeños pasos, grandes cambios'}</span>
      <h1>${this.admin ? 'Grupos para Rutinas' : 'Encuentra tu próxima rutina'}</h1>
      <p>${this.admin ? 'Diseña grupos con fotos y actividades para acompañar a tu comunidad.'
        : 'Elige un grupo gratuito y hazlo tuyo. Sin prisa, a tu ritmo.'}</p>
    </header>
    ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
    ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
    ${this.loading || this.busy ? html`<p role="status">${this.busy ? 'Guardando…' : 'Cargando catálogo…'}</p>` : ''}
    <div class=${`layout${this.admin ? ' admin' : ''}`}>
      ${this.admin && this.allowed ? this.renderForm() : ''}
      ${!this.admin || this.allowed ? html`<div>
        <h2>${this.admin ? 'Tu catálogo' : 'Grupos para avanzar contigo'}</h2>
        <p class="muted">${this.admin ? 'Las fotos se comparten con las copias; los nombres y actividades ya agregados no cambian.'
          : 'Al agregar un grupo tendrás tu propia copia editable en Agregar y editar.'}</p>
        <div class="grid">${this.groups.map((group) => this.renderCard(group))}</div>
        ${!this.loading && !this.groups.length ? html`<p>${this.admin ? 'Tu primer grupo puede empezar aquí.' : 'Pronto habrá nuevos grupos para ti. Mientras tanto, puedes crear los tuyos en Agregar y editar.'}</p>` : ''}
      </div>` : ''}
    </div>
    <div class="actions"><button ?disabled=${this.loading || this.busy} @click=${this.load}>${actionIcon('retry')}Actualizar catálogo</button></div>`
  }
}
customElements.define('momentum-store', MomentumStore)
