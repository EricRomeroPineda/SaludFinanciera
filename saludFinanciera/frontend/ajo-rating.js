import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'

export class AjoRating extends LitElement {
  static properties = { rating: { state: true }, error: { state: true } }
  static styles = css`
    :host { display: block; width: 100%; min-width: 0; }
    *, *::before, *::after { box-sizing: border-box; }
    section { padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); color: var(--ink); font: 13px/1.5 system-ui; overflow-wrap: anywhere; }
    .rating-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
    img { width: 60px; height: 60px; object-fit: contain; flex: 0 0 auto; }
    strong, small { display: block; }
    .green { --rating-color: var(--positive, #248348); }
    .orange { --rating-color: #db8515; }
    .red { --rating-color: var(--negative, #c23535); }
    progress { width: 100%; height: 14px; accent-color: var(--rating-color); }
    button { color: var(--ink); background: var(--soft); border: 1px solid var(--line); border-radius: 5px; cursor: pointer; }
  `
  connectedCallback() {
    super.connectedCallback()
    this.load()
  }
  async load() {
    this.error = ''
    try {
      this.rating = await apiRequest('/api/ajo/monthly-rating', { method: 'POST' })
    } catch (error) {
      this.error = error.message
    }
  }
  render() {
    const rating = this.rating
    if (this.error) return html`<section role="alert">No se pudo consultar la evaluación: ${this.error}
      <button type="button" @click=${this.load}>Reintentar</button></section>`
    if (!rating) return html`<section role="status">Consultando evaluación de Ajo…</section>`
    const month = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${rating.month}-01T12:00:00Z`))
    const money = (value) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(value))
    return html`<section class=${rating.score == null ? '' : rating.score >= 20 ? 'green' : rating.score >= 10 ? 'orange' : 'red'}>
      <div class="rating-heading">
        <img src="/Ajolote financiero mexicano sonriente.png" alt="Ajo, tu asistente financiero" />
        <div><strong>Ajo · Calificación de fin de mes</strong>
          <span>${month}: ${rating.score == null ? 'Datos insuficientes' : `${rating.score}/100`}</span></div>
      </div>
      <p>Tus datos registrados de ${month}: ingresos ${money(rating.income)} · gastos ${money(rating.expenses)}.</p>
      ${rating.score == null ? html`<small>Sin ingresos registrados suficientes para comparar.</small>`
        : html`<progress max="100" value=${rating.score} aria-label=${`Calificación de ${month}: ${rating.score} de 100`}></progress>`}
      <small>Ingresos no gastados: verde ≥20%, naranja ≥10%, rojo &lt;10%.</small>
      <small>La puntuación es el porcentaje de tus ingresos registrados que no gastaste, limitado de 0 a 100. No incluye transferencias, pagos a tarjetas, aportaciones ni préstamos.</small>
      <small>Evaluado: ${rating.evaluatedAt} · Próxima: ${rating.nextEvaluation} (${rating.days} días).</small>
      <small>Basada solo en registros; no es una evaluación integral de salud financiera.</small>
    </section>`
  }
}
customElements.define('ajo-rating', AjoRating)
