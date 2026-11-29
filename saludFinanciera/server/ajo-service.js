import { pool } from '../../server/db.js'
import { isMoneyAccount } from '../account-types.js'
import { detectAjoIntent, normalizeAjoText, parseAjoAmounts, parseAjoDate, parseAjoGoalDate } from '../ajo.js'

function invalid(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode })
}

function money(value) {
  return Math.round(Number(value || 0) * 100) / 100
}

function currency(value) {
  return Number(value).toFixed(2)
}

function getExpenseDate(text, now) {
  return parseAjoDate(text, now)
}

function asDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
}

function addDays(date, days) {
  const result = new Date(date)
  result.setDate(result.getDate() + days)
  return result
}

function dateText(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

async function getAccountAndCategoryOptions(userId) {
  const [accounts] = await pool.execute(
    `SELECT id, nombre AS name, tipo AS type, disponible AS available
     FROM cuenta WHERE id_usuario = ? ORDER BY nombre, id`,
    [userId],
  )
  const [categories] = await pool.execute(
    `SELECT id, nombre AS name, tipo AS type FROM categorias
     WHERE id_usuario IS NULL OR id_usuario = ? ORDER BY id_usuario = ? DESC, nombre`,
    [userId, userId],
  )
  return {
    accounts: accounts.filter((account) => isMoneyAccount(account.type)),
    categories: categories.filter((category) => category.type === 'gasto'),
  }
}

function categoryFor(description, categories) {
  const text = normalizeAjoText(description)
  if (!text) return null
  return categories.find(({ name }) => {
    const category = normalizeAjoText(name)
    return category && (text.includes(category) || category.split(/\s+/).some((word) => word.length > 4 && text.includes(word)))
  })?.id ?? null
}

async function expenseDrafts(userId, text, now) {
  const { accounts, categories } = await getAccountAndCategoryOptions(userId)
  const matches = parseAjoAmounts(text)
  const date = getExpenseDate(text, now)
  const drafts = matches.map(({ amount, description }) => ({
    operation: 'expense',
    amount: currency(amount),
    description,
    date,
    originAccountId: null,
    categoryId: categoryFor(description, categories),
  }))
  const missing = []
  if (!drafts.length) missing.push('amount')
  if (accounts.length === 0) missing.push('account')
  if (drafts.length && accounts.length === 1) {
    for (const draft of drafts) draft.originAccountId = accounts[0].id
  }
  return {
    intent: 'expense',
    drafts,
    accounts,
    categories,
    missingFields: missing,
    message: drafts.length
      ? 'Revisa y completa tus borradores. Ajo no guardará nada hasta que confirmes.'
      : '¿Qué gastaste y cómo pagaste?',
  }
}

function getFortnight(now) {
  const day = now.getDate()
  const currentStart = new Date(now.getFullYear(), now.getMonth(), day <= 15 ? 1 : 16)
  const elapsedDays = day - currentStart.getDate() + 1
  let previousStart
  if (day <= 15) previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 16)
  else previousStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const previousPeriodDays = day <= 15
    ? new Date(previousStart.getFullYear(), previousStart.getMonth() + 1, 0).getDate() - 15
    : 15
  const comparisonDays = Math.min(elapsedDays, previousPeriodDays)
  const currentEnd = addDays(currentStart, comparisonDays - 1)
  const previousEnd = addDays(previousStart, comparisonDays - 1)
  return {
    current: { start: dateText(currentStart), end: dateText(currentEnd) },
    previous: { start: dateText(previousStart), end: dateText(previousEnd) },
  }
}

async function getPeriodTotals(userId, period) {
  const [rows] = await pool.execute(
    `SELECT COALESCE(cat.nombre, 'Sin categoría') AS category, SUM(m.monto) AS amount,
            COUNT(*) AS count, DATE_FORMAT(m.fecha, '%Y-%m-%d') AS date,
            m.id, m.descripcion AS description, origin.nombre AS account
     FROM movimiento m
     LEFT JOIN categorias cat ON cat.id = m.id_categoria
     LEFT JOIN cuenta origin ON origin.id = m.id_cuenta_origen AND origin.id_usuario = m.id_usuario
     WHERE m.id_usuario = ? AND m.archivo_familiar IS NULL AND m.id_prestamo IS NULL
       AND m.id_cuenta_origen IS NOT NULL AND m.id_cuenta_destino IS NULL
       AND m.id_plan_futuro IS NULL
       AND m.fecha >= ? AND m.fecha < DATE_ADD(?, INTERVAL 1 DAY)
     GROUP BY cat.nombre, DATE(m.fecha), m.id, m.descripcion, origin.nombre
     ORDER BY m.fecha DESC, m.id DESC`,
    [userId, period.start, period.end],
  )
  return rows
}

async function explainFortnight(userId, now) {
  const periods = getFortnight(now)
  const [current, previous] = await Promise.all([
    getPeriodTotals(userId, periods.current),
    getPeriodTotals(userId, periods.previous),
  ])
  const group = (rows) => rows.reduce((result, row) => {
    const key = row.category
    result[key] = (result[key] || 0) + Number(row.amount)
    return result
  }, {})
  const currentByCategory = group(current)
  const previousByCategory = group(previous)
  const categories = [...new Set([...Object.keys(currentByCategory), ...Object.keys(previousByCategory)])]
    .map((name) => ({
      name, current: money(currentByCategory[name]), previous: money(previousByCategory[name]),
      change: money((currentByCategory[name] || 0) - (previousByCategory[name] || 0)),
    }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
  const total = (rows) => money(rows.reduce((sum, row) => sum + Number(row.amount), 0))
  return {
    intent: 'explain',
    periods,
    currentTotal: total(current),
    previousTotal: total(previous),
    categories: categories.slice(0, 5),
    movements: current.map((row) => ({ id: row.id, description: row.description, category: row.category, amount: row.amount, date: row.date, account: row.account }))
      .concat(previous.map((row) => ({ id: row.id, description: row.description, category: row.category, amount: row.amount, date: row.date, account: row.account }))),
    message: 'Comparé los gastos registrados durante el mismo número de días de cada quincena.',
  }
}

function monthRangeFromText(text, now) {
  const input = normalizeAjoText(text)
  if (/\bmes pasado\b|\bmes anterior\b/.test(input)) {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const last = new Date(now.getFullYear(), now.getMonth(), 0)
    return { start: dateText(first), end: dateText(last), label: 'mes pasado' }
  }
  if (/\beste mes\b|\bmes actual\b/.test(input)) {
    return {
      start: dateText(new Date(now.getFullYear(), now.getMonth(), 1)),
      end: dateText(now),
      label: 'este mes',
    }
  }
  return null
}

async function searchMovements(userId, text, now) {
  if (!text.trim()) {
    return { intent: 'search', missingFields: ['query'], movements: [], message: '¿Qué movimiento buscas?' }
  }
  const filters = []
  const values = [userId]
  const amount = /(?:más de|mayor(?:es)? a|arriba de)\s*\$?\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text)
  if (amount) {
    filters.push('m.monto > ?')
    values.push(Number(amount[1].replaceAll(',', '')))
  }
  const range = monthRangeFromText(text, now)
  if (range) {
    filters.push('m.fecha >= ? AND m.fecha < DATE_ADD(?, INTERVAL 1 DAY)')
    values.push(range.start, range.end)
  }
  const { accounts } = await getAccountAndCategoryOptions(userId)
  const normalized = normalizeAjoText(text)
  const exactAccounts = accounts.filter(({ name }) => normalized.includes(normalizeAjoText(name)))
  const matchingAccounts = exactAccounts.length ? exactAccounts : accounts.filter(({ name }) => {
    const accountName = normalizeAjoText(name)
    return accountName.split(/\s+/).some((word) => word.length > 3 && normalized.includes(word))
  })
  const account = matchingAccounts.length === 1 ? matchingAccounts[0] : null
  if (matchingAccounts.length > 1) {
    return {
      intent: 'search',
      accountOptions: matchingAccounts.map(({ id, name }) => ({ id, name })),
      movements: [],
      message: 'Hay más de una cuenta que coincide. Elige cuál quieres usar para afinar la búsqueda.',
    }
  }
  if (account) {
    filters.push('(m.id_cuenta_origen = ? OR m.id_cuenta_destino = ?)')
    values.push(account.id, account.id)
  }
  const isTransfer = /\btransferencias?\b/i.test(normalized)
  if (isTransfer) filters.push('m.id_cuenta_origen IS NOT NULL AND m.id_cuenta_destino IS NOT NULL')
  const searchTerms = normalized.replace(/\b(transferencias?|movimientos?|buscar|busca|mas|de|del|mes|pasado|este|actual|solo|las|los|de|bbva)\b/g, ' ')
    .replace(/\b\d[\d,]*(?:\.\d+)?\b/g, ' ').trim()
  if (!filters.length && !searchTerms) {
    return { intent: 'search', missingFields: ['query'], movements: [], message: '¿Qué movimiento buscas?' }
  }
  if (searchTerms && !range && !amount && !account && !isTransfer) {
    filters.push('(LOWER(COALESCE(m.descripcion, \'\')) LIKE ? OR LOWER(COALESCE(cat.nombre, \'\')) LIKE ?)')
    values.push(`%${searchTerms}%`, `%${searchTerms}%`)
  }
  const where = filters.length ? ` AND ${filters.join(' AND ')}` : ''
  const [movements] = await pool.execute(
    `SELECT m.id, m.monto AS amount, DATE_FORMAT(m.fecha, '%Y-%m-%d') AS date,
            m.descripcion AS description, COALESCE(cat.nombre, 'Sin categoría') AS category,
            origin.nombre AS originAccount, destination.nombre AS destinationAccount
     FROM movimiento m
     LEFT JOIN categorias cat ON cat.id = m.id_categoria
     LEFT JOIN cuenta origin ON origin.id = m.id_cuenta_origen AND origin.id_usuario = m.id_usuario
     LEFT JOIN cuenta destination ON destination.id = m.id_cuenta_destino AND destination.id_usuario = m.id_usuario
     WHERE m.id_usuario = ? AND m.archivo_familiar IS NULL${where}
     ORDER BY m.fecha DESC, m.id DESC LIMIT 100`,
    values,
  )
  return {
    intent: 'search',
    filters: { amountGreaterThan: amount ? Number(amount[1].replaceAll(',', '')) : null, range, account: account?.name || null, transfer: isTransfer },
    movements,
    message: movements.length ? `Encontré ${movements.length} movimiento(s). Puedes afinar la búsqueda aquí mismo.` : 'No encontré movimientos con esos filtros. Prueba con otra frase.',
  }
}

function targetDateForDay(text, now) {
  const match = /\b(?:hasta|al|para|el)\s+(?:d[ií]a\s+)?(\d{1,2})\b/i.exec(text)
  if (!match) return null
  const day = Number(match[1])
  if (day < 1 || day > 31) return null
  let date = new Date(now.getFullYear(), now.getMonth(), day)
  if (date.getDate() !== day || date < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
    date = new Date(now.getFullYear(), now.getMonth() + 1, day)
  }
  if (date.getDate() !== day) date = new Date(now.getFullYear(), now.getMonth() + 2, 0)
  return dateText(date)
}

async function affordability(userId, text, now) {
  const amounts = parseAjoAmounts(text)
  const aside = amounts[0]?.amount || null
  const targetDate = targetDateForDay(text, now)
  const missingFields = []
  if (!aside) missingFields.push('amount')
  if (!targetDate) missingFields.push('date')
  if (missingFields.length) {
    return { intent: 'afford', missingFields, message: '¿Qué cantidad quieres apartar y hasta qué fecha calculamos?' }
  }
  const [accounts] = await pool.execute(
    `SELECT id, nombre AS name, tipo AS type, disponible AS available FROM cuenta WHERE id_usuario = ?`,
    [userId],
  )
  const eligible = accounts.filter((account) => isMoneyAccount(account.type))
  const available = money(eligible.reduce((sum, account) => sum + Number(account.available), 0))
  const [payments] = await pool.execute(
    `SELECT id, nombre AS name, pago_para_no_generar_intereses AS amount,
            DATE_FORMAT(fecha_limite_pago, '%Y-%m-%d') AS dueDate
     FROM cuenta
     WHERE id_usuario = ? AND tipo IN ('Tarjeta de crédito', 'Crédito')
       AND fecha_limite_pago >= ? AND fecha_limite_pago <= ?
       AND (fecha_pago_confirmado IS NULL OR fecha_pago_confirmado <> fecha_limite_pago)`,
    [userId, dateText(now), targetDate],
  )
  const pendingTotal = money(payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0))
  return {
    intent: 'afford',
    period: { start: dateText(now), end: targetDate },
    available: currency(available),
    setAside: currency(aside),
    payments: payments.map((payment) => ({ ...payment, amount: currency(payment.amount) })),
    estimatedRemaining: currency(available - pendingTotal - Number(aside)),
    message: 'Estimación con los saldos disponibles y pagos de tarjeta registrados con vencimiento dentro del periodo.',
  }
}

function fortnightCount(from, to) {
  const start = asDate(from)
  const end = asDate(to)
  if (!start || !end || end <= start) return 1
  let periods = 0
  for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
    if (date.getDate() === 1 || date.getDate() === 16) periods++
  }
  return Math.max(periods, 1)
}

async function goalPreview(text, now) {
  const amounts = parseAjoAmounts(text)
  const goal = amounts[0]?.amount
  const saved = amounts[1]?.amount || '0'
  const goalDate = parseAjoGoalDate(text, now)
  const missingFields = []
  if (!goal) missingFields.push('goal')
  if (!goalDate) missingFields.push('date')
  if (!goal || !goalDate) {
    return { intent: 'goal', missingFields, goal: goal || null, saved, message: !goalDate
      ? '¿Qué día exacto necesitas alcanzar tu meta? Indícame día, mes y año.'
      : '¿Cuánto quieres juntar y cuánto tienes ahorrado?' }
  }
  const remaining = Math.max(0, money(goal) - money(saved))
  const periods = fortnightCount(dateText(now), goalDate)
  return {
    intent: 'goal',
    goal: currency(goal),
    saved: currency(saved),
    remaining: currency(remaining),
    targetDate: goalDate,
    fortnights: periods,
    contributionPerFortnight: currency(remaining / periods),
    message: 'Esta es una propuesta editable; confirma la fecha y el importe antes de guardar la meta.',
  }
}

async function findSubscriptions(userId) {
  const [subscriptions] = await pool.execute(
    `SELECT id, nombre AS merchant, frecuencia AS periodicity, costo AS amount,
            DATE_FORMAT(fecha_inicio, '%Y-%m-%d') AS startDate, estatus AS status
     FROM suscripciones WHERE id_usuario = ? ORDER BY nombre, id`,
    [userId],
  )
  const [rows] = await pool.execute(
    `SELECT COALESCE(NULLIF(m.descripcion, ''), cat.nombre, 'Gasto sin descripción') AS merchant,
            m.monto AS amount, DATE_FORMAT(m.fecha, '%Y-%m-%d') AS date,
            m.id_suscripcion AS subscriptionId
     FROM movimiento m LEFT JOIN categorias cat ON cat.id = m.id_categoria
     WHERE m.id_usuario = ? AND m.archivo_familiar IS NULL
       AND m.id_cuenta_origen IS NOT NULL AND m.id_cuenta_destino IS NULL
       AND m.fecha >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
     ORDER BY m.fecha DESC`,
    [userId],
  )
  const groups = new Map()
  for (const row of rows) {
    if (row.subscriptionId) continue
    const key = `${normalizeAjoText(row.merchant)}:${money(row.amount)}`
    const group = groups.get(key) || { merchant: row.merchant, amount: currency(row.amount), dates: [] }
    group.dates.push(row.date)
    groups.set(key, group)
  }
  const candidates = [...groups.values()].filter((group) => group.dates.length >= 3).map((group) => {
    const dates = group.dates.map(asDate).sort((a, b) => a - b)
    const gaps = dates.slice(1).map((date, index) => Math.round((date - dates[index]) / 86400000))
    const average = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length
    const periodicity = average >= 25 && average <= 35 ? 'mensual'
      : average >= 80 && average <= 100 ? 'trimestral' : average >= 350 ? 'anual' : null
    return periodicity ? { merchant: group.merchant, amount: group.amount, periodicity, occurrences: dates.length } : null
  }).filter(Boolean)
  return { intent: 'subscriptions', subscriptions, candidates, message: 'Los cargos candidatos se basan en descripciones/ categorías e importes repetidos. Confirma antes de crear una suscripción.' }
}

export async function processAjoMessage(userId, input, now = new Date()) {
  if (typeof input.message !== 'string' || input.message.length > 4000) {
    throw invalid('El mensaje debe tener hasta 4,000 caracteres.')
  }
  const intent = detectAjoIntent(input.message, input.action)
  if (!intent) {
    return { intent: null, missingFields: ['intent'], message: '¿Quieres registrar un gasto, buscar movimientos, explicar tu quincena o planear una meta?' }
  }
  if (intent === 'expense') return expenseDrafts(userId, input.message, now)
  if (intent === 'explain') return explainFortnight(userId, now)
  if (intent === 'search') return searchMovements(userId, input.message, now)
  if (intent === 'afford') return affordability(userId, input.message, now)
  if (intent === 'goal') return goalPreview(input.message, now)
  if (intent === 'subscriptions') return findSubscriptions(userId)
  if (intent === 'receipt') {
    const { accounts, categories } = await getAccountAndCategoryOptions(userId)
    return {
      intent, missingFields: ['receipt-image'], accounts, categories,
      message: 'Selecciona un ticket. La app no enviará la imagen a Gemini; completa o corrige fecha, comercio e importe en el borrador antes de guardar.',
    }
  }
  throw invalid('La opción de Ajo no es válida.')
}

export function getAjoGeminiContext(result) {
  return {
    intent: result.intent || 'unknown',
    missingFields: (result.missingFields || []).filter((field) => ['amount', 'date', 'account', 'goal', 'receipt-image', 'intent'].includes(field)),
  }
}
