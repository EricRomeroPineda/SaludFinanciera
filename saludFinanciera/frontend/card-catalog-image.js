import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { watchApiCache } from '../../src/api-cache.js'
import { editIcon } from './record-view.js'
import '../../src/inicio/photo-editor.js'

const resolutions = new Map()
export function invalidateCardImages() {
  resolutions.clear()
  globalThis.dispatchEvent?.(new Event('card-catalog-changed'))
}

class CardCatalogImage extends LitElement {
  static properties = {
    name: { type: String }, type: { type: String }, source: { state: true }, loaded: { state: true },
    relation: { type: String }, recordId: { type: Number }, readOnly: { type: Boolean },
    canEdit: { state: true }, custom: { state: true }, error: { state: true }, notice: { state: true },
    shape: { state: true },
  }
  static styles = css`
    :host { display: none; }
    :host([loaded]) { display: block; width: 80px; height: 80px; margin: 0 0 10px; flex: none; }
    img { display: block; box-sizing: border-box; width: 80px; height: 80px; padding: 5px;
      border: 1px solid var(--line); background: var(--surface); border-radius: 8px;
      object-fit: contain; object-position: center; }
    :host([editable]), :host([failed]) { display: block; width: auto; height: auto; margin: 0 0 10px; }
    .image-frame { position: relative; width: 80px; height: 80px; }
    :host([rectangle]) { width: 120px; min-width: 120px; flex-shrink: 0; }
    .image-frame.rectangle { width: 120px; height: 80px; aspect-ratio: 3 / 2; }
    img.personal { padding: 0; border: 0; box-shadow: 0 0 0 1px var(--line); }
    img.rectangle { width: 120px; height: 80px; aspect-ratio: 3 / 2; }
    .placeholder { display: grid; place-items: center; box-sizing: border-box; width: 80px; height: 80px;
      border: 1px dashed var(--line); border-radius: 8px; background: var(--soft); color: var(--muted); font-size: 11px; }
    .image-edit { position: absolute; right: -6px; bottom: -6px; display: grid; place-items: center;
      width: 28px; height: 28px; padding: 4px; box-sizing: border-box; border: 1px solid var(--line);
      border-radius: 50%; background: var(--surface); color: var(--green); cursor: pointer; }
    .image-edit:hover { border-color: var(--green); }
    button:focus-visible { outline: 2px solid var(--green); outline-offset: 2px; }
    .error, .notice { margin: 8px 0; max-width: 240px; font-size: 11px; overflow-wrap: anywhere; }
    .error { color: var(--negative); }
    .notice { color: var(--muted); }
    .retry { font: inherit; color: var(--green); background: var(--soft); border: 1px solid var(--line);
      border-radius: 6px; padding: 5px 8px; cursor: pointer; }
  `
  constructor() {
    super()
    this.source = ''
    this.loaded = false
    this.canEdit = false
    this.custom = false
    this.shape = 'square'
    this.error = ''
    this.notice = ''
    this.reload = () => this.resolve()
    this.recordReload = (event) => {
      if (event.detail?.relation === this.relation && Number(event.detail.id) === Number(this.recordId)) this.resolve()
    }
  }
  connectedCallback() {
    super.connectedCallback()
    this.stopCacheWatch = watchApiCache(['catalog', 'family', 'admin'], () => {
      if (this.renderRoot.querySelector('photo-editor')?.busy) return false
      resolutions.clear()
      return this.resolve()
    }, this)
    globalThis.addEventListener?.('card-catalog-changed', this.reload)
    globalThis.addEventListener?.('record-image-changed', this.recordReload)
    if (this.hasUpdated) this.resolve()
  }
  disconnectedCallback() {
    super.disconnectedCallback()
    this.stopCacheWatch?.()
    this.version = (this.version || 0) + 1
    globalThis.removeEventListener?.('card-catalog-changed', this.reload)
    globalThis.removeEventListener?.('record-image-changed', this.recordReload)
  }
  updated(changed) {
    if (['name', 'type', 'relation', 'recordId', 'readOnly'].some((key) => changed.has(key))) this.resolve()
  }
  async resolve() {
    const version = this.version = (this.version || 0) + 1
    this.loaded = false
    this.removeAttribute('loaded')
    this.source = ''
    this.error = ''
    this.removeAttribute('failed')
    const record = Boolean(this.relation && this.recordId)
    const recordKey = record ? JSON.stringify([this.relation, this.recordId, Boolean(this.readOnly)]) : null
    if (!record || recordKey !== this.recordKey) {
      this.canEdit = false
      this.custom = false
      this.shape = 'square'
      this.removeAttribute('rectangle')
      this.notice = ''
      this.removeAttribute('editable')
    }
    this.recordKey = recordKey
    if (!record && (!this.name || !this.type)) return
    const key = JSON.stringify([this.name, this.type])
    try {
      if (record) {
        const info = await apiRequest(`/api/record-images/${this.relation}/${this.recordId}${this.readOnly ? '?view=family' : ''}`)
        if (version !== this.version) return
        this.source = info.imageUrl || ''
        this.canEdit = !this.readOnly && info.canEdit
        this.custom = info.custom
        this.shape = info.custom && info.shape === 'rectangle' ? 'rectangle' : 'square'
        if (this.shape === 'rectangle') this.setAttribute('rectangle', '')
        else this.removeAttribute('rectangle')
        if (this.canEdit) this.setAttribute('editable', '')
        else this.removeAttribute('editable')
        return
      }
      if (!resolutions.has(key)) {
        resolutions.set(key, apiRequest(`/api/card-images/resolve?name=${encodeURIComponent(this.name)}&type=${encodeURIComponent(this.type)}`))
      }
      const { imageUrl } = await resolutions.get(key)
      if (version === this.version) this.source = imageUrl || ''
    } catch (error) {
      resolutions.delete(key)
      console.error('[CATALOGO] No se pudo consultar la imagen de tarjeta:', error.message)
      if (record && version === this.version) {
        this.error = error.message
        this.setAttribute('failed', '')
      }
    }
  }

  async openEditor(event) {
    event.stopPropagation()
    if (!this.canEdit || this.readOnly) return
    await this.updateComplete
    await this.renderRoot.querySelector('photo-editor').open()
  }

  async saveImage(blob) {
    if (!this.canEdit || this.readOnly) throw new Error('No tienes permiso para modificar esta imagen.')
    const result = await apiRequest(`/api/record-images/${this.relation}/${this.recordId}`, {
      method: 'POST', headers: { 'Content-Type': 'image/webp' }, body: blob,
    })
    this.notice = result.warning || 'Imagen personal guardada.'
    globalThis.dispatchEvent?.(new CustomEvent('record-image-changed', {
      detail: { relation: this.relation, id: this.recordId },
    }))
  }

  async restoreImage() {
    if (!this.canEdit || this.readOnly) throw new Error('No tienes permiso para modificar esta imagen.')
    const result = await apiRequest(`/api/record-images/${this.relation}/${this.recordId}`, { method: 'DELETE' })
    this.notice = result.warning || (this.relation === 'business'
      ? 'Se restauró el icono predeterminado.' : 'Se restauró la imagen del administrador.')
    globalThis.dispatchEvent?.(new CustomEvent('record-image-changed', {
      detail: { relation: this.relation, id: this.recordId },
    }))
  }

  render() {
    const rectangle = this.custom && this.shape === 'rectangle'
    const image = this.source ? html`<img class=${this.custom ? `personal${rectangle ? ' rectangle' : ''}` : ''}
      src=${this.source} alt="" width=${rectangle ? 120 : 80} height="80"
      @load=${() => { this.loaded = true; this.setAttribute('loaded', '') }}
      @error=${() => {
        this.loaded = false
        this.removeAttribute('loaded')
        console.error('[CATALOGO] Imagen no disponible; se conserva la tarjeta sin imagen.')
        if (this.relation) {
          this.error = 'No se pudo cargar la imagen. Reintenta o reemplázala desde el lápiz.'
          this.setAttribute('failed', '')
        }
      }} />` : ''
    if (!this.relation || !this.recordId) return image
    return html`
      ${this.source || this.canEdit ? html`<div class=${`image-frame${rectangle ? ' rectangle' : ''}`}>
        ${this.source ? image : html`<span class="placeholder">Sin imagen</span>`}
        ${this.canEdit && !this.readOnly ? html`<button class="image-edit" type="button"
          aria-label=${`Cambiar imagen de ${this.name || 'la tarjeta'}`} title="Cambiar imagen"
          @click=${this.openEditor}>${editIcon()}</button>` : ''}
      </div>` : ''}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>
        <button class="retry" type="button" @click=${(event) => { event.stopPropagation(); this.resolve() }}>Reintentar imagen</button>` : ''}
      ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
      ${this.canEdit && !this.readOnly ? html`<photo-editor variant="card" .label=${this.name} .src=${this.loaded ? this.source : ''}
        .initialShape=${this.shape}
        .restoreLabel=${this.relation === 'business' ? 'Usar icono predeterminado' : ''}
        .savePhoto=${(blob) => this.saveImage(blob)}
        .restorePhoto=${this.custom ? () => this.restoreImage() : null}
        @click=${(event) => event.stopPropagation()}></photo-editor>` : ''}
    `
  }
}
customElements.define('card-catalog-image', CardCatalogImage)

export function renderCardImage(name, type, relation = null, recordId = null, readOnly = false) {
  return html`<card-catalog-image .name=${name} .type=${type}
    .relation=${relation} .recordId=${recordId} .readOnly=${readOnly}></card-catalog-image>`
}
