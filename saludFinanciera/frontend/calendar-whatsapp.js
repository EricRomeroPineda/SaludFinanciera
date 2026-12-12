import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { editIcon } from './record-view.js'
import { whatsAppIcon } from './whatsapp-icon.js'
import {
  whatsAppCountries, calendarWhatsAppTypes, calendarWhatsAppTestMessage,
  calendarWhatsAppTemplateError,
} from '../../shared/calendar-whatsapp.js'

class CalendarWhatsApp extends LitElement {
  static properties = {
    familyView: { type: Boolean }, opened: { state: true }, busy: { state: true },
    loading: { state: true }, settings: { state: true }, configured: { state: true },
    deliveries: { state: true }, error: { state: true }, notice: { state: true },
    profile: { type: Boolean }, draft: { state: true }, editingNumber: { state: true },
    editingType: { state: true }, page: { state: true }, hasMore: { state: true },
  }

  static styles = css`
    :host { display: block; margin-bottom: 16px; }
    * { box-sizing: border-box; }
    button, input, select, textarea { font: inherit; }
    button { padding: 9px 13px; border: 1px solid var(--line); border-radius: 8px;
      color: var(--ink); background: var(--surface); cursor: pointer; }
    button:disabled { opacity: .6; cursor: default; }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--green); outline-offset: 2px; }
    dialog { width: min(850px, calc(100vw - 24px)); max-height: 85vh; overflow: auto;
      padding: 20px; border: 1px solid var(--line); border-radius: 12px;
      color: var(--ink); background: var(--surface); font-size: 13px; }
    dialog::backdrop { background: rgb(0 0 0 / .5); }
    header, .actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    h2 { margin: 0; font-size: 18px; }
    p { line-height: 1.6; }
    form { display: grid; gap: 16px; }
    label { display: grid; gap: 6px; }
    .consent { display: flex; align-items: start; gap: 8px; line-height: 1.6; }
    input:not([type="checkbox"]), select, textarea { width: 100%; min-height: 38px; padding: 8px 10px;
      border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--surface); }
    :disabled { opacity: .65; }
    .whatsapp-button { display: inline-flex; align-items: center; gap: 8px; color: var(--green); }
    .number-row { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; }
    .number-row label { flex: 1 1 180px; }
    .edit-button { display: inline-grid; place-items: center; padding: 8px; }
    .table-scroll { overflow: auto; margin: 12px 0; }
    table { width: 100%; border-collapse: collapse; text-align: left; }
    th, td { padding: 12px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
    th { font-size: 12px; }
    .message { min-width: 220px; white-space: pre-wrap; overflow-wrap: anywhere; }
    textarea { min-height: 95px; resize: vertical; }
    .preview { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; padding: 12px;
      border-radius: 8px; background: var(--surface); border: 1px solid var(--line); }
    details { margin-top: 10px; }
    summary { cursor: pointer; }
    .error { color: var(--negative); }
    .notice { color: var(--positive); }
    small, li { color: var(--muted); line-height: 1.6; overflow-wrap: anywhere; }
    ul { padding-left: 18px; }
  `

  constructor() {
    super()
    this.opened = false
    this.busy = false
    this.loading = false
    this.settings = null
    this.deliveries = []
    this.error = ''
    this.notice = ''
    this.version = 0
    this.draft = null
    this.editingNumber = false
    this.editingType = null
    this.page = 0
    this.hasMore = false
  }

  updated(changed) {
    const dialog = this.renderRoot.querySelector('dialog')
    if (changed.has('familyView') && this.familyView) this.close()
    if (this.opened && !dialog.open) dialog.showModal()
    else if (!this.opened && dialog.open) dialog.close()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.version++
  }

  async open() {
    if (this.familyView || this.busy) return
    const version = ++this.version
    this.opened = true
    this.loading = true
    this.settings = null
    this.error = ''
    this.notice = ''
    try {
      const data = await apiRequest('/api/calendar/whatsapp')
      if (version !== this.version) return
      this.settings = data.settings
      this.resetDraft()
      this.configured = data.configured
      this.deliveries = data.deliveries
      this.hasMore = data.hasMore
      this.page = 0
    } catch (error) {
      if (version === this.version) this.error = error.message
    } finally {
      if (version === this.version) this.loading = false
    }
  }

  close() {
    if (this.busy) return
    this.version++
    this.opened = false
  }

  resetDraft() {
    const settings = this.settings
    const country = whatsAppCountries.find((item) => item.code === settings.country)
      || [...whatsAppCountries].sort((a, b) => b.dial.length - a.dial.length)
        .find((item) => settings.phone?.startsWith(item.dial))
    this.draft = {
      ...settings,
      country: country?.code || (settings.phone ? '' : 'MX'),
      localPhone: settings.phone ? settings.phone.slice(country?.dial.length || 0) : '',
      templates: Object.fromEntries(Object.entries(calendarWhatsAppTypes).map(([key, value]) =>
        [key, settings.templates?.[key] || value.template])),
    }
    this.editingNumber = false
    this.editingType = null
  }

  updateDraft(key, value) {
    this.draft = { ...this.draft, [key]: value }
  }

  draftPhone() {
    const country = whatsAppCountries.find((item) => item.code === this.draft.country)
    return this.draft.localPhone ? `${country?.dial || ''}${this.draft.localPhone.replace(/[ ()-]/g, '')}` : ''
  }

  async save(event) {
    event.preventDefault()
    if (this.busy || this.familyView) return
    this.busy = true
    this.error = ''
    this.notice = ''
    try {
      const result = await apiRequest('/api/calendar/whatsapp', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: this.draft.enabled, phone: this.draftPhone(),
          country: this.draft.country || null, templates: this.draft.templates,
          time: this.draft.time, timeZone: this.draft.timeZone,
        }),
      })
      this.settings = result.settings
      this.resetDraft()
      this.configured = result.configured
      this.deliveries = result.deliveries
      this.page = 0
      this.hasMore = result.hasMore
      this.notice = this.settings.enabled
        ? `Notificaciones activadas a las ${this.settings.time} (${this.settings.timeZone}).`
        : 'Configuración guardada. Notificaciones desactivadas.'
    } catch (error) {
      this.error = error.message
    } finally {
      this.busy = false
    }
  }

  async testMessage(type) {
    if (this.busy || this.familyView || !this.settings?.phone) return
    if (!globalThis.confirm(`¿Enviar una prueba de «${calendarWhatsAppTypes[type].label}» a +${this.settings.phone}? Se usarán tu número y mensaje guardados, con datos ficticios.`)) return
    this.busy = true
    this.error = ''
    this.notice = ''
    let accepted = false
    try {
      const result = await apiRequest('/api/calendar/whatsapp/test', {
        method: 'POST', body: JSON.stringify({ type, confirm: true }),
      })
      this.notice = result.notice
      accepted = true
    } catch (error) {
      this.error = error.message
    } finally {
      this.busy = false
    }
    if (accepted) await this.loadHistory(0)
  }

  async loadHistory(page) {
    if (this.busy) return
    this.busy = true
    this.error = ''
    try {
      const result = await apiRequest(`/api/calendar/whatsapp?page=${page}`)
      this.deliveries = result.deliveries
      this.page = result.page
      this.hasMore = result.hasMore
    } catch (error) {
      this.error = error.message
    } finally {
      this.busy = false
    }
  }

  renderTemplates() {
    return html`
      <h3>Tipos de notificación y mensajes</h3>
      <p>Personaliza el texto inicial con <code>{nombre}</code> y <code>{fecha}</code>.
        Los importes, fechas, abonos y otros detalles reales se agregan automáticamente.
        Guarda los cambios antes de probar. Las pruebas usan datos ficticios y el número guardado,
        aunque el envío automático esté desactivado. Máximo una prueba por minuto.</p>
      <div class="table-scroll" role="region" aria-label="Tipos de notificaciones" tabindex="0">
        <table><thead><tr><th>Tipo</th><th>Mensaje general</th><th>Acciones</th></tr></thead>
          <tbody>${Object.entries(calendarWhatsAppTypes).map(([type, definition]) => html`
            <tr>
              <td>${definition.icon} ${definition.label}</td>
              <td class="message">
                <textarea aria-label=${`Mensaje de ${definition.label}`} maxlength="500" required
                  .value=${this.draft.templates[type]} ?disabled=${this.busy || this.editingType !== type}
                  @input=${(event) => this.updateDraft('templates', { ...this.draft.templates, [type]: event.currentTarget.value })}></textarea>
                ${calendarWhatsAppTemplateError(this.draft.templates[type]) ? html`
                  <small class="error">${calendarWhatsAppTemplateError(this.draft.templates[type])}</small>` : ''}
                <details><summary>Vista previa de prueba</summary>
                  <pre class="preview">${calendarWhatsAppTestMessage(type, this.draft.templates[type],
                    new Intl.DateTimeFormat('en-CA', { timeZone: this.settings.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()))}</pre>
                </details>
              </td>
              <td><div class="actions">
                <button class="edit-button" type="button" aria-label=${`Editar mensaje de ${definition.label}`}
                  title="Editar mensaje" ?disabled=${this.busy} @click=${() => { this.editingType = type }}>${editIcon()}</button>
                <button type="button" ?disabled=${this.busy || !this.configured || !this.settings.phone}
                  @click=${() => this.testMessage(type)}>🧪 Probar</button>
                ${this.editingType === type ? html`<button type="button" ?disabled=${this.busy}
                  @click=${() => {
                    this.updateDraft('templates', { ...this.draft.templates, [type]: this.settings.templates?.[type] || definition.template })
                    this.editingType = null
                  }}>Cancelar edición</button>` : ''}
              </div></td>
            </tr>
          `)}</tbody>
        </table>
      </div>
    `
  }

  render() {
    return html`
      <button class="whatsapp-button" type="button" ?disabled=${this.familyView}
        @click=${this.open}>${whatsAppIcon()}${this.profile ? 'WhatsApp en mi perfil' : 'Notificaciones por WhatsApp'}</button>
      <dialog aria-labelledby="calendar-whatsapp-title"
        @cancel=${(event) => { event.preventDefault(); this.close() }}>
        <header><h2 id="calendar-whatsapp-title">WhatsApp del calendario</h2>
          <button type="button" ?disabled=${this.busy} @click=${this.close}>Cerrar</button></header>
        <p>Recibe en <strong>tu número</strong> un mensaje detallado por cada evento de hoy:
          corte y pago de tarjeta, fecha de compromiso de deudas, servicios, suscripciones y aportaciones a planes.
          No se envían mensajes a tus deudores.</p>
        <p>También puedes modificar tu número y estos mensajes desde <strong>Perfil → WhatsApp en mi perfil</strong>.
          Es la misma configuración que se usa en el calendario.</p>
        ${this.loading ? html`<p role="status">Cargando configuración…</p>` : ''}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
        ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
        ${this.settings && this.draft ? html`
          ${!this.configured ? html`<p class="error" role="alert">WhatsApp no está configurado en el servidor. No se enviarán mensajes.</p>` : ''}
          <form @submit=${this.save}>
            <label class="consent"><input type="checkbox" name="enabled"
              .checked=${this.draft.enabled} ?disabled=${this.busy}
              @change=${(event) => this.updateDraft('enabled', event.currentTarget.checked)} />
              Activar el envío automático de mis eventos y sus detalles financieros a mi WhatsApp.</label>
            <div class="number-row">
              <label>País<select aria-label="País de mi número" .value=${this.draft.country}
                ?disabled=${this.busy || !this.editingNumber}
                @change=${(event) => this.updateDraft('country', event.currentTarget.value)}>
                ${whatsAppCountries.map((country) => html`<option value=${country.code}>${country.name} (+${country.dial})</option>`)}
                <option value="">Número internacional completo</option>
              </select></label>
              <label>${this.draft.country ? 'Mi número (sin código de país)' : 'Mi número internacional (incluye código de país)'}
                <input name="phone" type="tel" maxlength="20" .value=${this.draft.localPhone}
                  ?disabled=${this.busy || !this.editingNumber}
                  @input=${(event) => this.updateDraft('localPhone', event.currentTarget.value)} /></label>
              <button class="edit-button" type="button" aria-label="Editar mi número de WhatsApp"
                title="Editar número y país" ?disabled=${this.busy}
                @click=${() => { this.editingNumber = true }}>${editIcon()}</button>
            </div>
            <small>Número guardado: ${this.settings.phone ? `+${this.settings.phone}` : 'Sin configurar'}.
              Usa el lápiz para editar el país y el número. Guarda para aplicar los cambios.</small>
            <label>Hora diaria de envío<input name="time" type="time" required
              .value=${this.draft.time} ?disabled=${this.busy}
              @input=${(event) => this.updateDraft('time', event.currentTarget.value)} /></label>
            <label>Zona horaria<input name="timeZone" required maxlength="64"
              .value=${this.draft.timeZone} ?disabled=${this.busy}
              @change=${(event) => this.updateDraft('timeZone', event.currentTarget.value)} /></label>
            <small>Ejemplo: America/Mexico_City. El servidor revisa cada minuto; funciona aunque cierres la app.
              Si guardas después de la hora elegida, enviará los eventos de hoy en la siguiente revisión.
              No recupera días anteriores ni repite eventos ya intentados.</small>
            ${this.renderTemplates()}
            <div class="actions"><button type="submit"
              ?disabled=${this.busy || Object.values(this.draft.templates).some((template) => calendarWhatsAppTemplateError(template))}>
              ${this.busy ? 'Guardando…' : 'Guardar configuración'}</button></div>
          </form>
          <h3>Historial de notificaciones</h3>
          <small>“Enviado” significa que Evolution API aceptó el mensaje, no que fue leído.
            Un intento fallido o sin confirmación no se reenvía automáticamente para evitar duplicados.</small>
          ${this.deliveries.length ? html`<div class="table-scroll" role="region" aria-label="Historial de notificaciones" tabindex="0">
            <table><thead><tr><th>Fecha</th><th>Evento</th><th>Mensaje enviado</th><th>Estado</th></tr></thead>
              <tbody>${this.deliveries.map((delivery) => html`
                <tr><td>${delivery.date}</td><td>${delivery.event}</td>
                  <td class="message">${delivery.message || 'Mensaje no disponible en registros anteriores.'}</td>
                  <td>${{ enviado: '✅ Enviado', fallido: '⚠️ Fallido', pendiente: '⏳ Sin confirmación' }[delivery.status]}
                    ${delivery.error ? html`<p class="error">${delivery.error}</p>` : ''}</td></tr>
              `)}</tbody>
            </table>
          </div>` : html`<p>No hay intentos de envío.</p>`}
          <div class="actions">
            <button type="button" ?disabled=${this.busy || this.page === 0} @click=${() => this.loadHistory(this.page - 1)}>Anterior</button>
            <span>Página ${this.page + 1}</span>
            <button type="button" ?disabled=${this.busy || !this.hasMore} @click=${() => this.loadHistory(this.page + 1)}>Siguiente</button>
            <button type="button" ?disabled=${this.busy} @click=${() => this.loadHistory(this.page)}>Actualizar historial</button>
          </div>
        ` : !this.loading ? html`<button type="button" @click=${this.open}>Reintentar</button>` : ''}
      </dialog>
    `
  }
}

customElements.define('calendar-whatsapp', CalendarWhatsApp)
