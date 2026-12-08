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
  `]
  static properties = {
    items: { attribute: false }, accounts: { attribute: false }, familyView: { type: Boolean },
    showForm: { state: true }, editing: { state: true }, selectedId: { state: true },
    error: { state: true }, busy: { state: true }, mode: { state: true }, loanType: { state: true },
    pendingDelete: { state: true },
    listView: { state: true },
    communicationEnabled: { state: true }, whatsAppPhone: { state: true }, whatsAppMessage: { state: true },
    communicationPreview: { state: true },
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
      communicationEnabled: this.communicationEnabled, communicationMode: 'manual',
      whatsAppPhone: this.communicationEnabled ? data.get('whatsAppPhone') : null,
      whatsAppMessage: this.communicationEnabled ? this.whatsAppMessage : null,
      ...(!id ? {
        type: this.loanType, principal: data.get('principal'), startDate: data.get('startDate'),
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
          remaining: item?.remaining ?? data.get('principal'),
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
          <label>${this.mode === 'legacy' ? 'Monto pendiente al comenzar el registro' : 'Monto original'}
            <input name="principal" type="number" min="0.01" step="0.01" required />
          </label>
          <label>Fecha de inicio<input name="startDate" type="date" min="1000-01-01" max="9999-12-31" .value=${todayInput()} required /></label>
        ` : html`<p class="form-hint">El tipo, monto original y fecha de inicio son fijos. Los abonos se calculan desde los movimientos.</p>`}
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
            <option value="automatic" disabled>Automático · No disponible hasta configurar Meta</option>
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
                <div class="card-actions" ?hidden=${this.familyView}>
                  ${!this.familyView && Number(item.communicationEnabled) ? html`
                    <a class="whatsapp-button" href=${loanWhatsAppUrl(item)} target="_blank" rel="noopener noreferrer"
                      aria-label=${`Abrir WhatsApp con ${item.name}`} title="Abrir WhatsApp con mensaje preparado"
                      @click=${(event) => event.stopPropagation()}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a9 9 0 0 1-13.3 7.9L3 21l1.6-4.7A9 9 0 1 1 21 11.5Z"/><path d="m8 7 2 3-1.2 1.2a9 9 0 0 0 4 4L14 14l3 2c-1 2-3 2-5 1-3-1.5-5.5-4-6-7 0-1 .5-2 2-3Z"/></svg>
                    </a>` : ''}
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
