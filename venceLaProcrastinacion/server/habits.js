import { createHash } from 'node:crypto'
import { invalid, positiveId, text } from './timer.js'
import { validRoutineSchedule, routineScheduledOn } from '../../shared/routine-schedule.js'

export function timezone(value) {
  if (typeof value !== 'string' || value.length > 100 || /^[+-]/.test(value)) throw invalid('Zona horaria IANA no válida.')
  try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone }
  catch { throw invalid('Zona horaria IANA no válida.') }
}

export function localDate(now, zone) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(now))
  const get = (type) => parts.find((part) => part.type === type).value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function reportDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(`${value}T12:00:00Z`)) ||
      new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) !== value) throw invalid('Fecha no válida.')
  return value
}

const integer = (value, min, max, label) => {
  if (!Number.isInteger(value) || value < min || value > max) throw invalid(`${label}: usa un entero entre ${min} y ${max}.`)
  return value
}
const active = (session) => session && ['running', 'paused'].includes(session.status)
export const initialHabits = () => ({
  version: 0, nextId: 1, timezone: null, groups: [], sessions: [], completions: [], days: [], commands: {},
})
const id = (state) => state.nextId++
const groupById = (state, value) => {
  const group = state.groups.find((item) => item.id === positiveId(value) && !item.archived)
  if (!group) throw invalid('Grupo no encontrado.', 404)
  return group
}
const activityById = (group, value) => {
  const activity = group.activities.find((item) => item.id === positiveId(value) && !item.archived)
  if (!activity) throw invalid('Actividad no encontrada.', 404)
  return activity
}
const orderedActivities = (group) => group.activities.filter((item) => !item.archived)
  .sort((a, b) => a.position - b.position || a.id - b.id)
function normalizeOrder(group, activity, position) {
  const items = orderedActivities(group).filter((item) => item !== activity)
  if (activity) items.splice(Math.min(position - 1, items.length), 0, activity)
  items.forEach((item, index) => { item.position = index + 1 })
}
export const sessionElapsed = (session, now) => Math.min(session.durationSeconds * 1000,
  session.elapsedMs + (session.status === 'running' ? Math.max(0, now - session.startedAtMs) : 0))
const currentSession = (state) => state.sessions.find((session) => active(session))

export function purgeArchivedGroups(state) {
  const ids = new Set(state.groups.filter((group) => group.archived).map((group) => group.id))
  if (!ids.size) return false
  if (state.sessions.some((session) => ids.has(session.groupId) && active(session))) {
    throw invalid('Finaliza el temporizador del grupo antes de eliminar sus registros.', 409)
  }
  state.groups = state.groups.filter((group) => !ids.has(group.id))
  state.sessions = state.sessions.filter((item) => !ids.has(item.groupId))
  state.completions = state.completions.filter((item) => !ids.has(item.groupId))
  state.days = state.days.filter((item) => !ids.has(item.groupId))
  return true
}

function closeSession(state, session, now, status = 'finished') {
  recordSpan(session, now)
  session.elapsedMs = sessionElapsed(session, now)
  session.startedAtMs = null
  session.status = status
  session.endedAtMs = now
  session.date = localDate(now, state.timezone)
}

function recordSpan(session, now) {
  if (session.status === 'running') {
    const end = Math.min(now, session.startedAtMs + session.durationSeconds * 1000 - session.elapsedMs)
    if (end > session.startedAtMs) session.spans.push({ start: session.startedAtMs, end })
  }
}

// Find local midnight by calendar date, including 23/25-hour DST days.
export function dailySpans(start, end, zone) {
  const result = []
  while (start < end) {
    const date = localDate(start, zone)
    let boundary = end
    if (localDate(end - 1, zone) !== date) {
      let low = start + 1, high = Math.min(end, start + 27 * 3600000)
      while (low < high) {
        const mid = Math.floor((low + high) / 2)
        if (localDate(mid, zone) === date) low = mid + 1
        else high = mid
      }
      boundary = low
    }
    result.push({ date, elapsedMs: boundary - start })
    start = boundary
  }
  return result
}

export function expireHabitSession(state, now) {
  const session = currentSession(state)
  if (!session || session.status !== 'running' || sessionElapsed(session, now) < session.durationSeconds * 1000) return false
  // Attribute expiry to the actual countdown end, not the next reload's date.
  const end = session.startedAtMs + session.durationSeconds * 1000 - session.elapsedMs
  closeSession(state, session, end, 'expired')
  state.version++
  return true
}

function completion(state, group, activity, now) {
  const date = localDate(now, state.timezone)
  if (!state.completions.some((item) => item.activityId === activity.id && item.date === date)) {
    state.completions.push({ activityId: activity.id, groupId: group.id, date, completedAtMs: now,
      title: activity.title, groupTitle: group.title })
  }
  const required = orderedActivities(group)
  if (required.length && required.every((item) => state.completions.some((entry) => entry.activityId === item.id && entry.date === date)) &&
      !state.days.some((item) => item.groupId === group.id && item.date === date)) {
    state.days.push({ groupId: group.id, date, achievedAtMs: now, title: group.title,
      activities: required.map((item) => ({ id: item.id, title: item.title, durationSeconds: item.durationSeconds })) })
  }
}

export function applyHabitCommand(state, body, now, storeGroup = null) {
  if (!body || typeof body.commandId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.commandId)) throw invalid('Clave de comando no válida.')
  const key = body.commandId.toLowerCase()
  // Stable across JSON object key order, including nested values.
  const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((name) => [name, canonical(value[name])])) : value
  const fingerprint = createHash('sha256').update(JSON.stringify(canonical(body))).digest('hex')
  if (state.commands[key]) {
    if (state.commands[key] !== fingerprint) throw invalid('La clave de comando ya se utilizó con otros datos.', 409)
    return
  }
  const zone = timezone(body.timezone)
  if (state.timezone && zone !== state.timezone) throw invalid(`Usa la zona horaria del registro: ${state.timezone}.`, 409)
  if (!Number.isSafeInteger(body.version) || body.version !== state.version) throw invalid('El registro cambió. Actualiza y vuelve a intentarlo.', 409)
  state.timezone ||= zone
  const { command } = body
  if (['createGroup', 'editGroup'].includes(command) && body.schedule !== undefined && !validRoutineSchedule(body.schedule)) {
    throw invalid('Programación de rutina no válida. Revisa frecuencia, fecha de inicio y días seleccionados.')
  }
  const session = currentSession(state)
  if (command === 'importGroup') {
    const templateId = positiveId(body.templateId)
    if (!storeGroup || storeGroup.id !== templateId || !storeGroup.published) throw invalid('Este grupo ya no está disponible en la tienda.', 404)
    if (state.groups.some((group) => group.templateId === templateId && !group.archived)) throw invalid('Ya agregaste este grupo a tus hábitos.', 409)
    state.groups.push({ id: id(state), templateId, title: storeGroup.title, goalDays: storeGroup.goalDays,
      imageUrl: storeGroup.imageUrl, archived: false,
      schedule: { frequency: 'daily', startDate: localDate(now, zone) },
      activities: storeGroup.activities.map((activity, index) => ({ id: id(state), title: activity.title,
        durationSeconds: activity.durationSeconds, position: index + 1, archived: false })) })
  } else if (command === 'createGroup') {
    state.groups.push({ id: id(state), title: text(body.title, 120, 'Grupo'),
      goalDays: integer(body.goalDays, 1, 3650, 'Meta de días'), activities: [], archived: false,
      ...(body.schedule === undefined ? {} : { schedule: structuredClone(body.schedule) }) })
  } else if (['editGroup', 'archiveGroup', 'addActivity', 'editActivity', 'archiveActivity', 'reorderActivity', 'start', 'complete', 'uncomplete', 'completeGroup'].includes(command)) {
    const group = groupById(state, body.groupId)
    if (['start', 'complete', 'completeGroup'].includes(command) && !routineScheduledOn(group.schedule, localDate(now, zone))) {
      throw invalid('Esta rutina no está programada para hoy. Puedes modificar su programación en Agregar y editar.', 409)
    }
    if (command === 'editGroup') {
      if (body.schedule !== undefined && session?.groupId === group.id &&
        JSON.stringify(body.schedule) !== JSON.stringify(group.schedule)) {
        throw invalid('Finaliza el temporizador antes de cambiar la programación de esta rutina.', 409)
      }
      group.title = text(body.title, 120, 'Grupo')
      group.goalDays = integer(body.goalDays, 1, 3650, 'Meta de días')
      if (body.schedule !== undefined) group.schedule = structuredClone(body.schedule)
    } else if (command === 'archiveGroup') {
      if (session?.groupId === group.id) throw invalid('Finaliza el temporizador del grupo antes de eliminarlo.', 409)
      group.archived = true
      purgeArchivedGroups(state)
    } else if (command === 'addActivity') {
      normalizeOrder(group)
      group.activities.push({ id: id(state), title: text(body.title, 160, 'Actividad'),
        durationSeconds: integer(body.durationSeconds, 60, 14400, 'Duración en segundos'),
        position: orderedActivities(group).length + 1,
        archived: false })
    } else if (command === 'completeGroup') {
      const activities = orderedActivities(group)
      if (!activities.length) throw invalid('Un grupo vacío no puede completarse.', 409)
      if (session && (session.groupId !== group.id || !activities.some((item) => item.id === session.activityId))) {
        throw invalid('Finaliza el temporizador de la otra actividad primero.', 409)
      }
      if (session) closeSession(state, session, now)
      for (const activity of activities) completion(state, group, activity, now)
    } else {
      const activity = activityById(group, body.activityId)
      if (command === 'uncomplete') {
        const date = localDate(now, zone)
        if (body.date !== undefined && reportDate(body.date) !== date) {
          throw invalid('Solo puedes reabrir actividades de hoy. Actualiza el registro.', 409)
        }
        const matches = (item) => item.groupId === group.id && item.activityId === activity.id && item.date === date
        if (state.completions.some(matches)) {
          state.completions = state.completions.filter((item) => !matches(item))
          const required = orderedActivities(group)
          if (!required.every((item) => state.completions.some((done) => done.activityId === item.id && done.date === date))) {
            // Only a voluntary correction can revoke today's achievement; sessions and other dates stay intact.
            state.days = state.days.filter((item) => item.groupId !== group.id || item.date !== date)
          }
        }
      } else if (command === 'reorderActivity') {
        normalizeOrder(group, activity, integer(body.position, 1, 100000, 'Orden'))
      } else if (command === 'editActivity' || command === 'archiveActivity') {
        if (session?.activityId === activity.id) throw invalid('Finaliza el temporizador antes de modificar esta actividad.', 409)
        if (command === 'archiveActivity') {
          activity.archived = true
          normalizeOrder(group)
        } else {
          activity.title = text(body.title, 160, 'Actividad')
          activity.durationSeconds = integer(body.durationSeconds, 60, 14400, 'Duración en segundos')
          normalizeOrder(group, activity, integer(body.position, 1, 100000, 'Orden'))
        }
      } else if (command === 'start') {
        if (session) throw invalid('Finaliza el temporizador actual antes de iniciar otro.', 409)
        if (state.completions.some((item) => item.activityId === activity.id && item.date === localDate(now, zone))) {
          throw invalid('Esta actividad ya está terminada hoy.', 409)
        }
        state.sessions.push({ id: id(state), groupId: group.id, activityId: activity.id,
          title: activity.title, groupTitle: group.title, durationSeconds: activity.durationSeconds,
          status: 'running', elapsedMs: 0, startedAtMs: now, createdAtMs: now, endedAtMs: null, date: null, spans: [] })
      } else {
        if (session && (session.groupId !== group.id || session.activityId !== activity.id)) throw invalid('Finaliza el temporizador de la otra actividad primero.', 409)
        if (body.startNext !== undefined && typeof body.startNext !== 'boolean') throw invalid('Inicio de la siguiente actividad no válido.')
        if (body.startNext && (!session || session.id !== positiveId(body.sessionId))) {
          throw invalid('El temporizador ya cambió. Actualiza antes de terminar y continuar.', 409)
        }
        if (session) closeSession(state, session, now)
        completion(state, group, activity, now)
        if (body.startNext) {
          const activities = orderedActivities(group)
          const next = activities.slice(activities.indexOf(activity) + 1).find((item) =>
            !state.completions.some((done) => done.activityId === item.id && done.date === localDate(now, zone)))
          if (next) state.sessions.push({ id: id(state), groupId: group.id, activityId: next.id,
            title: next.title, groupTitle: group.title, durationSeconds: next.durationSeconds,
            status: 'running', elapsedMs: 0, startedAtMs: now, createdAtMs: now, endedAtMs: null, date: null, spans: [] })
        }
      }
    }
  } else if (['pause', 'resume', 'finish'].includes(command)) {
    if (!session || session.id !== positiveId(body.sessionId) ||
        (command === 'pause' && session.status !== 'running') ||
        (command === 'resume' && session.status !== 'paused')) throw invalid('Ese temporizador ya cambió. Actualiza.', 409)
    if (command === 'finish') closeSession(state, session, now)
    else {
      recordSpan(session, now)
      session.elapsedMs = sessionElapsed(session, now)
      session.startedAtMs = command === 'resume' ? now : null
      session.status = command === 'resume' ? 'running' : 'paused'
    }
  } else throw invalid('Comando de hábitos no válido.')
  state.version++
  state.commands[key] = fingerprint
}

export function habitsSnapshot(state, now, zone, selectedDate) {
  zone = state.timezone || timezone(zone)
  const today = localDate(now, zone)
  const date = selectedDate ? reportDate(selectedDate) : today
  const session = currentSession(state)
  const report = new Map()
  const entry = (item) => {
    if (!report.has(item.activityId)) report.set(item.activityId, { activityId: item.activityId,
      groupId: item.groupId, title: item.title, groupTitle: item.groupTitle, elapsedMs: 0, sessions: [], completed: false })
    return report.get(item.activityId)
  }
  for (const item of state.sessions.filter((item) => !active(item))) {
    const elapsedMs = item.spans.flatMap((span) => dailySpans(span.start, span.end, zone))
      .filter((span) => span.date === date).reduce((total, span) => total + span.elapsedMs, 0)
    if (!elapsedMs && item.date !== date) continue
    const row = entry(item)
    row.elapsedMs += elapsedMs
    row.sessions.push({ id: item.id, title: item.title, groupTitle: item.groupTitle, elapsedMs,
      status: item.status, createdAtMs: item.createdAtMs, endedAtMs: item.endedAtMs })
  }
  for (const item of state.completions.filter((item) => item.date === date)) {
    const row = entry(item)
    row.completed = true
    row.completedAtMs = item.completedAtMs
  }
  return {
    version: state.version, timezone: zone, today, date, serverNow: now,
    session: session ? { ...session, elapsedMs: sessionElapsed(session, now) } : null,
    groups: state.groups.filter((group) => !group.archived).map((group) => ({
      ...group, scheduledToday: routineScheduledOn(group.schedule, today),
      achievedDays: state.days.filter((day) => day.groupId === group.id).map((day) => day.date).sort(),
      activities: orderedActivities(group)
        .map((item) => ({ ...item, completedToday: state.completions.some((done) => done.activityId === item.id && done.date === today) })),
    })),
    report: [...report.values()], achieved: state.days.filter((day) => day.date === date),
  }
}
