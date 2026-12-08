import { isCreditAccount } from '../account-types.js'
import { nextScheduledDate } from '../schedule.js'
import { nextPlanContributionDate } from '../plan-calculations.js'

export function calendarEvents(month, { accounts, subscriptions, plans, loans = [] }) {
  const [year, monthNumber] = month.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const events = []
  const recurring = (kind, item, frequency, day, extra = {}) => {
    let from = new Date(Date.UTC(year, monthNumber - 1, 1))
    const end = new Date(Date.UTC(year, monthNumber - 1, lastDay))
    const nextDate = (anchor) => kind === 'plan'
      ? nextPlanContributionDate(item, anchor) : nextScheduledDate(frequency, day, anchor, item.startDate)
    let date = nextDate(from)
    while (date && date <= end) {
      events.push({ kind, date: date.toISOString().slice(0, 10), label: item.name, ...extra })
      from = new Date(date)
      from.setUTCDate(from.getUTCDate() + 1)
      date = nextDate(from)
    }
  }
  for (const account of accounts) {
    if (!isCreditAccount(account.type) || !account.paymentDueDate?.startsWith(`${month}-`)) continue
    events.push({
      kind: 'card', date: account.paymentDueDate, label: account.name,
      destinationAccountId: account.id, amount: account.paymentToAvoidInterest,
      ...(account.depositDetails ? { depositDetails: account.depositDetails } : {}),
    })
  }
  for (const subscription of subscriptions) {
    if (String(subscription.status).toLowerCase() !== 'activa') continue
    const frequency = String(subscription.frequency).trim().toLowerCase()
    if (!['semanal', 'mensual', 'trimestral', 'semestral', 'anual'].includes(frequency)) continue
    const reference = !subscription.startDate && !['semanal', 'mensual'].includes(frequency)
    recurring('subscription', subscription, reference ? 'mensual' : frequency, subscription.billingDay, {
      subscriptionId: subscription.id, amount: subscription.cost,
      ...(subscription.depositDetails ? { depositDetails: subscription.depositDetails } : {}),
      reference,
    })
  }
  for (const plan of plans) {
    if (!plan.configured || plan.completed || plan.scheduleEnabled === false || Number(plan.scheduleEnabled) === 0) continue
    recurring('plan', plan, plan.periodUnit, plan.contributionDay, {
      planId: plan.id, amount: plan.contribution,
      ...(plan.depositDetails ? { depositDetails: plan.depositDetails } : {}),
    })
  }
  for (const loan of loans) {
    if (Number(loan.remaining) <= 0 || !loan.commitmentDate?.startsWith(`${month}-`)) continue
    events.push({
      kind: 'loan', date: loan.commitmentDate,
      label: `${loan.name} · ${loan.type === 'me_deben' ? 'Me deben' : 'Yo debo'}`,
      loanId: loan.id, loanType: loan.type, amount: loan.remaining,
      ...(loan.type === 'debo' && loan.depositDetails ? { depositDetails: loan.depositDetails } : {}),
      ...(loan.type === 'me_deben' ? { destinationAccountId: loan.accountId } : { originAccountId: loan.accountId }),
    })
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label, 'es'))
}
