import { nextScheduledDate, parseScheduleDate } from './schedule.js'

export function nextPlanContributionDate(plan, from) {
  if (plan.scheduleEnabled === false || Number(plan.scheduleEnabled) === 0) return null
  const start = parseScheduleDate(plan.startDate)
  if (plan.startDate != null && !start) return null
  if (plan.periodUnit === 'personalizado') {
    const interval = Number(plan.intervalDays)
    if (!start || !Number.isInteger(interval) || interval < 1 || interval > 36500) return null
    const steps = Math.max(0, Math.ceil((from.getTime() - start.getTime()) / (interval * 86400000)))
    const date = new Date(start.getTime() + steps * interval * 86400000)
    return dateText(date) ? date : null
  }
  if (plan.periodUnit === 'anio') {
    const annual = parseScheduleDate(plan.annualDate)
    if (!annual) return null
    const anchor = start && start > from ? start : from
    let date = monthlyDate(anchor.getUTCFullYear(), annual.getUTCMonth(), annual.getUTCDate())
    if (date < anchor) date = monthlyDate(anchor.getUTCFullYear() + 1, annual.getUTCMonth(), annual.getUTCDate())
    return dateText(date) ? date : null
  }
  return nextScheduledDate(plan.periodUnit, plan.contributionDay, from, plan.startDate)
}

export function calculatePlanProjection(plan, today = new Date()) {
  const contribution = Math.round(Number(plan.contribution) * 100)
  const day = Number(plan.contributionDay)
  const scheduled = plan.scheduleEnabled !== false && Number(plan.scheduleEnabled) !== 0
  const configured = scheduled && Number.isSafeInteger(contribution) && contribution > 0 && (
    (Number.isInteger(day) && day >= 1 && day <= (plan.periodUnit === 'semana' ? 7 : 31) &&
      ['semana', 'mes'].includes(plan.periodUnit)) ||
    (plan.periodUnit === 'anio' && Boolean(parseScheduleDate(plan.annualDate))) ||
    (plan.periodUnit === 'personalizado' && Boolean(parseScheduleDate(plan.startDate)) &&
      Number.isInteger(Number(plan.intervalDays)) && Number(plan.intervalDays) >= 1 && Number(plan.intervalDays) <= 36500)
  )
  const remaining = Math.max(0, Math.round(Number(plan.goal) * 100) - Math.round(Number(plan.saved) * 100))
  const completed = remaining === 0
  const periodsRemaining = completed ? 0 : configured ? Math.ceil(remaining / contribution) : null
  if (!configured || completed) {
    return { configured, completed, periodsRemaining, nextContributionDate: null, estimatedCompletionDate: null }
  }

  let current = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))
  const start = parseScheduleDate(plan.startDate)
  if (start && start > current) current = start
  // Un movimiento en el periodo actual consume esa fecha; los abonos adicionales siguen permitidos.
  const last = /^\d{4}-\d{2}-\d{2}$/.test(plan.lastContributionDate || '')
    ? new Date(`${plan.lastContributionDate}T00:00:00Z`) : null
  const anchor = new Date(last && last >= current ? last : current)
  const exclusive = Boolean(last && last >= current)
  if (exclusive) anchor.setUTCDate(anchor.getUTCDate() + 1)
  const next = nextPlanContributionDate(plan, anchor)
  if (!next) {
    return { configured, completed, periodsRemaining, nextContributionDate: null, estimatedCompletionDate: null }
  }
  let end
  if (plan.periodUnit === 'semana' || plan.periodUnit === 'personalizado') {
    const interval = plan.periodUnit === 'semana' ? 7 : Number(plan.intervalDays)
    end = new Date(next.getTime() + (periodsRemaining - 1) * interval * 86400000)
  } else if (plan.periodUnit === 'anio') {
    const annual = parseScheduleDate(plan.annualDate)
    end = monthlyDate(next.getUTCFullYear() + periodsRemaining - 1, annual.getUTCMonth(), annual.getUTCDate())
  } else {
    end = monthlyDate(next.getUTCFullYear(), next.getUTCMonth() + periodsRemaining - 1, day)
  }
  return {
    configured, completed, periodsRemaining,
    nextContributionDate: dateText(next), estimatedCompletionDate: dateText(end),
  }
}

function monthlyDate(year, month, day) {
  const date = new Date(Date.UTC(year, month + 1, 0))
  date.setUTCDate(Math.min(day, date.getUTCDate()))
  return date
}

function dateText(date) {
  return Number.isNaN(date.getTime()) || date.getUTCFullYear() > 9999
    || date.getUTCFullYear() < 1000 ? null : date.toISOString().slice(0, 10)
}
