import { LitElement, html, css } from 'lit'

const businessTypes = [
  {
    id: 'classic-investment',
    icon: '📈',
    name: 'Inversión clásica',
    description: 'Lleva el control del dinero que inviertes y revisa cómo evoluciona tu negocio.',
  },
  {
    id: 'point-of-sale',
    icon: '🧾',
    name: 'Punto de venta',
    description: 'Registra tus ventas y consulta cuánto has vendido hasta el momento.',
  },
]

export class BusinessHome extends LitElement {
  static properties = {
    selectedType: { state: true },
  }

  static styles = css`
    :host { display: block; color: var(--ink); }
    * { box-sizing: border-box; }
    h1 { margin: 0; font-size: clamp(26px, 5vw, 36px); }
    .intro { margin: 8px 0 24px; color: var(--muted); line-height: 1.6; }
    .options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 16px; }
    .option { display: grid; justify-items: start; gap: 12px; min-height: 210px; padding: 22px;
      border: 1px solid var(--line); border-radius: 14px; background: var(--surface); color: var(--ink);
      text-align: left; cursor: pointer; transition: border-color 150ms ease, box-shadow 150ms ease; }
    .option:hover, .option:focus-visible { border-color: var(--green); box-shadow: 0 5px 18px #00000012; }
    .option[aria-pressed="true"] { border-color: var(--green); box-shadow: inset 0 0 0 1px var(--green); }
    .icon { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 12px; background: var(--soft); font-size: 25px; }
    .option strong { font-size: 18px; }
    .description { color: var(--muted); line-height: 1.55; }
    .action { align-self: end; color: var(--green); font-size: 13px; font-weight: 700; }
    .selection { margin-top: 18px; padding: 13px 15px; border: 1px solid var(--line); border-radius: 10px;
      background: var(--soft); color: var(--ink); }
    @media (prefers-reduced-motion: reduce) { .option { transition: none; } }
  `

  constructor() {
    super()
    this.selectedType = ''
  }

  selectType(type) {
    this.selectedType = type
  }

  render() {
    const selected = businessTypes.find(({ id }) => id === this.selectedType)
    return html`
      <section aria-labelledby="business-heading">
        <h1 id="business-heading">Gestiona tu negocio</h1>
        <p class="intro">Elige el tipo de negocio con el que quieres comenzar.</p>
        <div class="options" aria-label="Tipos de negocio">
          ${businessTypes.map((type) => html`
            <button class="option" type="button" aria-pressed=${this.selectedType === type.id}
              @click=${() => this.selectType(type.id)}>
              <span class="icon" aria-hidden="true">${type.icon}</span>
              <strong>${type.name}</strong>
              <span class="description">${type.description}</span>
              <span class="action">${this.selectedType === type.id ? 'Seleccionado' : 'Seleccionar →'}</span>
            </button>
          `)}
        </div>
        ${selected ? html`<p class="selection" role="status">Seleccionaste <strong>${selected.name}</strong>. La configuración y el registro estarán disponibles en los siguientes pasos.</p>` : ''}
      </section>
    `
  }
}

customElements.define('business-home', BusinessHome)
