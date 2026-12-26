import { calculateAccountSummary } from './account-summary.js'

const cents = (value) => {
  const text = String(value ?? '0')
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Importe inválido en el corte financiero.')
  const negative = text.startsWith('-')
  const [whole, fraction = ''] = text.replace(/^-/, '').split('.')
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  return negative ? -amount : amount
}
const decimal = (amount) => `${amount < 0n ? '-' : ''}${(amount < 0n ? -amount : amount) / 100n}.${String((amount < 0n ? -amount : amount) % 100n).padStart(2, '0')}`
const sum = (rows, field) => decimal(rows.reduce((total, row) => total + cents(row[field]), 0n))

export function annualSavings(months, period) {
  return sum(months.filter((row) => row.month.startsWith(period.slice(0, 4)) && row.month <= period), 'investment')
}

export function buildFinancialClose(records, userId, period) {
  const owned = (entity) => records.filter((row) => row.entidad === entity && Number(row.datos.userId) === Number(userId))
    .map((row) => ({ ...row.datos }))
  const accounts = owned('account')
  const categories = records.filter((row) => row.entidad === 'category'
    && (row.datos.userId == null || Number(row.datos.userId) === Number(userId))).map((row) => row.datos)
  const categoryById = new Map(categories.map((row) => [row.id, row]))
  const accountById = new Map(accounts.map((row) => [row.id, row]))
  const planById = new Map(owned('plan').map((row) => [row.id, row]))
  const subscriptionById = new Map(owned('subscription').map((row) => [row.id, row]))
  const loanById = new Map(owned('loan').map((row) => [row.id, row]))
  const monthEnd = new Date(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0, 12)
  const dateLimit = `${period}-${String(monthEnd.getDate()).padStart(2, '0')}`
  const recordedMovements = records.filter((row) => row.entidad === 'movement'
    && (Number(row.datos.userId) === Number(userId) || Number(row.datos.recipientId) === Number(userId)))
    .map(({ datos: row }) => ({
      ...row, dateTime: row.date, date: row.date.slice(0, 10),
      category: categoryById.get(row.categoryId)?.name || null,
      categoryType: categoryById.get(row.categoryId)?.type || null,
      originAccount: accountById.get(row.originAccountId)?.name || null,
      destinationAccount: accountById.get(row.destinationAccountId)?.name || null,
      planName: planById.get(row.planId)?.name || null,
      subscriptionName: subscriptionById.get(row.subscriptionId)?.name || null,
      loanName: loanById.get(row.loanId)?.name || null,
    }))
  const movements = recordedMovements.filter((row) => row.date <= dateLimit)
  const byMonth = new Map()
  for (const row of movements) {
    if (Number(row.userId) !== Number(userId)) continue
    const month = row.date.slice(0, 7)
    if (!byMonth.has(month)) byMonth.set(month, { month, income: 0n, expenses: 0n, investment: 0n })
    const totals = byMonth.get(month)
    if (row.familyArchive || row.recipientId || row.loanId) continue
    const amount = cents(row.amount)
    if (row.categoryType === 'ingreso' || (!row.originAccountId && row.destinationAccountId)) totals.income += amount
    if (!row.planId && (row.categoryType === 'gasto' || (row.originAccountId && !row.destinationAccountId))) totals.expenses += amount
    if (row.planId && row.originAccountId && !row.destinationAccountId) totals.investment += amount
  }
  const activityByMonth = [...byMonth.values()].map((row) => ({
    month: row.month, income: decimal(row.income), expenses: decimal(row.expenses), investment: decimal(row.investment),
  })).sort((a, b) => a.month.localeCompare(b.month))
  const activity = activityByMonth.find((row) => row.month === period)
    || { income: '0.00', expenses: '0.00', investment: '0.00' }
  const plans = owned('plan').map((plan) => ({
    ...plan, saved: sum(recordedMovements.filter((row) => Number(row.userId) === Number(userId) && row.planId === plan.id), 'amount'),
  }))
  const subscriptions = owned('subscription')
  const movementIds = new Set(recordedMovements.map((row) => row.id))
  for (const account of accounts) {
    const due = account.paymentDueDate
    if (!due) continue
    const [year, month, day] = due.split('-').map(Number)
    const prior = new Date(year, month - 2, Math.min(day, new Date(year, month - 1, 0).getDate()), 12)
    const lower = `${prior.getFullYear()}-${String(prior.getMonth() + 1).padStart(2, '0')}-${String(prior.getDate()).padStart(2, '0')}`
    account.paymentTransfers = sum(movements.filter((row) => row.destinationAccountId === account.id
      && (row.originAccountId || row.familyArchive === 'recibida')
      && !row.categoryId && !row.loanId && row.dateTime > `${lower} 00:00:00`), 'amount')
  }
  return {
    period, accounts, plans, subscriptions, categories, movements,
    futureMovements: recordedMovements.filter((row) => row.date > dateLimit),
    loans: owned('loan'),
    budgets: records.filter((row) => row.entidad === 'budget' && movementIds.has(row.datos.movementId)).map((row) => row.datos),
    activityByMonth,
    totals: calculateAccountSummary(accounts, period, 'month', monthEnd),
    activity, totalSavings: sum(plans, 'saved'), annualSavings: annualSavings(activityByMonth, period),
    monthlySubscriptionTotal: sum(subscriptions.filter((row) => row.status?.toLowerCase() === 'activa'), 'monthlyCost'),
  }
}
