import { html } from 'lit'

export function groupDurationLabel(group) {
  const seconds = group.activities.filter((activity) => !activity.archived)
    .reduce((total, activity) => total + activity.durationSeconds, 0)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds % 3600 / 60)
  return hours ? `${hours} h${minutes ? ` ${minutes} min` : ''}` : `${minutes} min`
}

export function dailyGroupProgress(group) {
  const activities = group.activities.filter((item) => !item.archived)
  const total = activities.length
  const completed = activities.filter((item) => item.completedToday).length
  return { total, completed, pending: total - completed, percent: total ? completed / total * 100 : 0 }
}

export function renderGroupProgress(group, dailyOnly = false) {
  const daily = dailyGroupProgress(group)
  const achieved = group.achievedDays.length
  const value = Math.min(group.goalDays, achieved)
  return html`<div class="goal">
    ${!dailyOnly ? html`<p>${achieved} días logrados de ${group.goalDays} · Faltan ${Math.max(0, group.goalDays - achieved)} días para tu meta de hábito</p>
    <div class="race">
      <progress aria-label=${`Progreso de ${group.title}: días logrados acumulados`} max=${group.goalDays} value=${value}></progress>
      <span class="runner" style=${`left: ${value / group.goalDays * 100}%`} aria-hidden="true">
        <img src="/Ajolote financiero mexicano sonriente.png" alt="" width="44" height="44" />
      </span>
    </div>
    <small>Meta de días acumulados · Ajo corre como animación decorativa; solo los días logrados mueven su posición.</small>` : ''}
    ${group.scheduledToday === false ? html`<p>Sin actividades programadas para hoy.</p>` : html`
    <p>Progreso diario · Hoy: ${daily.completed}/${daily.total} actividades completadas · ${daily.pending} pendientes · ${Math.floor(daily.percent)}%</p>
    <div class="race daily-race">
      <progress aria-label=${`Progreso diario de ${group.title}: actividades completadas hoy`}
        aria-valuetext=${`${daily.completed} de ${daily.total} actividades completadas hoy; ${daily.pending} pendientes`}
        max=${daily.total || 1} value=${daily.completed}></progress>
      <span class="runner" style=${`left: ${daily.percent}%`} aria-hidden="true">
        <img src="/Ajolote financiero mexicano sonriente.png" alt="" width="44" height="44" />
      </span>
    </div>
    ${!daily.total ? html`<small>Sin actividades vigentes; 0/0 no representa un día completo.</small>` : ''}`}
  </div>`
}
