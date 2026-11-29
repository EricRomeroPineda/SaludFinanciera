import { LitElement, html, css } from 'lit'
import { budgetPercentages, calculateSalaryBudget } from '../salary-budget.js'

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })

class SalaryBudgetForm extends LitElement {
  static properties = {
    movement: { attribute: false }, amount: { type: Number },
    disabled: { type: Boolean },
    choice: { state: true }, percentages: { state: true },
  }
  static styles = css`
    :host { display: block; grid-column: 1 / -1; }
    fieldset { margin: 0; padding: 14px; border: 1px solid var(--line); border-radius: 10px; min-width: 0; }
    legend { font-weight: 700; }
    p { line-height: 1.6; }
    .choices, .percentages { display: flex; flex-wrap: wrap; gap: 12px; }
    .percentages label { display: grid; gap: 6px; flex: 1 1 140px; min-width: 0; }
    input[type="number"] { box-sizing: border-box; width: 100%; padding: 9px; border: 1px solid var(--line);
      border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; }
    input:focus-visible { outline: 2px solid var(--green); outline-offset: 2px; }
    small { color: var(--muted); line-height: 1.6; }
    .error { color: var(--negative); }
  `

  constructor() {
    super()
    this.choice = ''
    this.percentages = { needs: 50, wants: 30, savings: 20 }
  }

  willUpdate(changed) {
    if (changed.has('movement')) {
      const saved = this.movement?.budgetNeeds != null
      this.choice = saved ? 'yes' : ''
      this.percentages = saved ? {
        needs: this.movement.budgetNeeds, wants: this.movement.budgetWants, savings: this.movement.budgetSavings,
      } : { needs: 50, wants: 30, savings: 20 }
    }
  }

  getBudget() {
    if (!this.choice) throw new Error('Indica si quieres calcular el método 50/30/20 para este ingreso.')
    return this.choice === 'yes' ? budgetPercentages(this.percentages) : null
  }

  render() {
    let preview
    let error = ''
    if (this.choice === 'yes') {
      try {
        budgetPercentages(this.percentages)
        if (Number(this.amount) > 0) preview = calculateSalaryBudget(this.amount, this.percentages)
      } catch (issue) { error = issue.message }
    }
    return html`
      <fieldset ?disabled=${this.disabled}>
        <legend>Distribuir tu ingreso</legend>
        <p>El método 50/30/20 sugiere destinar 50 % a necesidades (renta, comida, servicios),
          30 % a gustos y 20 % a ahorro. Puedes ajustarlo a tu situación; los porcentajes deben sumar 100 %.</p>
        <p>¿Quieres calcular el método 50/30/20 para este monto?</p>
        <div class="choices">
          ${[['yes', 'Sí, calcular'], ['no', 'No, solo registrar']].map(([value, label]) => html`
            <label><input type="radio" name="budgetChoice" value=${value} .checked=${this.choice === value}
              @change=${() => { this.choice = value }} /> ${label}</label>
          `)}
        </div>
        ${this.choice === 'yes' ? html`
          <div class="percentages">
            ${[['needs', 'Necesidades'], ['wants', 'Gustos'], ['savings', 'Ahorro']].map(([key, label]) => html`
              <label>${label} (%)
                <input type="number" min="0" max="100" step="0.01" required .value=${String(this.percentages[key])}
                  @input=${(event) => { this.percentages = { ...this.percentages, [key]: event.currentTarget.value } }} />
                ${preview ? html`<strong>${money.format(preview[key])}</strong>` : ''}
              </label>
            `)}
          </div>
          ${error ? html`<p class="error" role="alert">${error}</p>` : ''}
        ` : ''}
        <p><small>Solo es una sugerencia. No transfiere dinero, no crea gastos ni aumenta el ahorro de tus planes.</small></p>
      </fieldset>
    `
  }
}

customElements.define('salary-budget-form', SalaryBudgetForm)
