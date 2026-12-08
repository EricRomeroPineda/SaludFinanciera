import { createHash } from 'node:crypto'
import { getDashboardData, getCategoriesForUser } from './dashboard.js'
import { getCalendarData } from './calendar.js'
import { getFamilyView } from './family-view.js'
import { calendarEvents } from './calendar-events.js'
import { cardPaymentStatus, calculateAccountSummary } from '../account-summary.js'
import { isCreditAccount, isMoneyAccount } from '../account-types.js'
import { normalizeAjoText, parseAjoAmounts, parseAjoGoalDate } from '../ajo.js'
import { pool } from '../../server/db.js'
import { invalid, positiveId, requiredDate } from './validation.js'

const cents = (value) => Math.round(Number(value) * 100)
const amount = (value) => value == null || value === '' || !Number.isFinite(Number(value)) ? null : cents(value) / 100
const sum = (rows, field) => rows.reduce((total, row) => total + cents(row[field] ?? 0), 0) / 100
const total = (rows, field) => rows.some((row) => row[field] == null) ? null : sum(rows, field)
export const ajoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const displayMoney = (value) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(value)
const navigation = (label, target, extra = {}) => ({ label, type: 'navigate', target, ...extra })
const isExpense = (row) => !row.archivedFamily && !row.recipientUserId && !row.loanId && !row.planId
  && (row.categoryType === 'gasto' || (row.originAccountId && !row.destinationAccountId))

export function ajoFortnights(now) {
  const day = now.getDate()
  const start = new Date(now.getFullYear(), now.getMonth(), day <= 15 ? 1 : 16)
  const previous = new Date(now.getFullYear(), now.getMonth() - (day <= 15 ? 1 : 0), day <= 15 ? 16 : 1)
  const days = Math.min(day - start.getDate() + 1, day <= 15
    ? new Date(previous.getFullYear(), previous.getMonth() + 1, 0).getDate() - 15 : 15)
  const end = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days - 1)
  return {
    current: { start: ajoDate(start), end: ajoDate(end(start)) },
    previous: { start: ajoDate(previous), end: ajoDate(end(previous)) },
  }
}

export async function loadAjoSnapshot(userId, view = 'individual', now = new Date()) {
  if (!['individual', 'family'].includes(view)) throw invalid('Selecciona una vista válida.')
  const month = ajoDate(now).slice(0, 7)
  const [dashboard, calendar] = view === 'family'
    ? await Promise.all([
      getFamilyView(userId, 'dashboard', new URL('http://localhost')),
      getFamilyView(userId, 'calendar', new URL(`http://localhost?month=${month}&scope=all`), { includeDescriptions: true }),
    ])
    : await Promise.all([getDashboardData(userId), getCalendarData(userId, month, 'all', { includeDescriptions: true })])
  // Return only fields used by Ajo: never deposit details, CLABE or evidence.
  return {
    view,
    accounts: dashboard.accounts.map((row) => ({
      id: row.id, name: row.name, type: row.type, available: amount(row.available), total: amount(row.total),
      paymentDueDate: row.paymentDueDate, paymentToAvoidInterest: amount(row.paymentToAvoidInterest),
      paymentTransfers: amount(row.paymentTransfers), confirmedPaymentDueDate: row.confirmedPaymentDueDate,
      confirmedPaymentAmount: amount(row.confirmedPaymentAmount),
      ownerId: row.ownerId || userId, canEdit: view === 'individual',
    })),
    plans: dashboard.plans.map(({ id, name, goal, saved, remaining, nextContributionDate, contribution, configured, completed, scheduleEnabled }) => ({
      id, name, goal: amount(goal), saved: amount(saved), remaining: amount(remaining),
      nextContributionDate, contribution: amount(contribution), configured, completed,
      scheduleEnabled: scheduleEnabled !== false && Number(scheduleEnabled) !== 0,
    })),
    loans: dashboard.loans.map(({ id, name, type, remaining, commitmentDate }) => ({
      id, name, type, remaining: amount(remaining), commitmentDate,
    })),
    categories: dashboard.categories.filter((row) => row.type === 'gasto').map(({ id, name }) => ({ id, name })),
    movements: calendar.movements.map((row) => ({
      id: row.id, amount: amount(row.amount), date: row.date, category: row.category, description: row.description,
      categoryId: row.categoryId, categoryType: row.categoryType, originAccountId: row.originAccountId,
      destinationAccountId: row.destinationAccountId, originAccount: row.originAccount,
      destinationAccount: row.destinationAccount, planId: row.planId, loanId: row.loanId,
      subscriptionId: row.subscriptionId, archivedFamily: row.archivedFamily, recipientUserId: row.recipientUserId,
      canEdit: view === 'individual' && row.canEdit !== false,
    })),
    schedules: { subscriptions: dashboard.subscriptions, plans: dashboard.plans, loans: dashboard.loans },
  }
}

export function ajoPendingPayments(snapshot, end, now = new Date()) {
  const start = ajoDate(now)
  const payments = snapshot.accounts.filter((account) => isCreditAccount(account.type)).flatMap((account) => {
    const status = cardPaymentStatus(account, now)
    if (!status) return [{ name: account.name, amount: null, dueDate: account.paymentDueDate || null, kind: 'card', accountId: account.id }]
    if (account.paymentDueDate > end || status.remaining <= 0) return []
    return [{ name: account.name, amount: status.remaining, dueDate: account.paymentDueDate, kind: 'card', accountId: account.id }]
  })
  const cursor = new Date(`${start.slice(0, 7)}-01T12:00:00`)
  while (ajoDate(cursor).slice(0, 7) <= end.slice(0, 7)) {
    const events = calendarEvents(ajoDate(cursor).slice(0, 7), { accounts: [], ...snapshot.schedules })
    for (const event of events) {
      if (event.date < start || event.date > end || (event.kind === 'loan' && event.loanType === 'me_deben')) continue
      const field = event.kind === 'subscription' ? 'subscriptionId' : event.kind === 'plan' ? 'planId' : 'loanId'
      const recorded = event.kind === 'loan' ? 0 : sum(snapshot.movements.filter((row) =>
        Number(row[field]) === Number(event[field]) && row.date === event.date), 'amount')
      const remaining = amount(event.amount) == null ? null : Math.max(0, (cents(event.amount) - cents(recorded)) / 100)
      if (remaining === 0) continue
      payments.push({ name: event.label, amount: remaining, dueDate: event.date, kind: event.kind, reference: Boolean(event.reference) })
    }
    cursor.setMonth(cursor.getMonth() + 1)
  }
  // Overdue loan commitments still affect the available balance.
  for (const loan of snapshot.loans) {
    if (loan.type === 'debo' && loan.remaining > 0 && loan.commitmentDate && loan.commitmentDate < start) {
      payments.push({ name: loan.name, amount: loan.remaining, dueDate: loan.commitmentDate, kind: 'loan' })
    }
  }
  return payments.sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')))
}

function projectionPendingData(snapshot, accounts) {
  return [
    ...(!accounts.length ? ['No hay cuentas de efectivo o débito con las que estimar el saldo.'] : []),
    ...accounts.filter((row) => row.available == null).map((row) => `${row.name}: saldo pendiente.`),
    ...snapshot.accounts.filter((row) => isCreditAccount(row.type) && (!row.paymentDueDate || row.paymentToAvoidInterest == null))
      .map((row) => `${row.name}: fecha o importe de pago pendiente.`),
    ...snapshot.loans.filter((row) => row.type === 'debo' && (row.remaining == null || (row.remaining > 0 && !row.commitmentDate)))
      .map((row) => `${row.name}: importe o fecha compromiso pendiente.`),
    ...snapshot.schedules.subscriptions.filter((row) => String(row.status).toLowerCase() === 'activa'
      && (!row.billingDay || row.cost == null || !row.startDate))
      .map((row) => `${row.name}: importe o fecha de cobro pendiente.`),
    ...snapshot.plans.filter((row) => row.scheduleEnabled !== false && !row.completed && !row.configured)
      .map((row) => `${row.name}: configura la aportación y su fecha.`),
  ]
}

function periodFromText(text, now, previous) {
  if (text.includes('quincena anterior') || text.includes('quincena pasada')) return ajoFortnights(now).previous
  if (text.includes('quincena')) return {
    start: ajoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() <= 15 ? 1 : 16)), end: ajoDate(now),
  }
  if (/mes (pasado|anterior)/.test(text)) return {
    start: ajoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
    end: ajoDate(new Date(now.getFullYear(), now.getMonth(), 0)),
  }
  if (/este mes|mes actual/.test(text)) return {
    start: ajoDate(new Date(now.getFullYear(), now.getMonth(), 1)), end: ajoDate(now),
  }
  if (previous) {
    const start = requiredDate(previous.start, 'El inicio del periodo')
    const end = requiredDate(previous.end, 'El fin del periodo')
    if (start > end) throw invalid('El periodo no es válido.')
    return { start, end }
  }
  return null
}

export function compareAjoFortnights(snapshot, now, accountId = null) {
  const periods = ajoFortnights(now)
  const expenses = snapshot.movements.filter((row) => isExpense(row) && (!accountId || Number(row.originAccountId) === Number(accountId)))
  const within = (period) => expenses.filter((row) => row.date >= period.start && row.date <= period.end)
  const current = within(periods.current)
  const previous = within(periods.previous)
  const names = [...new Set([...current, ...previous].map((row) => row.category || 'Sin categoría'))]
  const categories = names.map((name) => {
    const currentAmount = sum(current.filter((row) => (row.category || 'Sin categoría') === name), 'amount')
    const previousAmount = sum(previous.filter((row) => (row.category || 'Sin categoría') === name), 'amount')
    return { name, current: currentAmount, previous: previousAmount, change: (cents(currentAmount) - cents(previousAmount)) / 100 }
  }).sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
  const currentTotal = sum(current, 'amount')
  const previousTotal = sum(previous, 'amount')
  return {
    periods, currentTotal, previousTotal, previousCount: previous.length, currentCount: current.length,
    previousState: !previous.length ? 'no-records' : previousTotal === 0 ? 'zero' : 'recorded',
    percentageChange: previousTotal > 0 ? Math.round((currentTotal - previousTotal) / previousTotal * 10000) / 100 : null,
    categories: categories.slice(0, 5), movements: [...current, ...previous],
  }
}

export function answerAjoFinance(snapshot, input, intent, now = new Date()) {
  const text = normalizeAjoText(input.message)
  const old = input.context || {}
  const clearAccount = /todas (?:mis |las )?cuentas|en total|todo mi dinero|cuanto dinero tengo|^mis cuentas(?: familiares)?$/.test(text)
  const words = text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/)
  const matches = snapshot.accounts.filter(({ name }) =>
    ` ${words.join(' ')} `.includes(` ${normalizeAjoText(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `))
  const partial = matches.length ? matches : snapshot.accounts.filter(({ name }) =>
    normalizeAjoText(name).split(/\s+/).some((word) => word.length > 3
      && !['cuenta', 'cuentas', 'tarjeta', 'tarjetas'].includes(word) && words.includes(word)))
  const requestedId = input.accountId ?? (clearAccount ? null : old.accountId)
  let account = requestedId ? snapshot.accounts.find((row) => Number(row.id) === positiveId(requestedId, 'La cuenta')) : null
  if (requestedId && !account) throw invalid('La cuenta no está disponible para tu usuario.', 404)
  if (partial.length === 1 && input.accountId == null) account = partial[0]
  const period = periodFromText(text, now, old.period)
  const context = { view: snapshot.view, accountId: account?.id || null, period, intent }
  if (old.movementId) context.movementId = positiveId(old.movementId, 'El movimiento')
  if (partial.length > 1 && input.accountId == null) return {
    intent: 'account-choice', accountOptions: partial.map(({ id, name }) => ({ id, name })),
    resume: { message: input.message, action: intent }, context,
    message: 'Hay varias cuentas que coinciden. Elige la que quieres consultar.',
  }
  if (intent === 'balance' && !account && !clearAccount && /\ben\s+\S+/.test(text)) return {
    intent: 'account-choice', accountOptions: snapshot.accounts.map(({ id, name }) => ({ id, name })),
    resume: { message: '', action: intent }, context, message: 'No identifiqué esa cuenta. Elige una de las cuentas disponibles.',
  }
  const actions = [navigation('Ver movimientos', 'movements', { accountId: account?.id, view: snapshot.view, period })]
  const selected = account ? [account] : snapshot.accounts
  const breakdown = selected.map((row) => ({
    id: row.id, name: row.name, type: row.type, available: isMoneyAccount(row.type) ? row.available : null,
    creditAvailable: isCreditAccount(row.type) ? row.available : null,
    debt: isCreditAccount(row.type) && row.available != null && row.total != null
      ? Math.max(0, (cents(row.total) - cents(row.available)) / 100) : null,
    canEdit: row.canEdit,
  }))
  const finish = (result) => ({ ...result, context, actions: result.actions || actions, view: snapshot.view })
  if (intent === 'payment') {
    if (snapshot.view === 'family') throw invalid('La vista familiar es de solo consulta.', 403)
    if (!account) return finish({
      intent: 'account-choice', accountOptions: snapshot.accounts.filter((row) => isCreditAccount(row.type)).map(({ id, name }) => ({ id, name })),
      resume: { message: '', action: intent }, message: '¿A qué tarjeta quieres registrar un pago?',
    })
    if (!isCreditAccount(account.type)) throw invalid('Selecciona una tarjeta de crédito para registrar el pago.')
    const status = cardPaymentStatus(account, now)
    if (!status || status.remaining <= 0) throw invalid('No hay un pago pendiente con fecha e importe registrados para esta tarjeta.', 409)
    return finish({
      intent, message: 'Vista previa de pago: se descontará el importe de tu cuenta de origen y se abonará a la tarjeta. Revisa y confirma.',
      destinationAccountId: account.id, accountName: account.name,
      accounts: snapshot.accounts.filter((row) => isMoneyAccount(row.type)),
      drafts: [{ operation: 'transfer', amount: status.remaining.toFixed(2), date: ajoDate(now), originAccountId: '',
        destinationAccountId: account.id, description: `Pago a ${account.name}` }],
    })
  }
  if (intent === 'balance') {
    const known = selected.filter((row) => row.available != null)
    const summary = calculateAccountSummary(known, ajoDate(now).slice(0, 7), 'month', now)
    const incompleteCash = selected.some((row) => isMoneyAccount(row.type) && row.available == null)
    return finish({
      intent, accounts: breakdown, available: incompleteCash ? null : summary.available,
      knownAvailable: summary.available,
      savings: total(snapshot.plans, 'saved'),
      creditAvailable: total(breakdown.filter((row) => isCreditAccount(row.type)), 'creditAvailable'),
      debt: total(breakdown.filter((row) => isCreditAccount(row.type)), 'debt'),
      message: `${snapshot.view === 'family' ? 'Vista familiar de solo consulta. ' : ''}El efectivo y débito se muestran separados del ahorro apartado, la deuda y el crédito disponible. Los datos faltantes quedan pendientes.`,
      actions: [...(account ? [navigation('Ver cuenta', 'account', { accountId: account.id, view: snapshot.view })] : []),
        ...actions, navigation('Crear meta', 'create-goal')],
    })
  }
  if (intent === 'explain') {
    const comparison = compareAjoFortnights(snapshot, now, account?.id)
    context.period = comparison.periods.current
    const { current, previous } = comparison.periods
    const difference = (cents(comparison.currentTotal) - cents(comparison.previousTotal)) / 100
    const commentary = `Del ${current.start} al ${current.end} llevas ${displayMoney(comparison.currentTotal)} en gastos registrados. `
      + (!comparison.currentCount ? 'Aún no hay gastos registrados en este periodo. ' : '')
      + (comparison.previousState === 'no-records'
        ? `No hay registros del ${previous.start} al ${previous.end}; faltan datos para comparar.`
        : comparison.previousState === 'zero'
          ? `Del ${previous.start} al ${previous.end} los registros suman $0; no corresponde calcular crecimiento porcentual.`
          : `Frente al ${previous.start}–${previous.end}, ${difference === 0 ? 'el gasto es igual'
            : `registraste ${displayMoney(Math.abs(difference))} ${difference > 0 ? 'más' : 'menos'}`}.`)
    return finish({
      intent, ...comparison, commentary,
      actions: [navigation('Ver movimientos', 'movements', { accountId: account?.id, view: snapshot.view, period: context.period })],
      message: `Comparé el mismo número de días de cada quincena.${comparison.previousState === 'no-records'
        ? ' No hay registros en la quincena anterior; no calculé un porcentaje.' : comparison.previousState === 'zero'
          ? ' La quincena anterior tiene registros por $0; no calculé un porcentaje.' : ''}`,
    })
  }
  if (['search', 'spending', 'largest', 'review'].includes(intent)) {
    const rawThreshold = /(?:mas de|mayor(?:es)? a|arriba de)\s*\$?\s*([\d,]+(?:\.\d{1,2})?)/.exec(text)
    const refining = /^solo\b|esa cuenta|el gasto mas grande|el mayor gasto/.test(text)
    const threshold = rawThreshold ? Number(rawThreshold[1].replaceAll(',', '')) : refining ? amount(old.amountGreaterThan) : null
    const transfer = intent === 'search' && (/transferencias?/.test(text) || (refining && old.transfer === true))
    Object.assign(context, { amountGreaterThan: threshold, transfer })
    const activePeriod = period || (intent === 'review' ? periodFromText('este mes', now)
      : intent !== 'search' ? periodFromText('quincena', now) : null)
    context.period = activePeriod
    let rows = snapshot.movements.filter((row) => (!account
      || Number(row.originAccountId) === Number(account.id) || Number(row.destinationAccountId) === Number(account.id))
      && (!activePeriod || (row.date >= activePeriod.start && row.date <= activePeriod.end))
      && (threshold == null || Number(row.amount) > threshold)
      && (!transfer || (row.originAccountId && row.destinationAccountId)))
    const reviewRows = intent === 'review' ? rows : []
    if (intent !== 'search' && intent !== 'review') rows = rows.filter(isExpense)
    const query = !account && !activePeriod && threshold == null && !transfer && intent === 'search'
      ? text.replace(/\b(busca|buscar|movimientos?|muestra|muestrame)\b/g, '').trim() : ''
    if (query) rows = rows.filter((row) => normalizeAjoText(`${row.description || ''} ${row.category || ''} ${row.originAccount || ''} ${row.destinationAccount || ''}`).includes(query))
    if (!text && intent === 'search') return finish({ intent, movements: [], missingFields: ['query'], message: '¿Qué movimiento buscas?' })
    const overallTotal = total(rows, 'amount')
    const count = rows.length
    rows = intent === 'largest' ? rows.sort((a, b) => b.amount - a.amount).slice(0, 1) : rows
    if (intent === 'largest' && rows.length) context.movementId = rows[0].id
    let review
    if (intent === 'review') {
      const expenses = reviewRows.filter(isExpense)
      const income = reviewRows.filter((row) => !row.archivedFamily && !row.recipientUserId && !row.loanId && !row.planId
        && !row.originAccountId && row.destinationAccountId)
      const spending = sum(expenses, 'amount')
      const earnings = sum(income, 'amount')
      const unclassified = expenses.filter((row) => !row.categoryId && !row.category)
      const largest = [...expenses].sort((a, b) => Number(b.amount) - Number(a.amount))[0]
      review = {
        income: earnings, expenses: spending, net: (cents(earnings) - cents(spending)) / 100,
        unclassifiedCount: unclassified.length,
        commentary: !reviewRows.length ? 'No hay movimientos registrados en este periodo; no significa que tus ingresos o gastos reales sean cero.'
          : `Registraste ${displayMoney(earnings)} en ingresos y ${displayMoney(spending)} en gastos. `
            + (spending > earnings ? 'Los gastos registrados superan los ingresos registrados. ' : 'Los gastos registrados no superan los ingresos registrados. ')
            + (largest ? `El gasto más grande fue de ${displayMoney(largest.amount)} (${largest.category || 'Sin categoría'}). ` : '')
            + (unclassified.length ? `Hay ${unclassified.length} gasto(s) sin categoría; clasificarlos hará más preciso tu resumen. ` : '')
            + 'Las transferencias, pagos a tarjetas, ahorro y préstamos no se cuentan como ingresos o gastos ordinarios. Este resumen no equivale a tu saldo disponible.',
      }
    }
    return finish({
      intent, movements: rows, total: overallTotal, count, period: activePeriod, accountName: account?.name, ...(review ? { review } : {}),
      actions: [navigation('Ver movimientos', 'movements', { accountId: account?.id, view: snapshot.view, period: activePeriod })],
      message: intent === 'largest' ? (rows.length ? 'Este es el gasto más grande del periodo consultado.' : 'No hay gastos registrados en ese periodo.')
        : `${count} movimiento(s)${account ? ` en ${account.name}` : ''}${activePeriod ? ` del ${activePeriod.start} al ${activePeriod.end}` : ''}.`,
    })
  }
  if (intent === 'payments') return finish({
    intent, payments: ajoPendingPayments(snapshot, ajoDate(new Date(now.getFullYear(), now.getMonth() + 1, now.getDate())), now),
    pendingData: projectionPendingData(snapshot, snapshot.accounts.filter((row) => isMoneyAccount(row.type))),
    message: 'Próximos compromisos registrados y pagos vencidos conocidos; los abonos y confirmaciones de tarjeta ya están descontados.',
    actions: [navigation('Ver próximos pagos', 'movements', { view: snapshot.view })],
  })
  if (intent === 'debts') return finish({ intent, loans: snapshot.loans, accounts: breakdown.filter((row) => isCreditAccount(row.type)),
    message: 'Deuda de tarjetas y préstamos, separada del dinero disponible.', actions: [navigation('Ver deudas', 'debts', { view: snapshot.view })] })
  if (intent === 'goals') return finish({ intent, plans: snapshot.plans, message: 'Estas son tus metas y las aportaciones registradas.',
    actions: [navigation('Ver metas', 'goals', { view: snapshot.view }), navigation('Crear meta', 'create-goal')] })
  if (intent === 'afford') {
    const aside = parseAjoAmounts(input.message.replace(/\b(?:hasta|al|para|el)\s+(?:d[ií]a\s+)?\d{1,2}\b/gi, ''))[0]?.amount
    const day = /\b(?:hasta|al|para|el)\s+(?:dia\s+)?(\d{1,2})\b/.exec(text)
    let end = parseAjoGoalDate(input.message, now)
    if (!end && day && Number(day[1]) >= 1 && Number(day[1]) <= 31) {
      const target = new Date(now.getFullYear(), now.getMonth(), Number(day[1]))
      if (ajoDate(target) < ajoDate(now)) target.setMonth(target.getMonth() + 1)
      if (target.getDate() === Number(day[1])) end = ajoDate(target)
    }
    if (!aside || !end) return finish({ intent, message: '¿Cuánto quieres apartar y hasta qué fecha calculamos?', missingFields: ['amount', 'date'] })
    if (end < ajoDate(now) || end > ajoDate(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()))) {
      throw invalid('Elige una fecha entre hoy y los próximos doce meses.')
    }
    const moneyAccounts = selected.filter((row) => isMoneyAccount(row.type))
    const available = total(moneyAccounts, 'available')
    const payments = ajoPendingPayments(snapshot, end, now)
    const pending = total(payments, 'amount')
    const pendingData = projectionPendingData(snapshot, moneyAccounts)
    const incomplete = pendingData.length > 0 || available == null || pending == null || payments.some((row) => row.reference)
    return finish({
      intent, available, accounts: moneyAccounts.map(({ id, name, available }) => ({ id, name, available })),
      setAside: amount(aside), period: { start: ajoDate(now), end }, payments, pendingData,
      estimatedRemaining: incomplete ? null : (cents(available) - cents(pending) - cents(aside)) / 100,
      message: incomplete ? 'Hay saldos, importes o fechas pendientes. No puedo dar un saldo estimado completo; revisa los datos considerados.'
        : 'Estimación con estas cuentas y compromisos registrados. No incluye gastos futuros que no hayas registrado.',
    })
  }
  throw invalid('La consulta financiera no es válida.')
}

export async function queryAjoFinance(userId, input, intent, now = new Date()) {
  const text = normalizeAjoText(input.message)
  const view = /familia|compartidas/.test(text) ? 'family' : /individual|solo mias/.test(text) ? 'individual'
    : input.view || input.context?.view || 'individual'
  const snapshot = await loadAjoSnapshot(userId, view, now)
  return answerAjoFinance(snapshot, input, intent, now)
}

export function buildAjoSuggestion(snapshot, now = new Date()) {
  const suggestion = (kind, message, evidence, action) => ({
    id: createHash('sha256').update(JSON.stringify({ kind, message, evidence, action })).digest('hex'),
    kind, message, evidence, action: { ...action, view: 'individual', resetContext: true },
  })
  const end = ajoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 15))
  const payments = ajoPendingPayments(snapshot, end, now)
  const cash = total(snapshot.accounts.filter((row) => isMoneyAccount(row.type)), 'available')
  let running = 0
  for (const payment of payments) {
    running += cents(payment.amount ?? 0)
    if (cash != null && payment.amount != null && running > cents(cash)) return suggestion('payment',
      'El saldo registrado quizá no cubra tus próximos pagos.',
      `${payment.name}: ${displayMoney(payment.amount)} · ${payment.dueDate}. Disponible: ${displayMoney(cash)}. Compromisos acumulados: ${displayMoney(running / 100)}.`,
      payment.kind === 'card' ? { type: 'payment', accountId: payment.accountId, label: 'Registrar pago' }
        : navigation('Ver próximos pagos', 'movements'))
  }
  const comparison = compareAjoFortnights(snapshot, now)
  if (comparison.previousTotal > 0 && comparison.percentageChange >= 25) return suggestion('spending',
    'Tus gastos registrados aumentaron respecto a la quincena anterior.',
    `${displayMoney(comparison.currentTotal)} frente a ${displayMoney(comparison.previousTotal)} en periodos de igual duración.`,
    { type: 'query', action: 'explain', label: 'Comparar quincenas' })
  const unclassified = snapshot.movements.find((row) => isExpense(row) && !row.categoryId && !row.subscriptionId && row.canEdit)
  if (unclassified) return suggestion('classification',
    `Tienes un gasto de ${displayMoney(unclassified.amount)} sin categoría. ¿Lo clasificamos para que tu resumen sea más preciso?`,
    `${unclassified.originAccount} · ${unclassified.date}`,
    { type: 'classify', movementId: unclassified.id, label: 'Clasificar gasto' })
  const plan = snapshot.plans.find((row) => !row.completed && (!row.configured || !row.nextContributionDate || row.nextContributionDate <= ajoDate(now)))
  if (plan) return suggestion('goal', 'Una meta requiere revisar su aportación.',
    `${plan.name} · falta ${plan.remaining == null ? 'un importe pendiente' : displayMoney(plan.remaining)}.`,
    navigation('Ver metas', 'goals'))
  const incomplete = snapshot.accounts.find((row) => row.available == null || (isCreditAccount(row.type)
    && (row.total == null || !row.paymentDueDate || row.paymentToAvoidInterest == null)))
  if (incomplete) return suggestion('missing', 'Completa el saldo o los datos de pago de una cuenta para obtener estimaciones confiables.',
    incomplete.name, navigation('Ver cuenta', 'account', { accountId: incomplete.id }))
  const undatedLoan = snapshot.loans.find((row) => row.remaining > 0 && !row.commitmentDate)
  if (undatedLoan) return suggestion('missing', 'Completa la fecha compromiso de una deuda.',
    undatedLoan.name, navigation('Ver deudas', 'debts'))
  const undatedSubscription = snapshot.schedules.subscriptions.find((row) => String(row.status).toLowerCase() === 'activa'
    && (!row.billingDay || !row.startDate || row.cost == null))
  if (undatedSubscription) return suggestion('missing', 'Completa el importe y las fechas de cobro de una suscripción.',
    undatedSubscription.name, navigation('Ver suscripciones', 'subscriptions'))
  if (!snapshot.accounts.length) return suggestion('missing', 'Agrega una cuenta y su saldo actual para empezar.',
    'No hay cuentas registradas.', navigation('Agregar cuenta', 'accounts'))
  return suggestion('healthy', 'Los datos registrados no muestran alertas prioritarias.',
    `${snapshot.accounts.length} cuenta(s) revisadas · próximos 15 días · ${ajoDate(now)}.`,
    navigation('Ver próximos pagos', 'movements'))
}

export async function getAjoSuggestion(userId, now = new Date()) {
  return buildAjoSuggestion(await loadAjoSnapshot(userId, 'individual', now), now)
}

export async function previewAjoClassification(userId, movementId) {
  const id = positiveId(movementId, 'El movimiento')
  const [rows] = await pool.execute(
    `SELECT m.id, m.monto AS amount, DATE_FORMAT(m.fecha, '%Y-%m-%d') AS date,
            c.nombre AS accountName, m.id_categoria AS categoryId
     FROM movimiento m INNER JOIN cuenta c ON c.id = m.id_cuenta_origen AND c.id_usuario = m.id_usuario
     WHERE m.id = ? AND m.id_usuario = ? AND m.archivo_familiar IS NULL
       AND m.id_cuenta_destino IS NULL AND m.id_prestamo IS NULL
       AND m.id_plan_futuro IS NULL AND m.id_suscripcion IS NULL`, [id, userId],
  )
  if (!rows.length) throw invalid('No se encontró un gasto editable de tu usuario.', 404)
  if (rows[0].categoryId != null) throw invalid('Este gasto ya tiene categoría. Actualiza la conversación.', 409)
  const categories = (await getCategoriesForUser(userId)).filter((row) => row.type === 'gasto').map(({ id, name }) => ({ id, name }))
  return { intent: 'classify', movement: rows[0], categories, message: 'Vista previa: solo cambiará la categoría. El importe y el saldo no cambian. Elige una categoría y confirma.' }
}
