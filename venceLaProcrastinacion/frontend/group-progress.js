import { html } from 'lit'

export function renderGroupProgress(group) {
  const achieved = group.achievedDays.length
  const value = Math.min(group.goalDays, achieved)
  return html`<div class="goal">
    <p>${achieved} días logrados de ${group.goalDays} · Faltan ${Math.max(0, group.goalDays - achieved)} días para tu meta de hábito</p>
    <div class="race">
      <progress aria-label=${`Progreso de ${group.title}: días logrados acumulados`} max=${group.goalDays} value=${value}></progress>
      <span class="runner" style=${`left: ${value / group.goalDays * 100}%`} aria-hidden="true">
        <img src="/Ajolote financiero mexicano sonriente.png" alt="" width="44" height="44" />
      </span>
    </div>
    <small>Meta de días acumulados · Ajo corre como animación decorativa; solo los días logrados mueven su posición.</small>
  </div>`
}
