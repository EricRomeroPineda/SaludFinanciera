import { pool } from '../../server/db.js'
import { isMoneyAccount } from '../account-types.js'
import { detectAjoIntent, normalizeAjoText, parseAjoAmounts, parseAjoDate, parseAjoGoalDate } from '../ajo.js'
import { queryAjoFinance, previewAjoClassification } from './ajo-finance.js'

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
  if (input.context != null && (typeof input.context !== 'object' || Array.isArray(input.context))) {
    throw invalid('El contexto de la conversación no es válido.')
  }
  const intent = detectAjoIntent(input.message, input.action)
    || (/esa cuenta|^solo\b/i.test(normalizeAjoText(input.message)) ? input.context?.intent : null)
  if (!intent) {
    return { intent: null, missingFields: ['intent'], message: '¿Quieres registrar un gasto, buscar movimientos, explicar tu quincena o planear una meta?' }
  }
  if ((input.view || input.context?.view) === 'family' && ['expense', 'payment', 'classify', 'goal', 'receipt'].includes(intent)) {
    throw invalid('La vista familiar es de solo consulta. Cambia a Individual para registrar o editar.', 403)
  }
  if (intent === 'expense') return expenseDrafts(userId, input.message, now)
  if (['balance', 'spending', 'largest', 'payments', 'debts', 'goals', 'explain', 'search', 'afford', 'payment', 'review'].includes(intent)) {
    return queryAjoFinance(userId, input, intent, now)
  }
  if (intent === 'classify') {
    const movementId = input.movementId || input.context?.movementId
    return movementId ? previewAjoClassification(userId, movementId) : {
      intent: null, message: '¿Qué gasto quieres clasificar? Busca el movimiento o consulta tu gasto más grande.',
      actions: [{ type: 'query', action: 'search', label: 'Buscar movimientos' }],
    }
  }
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
