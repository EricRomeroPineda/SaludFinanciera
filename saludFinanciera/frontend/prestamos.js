import { LitElement, html, css, unsafeCSS } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { apiRequest } from '../../src/api.js'
import { isMoneyAccount } from '../account-types.js'
import { addIcon, editIcon, sortByDue, viewToggle } from './record-view.js'
import sharedStyles from '../../src/inicio/styles.css?inline'
import styles from './styles.css?inline'
import responsiveStyles from './responsive.css?inline'
import './related-movements.js'
import { depositStyles, renderDeposit } from './copy-deposit.js'
import { renderCardImage } from './card-catalog-image.js'
import { loanWhatsAppTemplates, loanWhatsAppMessage, loanWhatsAppUrl, normalizeWhatsAppPhone } from '../../shared/loan-whatsapp.js'
import { whatsAppIcon } from './whatsapp-icon.js'
import { whatsAppStatus } from '../../shared/whatsapp-status.js'

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })
function todayInput() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

class Loans extends LitElement {
  static styles = [unsafeCSS(sharedStyles), unsafeCSS(styles), unsafeCSS(responsiveStyles), depositStyles, css`
    .whatsapp-fields { grid-column: 1 / -1; display: grid; gap: 12px; padding: 14px; border: 1px solid var(--line); border-radius: 8px; }
    .whatsapp-fields textarea { box-sizing: border-box; width: 100%; min-height: 100px; padding: 8px; resize: vertical;
      border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; }
    .whatsapp-preview { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; }
    .whatsapp-button { display: grid; place-items: center; width: 36px; height: 36px; box-sizing: border-box;
      padding: 7px; border: 1px solid var(--green); border-radius: 8px; color: var(--green); background: var(--surface); }
    .whatsapp-button svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    .whatsapp-button:focus-visible { outline: 2px solid var(--green); outline-offset: 2px; }
    .whatsapp-modal { width: min(650px, calc(100vw - 32px)); max-height: 85vh; overflow: auto;
      padding: 24px; border: 1px solid var(--line); border-radius: 12px; color: var(--ink); background: var(--surface); }
    .whatsapp-modal::backdrop { background: #0009; }
    .whatsapp-options { display: grid; gap: 12px; margin: 18px 0; }
    .whatsapp-options a { text-decoration: none; text-align: center; }
    .whatsapp-modal pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; line-height: 1.6;
      padding: 14px; border: 1px solid var(--line); border-radius: 8px; }
    .receipt-indicator { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line);
      border-radius: 8px; padding: 8px; color: var(--muted); background: var(--surface); cursor: pointer; }
    .receipt-read { color: var(--transfer); }
    .message-history { display: grid; gap: 12px; }
    .message-history article { border: 1px solid var(--line); padding: 12px; border-radius: 8px; }
  `]
  static properties = {
    items: { attribute: false }, accounts: { attribute: false }, familyView: { type: Boolean },
    showForm: { state: true }, editing: { state: true }, selectedId: { state: true },
    error: { state: true }, busy: { state: true }, mode: { state: true }, loanType: { state: true },
    pendingDelete: { state: true },
    listView: { state: true },
    communicationEnabled: { state: true }, whatsAppPhone: { state: true }, whatsAppMessage: { state: true },
    communicationPreview: { state: true },
    communicationLoan: { state: true }, notificationPreview: { state: true },
    notificationError: { state: true }, notificationNotice: { state: true },
    automaticNotification: { state: true }, notificationTime: { state: true },
    historyLoan: { state: true }, messageHistory: { state: true }, historyError: { state: true },
    historyLoading: { state: true }, historyPage: { state: true }, historyHasMore: { state: true },
    pendingMessageDelete: { state: true }, deletingMessage: { state: true },
  }

  constructor() {
    super()
    this.items = []
    this.accounts = []
    this.familyView = false
    this.showForm = false
    this.editing = null
    this.selectedId = null
    this.error = ''
    this.busy = false
    this.mode = 'new'
    this.loanType = 'me_deben'
    this.pendingDelete = null
    this.listView = false
    this.communicationEnabled = false
    this.whatsAppPhone = ''
    this.whatsAppMessage = loanWhatsAppTemplates.me_deben
    this.communicationPreview = {}
    this.communicationLoan = null
    this.notificationPreview = null
    this.notificationError = ''
    this.notificationNotice = ''
    this.notificationVersion = 0
    this.automaticNotification = false
    this.notificationTime = '09:00'
    this.historyLoan = null
    this.messageHistory = []
    this.historyError = ''
    this.historyLoading = false
    this.historyPage = 0
    this.historyHasMore = false
    this.historyVersion = 0
    this.pendingMessageDelete = null
    this.deletingMessage = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.statusTimer = setInterval(() => this.refreshNotificationStatuses(), 30000)
  }

  updated(changed) {
    if (this.showForm && (changed.has('editing') || changed.has('showForm'))) {
      this.renderRoot.querySelector('form')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }
    if (changed.has('pendingDelete')) {
      const dialog = this.renderRoot.querySelector('#delete-loan')
      if (this.pendingDelete && !dialog.open) dialog.showModal()
      else if (!this.pendingDelete && dialog.open) dialog.close()
    }
    const communicationDialog = this.renderRoot.querySelector('#loan-whatsapp-dialog')
    if (changed.has('familyView') && this.familyView) {
      this.notificationVersion++
      this.communicationLoan = null
      this.notificationPreview = null
    }
    if (this.communicationLoan && communicationDialog && !communicationDialog.open) communicationDialog.showModal()
    else if (!this.communicationLoan && communicationDialog?.open) communicationDialog.close()
    const historyDialog = this.renderRoot.querySelector('#loan-message-history')
    if (this.familyView) this.historyLoan = null
    if (this.historyLoan && historyDialog && !historyDialog.open) historyDialog.showModal()
    else if (!this.historyLoan && historyDialog?.open) historyDialog.close()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.notificationVersion++
    this.historyVersion++
    clearInterval(this.statusTimer)
  }

  async refreshNotificationStatuses() {
    if (this.familyView || this.busy || this.deletingMessage || this.refreshingStatuses) return
    this.refreshingStatuses = true
    const version = this.historyVersion
    try {
      const { loans } = await apiRequest('/api/loans')
      if (version !== this.historyVersion || this.familyView || this.busy) return
      this.items = loans
      this.historyError = ''
      if (this.historyLoan) {
        this.historyLoan = loans.find((loan) => Number(loan.id) === Number(this.historyLoan.id)) || null
        if (this.historyLoan) await this.loadMessageHistory(this.historyPage)
      }
    } catch (error) {
      if (version === this.historyVersion) this.historyError = `No se pudieron actualizar las confirmaciones: ${error.message}`
    } finally {
      this.refreshingStatuses = false
    }
  }

  async openMessageHistory(loan) {
    if (this.familyView) return
    this.historyLoan = loan
    this.pendingMessageDelete = null
    this.messageHistory = []
    this.historyHasMore = false
    this.historyPage = 0
    await this.loadMessageHistory(0)
  }

  async loadMessageHistory(page) {
    if (!this.historyLoan || this.familyView) return
    const id = this.historyLoan.id
    const version = ++this.historyVersion
    this.historyLoading = true
    this.historyError = ''
    try {
      const result = await apiRequest(`/api/loans/${id}/whatsapp-history?page=${page}`)
      if (version !== this.historyVersion || this.familyView) return
      this.messageHistory = result.messages
      this.historyPage = result.page
      this.historyHasMore = result.hasMore
    } catch (error) {
      if (version === this.historyVersion) this.historyError = error.message
    } finally {
      if (version === this.historyVersion) this.historyLoading = false
    }
  }

  closeMessageHistory() {
    if (this.deletingMessage) return
    this.historyVersion++
    this.historyLoan = null
    this.messageHistory = []
    this.historyLoading = false
    this.pendingMessageDelete = null
  }

  async deleteMessage(message) {
    if (this.familyView || this.deletingMessage || !this.historyLoan || this.pendingMessageDelete !== message.id) return
    const id = this.historyLoan.id
    const version = ++this.historyVersion
    this.deletingMessage = true
    this.historyError = ''
    let deleted = false
    try {
      await apiRequest(`/api/loans/${id}/whatsapp-history/${message.id}`, {
        method: 'DELETE', body: JSON.stringify({ confirm: true }),
      })
      if (version !== this.historyVersion || this.familyView) return
      deleted = true
      this.pendingMessageDelete = null
      await this.loadMessageHistory(0)
      this.dispatchEvent(new CustomEvent('loans-changed', { bubbles: true, composed: true }))
    } catch (error) {
      if (version === this.historyVersion) this.historyError = error.message
    } finally {
      this.deletingMessage = false
    }
    if (deleted) await this.refreshNotificationStatuses()
  }

  renderMessageHistory() {
    const loan = this.historyLoan
    return html`
      <dialog id="loan-message-history" class="whatsapp-modal" aria-labelledby="loan-history-title"
        @cancel=${(event) => { event.preventDefault(); this.closeMessageHistory() }}>
        <div class="section-heading"><h2 id="loan-history-title">Notificaciones · ${loan?.name}</h2>
          <button class="quiet-button" type="button" ?disabled=${this.deletingMessage} @click=${this.closeMessageHistory}>Cerrar</button></div>
        <p>Compromiso actual: ${loan?.commitmentDate}. Los mensajes anteriores se conservan sin modificarse.
          Número actual: ${loan?.whatsAppPhone ? `+${loan.whatsAppPhone}` : 'Sin número registrado'}.
          ✓ Enviado · ✓✓ Entregado · <span class="receipt-read">✓✓ Leído</span>.
          La lectura solo se muestra si WhatsApp la confirma; no tener confirmación no significa que no lo haya leído.</p>
        ${this.historyLoading ? html`<p role="status">Actualizando…</p>` : ''}
        ${this.historyError ? html`<p class="error-message" role="alert">${this.historyError}</p>` : ''}
        <div class="message-history">${(this.messageHistory || []).map((message) => {
          const receipt = whatsAppStatus(message.status, message.receipt)
          return html`<article>
            <strong class=${receipt.read ? 'receipt-read' : ''}>${receipt.marks} ${receipt.label}</strong>
            <p>Enviado/intentado: ${message.date} · Para: ${message.recipient ? `+${message.recipient}` : 'No disponible en registros anteriores'}</p>
            ${message.isCurrentRecipient === false ? html`<p class="error-message">
              ${message.recipient ? 'Este mensaje no es del número actual.' : 'No se puede confirmar el número de este mensaje antiguo.'}
              No cuenta como aviso enviado al número actual.</p>` : ''}
            <p>Compromiso del aviso: ${message.commitmentDate || 'No disponible'}
              ${message.commitmentDate && message.commitmentDate !== loan?.commitmentDate ? '· Compromiso anterior' : ''}</p>
            <pre>${message.message || 'Texto no disponible'}</pre>
            ${message.error ? html`<p class="error-message">${message.error}</p>` : ''}
            ${this.pendingMessageDelete === message.id ? html`
              <p role="alert">¿Eliminar este mensaje del historial? No se borra de WhatsApp.
                Dejará de contar como enviado y, si el aviso automático está activo, podría enviarse otra vez.</p>
              <button class="quiet-button" type="button" ?disabled=${this.deletingMessage}
                @click=${() => this.deleteMessage(message)}>Confirmar eliminación</button>
              <button class="quiet-button" type="button" ?disabled=${this.deletingMessage}
                @click=${() => { this.pendingMessageDelete = null }}>Cancelar</button>
            ` : html`<button class="quiet-button" type="button"
              ?disabled=${this.historyLoading || this.deletingMessage || message.status === 'pendiente'}
              @click=${() => { this.pendingMessageDelete = message.id }}>Eliminar mensaje</button>`}
          </article>`
        })}</div>
        ${!this.historyLoading && !this.messageHistory?.length ? html`<p>No se han enviado avisos a este deudor desde Notificaciones.
          Los mensajes personales enviados desde tu cuenta no pueden consultarse aquí.</p>` : ''}
        <div class="form-actions">
          <button class="quiet-button" type="button" ?disabled=${this.historyLoading || this.deletingMessage || this.historyPage === 0}
            @click=${() => { this.pendingMessageDelete = null; this.loadMessageHistory(this.historyPage - 1) }}>Anterior</button>
          <button class="quiet-button" type="button" ?disabled=${this.historyLoading || this.deletingMessage || !this.historyHasMore}
            @click=${() => { this.pendingMessageDelete = null; this.loadMessageHistory(this.historyPage + 1) }}>Siguiente</button>
          <button class="quiet-button" type="button" ?disabled=${this.historyLoading || this.deletingMessage}
            @click=${() => this.loadMessageHistory(this.historyPage)}>Actualizar</button>
        </div>
      </dialog>
    `
  }

  openCommunication(item) {
    if (this.familyView || this.busy) return
    this.notificationVersion++
    this.communicationLoan = item
    this.notificationPreview = null
    this.notificationError = ''
    this.notificationNotice = ''
    this.automaticNotification = Boolean(Number(item.automaticNotification))
    this.notificationTime = item.notificationTime || '09:00'
  }

  closeCommunication() {
    if (this.busy) return
    this.notificationVersion++
    this.communicationLoan = null
    this.notificationPreview = null
  }

  async previewNotification() {
    if (this.familyView || this.busy || !this.communicationLoan) return
    const version = ++this.notificationVersion
    this.busy = true
    this.notificationError = ''
    this.notificationNotice = ''
    try {
      const preview = await apiRequest(`/api/loans/${this.communicationLoan.id}/whatsapp-notification`)
      if (version === this.notificationVersion && !this.familyView) this.notificationPreview = preview
    } catch (error) {
      if (version === this.notificationVersion) this.notificationError = error.message
    } finally {
      this.busy = false
    }
  }

  async sendNotification() {
    if (this.familyView || this.busy || !this.notificationPreview) return
    this.busy = true
    const version = this.notificationVersion
    this.notificationError = ''
    try {
      const result = await apiRequest(`/api/loans/${this.communicationLoan.id}/whatsapp-notification`, {
        method: 'POST', body: JSON.stringify({ confirm: true, token: this.notificationPreview.token }),
      })
      if (version === this.notificationVersion && !this.familyView) {
        this.notificationNotice = result.notice
        this.notificationPreview = null
        this.dispatchEvent(new CustomEvent('loans-changed', { bubbles: true, composed: true }))
      }
    } catch (error) {
      if (version === this.notificationVersion) this.notificationError = error.message
    } finally {
      this.busy = false
    }
  }

  async saveAutomaticNotification(event) {
    event.preventDefault()
    if (this.familyView || this.busy || !this.communicationLoan) return
    if (this.automaticNotification && !this.notificationPreview) {
      this.notificationError = 'Abre la vista previa del aviso antes de activar el envío automático.'
      return
    }
    this.busy = true
    const version = this.notificationVersion
    this.notificationError = ''
    this.notificationNotice = ''
    try {
      const result = await apiRequest(`/api/loans/${this.communicationLoan.id}/whatsapp-notification`, {
        method: 'PUT', body: JSON.stringify({
          enabled: this.automaticNotification, time: this.notificationTime,
          confirm: this.automaticNotification, token: this.notificationPreview?.token,
        }),
      })
      if (version === this.notificationVersion && !this.familyView) {
        this.notificationNotice = result.notice
        this.communicationLoan = { ...this.communicationLoan,
          automaticNotification: result.automaticNotification, notificationTime: result.notificationTime }
        this.dispatchEvent(new CustomEvent('loans-changed', { bubbles: true, composed: true }))
      }
    } catch (error) {
      if (version === this.notificationVersion) this.notificationError = error.message
    } finally {
      this.busy = false
    }
  }

  renderCommunicationDialog() {
    const loan = this.communicationLoan
    return html`
      <dialog id="loan-whatsapp-dialog" class="whatsapp-modal" aria-labelledby="loan-whatsapp-title"
        @cancel=${(event) => { event.preventDefault(); this.closeCommunication() }}>
        <div class="section-heading"><h2 id="loan-whatsapp-title">WhatsApp · ${loan?.name}</h2>
          <button class="quiet-button" type="button" ?disabled=${this.busy} @click=${this.closeCommunication}>Cerrar</button></div>
        ${loan ? html`
          <div class="whatsapp-options">
            <a class="quiet-button" href=${loanWhatsAppUrl(loan)} target="_blank" rel="noopener noreferrer">
              ${whatsAppIcon()} Mensaje personal desde mi cuenta</a>
            <p class="form-hint">Abre tu WhatsApp con el mensaje personalizado existente. Revísalo y pulsa Enviar desde tu cuenta.</p>
            <button class="primary-button" type="button"
              ?disabled=${this.busy || loan.type !== 'me_deben' || Number(loan.remaining) <= 0}
              @click=${this.previewNotification}>${whatsAppIcon()} Aviso de cobro desde Notificaciones</button>
            <p class="form-hint">La cuenta del servidor enviará un aviso al WhatsApp guardado del deudor.
              Incluye tu nombre y tu WhatsApp de Perfil como contacto, la fecha de compromiso y los datos de depósito
              de la cuenta vinculada. Solo notifica: no registra ni realiza pagos.
              Úsalo únicamente si la persona acepta recibir estos avisos. Máximo un intento por préstamo y número al día.</p>
          </div>
          ${this.notificationPreview ? html`
            <h3>Vista previa · Para +${this.notificationPreview.recipient}</h3>
            <pre>${this.notificationPreview.text}</pre>
            <button class="primary-button" type="button" ?disabled=${this.busy}
              @click=${this.sendNotification}>Confirmar y enviar al deudor</button>
          ` : ''}
          ${loan.type === 'me_deben' ? html`
            <form class="whatsapp-fields" @submit=${this.saveAutomaticNotification}>
              <label><input type="checkbox" .checked=${this.automaticNotification} ?disabled=${this.busy}
                @change=${(event) => { this.automaticNotification = event.currentTarget.checked }} />
                Aviso automático al deudor · Autorizo el envío a su WhatsApp en la fecha de compromiso.</label>
              <label>Hora personalizada para este deudor
                <input type="time" required .value=${this.notificationTime} ?disabled=${this.busy}
                  @input=${(event) => { this.notificationTime = event.currentTarget.value }} /></label>
              <p class="form-hint">Se enviará únicamente en la fecha de compromiso si queda saldo pendiente.
                Esta hora es independiente de tu resumen personal; utiliza la zona horaria del calendario
                ${this.notificationPreview ? `(${this.notificationPreview.timeZone})` : ''}.
                Abre la vista previa, revisa el número y el mensaje, marca el check y guarda.
                Funciona aunque cierres la app. No se repite los días siguientes.
                Si ya se envió o intentó manualmente ese día, no se duplicará.
                Guardar después de la hora elegida permite enviar en la siguiente revisión de ese mismo día.</p>
              <button class="primary-button" type="submit" ?disabled=${this.busy}>Guardar aviso automático</button>
            </form>
          ` : ''}
        ` : ''}
        ${this.busy ? html`<p role="status">Procesando…</p>` : ''}
        ${this.notificationError ? html`<p class="error-message" role="alert">${this.notificationError}</p>` : ''}
        ${this.notificationNotice ? html`<p class="success-message" role="status">${this.notificationNotice}</p>` : ''}
      </dialog>
    `
  }

  openForm(item = null) {
    this.editing = item
    this.loanType = item?.type || 'me_deben'
    this.mode = item?.legacy ? 'legacy' : 'new'
    this.communicationEnabled = Boolean(Number(item?.communicationEnabled))
    this.whatsAppPhone = item?.whatsAppPhone || ''
    this.whatsAppMessage = item?.whatsAppMessage || loanWhatsAppTemplates[this.loanType]
    this.communicationPreview = item || { type: this.loanType }
    this.error = ''
    this.showForm = true
  }

  async save(event) {
    event.preventDefault()
    if (!event.currentTarget.reportValidity()) return
    const data = new FormData(event.currentTarget)
    if (this.communicationEnabled && !normalizeWhatsAppPhone(data.get('whatsAppPhone'))) {
      this.error = 'El teléfono debe incluir el código de país y entre 8 y 15 dígitos.'
      return
    }
    const id = this.editing?.id
    const input = {
      name: data.get('name'), commitmentDate: data.get('commitmentDate'),
      accountId: data.get('accountId') || null, notes: data.get('notes'),
      depositDetails: data.get('depositDetails'),
      principal: data.get('principal'),
      communicationEnabled: this.communicationEnabled, communicationMode: 'manual',
      whatsAppPhone: this.communicationEnabled ? data.get('whatsAppPhone') : null,
      whatsAppMessage: this.communicationEnabled ? this.whatsAppMessage : null,
      ...(!id ? {
        type: this.loanType, startDate: data.get('startDate'),
        recordDisbursement: this.mode === 'new',
      } : {}),
    }
    this.busy = true
    this.error = ''
    try {
      await apiRequest(id ? `/api/loans/${id}` : '/api/loans', {
        method: id ? 'PUT' : 'POST', body: JSON.stringify(input),
      })
      this.showForm = false
      this.editing = null
      this.dispatchEvent(new CustomEvent('loans-changed', { bubbles: true, composed: true }))
    } catch (error) {
      this.error = error.message
    } finally {
      this.busy = false
    }
  }

  async deleteSelected() {
    this.busy = true
    this.error = ''
    try {
      await apiRequest(`/api/loans/${this.pendingDelete.id}`, { method: 'DELETE' })
      this.pendingDelete = null
      this.selectedId = null
      this.dispatchEvent(new CustomEvent('loans-changed', { bubbles: true, composed: true }))
    } catch (error) {
      this.error = error.message
    } finally {
      this.busy = false
    }
  }

  registerPayment(item) {
    this.dispatchEvent(new CustomEvent('loan-payment', { detail: item, bubbles: true, composed: true }))
  }

  renderForm() {
    const item = this.editing
    return html`
      <form class="module-form" @submit=${this.save} @input=${(event) => {
        const data = new FormData(event.currentTarget)
        this.communicationPreview = {
          type: this.loanType, name: data.get('name'), commitmentDate: data.get('commitmentDate'),
          remaining: Number(data.get('principal')) - Number(item?.paid || 0),
        }
      }}>
        <h3 class="form-hint">${item ? 'Editar préstamo' : 'Registrar préstamo'}</h3>
        <label>Persona<input name="name" maxlength="100" .value=${item?.name || ''} required /></label>
        ${!item ? html`
          <label>Tipo<select name="type" .value=${this.loanType} @change=${(event) => {
            const previousTemplate = loanWhatsAppTemplates[this.loanType]
            this.loanType = event.currentTarget.value
            if (this.whatsAppMessage === previousTemplate) this.whatsAppMessage = loanWhatsAppTemplates[this.loanType]
          }}>
            <option value="me_deben">Me deben · Yo presto</option>
            <option value="debo">Yo debo · Recibo un préstamo</option>
          </select></label>
          <label>Registro<select name="mode" .value=${this.mode} @change=${(event) => { this.mode = event.currentTarget.value }}>
            <option value="new">Nuevo · Mover dinero ahora</option>
            <option value="legacy">Anterior · No mover dinero</option>
          </select></label>
          <label>Fecha de inicio<input name="startDate" type="date" min="1000-01-01" max="9999-12-31" .value=${todayInput()} required /></label>
        ` : html`<p class="form-hint">El tipo y la fecha de inicio son fijos. Corregir el monto no mueve dinero
          ni modifica el desembolso o los abonos. No puede ser menor a lo ya abonado: ${money.format(item.paid || 0)}.</p>`}
        <label>${item ? 'Monto registrado del préstamo' : this.mode === 'legacy' ? 'Monto pendiente al comenzar el registro' : 'Monto original'}
          <input name="principal" type="number" min=${Math.max(0.01, Number(item?.paid || 0))} step="0.01"
            .value=${item ? String(item.principal) : ''} required />
        </label>
        <label>Fecha compromiso<input name="commitmentDate" type="date" min=${item?.startDate || '1000-01-01'} max="9999-12-31"
          .value=${item?.commitmentDate || ''} required /></label>
        <label>${item || this.mode === 'legacy' ? 'Cuenta sugerida para los abonos (opcional)'
          : this.loanType === 'me_deben' ? 'Tarjeta / efectivo de donde sale el préstamo' : 'Tarjeta / efectivo donde recibes el préstamo'}
          <select name="accountId" ?required=${!item && this.mode === 'new'}>
            <option value="">Selecciona una cuenta</option>
            ${this.accounts.filter((account) => isMoneyAccount(account.type)).map((account) => html`<option value=${account.id} ?selected=${Number(item?.accountId) === Number(account.id)}>
              ${account.name} · ${money.format(account.available)}
            </option>`)}
          </select>
        </label>
        ${(item?.type || this.loanType) === 'debo' ? html`
          <label class="card-deposit"><span class="deposit-content"><span class="deposit-label">Datos de depósito del acreedor (opcional)</span><input name="depositDetails" maxlength="500"
            placeholder="Banco, titular, cuenta, CLABE o referencia" .value=${item?.depositDetails || ''} /></span><copy-deposit field></copy-deposit></label>
        ` : ''}
        <label>Notas<input name="notes" maxlength="500" .value=${item?.notes || ''} /></label>
        <label>¿Deseas comunicación por WhatsApp?
          <select .value=${this.communicationEnabled ? 'yes' : 'no'} @change=${(event) => {
            this.communicationEnabled = event.currentTarget.value === 'yes'
          }}>
            <option value="no">No</option><option value="yes">Sí</option>
          </select>
        </label>
        ${this.communicationEnabled ? html`<div class="whatsapp-fields">
          <label>Celular de ${this.loanType === 'me_deben' ? 'la persona que te debe' : 'la persona a quien debes'}
            <input name="whatsAppPhone" type="tel" maxlength="30" placeholder="+52 5512345678"
              .value=${this.whatsAppPhone} @input=${(event) => { this.whatsAppPhone = event.currentTarget.value }} required />
          </label>
          <p class="form-hint">Incluye el código de país. Usa esta opción únicamente si la persona acepta recibir comunicación por WhatsApp.</p>
          <label>Modo de envío<select name="communicationMode">
            <option value="manual">Manual · Abrir chat y pulsar Enviar</option>
            <option value="automatic" disabled>Automático · Usa el aviso con confirmación desde la tarjeta</option>
          </select></label>
          <label>Mensaje personalizado<textarea name="whatsAppMessage" maxlength="1000" required
            .value=${this.whatsAppMessage} @input=${(event) => { this.whatsAppMessage = event.currentTarget.value }}></textarea></label>
          <p class="form-hint">Puedes usar {persona}, {saldo} y {fecha}. El saldo y la fecha se actualizan al abrir el chat.</p>
          <button class="quiet-button" type="button" @click=${() => {
            this.whatsAppMessage = loanWhatsAppTemplates[this.loanType]
          }}>Usar plantilla de ${this.loanType === 'me_deben' ? 'cobro' : 'pago'}</button>
          <p class="form-hint">Vista previa del mensaje:</p>
          <p class="whatsapp-preview">${loanWhatsAppMessage(this.communicationPreview, this.whatsAppMessage)}</p>
          <p class="form-hint">En la fecha de compromiso se mostrará un aviso en esta tarjeta. No se envían mensajes automáticamente ni se registra un pago al abrir WhatsApp.</p>
        </div>` : ''}
        <p class="form-hint">${this.mode === 'legacy'
          ? 'No se creará un desembolso ni se modificará ninguna cuenta. Captura solo lo que queda por cobrar o pagar; los abonos nuevos reducirán ese monto.'
          : this.loanType === 'me_deben'
            ? 'El dinero saldrá de tu cuenta y quedará por cobrar en este préstamo; no se suma al disponible.'
            : 'El dinero se agregará al disponible de la cuenta elegida y quedará como deuda pendiente.'}
          Los préstamos y abonos se identifican por separado de ingresos y gastos ordinarios.</p>
        <div class="form-actions"><button class="primary-button compact-button" ?disabled=${this.busy}>${this.busy ? 'Guardando…' : 'Guardar préstamo'}</button></div>
      </form>
    `
  }

  render() {
    const selected = this.items.find((item) => item.id === this.selectedId)
    const today = todayInput()
    const items = sortByDue(this.items, (item) => Number(item.remaining) > 0
      ? Date.parse(`${item.commitmentDate}T00:00:00Z`) : null)
    const groups = [
      { type: 'me_deben', title: 'Me deben' },
      { type: 'debo', title: 'Yo debo' },
    ]
    return html`
      <section class="data-card">
        <div class="section-heading viewer-heading">
          <div><p class="eyebrow">PRÉSTAMOS Y ADEUDOS</p><h2>Deudores · Me deben y yo debo</h2></div>
          ${viewToggle(this.listView, () => { this.listView = !this.listView })}
          <button class="primary-button compact-button" type="button" ?hidden=${this.familyView} ?disabled=${this.busy}
            @click=${() => this.showForm ? (this.showForm = false) : this.openForm()}>
            ${this.showForm ? 'Cerrar formulario' : html`${addIcon()}Nuevo préstamo`}
          </button>
        </div>
        ${this.error ? html`<p class="error-message" role="alert">${this.error}</p>` : ''}
        ${this.historyError && !this.historyLoan ? html`<p class="error-message" role="alert">${this.historyError}</p>` : ''}
        ${this.showForm && !this.familyView ? keyed(this.editing?.id || 'new', this.renderForm()) : ''}
        ${this.items.length ? html`
          <div class=${`loan-type-groups${this.listView ? ' list-groups' : ''}`}>
          ${groups.map((group) => html`
            <section class="loan-type-group" aria-label=${group.title}>
            <h3 class="card-group-title">${group.title}</h3>
            ${items.some((item) => item.type === group.type) ? html`
          <div class=${this.listView ? 'record-list' : 'card-grid'}>${items.filter((item) => item.type === group.type).map((item) => {
            const completed = Number(item.remaining) <= 0
            const account = this.accounts?.find((entry) => Number(entry.id) === Number(item.accountId))
            const days = Math.round((Date.parse(`${item.commitmentDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000)
            return html`
              <article class=${`plan-card ${this.selectedId === item.id ? 'selected' : ''}`} tabindex="0"
                aria-label=${`${item.name}. Mostrar movimientos del préstamo`}
                @click=${(event) => { if (!event.target.closest('button, a')) this.selectedId = item.id }}
                @keydown=${(event) => {
                  if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
                    event.preventDefault()
                    this.selectedId = item.id
                  }
                }}>
                <div class="credit-card-heading"><span>${item.type === 'me_deben' ? 'Me deben' : 'Yo debo'}</span><span>${completed ? 'Liquidado' : 'Pendiente'}</span></div>
                <h3>${item.name}</h3>
                ${renderCardImage(item.catalogName || item.name, account?.type || 'loan', 'loan', item.id, this.familyView)}
                <div class="card-balances">
                  <div class="card-main-balance"><span>${item.type === 'me_deben' ? 'Por cobrar' : 'Por pagar'}</span><strong>${money.format(item.remaining)}</strong></div>
                </div>
                <dl class="card-dates">
                  <div><dt>Monto registrado</dt><dd>${money.format(item.principal)}</dd></div>
                  <div><dt>Abonado</dt><dd>${money.format(item.paid)}</dd></div>
                  <div><dt>Fecha de inicio</dt><dd>${item.startDate}</dd></div>
                  <div><dt>Fecha compromiso</dt><dd>${item.commitmentDate}</dd></div>
                  <div><dt>Cuenta sugerida</dt><dd>${item.accountName || 'Seleccionar al abonar'}</dd></div>
                  <div><dt>Registro</dt><dd>${Number(item.legacy) ? 'Anterior · Sin desembolso' : 'Con desembolso registrado'}</dd></div>
                </dl>
                ${!completed ? html`<p class="plan-countdown ${days <= 2 ? 'urgent' : ''}">
                  ${days < 0 ? `Compromiso vencido hace ${Math.abs(days)} días` : days === 0 ? 'El compromiso vence hoy' : `Faltan ${days} días para el compromiso`}
                </p>` : ''}
                ${item.notes ? html`<p class="plan-note">${item.notes}</p>` : ''}
                ${item.type === 'debo' && item.depositDetails ? renderDeposit(item.depositDetails) : ''}
                ${!this.familyView && Number(item.communicationEnabled) && !completed && days <= 0 ? html`
                  <p class="plan-note" role="status">WhatsApp: ${days === 0 ? 'hoy es la fecha de compromiso' : 'el compromiso está vencido'}.
                    Abre el chat para revisar y enviar ${item.type === 'me_deben' ? 'tu recordatorio de cobro' : 'tu mensaje de pago'}.</p>
                ` : ''}
                ${!this.familyView && Number(item.automaticNotification) ? html`
                  <p class="plan-note">Aviso automático al deudor: ${item.notificationTime || '09:00'} · Solo en la fecha de compromiso.
                    Puedes cambiarlo o desactivarlo desde el ícono de WhatsApp.</p>
                ` : ''}
                <div class="card-actions" ?hidden=${this.familyView}>
                  ${!this.familyView && item.type === 'me_deben' ? (() => {
                    const status = whatsAppStatus(item.notificationStatus, item.notificationReceipt)
                    return html`<button class=${`receipt-indicator${status.read ? ' receipt-read' : ''}`} type="button"
                      aria-label=${`Ver notificaciones de ${item.name}: ${status.label}`}
                      @click=${() => this.openMessageHistory(item)}>${status.marks} ${status.label}</button>`
                  })() : ''}
                  ${!this.familyView && Number(item.communicationEnabled) ? html`
                    <button class="whatsapp-button" type="button" ?disabled=${this.busy}
                      aria-label=${`Opciones de WhatsApp con ${item.name}`} title="Elegir mensaje personal o aviso de cobro"
                      @click=${() => this.openCommunication(item)}>${whatsAppIcon()}</button>` : ''}
                  <button class="text-button" type="button" ?disabled=${this.busy || completed} @click=${() => this.registerPayment(item)}>Registrar abono</button>
                  <button class="edit-button" type="button" aria-label=${`Editar préstamo de ${item.name}`} title="Editar préstamo" ?disabled=${this.busy} @click=${() => this.openForm(item)}>${editIcon()}</button>
                  <button class="card-trash-button" type="button" ?disabled=${this.busy} aria-label=${`Eliminar préstamo de ${item.name}`}
                    title="Eliminar préstamo" @click=${() => { this.error = ''; this.pendingDelete = item }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" /></svg>
                  </button>
                </div>
              </article>
            `
          })}</div>` : html`<p class="empty-state">No hay préstamos en ${group.title}.</p>`}
            </section>
          `)}
          </div>
        ` : html`<p class="empty-state">No tienes préstamos registrados.</p>`}
        ${selected ? keyed(this.items, html`<finance-related-movements relation="loan" .familyView=${this.familyView}
          .relationId=${selected.id} .label=${selected.name}></finance-related-movements>`) : ''}
        ${this.renderCommunicationDialog()}
        ${this.renderMessageHistory()}
        <dialog id="delete-loan" class="plan-delete-dialog" aria-labelledby="delete-loan-title" @cancel=${(event) => {
          event.preventDefault()
          if (!this.busy) this.pendingDelete = null
        }}>
          <h2 id="delete-loan-title">¿Eliminar el préstamo?</h2>
          <p>${this.pendingDelete?.name}. Solo se elimina si no tiene movimientos; no se borrará historial.</p>
          ${this.error ? html`<p class="error-message" role="alert">${this.error}</p>` : ''}
          <div class="form-actions">
            <button class="quiet-button" type="button" ?disabled=${this.busy} @click=${() => { this.pendingDelete = null }}>Cancelar</button>
            <button class="primary-button" type="button" ?disabled=${this.busy} @click=${this.deleteSelected}>Eliminar</button>
          </div>
        </dialog>
      </section>
    `
  }
}

customElements.define('finance-loans', Loans)
