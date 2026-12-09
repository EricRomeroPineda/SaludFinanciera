import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'

class CalendarWhatsApp extends LitElement {
  static properties = {
    familyView: { type: Boolean }, opened: { state: true }, busy: { state: true },
    loading: { state: true }, settings: { state: true }, configured: { state: true },
    deliveries: { state: true }, error: { state: true }, notice: { state: true },
  }

  static styles = css`
    :host { display: block; margin-bottom: 16px; }
    * { box-sizing: border-box; }
    button, input { font: inherit; }
    button { padding: 9px 13px; border: 1px solid var(--line); border-radius: 8px;
      color: var(--ink); background: var(--surface); cursor: pointer; }
    button:disabled { opacity: .6; cursor: default; }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--green); outline-offset: 2px; }
    dialog { width: min(540px, calc(100vw - 24px)); max-height: 85vh; overflow: auto;
      padding: 20px; border: 1px solid var(--line); border-radius: 12px;
      color: var(--ink); background: var(--surface); font-size: 13px; }
    dialog::backdrop { background: rgb(0 0 0 / .5); }
    header, .actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    h2 { margin: 0; font-size: 18px; }
    p { line-height: 1.6; }
    form { display: grid; gap: 16px; }
    label { display: grid; gap: 6px; }
    .consent { display: flex; align-items: start; gap: 8px; line-height: 1.6; }
    input:not([type="checkbox"]) { width: 100%; min-height: 38px; padding: 8px 10px;
      border: 1px solid var(--line); border-radius: 8px; color: var(--ink); background: var(--surface); }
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
      this.configured = data.configured
      this.deliveries = data.deliveries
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

  async save(event) {
    event.preventDefault()
    if (this.busy || this.familyView) return
    const data = new FormData(event.currentTarget)
    this.busy = true
    this.error = ''
    this.notice = ''
    try {
      const result = await apiRequest('/api/calendar/whatsapp', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: data.has('enabled'), phone: data.get('phone'),
          time: data.get('time'), timeZone: data.get('timeZone'),
        }),
      })
      this.settings = result.settings
      this.configured = result.configured
      this.deliveries = result.deliveries
      this.notice = this.settings.enabled
        ? `Notificaciones activadas a las ${this.settings.time} (${this.settings.timeZone}).`
        : 'Configuración guardada. Notificaciones desactivadas.'
    } catch (error) {
      this.error = error.message
    } finally {
      this.busy = false
    }
  }

  render() {
    return html`
      <button type="button" ?disabled=${this.familyView} @click=${this.open}>Notificaciones por WhatsApp</button>
      <dialog aria-labelledby="calendar-whatsapp-title"
        @cancel=${(event) => { event.preventDefault(); this.close() }}>
        <header><h2 id="calendar-whatsapp-title">WhatsApp del calendario</h2>
          <button type="button" ?disabled=${this.busy} @click=${this.close}>Cerrar</button></header>
        <p>Recibe en <strong>tu número</strong> un mensaje detallado por cada evento de hoy:
          pago de tarjeta, fecha de compromiso de deudas, servicios, suscripciones y aportaciones a planes.
          No se envían mensajes a tus deudores.</p>
        ${this.loading ? html`<p role="status">Cargando configuración…</p>` : ''}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
        ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}
        ${this.settings ? html`
          ${!this.configured ? html`<p class="error" role="alert">WhatsApp no está configurado en el servidor. No se enviarán mensajes.</p>` : ''}
          <form @submit=${this.save}>
            <label class="consent"><input type="checkbox" name="enabled"
              .checked=${this.settings.enabled} ?disabled=${this.busy || !this.configured} />
              Activar el envío automático de mis eventos y sus detalles financieros a mi WhatsApp.</label>
            <label>Mi número de WhatsApp (con código de país)
              <input name="phone" type="tel" maxlength="25" placeholder="+52…" .value=${this.settings.phone || ''} ?disabled=${this.busy} /></label>
            <label>Hora diaria de envío<input name="time" type="time" required
              .value=${this.settings.time} ?disabled=${this.busy} /></label>
            <label>Zona horaria<input name="timeZone" required maxlength="64"
              .value=${this.settings.timeZone} ?disabled=${this.busy} /></label>
            <small>Ejemplo: America/Mexico_City. El servidor revisa cada minuto; funciona aunque cierres la app.
              Si guardas después de la hora elegida, enviará los eventos de hoy en la siguiente revisión.
              No recupera días anteriores ni repite eventos ya intentados.</small>
            <div class="actions"><button type="submit" ?disabled=${this.busy}>${this.busy ? 'Guardando…' : 'Guardar configuración'}</button></div>
          </form>
          <h3>Últimos intentos</h3>
          <small>“Enviado” significa que Evolution API aceptó el mensaje, no que fue leído.
            Un intento fallido o sin confirmación no se reenvía automáticamente para evitar duplicados.</small>
          ${this.deliveries.length ? html`<ul>${this.deliveries.map((delivery) => html`
            <li>${delivery.date} · ${delivery.event} · ${{
              enviado: 'Enviado', fallido: 'Fallido', pendiente: 'Sin confirmación',
            }[delivery.status]}${delivery.error ? `: ${delivery.error}` : ''}</li>
          `)}</ul>` : html`<p>No hay intentos de envío.</p>`}
        ` : !this.loading ? html`<button type="button" @click=${this.open}>Reintentar</button>` : ''}
      </dialog>
    `
  }
}

customElements.define('calendar-whatsapp', CalendarWhatsApp)
