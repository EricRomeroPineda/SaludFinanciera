import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'
import { calculateAccountSummary, calculatePeriodActivity } from '../account-summary.js'

const money = (value) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(value || 0))

export class FinanceMonthlyClose extends LitElement {
  static properties = {
    period: { type: String }, scope: { type: String }, familyView: { type: Boolean },
    dashboard: { attribute: false }, result: { state: true }, error: { state: true }, loading: { state: true },
  }
  static styles = css`
    :host { display: block; }
    .panel { margin: 18px 0; padding: 20px; border: 1px solid var(--line); border-radius: 12px;
      background: var(--surface); color: var(--ink); }
    h2 { margin-top: 0; }
    .muted { color: var(--muted); line-height: 1.6; }
    .error { color: var(--negative, #b42318); }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .metrics p { margin: 0; padding: 16px; border: 1px solid var(--line); border-radius: 10px; }
    .metrics strong { display: block; margin-top: 8px; font-size: 23px; }
    .table { overflow-x: auto; margin: 12px 0; }
    table { border-collapse: collapse; width: 100%; text-align: left; }
    th, td { padding: 10px; border-bottom: 1px solid var(--line); font-size: 13px; overflow-wrap: anywhere; }
    th { color: var(--muted); }
    button { font: inherit; padding: 10px 14px; border: 1px solid var(--line); border-radius: 8px;
      color: var(--ink); background: var(--surface); cursor: pointer; }
    button:focus-visible { outline: 2px solid var(--green); outline-offset: 2px; }
    summary { cursor: pointer; font-weight: 650; padding: 12px 0; }
  `

  constructor() {
    super()
    this.scope = 'month'
    this.familyView = false
    this.result = null
    this.error = ''
    this.loading = true
  }

  updated(changed) {
    if (['period', 'scope', 'familyView', 'dashboard'].some((key) => changed.has(key))) void this.load()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.version = (this.version || 0) + 1
  }

  async load() {
    if (!this.period) return
    const key = `${this.period}|${this.scope}|${this.familyView}`
    const version = this.version = (this.version || 0) + 1
    this.loading = true
    this.error = ''
    this.resultKey = key
    try {
      const result = await apiRequest(`/api/finance/monthly-close?period=${this.period}&scope=${this.scope}${this.familyView ? '&view=family' : ''}`,
        { cache: 'no-store' })
      if (version === this.version) {
        this.result = result
        this.displayKey = key
      }
    } catch (error) {
      if (version === this.version) this.error = error.message
    } finally {
      if (version === this.version) this.loading = false
    }
  }

  renderTable(title, rows, columns, expanded = false) {
    return html`<details class="panel" ?open=${expanded}><summary>${title} · ${rows.length}</summary>
      ${rows.length ? html`<div class="table"><table>
        <thead><tr>${columns.map(([, label]) => html`<th scope="col">${label}</th>`)}</tr></thead>
        <tbody>${rows.map((row) => html`<tr>${columns.map(([key, , format]) =>
          html`<td>${row[key] == null ? '—' : format ? format(row[key]) : row[key]}</td>`)}</tr>`)}</tbody>
      </table></div>` : html`<p class="muted">Sin registros.</p>`}
    </details>`
  }

  download(close) {
    let url
    try {
      url = URL.createObjectURL(new Blob([JSON.stringify(close, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `corte-${close.period}.json`
      document.body.append(link)
      try { link.click() } finally { link.remove() }
    } catch (error) {
      this.error = `No se pudo descargar el corte: ${error.message}`
    } finally {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 60000)
    }
  }

  renderCurrentActivity(result) {
    const movements = result.available?.movements || []
    const activity = result.available?.activity || { income: 0, expenses: 0, investment: 0 }
    const net = Math.round(Number(activity.income) * 100) - Math.round(Number(activity.expenses) * 100)
      - Math.round(Number(activity.investment) * 100)
    return html`<section class="panel" aria-label="Panorama recalculado del periodo">
      <h2>Panorama del periodo · ${this.scope === 'year' ? this.period.slice(0, 4) : this.period}</h2>
      <p class="muted">Calculado con los movimientos que siguen registrados, incluidos los capturados después con fecha de este periodo.
        No es un corte ni reconstruye saldos de cuentas: cambios y eliminaciones pueden modificar estos importes.</p>
      <div class="metrics">
        <p>Ingresos registrados<strong>${money(activity.income)}</strong></p>
        <p>Gastos registrados<strong>${money(activity.expenses)}</strong></p>
        <p>Aportaciones a ahorro<strong>${money(activity.investment)}</strong></p>
        <p>Margen de movimientos<strong>${money(net / 100)}</strong></p>
      </div>
      <p>${movements.length} movimientos disponibles en el periodo. El margen es ingresos menos gastos y aportaciones,
        no equivale al saldo de las cuentas; transferencias y préstamos no cuentan como ingresos ni gastos.</p>
      <p class="muted">Los nombres de cuentas y categorías muestran su estado actual, no el histórico.</p>
    </section>
    ${this.renderTable('Detalle de movimientos registrados', movements, [
      ['date', 'Fecha'], ['description', 'Descripción'], ['category', 'Categoría'],
      ['originAccount', 'Origen'], ['destinationAccount', 'Destino'], ['planName', 'Plan'],
      ['subscriptionName', 'Suscripción'], ['loanName', 'Préstamo'], ['amount', 'Importe', money],
    ], true)}`
  }

  renderClose(result) {
    if (result.status === 'live') return html`<slot></slot>`
    const prefix = this.scope === 'year' ? this.period.slice(0, 4) : this.period
    if (result.status !== 'closed') {
      return html`<section class="panel">
        <h2>${result.status === 'future' ? 'Periodo futuro' : 'Sin corte histórico'} · ${prefix}</h2>
        <p class="muted">No hay una fotografía guardada para este periodo. No se muestran saldos actuales como si fueran históricos.
          El registro de cortes comenzó el ${result.trackingSince} (hora de MySQL).</p>
      </section>
      ${result.status === 'missing' ? this.renderCurrentActivity(result) : ''}`
    }
    const close = result.close
    const closeDate = new Date(Number(close.period.slice(0, 4)), Number(close.period.slice(5, 7)), 0, 12)
    const totals = calculateAccountSummary(close.accounts, close.period, this.scope, closeDate)
    const activity = calculatePeriodActivity(close.activityByMonth, this.period, this.scope)
    const movements = close.movements.filter((row) => row.date.startsWith(prefix))
    const metrics = [
      ['Saldo disponible al cierre', close.totals.available],
      ['Disponible con crédito al cierre', close.totals.availableWithCredit],
      ['Deuda al cierre', close.totals.debt],
      ['Pago pendiente al cierre', totals.payment],
      ['Ingresos del periodo', activity.income], ['Gastos del periodo', activity.expenses],
      ['Ahorro del periodo', activity.investment],
      ['Ahorro total al cierre', close.totalSavings], ['Ahorro acumulado del año', close.annualSavings],
    ]
    return html`${this.renderCurrentActivity(result)}
    <section class="panel">
      <h2>Corte cerrado · ${prefix}</h2>
      <p class="muted">Información conservada al terminar ${close.period}, según el calendario y la hora de MySQL.
        No cambia al editar o eliminar registros posteriormente; puede diferir del panorama recalculado. Solo consulta.
        El disponible y el ahorro total se arrastran entre meses; el ahorro del año suma únicamente las aportaciones de ese año.
        No se suman los saldos de cada mes.</p>
      <div class="metrics">${metrics.map(([label, amount]) => html`<p>${label}<strong>${money(amount)}</strong></p>`)}</div>
      <p>${close.accounts.length} cuentas · ${close.plans.length} planes · ${close.subscriptions.length} suscripciones · ${movements.length} movimientos del periodo</p>
      ${close.futureMovements?.length ? html`<p class="muted">
        Al cierre ya había ${close.futureMovements.length} movimientos registrados con fecha futura.
        Se conservan en el archivo completo, fuera de la actividad del periodo; los saldos reflejan el estado registrado de las cuentas y planes.</p>` : ''}
      <button type="button" @click=${() => this.download(close)}>Descargar corte completo (JSON)</button>
    </section>
    ${this.renderTable('Cuentas al cierre', close.accounts, [
      ['name', 'Cuenta'], ['type', 'Tipo'], ['available', 'Disponible', money], ['total', 'Límite', money],
      ['statementDate', 'Fecha de corte'], ['paymentDueDate', 'Fecha límite'],
      ['paymentToAvoidInterest', 'Pago sin intereses', money],
    ])}
    ${this.renderTable('Movimientos del periodo', movements, [
      ['date', 'Fecha'], ['description', 'Descripción'], ['category', 'Categoría'],
      ['originAccount', 'Origen'], ['destinationAccount', 'Destino'], ['planName', 'Plan'],
      ['subscriptionName', 'Suscripción'], ['loanName', 'Préstamo'], ['amount', 'Importe', money],
    ])}
    ${this.renderTable('Planes al cierre', close.plans, [
      ['name', 'Plan'], ['goal', 'Meta', money], ['saved', 'Ahorro', money], ['startDate', 'Inicio'],
    ])}
    ${this.renderTable('Suscripciones al cierre', close.subscriptions, [
      ['name', 'Suscripción'], ['status', 'Estado'], ['cost', 'Costo', money], ['frequency', 'Frecuencia'],
    ])}
    ${this.renderTable('Préstamos al cierre', close.loans, [
      ['name', 'Persona'], ['type', 'Tipo'], ['amount', 'Importe', money], ['dueDate', 'Compromiso'],
    ])}`
  }

  render() {
    if (this.resultKey !== `${this.period}|${this.scope}|${this.familyView}`
      || (this.loading && this.displayKey !== this.resultKey)) {
      return html`<p role="status">Consultando corte mensual…</p>`
    }
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>
      <button type="button" @click=${this.load}>Reintentar</button>`
    if (!this.result) return html``
    if (this.result.status === 'family') {
      if (this.result.members.every((member) => member.status === 'live')) return html`<slot></slot>`
      return html`<p class="muted">Cortes individuales de los integrantes de tu familia actual.</p>
        ${this.result.members.map((member) => html`<h2>${member.name}</h2>${this.renderClose(member)}`)}`
    }
    return this.renderClose(this.result)
  }
}

customElements.define('finance-monthly-close', FinanceMonthlyClose)
