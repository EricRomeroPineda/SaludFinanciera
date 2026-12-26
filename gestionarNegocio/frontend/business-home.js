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
    deletionValid: { state: true },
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
    article { position: relative; min-width: 0; overflow-wrap: anywhere; }
    .business-card { cursor: pointer; }
    .business-card:hover { border-color: var(--green); }
    .business-card:focus-within { outline: 2px solid var(--green); outline-offset: 2px; }
    article h2 { margin: 12px 0 6px; }
    .icon { font-size: 30px; }
    .card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; min-height: 80px; }
    .card-top card-catalog-image { min-width: 0; }
    .business-type { display: flex; align-items: center; gap: 8px; }
    .business-type-icon { font-size: 22px; line-height: 1; flex: none; }
    .delete-business { display: grid; flex: none; margin-inline-start: auto;
      place-items: center; width: 44px; height: 44px; padding: 10px; }
    .delete-business svg { width: 22px; height: 22px; }
    .business-name-button { padding: 0; border: 0; border-radius: 0; background: transparent;
      color: inherit; text-align: left; font: inherit; overflow-wrap: anywhere; }
    .business-navigation { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 20px; }
    .business-workspace { --ink: #172b26; --muted: #52635c; --surface: #fff; --line: #dce5df;
      --green: #147d64; --negative: #b42318; --soft: #f3f7f4; --on-accent: #fff;
      padding: clamp(20px, 4vw, 40px); border: 1px solid var(--line); border-radius: 16px;
      background: #fff; color: var(--ink); min-height: 420px; }
    .workspace-name { margin: 18px 0 8px; color: var(--green); font-size: clamp(32px, 6vw, 54px);
      line-height: 1.15; font-weight: 800; letter-spacing: -.025em; overflow-wrap: anywhere; }
    .account-details dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 20px; }
    .account-details dt { color: var(--muted); margin-bottom: 6px; }
    .account-details dd { margin: 0; overflow-wrap: anywhere; }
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
    .delete-modal { --ink: #571c1c; --muted: #794343; --surface: #fff7f7; --line: #efb4b4;
      --negative: #b42318; --green: #b42318;
      width: min(640px, calc(100vw - 32px)); max-height: calc(100dvh - 32px);
      box-sizing: border-box; padding: 24px; overflow-y: auto;
      border: 2px solid #d64545; border-radius: 16px; background: #fff1f1; color: var(--ink);
      box-shadow: 0 24px 80px #50000040; }
    .delete-modal::backdrop { background: #30000099; }
    .delete-modal form { margin: 0; padding: 0; border: 0; background: transparent; }
    .delete-modal h2 { color: #a61b1b; overflow-wrap: anywhere; }
    .delete-modal .warning { background: #ffe0e0; color: #8b1818; border-color: #df8d8d; }
    .delete-modal .danger { background: #b42318; color: #fff; border-color: #b42318; }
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
    this.deletionValid = false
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

  updated(changed) {
    if (changed.has('deletionPreview') && this.deletionPreview) {
      const dialog = this.renderRoot.querySelector('.delete-modal')
      if (dialog && !dialog.open) dialog.showModal()
    }
    if (this.deletionPreview) this.updateDeletionValidity()
  }

  updateDeletionValidity() {
    const form = this.renderRoot.querySelector('.delete-modal form')
    this.deletionValid = !this.saving && Boolean(this.deletionPreview)
      && ['transfer', 'discard'].includes(this.deletionMode)
      && (this.deletionMode !== 'transfer' || this.reportDownloaded)
      && form?.checkValidity?.() === true
  }

  closeDeletion() {
    if (this.saving) return
    this.renderRoot.querySelector('.delete-modal')?.close()
    this.deletionPreview = null
    this.error = ''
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
    if (this.loading || this.saving || this.formOpen) return
    this.activeBusinessId = business.id
    this.error = ''
    this.notice = ''
  }

  handleCardClick(event, business) {
    if (event.composedPath().some((element) =>
      ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A', 'PHOTO-EDITOR'].includes(element.tagName))) return
    this.openBusiness(business)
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
    this.deletionValid = false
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
    if (event.currentTarget.checkValidity && !event.currentTarget.checkValidity()) {
      event.currentTarget.reportValidity()
      return
    }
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
      mode: this.deletionMode, confirm: true, confirmationText: form.get('confirmationText'),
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
    return html`<dialog class="delete-modal" aria-labelledby="delete-business-heading"
      aria-describedby="delete-business-warning"
      @cancel=${(event) => { event.preventDefault(); this.closeDeletion() }}>
      <form @submit=${this.confirmDeletion}
        @input=${this.updateDeletionValidity} @change=${this.updateDeletionValidity}>
      <h2 id="delete-business-heading">¿Seguro que quieres eliminar ${preview.name}?</h2>
      <p id="delete-business-warning" class="warning" role="alert">Esta acción es permanente. Se eliminarán el negocio,
        su imagen personalizada y ${preview.accountId ? 'el vínculo con tu cuenta personal.' : 'su cuenta exclusiva.'}
        ${preview.accountId ? 'Tu cuenta personal, su dinero y su historial NO se eliminarán.' : ''}</p>
      <p>${preview.accountId ? 'Saldo de la cuenta personal (no es exclusivo del negocio)' : 'Saldo de la cuenta exclusiva'}:
        <strong>${money(preview.balance)}</strong></p>
      <p>Ganancias: no disponibles. El saldo no equivale a ganancias.</p>
      <p class="muted">${preview.historyNote}</p>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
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
        <label>Escribe aceptar para confirmar la eliminación<input name="confirmationText" required
          pattern="aceptar" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>
        <label class="confirmation"><input name="confirm" type="checkbox" required />
          Entiendo qué datos y cuentas se eliminarán y que no se puede deshacer.</label>
        <div class="actions">
          <button type="button" autofocus @click=${this.closeDeletion}>Cancelar</button>
          <button class="danger" type="submit"
            ?disabled=${this.saving || !this.deletionValid}>
            ${this.saving ? 'Eliminando…' : 'Eliminar definitivamente'}
          </button>
        </div>
      </fieldset>
    </form>
    </dialog>`
  }

  renderDeleteButton(business) {
    return html`<button class="danger delete-business" type="button"
        aria-label=${`Eliminar negocio: ${business.name}`} title="Eliminar negocio"
        ?disabled=${this.saving || this.previewLoading || this.loading || this.formOpen || Boolean(this.deletionPreview)}
        @click=${(event) => {
          event.stopPropagation()
          this.openBusiness(business)
          return this.openDeletion()
        }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"></path>
        </svg>
      </button>`
  }

  renderBusinessType(business) {
    const type = businessTypes.find(({ id }) => id === business.type)
    return html`<p class="muted business-type">
      <span class="business-type-icon" aria-hidden="true">${type?.icon || '🏪'}</span>
      <span>${type?.name || business.type}</span>
    </p>`
  }

  renderBusiness(business) {
    return html`<article class="business-card" @click=${(event) => this.handleCardClick(event, business)}>
      <div class="card-top">
        ${renderCardImage(business.name, 'business', 'business', business.id)}
        ${this.renderDeleteButton(business)}
      </div>
      <h2><button class="business-name-button" type="button"
        aria-label=${`Gestionar negocio: ${business.name}`}
        ?disabled=${this.loading || this.saving || this.formOpen}
        @click=${() => this.openBusiness(business)}>${business.name}</button></h2>
      ${this.renderBusinessType(business)}
      <p>${business.accountId ? `Cuenta del usuario: ${business.accountName}` : 'Cuenta exclusiva del negocio'}</p>
      <strong class="balance">${money(business.balance)}</strong>
    </article>`
  }

  renderWorkspace(business) {
    const account = this.accounts.find((item) => Number(item.id) === Number(business.accountId))
    return html`<div class="business-workspace">
      <header>
        <h1 id="business-heading" tabindex="-1">Gestión de negocio</h1>
        ${this.renderDeleteButton(business)}
      </header>
      <h2 class="workspace-name">${business.name}</h2>
      ${this.renderBusinessType(business)}
      <article class="account-details" aria-labelledby="business-account-heading">
        <h2 id="business-account-heading">Detalle de la cuenta</h2>
        <dl>
          <div><dt>Administración del dinero</dt><dd>${business.accountId ? 'Cuenta personal vinculada' : 'Cuenta exclusiva del negocio'}</dd></div>
          <div><dt>Nombre de la cuenta</dt><dd>${business.accountId ? business.accountName : `Cuenta de ${business.name}`}</dd></div>
          <div><dt>Tipo de cuenta</dt><dd>${business.accountId ? account?.type || 'Cuenta personal' : 'Apartado independiente'}</dd></div>
          <div><dt>${business.accountId ? 'Saldo de la cuenta personal' : 'Saldo exclusivo del negocio'}</dt>
            <dd class="balance">${money(business.balance)}</dd></div>
        </dl>
        <p class="muted">${business.accountId
          ? 'Este saldo pertenece a la cuenta personal vinculada; no es un saldo separado ni exclusivo del negocio.'
          : 'El dinero de este apartado se mantiene separado de tus cuentas personales.'}</p>
        <p class="muted">El saldo no equivale a ganancias. El registro de ventas e inversiones aún no está disponible.</p>
      </article>
      ${this.previewLoading ? html`<p role="status">Consultando detalle…</p>` : ''}
      ${this.deletionPreview ? this.renderDeletion() : ''}
    </div>`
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
    return html`<nav class="business-navigation" aria-label="Navegación de negocios">
      <slot name="main-menu"></slot>
      ${selected ? html`<button type="button" ?disabled=${this.saving} @click=${this.closeBusiness}>← Volver a mis negocios</button>` : ''}
    </nav>
    <section aria-labelledby="business-heading">
      ${!selected ? html`<header>
        <h1 id="business-heading">Gestiona tu negocio</h1>
        ${!this.formOpen ? html`<button class="primary" type="button" ?disabled=${this.loading || Boolean(this.error)}
          @click=${this.openForm}>Agregar negocio</button>` : ''}
      </header>
      <p class="intro">Tus negocios y sus cuentas, en un solo lugar.</p>` : ''}
      ${this.error && !this.deletionPreview ? html`<p class="error" role="alert">${this.error}</p>
        ${!this.formOpen ? html`<button type="button" @click=${this.load}>Reintentar</button>` : ''}` : ''}
      ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
      ${this.formOpen ? this.renderForm() : ''}
      ${this.loading ? html`<p role="status">Cargando negocios…</p>`
        : !this.error && !this.businesses.length && !this.formOpen ? html`<p class="empty">Aún no tienes negocios registrados. Usa Agregar negocio para comenzar.</p>` : ''}
      ${selected ? this.renderWorkspace(selected)
        : html`<div class="businesses">${this.businesses.map((business) => this.renderBusiness(business))}</div>`}
    </section>`
  }
}

customElements.define('business-home', BusinessHome)
