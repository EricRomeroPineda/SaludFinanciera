import { html, svg } from 'lit'
import { renderGroupProgress, groupDurationLabel } from './group-progress.js'
import { actionButtonContent } from './action-icons.js'
import { routineScheduledOn, routineScheduleLabel } from '../../shared/routine-schedule.js'

export function shiftMonth(month, offset) {
  const date = new Date(`${month}-01T12:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + offset)
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return month
  return date.toISOString().slice(0, 7)
}
export const calendarOffset = (month) => (new Date(`${month}-01T12:00:00Z`).getUTCDay() + 6) % 7
const statusLabel = { complete: 'Completo · día logrado', partial: 'Parcial', none: 'Sin actividad' }
const sessionLabel = { running: 'En actividad', paused: 'En pausa', finished: 'Finalizada', expired: 'Cuenta regresiva agotada' }
const dayStatusLabel = { complete: 'Todas completadas', partial: 'Algunas completadas', none: 'Ninguna completada',
  future: 'Fecha futura', empty: 'Sin actividades para evaluar' }

export function routineDayStatus(day, today) {
  if (day.date > today) return 'future'
  const activities = day.groups.flatMap((group) => group.activities.filter((activity) => activity.required))
  if (!activities.length) return 'empty'
  const completed = activities.filter((activity) => activity.completed).length
  return completed === activities.length ? 'complete' : completed > 0 ? 'partial' : 'none'
}

export function renderOverview(host) {
  const overview = host.data?.overview
  if (!overview) return html`<p>Sincroniza para consultar el panorama.</p>`
  const selected = overview.days.find((day) => day.date === host.date)
  const todayGroups = host.data.groups.filter((group) => routineScheduledOn(group.schedule, host.data.today))
  const maximum = Math.max(1, ...overview.days.map((day) => day.elapsedMs))
  const cells = [...Array(calendarOffset(overview.month)).fill(null), ...overview.days]
  while (cells.length % 7) cells.push(null)
  return html`
    <h2>Panorama</h2>
    <p class="today-highlight">Zona horaria del registro: <strong>${host.data.timezone}</strong> · Hoy: <strong>${host.data.today}</strong></p>
    <h3>Rutinas para hoy</h3>
    <div class="routine-grid">${todayGroups.map((group) => html`<article class="routine-shortcut">
      <div class="group-heading">${group.imageUrl ? html`<img class="group-photo" src=${group.imageUrl} alt="" />` : ''}
        <h4>${group.title}</h4></div>
      <p class="muted">${routineScheduleLabel(group.schedule)}</p>
      <p title="Suma de las duraciones configuradas; no incluye pausas ni descansos.">
        <strong>Tiempo estimado: ${groupDurationLabel(group)}</strong>
      </p>
      <p>${group.activities.filter((activity) => !activity.archived && !activity.completedToday).length} actividades pendientes hoy</p>
      <button class="primary shortcut-button" ?disabled=${host.disabled || !!host.data.session ||
        !group.activities.some((activity) => !activity.archived && !activity.completedToday)}
        @click=${() => host.startRoutine(group)}>${actionButtonContent('play', 'Iniciar rutina')}</button>
    </article>`)}</div>
    <div class="routine-grid">${host.tasks.filter((task) => !task.completed).map((task) => html`<article class="routine-shortcut">
      <h4>${task.title}</h4><p>Tarea libre pendiente</p>
      <button class="shortcut-button" ?disabled=${host.taskStartDisabled}
        @click=${() => host.startFreeTask(task)}>${actionButtonContent('play', 'Iniciar tarea')}</button>
    </article>`)}</div>
    ${!todayGroups.length ? html`<p>No hay rutinas programadas para hoy. Las demás siguen en Agregar y editar.</p>` : ''}
    <div class="actions" aria-label="Navegar por mes">
      <button data-action-help title="Muestra el panorama y el calendario del mes anterior." ?disabled=${host.busy || host.syncing} aria-label="Mes anterior"
        @click=${() => host.selectMonth(shiftMonth(overview.month, -1))}>${actionButtonContent('left', 'Mes anterior')}</button>
      <strong>${overview.month}</strong>
      <button data-action-help title="Muestra el panorama y el calendario del mes siguiente." ?disabled=${host.busy || host.syncing} aria-label="Mes siguiente"
        @click=${() => host.selectMonth(shiftMonth(overview.month, 1))}>${actionButtonContent('right', 'Mes siguiente')}</button>
      <button data-action-help aria-label="Hoy" title="Selecciona la fecha actual y muestra su mes y su registro."
        class="shortcut-button" ?disabled=${host.busy || host.syncing} @click=${() => host.goToday()}>${actionButtonContent('calendar', 'Ir a hoy')}</button>
    </div>
    <h3>Datos del mes (hasta hoy)</h3>
    <dl class="metrics">
      <div><dt>Tiempo efectivo de actividades</dt><dd>${host.timeLabel(overview.totals.elapsedMs)}</dd></div>
      <div><dt>Actividades completadas</dt><dd>${overview.totals.completed}</dd></div>
      <div><dt>Días logrados de grupos</dt><dd>${overview.totals.achieved}</dd></div>
      <div><dt>Tareas libres actuales</dt><dd>${host.tasks.filter((task) => task.completed).length} completadas · ${host.tasks.filter((task) => !task.completed).length} pendientes</dd></div>
    </dl>
    <p class="muted">Solo tiempo efectivo medido, sin pausas; incluye sesiones parciales en curso al sincronizar.
      Sin temporizador: 0 s. Las tareas libres no tienen historial de tiempo ni completitudes por fecha y no se suman a estas métricas.</p>
    ${overview.comparison ? html`<p>Comparación de ${overview.comparison.days} días completos (excluye hoy):
      ${overview.comparison.currentFrom} a ${overview.comparison.currentTo} frente a ${overview.comparison.from} a ${overview.comparison.to}.
      Tiempo: ${host.timeLabel(overview.comparison.current.elapsedMs)} frente a ${host.timeLabel(overview.comparison.previous.elapsedMs)};
      actividades: ${overview.comparison.current.completed} frente a ${overview.comparison.previous.completed};
      días de grupos: ${overview.comparison.current.achieved} frente a ${overview.comparison.previous.achieved}.</p>`
      : html`<p>Sin datos suficientes para comparar períodos de igual duración.</p>`}
    <h3>Crecimiento del tiempo efectivo diario</h3>
    <svg class="chart" viewBox="0 0 640 160" role="img" aria-labelledby="growth-title growth-description">
      <title id="growth-title">Tiempo efectivo diario en ${overview.month}</title>
      <desc id="growth-description">Cada barra representa un día. Máximo: ${host.timeLabel(maximum === 1 ? 0 : maximum)}.
        Consulta los valores exactos en la tabla de datos.</desc>
      ${overview.days.map((day, index) => svg`<rect x=${index * 640 / overview.days.length + 2}
        y=${150 - day.elapsedMs / maximum * 140} width=${Math.max(1, 640 / overview.days.length - 4)}
        height=${day.elapsedMs / maximum * 140} fill="currentColor">
        <title>${day.date}: ${host.timeLabel(day.elapsedMs)}</title></rect>`)}
    </svg>
    <p class="muted">Días 1–${overview.days.length}, de izquierda a derecha. Sin registros se muestra cero, no una obligación incumplida.</p>
    <details><summary>Tabla de datos de la gráfica</summary>
      <table><caption>Tiempo y avances por día</caption><thead><tr><th>Fecha</th><th>Tiempo efectivo</th><th>Actividades completadas</th><th>Días de grupos</th></tr></thead>
        <tbody>${overview.days.map((day) => html`<tr><th scope="row">${day.date}</th><td>${host.timeLabel(day.elapsedMs)}</td><td>${day.completed}</td><td>${day.achieved}</td></tr>`)}</tbody></table>
    </details>
    <h3>Progreso diario y metas acumuladas</h3>
    ${host.data.groups.map((group) => html`<div class="goal"><strong>${group.title}</strong>
      ${renderGroupProgress(group)}
      <details><summary>Fechas logradas · ${group.title}</summary>${group.achievedDays.join(', ') || 'Todavía ninguna.'}</details></div>`)}
    <p class="muted">Días acumulados, no consecutivos. Un descanso no borra tu avance; la meta no garantiza formar un hábito.</p>
    <h3>Calendario mensual</h3>
    <table class="calendar">
      <caption>${overview.month} · selecciona un día para consultar su registro</caption>
      <thead><tr>${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((day) => html`<th scope="col">${day}</th>`)}</tr></thead>
      <tbody>${Array.from({ length: cells.length / 7 }, (_, index) => html`<tr>
        ${cells.slice(index * 7, index * 7 + 7).map((day) => html`<td>${day ? html`
          <button aria-pressed=${day.date === host.date ? 'true' : 'false'}
            class=${`day-${routineDayStatus(day, host.data.today)}`}
            aria-current=${day.date === host.data.today ? 'date' : 'false'}
            aria-label=${`${day.date}: ${dayStatusLabel[routineDayStatus(day, host.data.today)]}, ${day.achieved} grupos logrados, ${day.completed} actividades completadas, ${host.timeLabel(day.elapsedMs)}`}
            @click=${() => host.selectDay(day.date)}>
            ${Number(day.date.slice(-2))}<small>${({ complete: '✓', partial: '●', none: '✕', future: '—', empty: '—' })[routineDayStatus(day, host.data.today)]}</small>
            ${day.groups.some((group) => group.activities.some((activity) => activity.required))
              ? html`<small>${day.groups.filter((group) => group.activities.some((activity) => activity.required)).length} rut.</small>` : ''}
          </button>` : ''}</td>`)}
      </tr>`)}</tbody>
    </table>
    <p class="muted">Verde: todas las actividades evaluadas completadas. Amarillo: algunas completadas. Rojo: ninguna completada.
      Días futuros o sin actividades: sin color. Sin snapshot se compara con la configuración actual, no con obligaciones históricas.</p>
    <section aria-labelledby="selected-day-heading" aria-live="polite">
      <h3 id="selected-day-heading" tabindex="-1">Registro del ${host.date || 'día seleccionado'}</h3>
      ${selected ? html`
        <p>${selected.completed} actividades completadas · ${selected.achieved} grupos logrados · ${host.timeLabel(selected.elapsedMs)} efectivos</p>
        ${host.date > host.data.today ? html`<p>Fecha futura: no se asignan obligaciones.</p>` : ''}
        ${selected.groups.map((group) => html`<article>
          <h4>${group.title} · ${statusLabel[group.status]}</h4>
          <p>${group.snapshot ? 'Snapshot histórico del logro; actividades y duraciones conservadas.'
            : 'Sin snapshot del día: evaluación contra actividades actuales, no obligaciones pasadas. Los registros archivados se muestran como evidencia adicional.'}</p>
          <p>Tiempo efectivo del grupo: ${host.timeLabel(group.elapsedMs)}</p>
          <ul>${group.activities.map((activity) => html`<li>
            <strong>${group.title} · ${activity.title}</strong>
            <p>${activity.completed ? 'Terminada' : host.date > host.data.today ? 'Pendiente en configuración actual (sin obligación futura)'
              : group.snapshot && !activity.required ? 'Sin confirmar Terminada' : 'Faltante en esta evaluación'}
              ${!activity.required ? ' · Registro adicional (fuera del conjunto evaluado)' : ''}
              · Tiempo asignado ${group.snapshot && activity.required ? '(histórico)' : '(actual o de sesión)'}:
              ${activity.durationSeconds == null ? 'No disponible' : host.timeLabel(activity.durationSeconds * 1000)}
              · Tiempo efectivo: ${host.timeLabel(activity.elapsedMs)}</p>
            <details><summary>${activity.sessions.length} sesiones de enfoque</summary>
              <ul>${activity.sessions.map((session) => html`<li>${session.groupTitle} · ${session.title}:
                ${host.timeLabel(session.elapsedMs)} efectivos de ${host.timeLabel(session.durationSeconds * 1000)} asignados
                · ${sessionLabel[session.status]}</li>`)}</ul>
            </details>
          </li>`)}</ul>
          ${!group.activities.length ? html`<p>Sin actividades para evaluar; un grupo vacío no suma días.</p>` : ''}
        </article>`)}
        ${!selected.groups.length ? html`<p>No hay grupos ni registros pertinentes para esta fecha.</p>` : ''}
      ` : html`<p>Selecciona una fecha del mes.</p>`}
    </section>`
}
