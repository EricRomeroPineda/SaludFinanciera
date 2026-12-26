import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { renderCardImage } from '../../saludFinanciera/frontend/card-catalog-image.js'
import '../../src/inicio/photo-editor.js'
import { watchApiCache } from '../../src/api-cache.js'

const businessTypes = [
  { id: 'classic-investment', icon: '📈', name: 'Inversión clásica' },
  { id: 'point-of-sale', icon: '🧾', name: 'Punto de venta' },
]
const money = (value) => value == null ? 'No disponible'
  : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(value))

function imageBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(new Error('No se pudo leer la imagen del negocio. Selecciónala de nuevo.'))
    reader.readAsDataURL(blob)
  })
}

export class BusinessHome extends LitElement {
  static properties = {
    sessionId: { type: Number },
    businesses: { state: true }, accounts: { state: true }, loading: { state: true },
    saving: { state: true }, error: { state: true }, notice: { state: true },
    formOpen: { state: true }, moneyMode: { state: true }, canCustomizeImage: { state: true },
    imagePreview: { state: true },
  }

  static styles = css`
    :host { display: block; color: var(--ink); }
    * { box-sizing: border-box; }
    header, .actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    h1 { margin: 0; font-size: clamp(26px, 5vw, 36px); }
    h2 { margin: 0 0 16px; font-size: 20px; }
    p { line-height: 1.6; }
    .intro, .empty, .muted { color: var(--muted); }
    .empty { padding: 28px; border: 1px dashed var(--line); border-radius: 14px; text-align: center; }
    .businesses { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 16px; }
    article, form { margin-top: 18px; padding: 22px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }
    article { min-width: 0; overflow-wrap: anywhere; }
    article h2 { margin: 12px 0 6px; }
    .icon { font-size: 30px; }
    article:has(card-catalog-image[loaded]) > .icon { display: none; }
    .balance { display: block; font-size: 24px; }
    button, input, select { font: inherit; }
    button { padding: 10px 14px; border: 1px solid var(--line); border-radius: 9px;
      background: var(--surface); color: var(--ink); cursor: pointer; }
    .primary { background: var(--green); color: var(--on-accent, white); border-color: var(--green); }
    button:disabled { cursor: default; opacity: .6; }
    button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--green); outline-offset: 2px; }
    fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 16px; }
    label { display: grid; gap: 7px; margin-bottom: 16px; }
    input, select { width: 100%; min-width: 0; padding: 10px; border: 1px solid var(--line);
      border-radius: 8px; background: var(--surface); color: var(--ink); }
    .image { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 16px; }
    .image img { width: 90px; height: 60px; object-fit: contain; border-radius: 8px; }
    .error { color: var(--negative, #b42318); }
    .notice { color: var(--green); }
  `

  constructor() {
    super()
    this.businesses = []
    this.accounts = []
    this.loading = true
    this.saving = false
    this.error = ''
    this.notice = ''
    this.formOpen = false
    this.moneyMode = ''
    this.canCustomizeImage = false
    this.imagePreview = ''
    this.imageShape = 'square'
  }

  connectedCallback() {
    super.connectedCallback()
    this.stopCacheWatch = watchApiCache(['business'], () => {
      if (this.saving || this.loading) return false
      return this.load()
    }, this)
    this.load()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.stopCacheWatch?.()
    this.loadVersion = (this.loadVersion || 0) + 1
    this.clearImage()
  }

  async load() {
    const version = this.loadVersion = (this.loadVersion || 0) + 1
    this.loading = true
    this.error = ''
    try {
      const data = await apiRequest('/api/businesses')
      if (version !== this.loadVersion) return
      this.businesses = data.businesses
      this.accounts = data.accounts
      this.canCustomizeImage = data.canCustomizeImage
    } catch (error) {
      if (version === this.loadVersion) this.error = error.message
    } finally {
      if (version === this.loadVersion) this.loading = false
    }
  }

  async openForm() {
    this.formOpen = true
    this.moneyMode = ''
    this.error = ''
    this.notice = ''
    await this.updateComplete
    this.renderRoot.querySelector('[name="name"]')?.focus()
  }

  clearImage() {
    if (this.imagePreview) URL.revokeObjectURL(this.imagePreview)
    this.imagePreview = ''
    this.imageBlob = null
  }

  closeForm() {
    if (this.saving) return
    this.formOpen = false
    this.clearImage()
  }

  setImage(blob) {
    const shape = this.renderRoot.querySelector('photo-editor')?.shape || 'square'
    this.clearImage()
    this.imageBlob = blob
    this.imagePreview = URL.createObjectURL(blob)
    this.imageShape = shape
  }

  async openImageEditor() {
    await this.updateComplete
    await this.renderRoot.querySelector('photo-editor').open()
  }

  async saveBusiness(event) {
    event.preventDefault()
    if (this.saving) return
    const form = new FormData(event.currentTarget)
    const input = {
      name: form.get('name'), type: form.get('type'), moneyMode: form.get('moneyMode'),
      accountId: this.moneyMode === 'personal' ? form.get('accountId') : null,
    }
    this.saving = true
    this.error = ''
    try {
      if (this.imageBlob) input.image = await imageBase64(this.imageBlob)
      await apiRequest('/api/businesses', { method: 'POST', body: JSON.stringify(input) })
      this.formOpen = false
      this.clearImage()
      this.notice = 'Negocio registrado.'
      await this.load()
    } catch (error) {
      this.error = error.message
    } finally {
      this.saving = false
    }
  }

  renderForm() {
    return html`<form @submit=${this.saveBusiness} aria-labelledby="new-business-heading">
      <h2 id="new-business-heading">Registrar negocio</h2>
      <fieldset ?disabled=${this.saving}>
        <div class="fields">
          <label>Nombre del negocio<input name="name" required maxlength="100" autocomplete="organization" /></label>
          <label>Tipo de negocio<select name="type" required>
            <option value="">Selecciona un tipo</option>
            ${businessTypes.map((type) => html`<option value=${type.id}>${type.name}</option>`)}
          </select></label>
        </div>
        <label>¿Dónde quieres controlar el dinero?<select name="moneyMode" required
          @change=${(event) => { this.moneyMode = event.currentTarget.value }}>
          <option value="">Selecciona una opción</option>
          <option value="business">Cuenta exclusiva del negocio</option>
          <option value="personal">Usar una cuenta de mi usuario</option>
        </select></label>
        ${this.moneyMode === 'personal' ? html`
          <label>Cuenta del usuario<select name="accountId" required>
            <option value="">Selecciona tu cuenta</option>
            ${this.accounts.map((account) => html`<option value=${account.id}>${account.name} · ${account.type}</option>`)}
          </select></label>
          ${!this.accounts.length ? html`<p class="muted">No tienes cuentas. Agrega una en Salud financiera o elige una cuenta exclusiva del negocio.</p>` : ''}
          <p class="muted">Se vinculará la cuenta elegida sin modificar su saldo. El saldo mostrado será el de esa cuenta, no un saldo separado del negocio.</p>
        ` : this.moneyMode === 'business' ? html`<p class="muted">Se creará un apartado independiente con saldo inicial de $0.00, sin afectar tus cuentas personales. El registro de movimientos del negocio estará disponible más adelante.</p>` : ''}
        <div class="image">
          ${this.imagePreview ? html`<img src=${this.imagePreview} alt="Icono del negocio" />` : html`<span class="icon" aria-hidden="true">🏪</span>`}
          <button type="button" ?disabled=${!this.canCustomizeImage} @click=${this.openImageEditor}>Personalizar icono</button>
          ${this.imagePreview ? html`<button type="button" @click=${this.clearImage}>Quitar imagen</button>` : ''}
        </div>
        ${!this.canCustomizeImage ? html`<p class="muted">Verifica tu correo en Mi perfil para personalizar el icono con una imagen.</p>` : ''}
        ${this.canCustomizeImage ? html`<p class="muted">La imagen se guardará al registrar el negocio.</p>` : ''}
        <div class="actions">
          <button type="button" @click=${this.closeForm}>Cancelar</button>
          <button class="primary" type="submit">${this.saving ? 'Guardando…' : 'Registrar negocio'}</button>
        </div>
      </fieldset>
      <photo-editor variant="card" label="Icono del negocio" .src=${this.imagePreview}
        .initialShape=${this.imageShape}
        .savePhoto=${(blob) => this.setImage(blob)}></photo-editor>
    </form>`
  }

  render() {
    return html`<section aria-labelledby="business-heading">
      <header>
        <h1 id="business-heading">Gestiona tu negocio</h1>
        ${!this.formOpen ? html`<button class="primary" type="button" ?disabled=${this.loading || Boolean(this.error)}
          @click=${this.openForm}>Agregar negocio</button>` : ''}
      </header>
      <p class="intro">Tus negocios y sus cuentas, en un solo lugar.</p>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>
        ${!this.formOpen ? html`<button type="button" @click=${this.load}>Reintentar</button>` : ''}` : ''}
      ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
      ${this.formOpen ? this.renderForm() : ''}
      ${this.loading ? html`<p role="status">Cargando negocios…</p>`
        : !this.error && !this.businesses.length && !this.formOpen ? html`<p class="empty">Aún no tienes negocios registrados. Usa Agregar negocio para comenzar.</p>` : ''}
      <div class="businesses">${this.businesses.map((business) => {
        const type = businessTypes.find(({ id }) => id === business.type)
        return html`<article>
          <span class="icon" aria-hidden="true">${type?.icon || '🏪'}</span>
          ${renderCardImage(business.name, 'business', 'business', business.id)}
          <h2>${business.name}</h2>
          <p class="muted">${type?.name || business.type}</p>
          <p>${business.accountId ? `Cuenta del usuario: ${business.accountName}` : 'Cuenta exclusiva del negocio'}</p>
          <strong class="balance">${money(business.balance)}</strong>
        </article>`
      })}</div>
    </section>`
  }
}

customElements.define('business-home', BusinessHome)
