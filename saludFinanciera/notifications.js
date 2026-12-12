import { isCreditAccount } from './account-types.js'
import { cardPaymentStatus } from './account-summary.js'
import { calculatePlanProjection } from './plan-calculations.js'
import { parseScheduleDate } from './schedule.js'
import { daysUntilBilling } from './suscripciones/calculations.js'
import { loanWhatsAppUrl, normalizeWhatsAppPhone } from '../shared/loan-whatsapp.js'

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })

export function financeNotifications(dashboard, today = new Date(), familyView = false) {
  if (!dashboard) return []
  const current = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))
  const notifications = []
  const add = (kind, item, date, amount, title, extra = {}) => {
    const due = parseScheduleDate(date)
    if (!due) return
    const days = Math.round((due - current) / 86400000)
    if (days > 2) return
    const timing = days < 0 ? `Vencido hace ${Math.abs(days)} día${days === -1 ? '' : 's'}`
      : days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : 'En 2 días'
    notifications.push({
      id: `${kind}-${item.ownerId || ''}-${item.id}`, kind, recordId: item.id, date, days,
      title: days === 0 && title.startsWith('Hoy ') ? title : `${timing} · ${title}`,
      message: `${item.name}${amount == null ? '' : ` · ${money.format(Number(amount))}`} · ${date}`,
      familyView, ...extra,
    })
  }
  for (const account of dashboard.accounts || []) {
    if (!isCreditAccount(account.type)) continue
    const status = cardPaymentStatus(account, today)
    if (status?.remaining > 0) add('account', account, account.paymentDueDate, status.remaining, 'Pago de tarjeta pendiente')
    const statement = parseScheduleDate(account.statementDate)
    if (statement && statement >= current) {
      add('account', account, account.statementDate, null, 'Fecha de corte de tu tarjeta',
        { id: `account-statement-${account.ownerId || ''}-${account.id}` })
    }
  }
  for (const loan of dashboard.loans || []) {
    if (Number(loan.remaining) <= 0) continue
    const dueToday = loan.commitmentDate === current.toISOString().slice(0, 10)
    const title = loan.type === 'me_deben'
      ? dueToday ? 'Hoy es la fecha de compromiso de tu deudor' : 'Compromiso de tu deudor'
      : dueToday ? 'Hoy es tu día de pago' : 'Pago de préstamo pendiente'
    const contact = !familyView && Number(loan.communicationEnabled) && normalizeWhatsAppPhone(loan.whatsAppPhone)
    add('loan', loan, loan.commitmentDate, loan.remaining, title,
      contact ? { whatsAppUrl: loanWhatsAppUrl(loan) } : {})
  }
  for (const subscription of dashboard.subscriptions || []) {
    if (String(subscription.status).toLowerCase() !== 'activa') continue
    const days = daysUntilBilling(subscription.frequency, subscription.billingDay, today, subscription.startDate)
    if (days == null || days > 2) continue
    const date = new Date(current.getTime() + days * 86400000)
    add('subscription', subscription, date.toISOString().slice(0, 10), subscription.cost, 'Cobro de suscripción')
  }
  for (const plan of dashboard.plans || []) {
    const projection = calculatePlanProjection(plan, today)
    if (projection.nextContributionDate) add('plan', plan, projection.nextContributionDate,
      Math.min(Number(plan.contribution), Math.max(0, Number(plan.goal) - Number(plan.saved))), 'Aportación de plan')
  }
  return notifications.sort((a, b) => a.days - b.days || a.message.localeCompare(b.message, 'es'))
}
