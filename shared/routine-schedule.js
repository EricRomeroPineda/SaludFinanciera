export const routineFrequencies = {
  daily: 'Diaria', weekly: 'Semanal', monthly: 'Mensual', yearly: 'Anual', once: 'Fecha única',
}
export const routineWeekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

const validDate = (date) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  !date.startsWith('0000') && Number.isFinite(Date.parse(`${date}T12:00:00Z`)) &&
  new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date
const integer = (value, max) => Number.isInteger(value) && value >= 1 && value <= max

export function validRoutineSchedule(schedule) {
  if (!schedule || !Object.hasOwn(routineFrequencies, schedule.frequency) || !validDate(schedule.startDate)) return false
  if (schedule.frequency === 'weekly') return Array.isArray(schedule.weekdays) && schedule.weekdays.length > 0 &&
    schedule.weekdays.length <= 7 && new Set(schedule.weekdays).size === schedule.weekdays.length &&
    schedule.weekdays.every((day) => integer(day, 7))
  if (schedule.frequency === 'monthly') return integer(schedule.day, 31)
  if (schedule.frequency === 'yearly') return integer(schedule.month, 12) &&
    integer(schedule.day, new Date(Date.UTC(2000, schedule.month, 0)).getUTCDate())
  if (schedule.frequency === 'once') return validDate(schedule.date) && schedule.date >= schedule.startDate
  return true
}

export function routineScheduledOn(schedule, date) {
  if (!schedule) return true
  if (!validRoutineSchedule(schedule) || !validDate(date) || date < schedule.startDate) return false
  const value = new Date(`${date}T12:00:00Z`)
  const day = value.getUTCDate()
  const lastDay = new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0)).getUTCDate()
  switch (schedule.frequency) {
    case 'daily': return true
    case 'weekly': return schedule.weekdays.includes((value.getUTCDay() + 6) % 7 + 1)
    case 'monthly': return day === Math.min(schedule.day, lastDay)
    case 'yearly': return value.getUTCMonth() + 1 === schedule.month && day === Math.min(schedule.day, lastDay)
    case 'once': return date === schedule.date
  }
}

export function routineScheduleLabel(schedule) {
  if (!schedule) return 'Diaria'
  switch (schedule.frequency) {
    case 'daily': return 'Diaria'
    case 'weekly': return `Semanal · ${schedule.weekdays.map((day) => routineWeekdays[day - 1]).join(', ')}`
    case 'monthly': return `Mensual · Día ${schedule.day}`
    case 'yearly': return `Anual · ${String(schedule.day).padStart(2, '0')}/${String(schedule.month).padStart(2, '0')}`
    case 'once': return `Fecha única · ${schedule.date}`
  }
}
