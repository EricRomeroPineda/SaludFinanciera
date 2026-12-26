import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { renderCardImage } from '../../saludFinanciera/frontend/card-catalog-image.js'
import '../../src/inicio/photo-editor.js'
import { watchApiCache } from '../../src/api-cache.js'
import { isMoneyAccount } from '../../saludFinanciera/account-types.js'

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
    activeBusinessId: { state: true }, deletionPreview: { state: true },
    deletionMode: { state: true }, previewLoading: { state: true }, reportDownloaded: { state: true },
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
    article { position: relative; min-width: 0; padding: 68px 22px 64px; overflow-wrap: anywhere; }
    article h2 { margin: 12px 0 6px; }
    .icon { font-size: 30px; }
    .business-type-icon { position: absolute; right: 18px; bottom: 16px; font-size: 26px; line-height: 1; }
    .delete-business { position: absolute; top: 14px; right: 14px; display: grid;
      place-items: center; width: 44px; height: 44px; padding: 10px; }
    .delete-business svg { width: 22px; height: 22px; }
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
    .danger { color: var(--negative, #b42318); border-color: currentColor; }
    .warning { padding: 14px; border: 1px solid var(--negative, #b42318); border-radius: 9px; }
    .confirmation { display: flex; align-items: flex-start; gap: 10px; }
    .confirmation input { width: auto; margin-top: 4px; }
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
    this.activeBusinessId = null
    this.deletionPreview = null
    this.deletionMode = ''
    this.previewLoading = false
    this.reportDownloaded = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.stopCacheWatch = watchApiCache(['business'], () => {
      if (this.saving || this.loading || this.previewLoading || this.deletionPreview) return false
      return this.load()
    }, this)
    this.load()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.stopCacheWatch?.()
    this.loadVersion = (this.loadVersion || 0) + 1
    this.previewVersion = (this.previewVersion || 0) + 1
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
      if (this.activeBusinessId != null && !this.businesses.some((business) => business.id === this.activeBusinessId)) {
        this.activeBusinessId = null
        this.deletionPreview = null
      }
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

  openBusiness(business) {
    this.activeBusinessId = business.id
    this.error = ''
    this.notice = ''
  }

  closeBusiness() {
    if (this.saving) return
    this.previewVersion = (this.previewVersion || 0) + 1
    this.previewLoading = false
    this.activeBusinessId = null
    this.deletionPreview = null
    this.error = ''
  }

  async openDeletion() {
    if (this.saving || this.previewLoading) return
    const id = this.activeBusinessId
    const version = this.previewVersion = (this.previewVersion || 0) + 1
    this.previewLoading = true
    this.deletionPreview = null
    this.deletionMode = ''
    this.reportDownloaded = false
    this.error = ''
    this.notice = ''
    try {
      const preview = await apiRequest(`/api/businesses/${id}/deletion-preview`, { cache: 'no-store' })
      if (version === this.previewVersion) this.deletionPreview = preview
    } catch (error) {
      if (version === this.previewVersion) this.error = error.message
    } finally {
      if (version === this.previewVersion) this.previewLoading = false
    }
  }

  downloadDeletionReport() {
    const preview = this.deletionPreview
    if (!preview) return
    this.error = ''
    let url
    try {
      const report = [
        'Reporte de cierre de negocio',
        `Fecha de consulta: ${new Date().toISOString()}`,
        `Negocio: ${preview.name}`,
        `Identificador: ${preview.id}`,
        `Tipo: ${businessTypes.find((type) => type.id === preview.type)?.name || preview.type}`,
        `Cuenta: ${preview.accountId ? `Personal: ${preview.accountName} (se conserva)` : 'Exclusiva del negocio (se elimina)'}`,
        `Saldo consultado: ${money(preview.balance)}`,
        'Ganancias: no disponibles; el saldo no equivale a ganancias.',
        preview.historyNote,
        preview.accountId ? 'El historial de la cuenta personal se conserva en Salud financiera.'
          : 'El saldo se transferirá a la cuenta personal elegida al confirmar el cierre.',
        'Este reporte es una consulta previa; no acredita que la eliminación o transferencia se haya completado.',
      ].join('\n')
      url = URL.createObjectURL(new Blob([report], { type: 'text/plain;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `negocio-${preview.id}-reporte.txt`
      document.body.append(link)
      try { link.click() } finally { link.remove() }
      this.reportDownloaded = true
    } catch (error) {
      this.error = `No se pudo descargar el reporte: ${error.message}`
    } finally {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 60000)
    }
  }

  async confirmDeletion(event) {
    event.preventDefault()
    if (this.saving || !this.deletionPreview) return
    const form = new FormData(event.currentTarget)
    if (form.get('confirm') !== 'on') {
      this.error = 'Confirma que entiendes las consecuencias de la eliminación.'
      return
    }
    if (this.deletionMode === 'transfer' && (!this.reportDownloaded || form.get('reportSaved') !== 'on')) {
      this.error = 'Descarga y guarda el reporte antes de continuar.'
      return
    }
    const preview = this.deletionPreview
    const input = {
      mode: this.deletionMode, confirm: true, confirmName: form.get('confirmName'),
      expectedBalance: preview.balance, expectedAccountId: preview.accountId,
      accountId: form.get('accountId'),
    }
    this.saving = true
    this.error = ''
    try {
      const result = await apiRequest(`/api/businesses/${preview.id}`, { method: 'DELETE', body: JSON.stringify(input) })
      this.businesses = this.businesses.filter((business) => business.id !== preview.id)
      this.deletionPreview = null
      this.activeBusinessId = null
      this.notice = result.personalAccountPreserved
        ? 'Negocio eliminado. Tu cuenta personal, su saldo y su historial se conservaron.'
        : input.mode === 'transfer'
          ? 'Negocio eliminado. El saldo se transfirió a tu cuenta personal; si era cero, no se creó un movimiento.'
          : 'Negocio y cuenta exclusiva eliminados sin transferir el saldo ni conservar registros del negocio.'
      if (result.warning) this.notice += ` ${result.warning}`
      await this.load()
    } catch (error) {
      this.error = error.message
      if (error.status === 409 || error.status === 404) this.deletionPreview = null
    } finally {
      this.saving = false
    }
  }

  renderDeletion() {
    const preview = this.deletionPreview
    const accounts = this.accounts.filter((account) => isMoneyAccount(account.type))
    return html`<form @submit=${this.confirmDeletion} aria-labelledby="delete-business-heading">
      <h2 id="delete-business-heading">¿Seguro que quieres eliminar ${preview.name}?</h2>
      <p class="warning" role="alert">Esta acción es permanente. Se eliminarán el negocio,
        su imagen personalizada y ${preview.accountId ? 'el vínculo con tu cuenta personal.' : 'su cuenta exclusiva.'}
        ${preview.accountId ? 'Tu cuenta personal, su dinero y su historial NO se eliminarán.' : ''}</p>
      <p>${preview.accountId ? 'Saldo de la cuenta personal (no es exclusivo del negocio)' : 'Saldo de la cuenta exclusiva'}:
        <strong>${money(preview.balance)}</strong></p>
      <p>Ganancias: no disponibles. El saldo no equivale a ganancias.</p>
      <p class="muted">${preview.historyNote}</p>
      <fieldset ?disabled=${this.saving}>
        <label>¿Qué quieres hacer?<select name="mode" required .value=${this.deletionMode}
          @change=${(event) => { this.deletionMode = event.currentTarget.value }}>
          <option value="">Selecciona una opción</option>
          <option value="transfer">Transferir a cuenta personal y descargar reporte</option>
          <option value="discard">Eliminar sin conservar registros</option>
        </select></label>
        ${this.deletionMode === 'transfer' ? html`
          ${preview.accountId ? html`<p>El dinero ya está en tu cuenta personal ${preview.accountName}.
            Se conservará ahí, sin duplicar ni transferir su saldo.</p>` : html`
            <label>Cuenta personal de destino<select name="accountId" required>
              <option value="">Selecciona tu cuenta</option>
              ${accounts.map((account) => html`<option value=${account.id}>${account.name} · ${account.type}</option>`)}
            </select></label>
            ${!accounts.length ? html`<p class="error">Primero crea una cuenta de débito, nómina o efectivo en Salud financiera.</p>` : ''}
            <p>Se transferirá todo el saldo y se registrará un ingreso de cierre en tu cuenta personal.
              No se copiará el historial del negocio a sus movimientos.</p>`}
          <button type="button" @click=${this.downloadDeletionReport}>Descargar reporte</button>
          <label class="confirmation"><input name="reportSaved" type="checkbox" required ?disabled=${!this.reportDownloaded} />
            Ya guardé el reporte descargado.</label>
        ` : this.deletionMode === 'discard' ? html`<p class="warning">
          No se descargará un reporte ni se guardará historial del negocio.
          ${preview.accountId ? 'La cuenta personal y todos sus registros se conservarán.'
            : `Se descartará el saldo de ${money(preview.balance)} sin transferirlo. No podrás recuperarlo desde la aplicación.`}
        </p>` : ''}
        <label>Escribe el nombre exacto del negocio<input name="confirmName" required autocomplete="off" /></label>
        <label class="confirmation"><input name="confirm" type="checkbox" required />
          Entiendo qué datos y cuentas se eliminarán y que no se puede deshacer.</label>
        <div class="actions">
          <button type="button" @click=${() => { this.deletionPreview = null; this.error = '' }}>Cancelar</button>
          <button class="danger" type="submit"
            ?disabled=${!this.deletionMode || (this.deletionMode === 'transfer'
              && (!this.reportDownloaded || (!preview.accountId && !accounts.length)))}>
            ${this.saving ? 'Eliminando…' : 'Eliminar definitivamente'}
          </button>
        </div>
      </fieldset>
    </form>`
  }

  renderBusiness(business, details = false) {
    const type = businessTypes.find(({ id }) => id === business.type)
    return html`<article>
      <button class="danger delete-business" type="button"
        aria-label=${`Eliminar negocio: ${business.name}`} title="Eliminar negocio"
        ?disabled=${this.saving || this.previewLoading || this.loading || this.formOpen || Boolean(this.deletionPreview)}
        @click=${() => { this.openBusiness(business); return this.openDeletion() }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"></path>
        </svg>
      </button>
      ${renderCardImage(business.name, 'business', 'business', business.id)}
      <h2>${business.name}</h2>
      <p class="muted">${type?.name || business.type}</p>
      <p>${business.accountId ? `Cuenta del usuario: ${business.accountName}` : 'Cuenta exclusiva del negocio'}</p>
      <strong class="balance">${money(business.balance)}</strong>
      ${details ? html`<p class="muted">El saldo no equivale a ganancias. El registro de ventas e inversiones aún no está disponible.</p>
        ${this.previewLoading ? html`<p role="status">Consultando detalle…</p>` : ''}
      ` : html`<button type="button" ?disabled=${this.loading || this.saving || this.formOpen}
        @click=${() => this.openBusiness(business)}>Abrir negocio</button>`}
      <span class="business-type-icon" role="img" aria-label=${type?.name || business.type}
        title=${type?.name || business.type}>${type?.icon || '🏪'}</span>
    </article>`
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
    const selected = this.businesses.find((business) => business.id === this.activeBusinessId)
    return html`<section aria-labelledby="business-heading">
      <header>
        <h1 id="business-heading">Gestiona tu negocio</h1>
        ${selected ? html`<button type="button" ?disabled=${this.saving} @click=${this.closeBusiness}>Volver a mis negocios</button>`
          : !this.formOpen ? html`<button class="primary" type="button" ?disabled=${this.loading || Boolean(this.error)}
          @click=${this.openForm}>Agregar negocio</button>` : ''}
      </header>
      <p class="intro">Tus negocios y sus cuentas, en un solo lugar.</p>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>
        ${!this.formOpen ? html`<button type="button" @click=${this.load}>Reintentar</button>` : ''}` : ''}
      ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
      ${this.formOpen ? this.renderForm() : ''}
      ${this.loading ? html`<p role="status">Cargando negocios…</p>`
        : !this.error && !this.businesses.length && !this.formOpen ? html`<p class="empty">Aún no tienes negocios registrados. Usa Agregar negocio para comenzar.</p>` : ''}
      ${selected ? html`${this.renderBusiness(selected, true)}
        ${this.deletionPreview ? this.renderDeletion() : ''}`
        : html`<div class="businesses">${this.businesses.map((business) => this.renderBusiness(business))}</div>`}
    </section>`
  }
}

customElements.define('business-home', BusinessHome)
