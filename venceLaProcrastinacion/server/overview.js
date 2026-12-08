import { dailySpans, localDate, reportDate, timezone } from './habits.js'
import { invalid } from './timer.js'
import { routineScheduledOn } from '../../shared/routine-schedule.js'

export function reportMonth(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value) || value.startsWith('0000')) throw invalid('Mes no válido.')
  reportDate(`${value}-01`)
  return value
}

const shiftDate = (date, offset) => {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + offset)
  return value.toISOString().slice(0, 10)
}
const totals = (days) => days.reduce((sum, day) => ({
  elapsedMs: sum.elapsedMs + day.elapsedMs,
  completed: sum.completed + day.completed,
  achieved: sum.achieved + day.achieved,
}), { elapsedMs: 0, completed: 0, achieved: 0 })

// Project existing evidence once; never change snapshots or infer past obligations.
export function habitsOverview(state, now, zone, month) {
  zone = state.timezone || timezone(zone)
  const today = localDate(now, zone)
  month = reportMonth(month || today.slice(0, 7))
  const first = `${month}-01`
  const dates = []
  for (let date = first; date.slice(0, 7) === month; date = shiftDate(date, 1)) dates.push(date)
  const comparisonDates = dates.filter((date) => date < today)
  const previousStart = shiftDate(first, -comparisonDates.length)
  const rows = new Map(), evidence = new Set()
  const row = (date, item) => {
    evidence.add(date)
    if (!rows.has(date)) rows.set(date, new Map())
    const key = `${item.groupId}:${item.activityId}`
    if (!rows.get(date).has(key)) rows.get(date).set(key, {
      groupId: item.groupId, activityId: item.activityId, title: item.title,
      groupTitle: item.groupTitle, durationSeconds: item.durationSeconds ?? null,
      elapsedMs: 0, completed: false, sessions: [],
    })
    return rows.get(date).get(key)
  }
  for (const session of state.sessions) {
    const spans = [...session.spans]
    if (session.status === 'running') {
      const end = Math.min(now, session.startedAtMs + session.durationSeconds * 1000 - session.elapsedMs)
      if (end > session.startedAtMs) spans.push({ start: session.startedAtMs, end })
    }
    const byDate = new Map()
    for (const span of spans) for (const part of dailySpans(span.start, span.end, zone)) {
      byDate.set(part.date, (byDate.get(part.date) || 0) + part.elapsedMs)
    }
    if (!byDate.size) byDate.set(session.date || localDate(session.createdAtMs, zone), 0)
    for (const [date, elapsedMs] of byDate) {
      const entry = row(date, session)
      entry.elapsedMs += elapsedMs
      entry.sessions.push({ id: session.id, title: session.title, groupTitle: session.groupTitle,
        durationSeconds: session.durationSeconds, elapsedMs, status: session.status })
    }
  }
  for (const completion of state.completions) row(completion.date, completion).completed = true
  for (const day of state.days) evidence.add(day.date)
  const daySummary = (date) => {
    const entries = [...(rows.get(date)?.values() || [])]
    return { date, elapsedMs: entries.reduce((sum, entry) => sum + entry.elapsedMs, 0),
      completed: entries.filter((entry) => entry.completed).length,
      achieved: state.days.filter((day) => day.date === date).length }
  }
  const days = dates.map((date) => {
    const recorded = [...(rows.get(date)?.values() || [])]
    const snapshots = state.days.filter((day) => day.date === date)
    const ids = new Set([
      ...state.groups.filter((group) => !group.archived && routineScheduledOn(group.schedule, date)).map((group) => group.id),
      ...recorded.map((entry) => entry.groupId), ...snapshots.map((day) => day.groupId),
    ])
    const groups = [...ids].map((groupId) => {
      const current = state.groups.find((group) => group.id === groupId)
      const snapshot = snapshots.find((day) => day.groupId === groupId)
      const records = recorded.filter((entry) => entry.groupId === groupId)
      const currentActivities = current && !current.archived && routineScheduledOn(current.schedule, date)
        ? current.activities.filter((item) => !item.archived).sort((a, b) => a.position - b.position || a.id - b.id) : []
      const required = snapshot?.activities || currentActivities
      const activities = required.map((item) => {
        const record = records.find((entry) => entry.activityId === item.id)
        return { activityId: item.id, elapsedMs: 0, sessions: [], ...record,
          title: item.title, durationSeconds: item.durationSeconds, required: true,
          completed: !!snapshot || !!record?.completed }
      })
      for (const entry of records) if (!activities.some((item) => item.activityId === entry.activityId)) {
        activities.push({ ...entry, required: false })
      }
      return { id: groupId, title: snapshot?.title || (!current?.archived && current?.title) || records[0]?.groupTitle || current?.title,
        snapshot: !!snapshot, status: snapshot ? 'complete' : records.length ? 'partial' : 'none',
        activities, elapsedMs: records.reduce((sum, entry) => sum + entry.elapsedMs, 0) }
    })
    return { ...daySummary(date), groups }
  })
  const current = totals(days.filter((day) => day.date <= today))
  const previousDays = Array.from({ length: comparisonDates.length }, (_, index) => daySummary(shiftDate(previousStart, index)))
  const sortedEvidence = [...evidence].sort()
  const comparable = comparisonDates.length > 0 && sortedEvidence[0] <= previousStart &&
    previousDays.some((day) => evidence.has(day.date)) && comparisonDates.some((date) => evidence.has(date))
  return { month, days, totals: current, comparison: comparable ? {
    from: previousStart, to: shiftDate(first, -1), currentFrom: first, currentTo: comparisonDates.at(-1),
    days: comparisonDates.length, previous: totals(previousDays), current: totals(days.filter((day) => day.date < today)),
  } : null }
}
