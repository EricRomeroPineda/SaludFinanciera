const monthNames = new Map([
  ['enero', 0], ['febrero', 1], ['marzo', 2], ['abril', 3], ['mayo', 4], ['junio', 5],
  ['julio', 6], ['agosto', 7], ['septiembre', 8], ['octubre', 9], ['noviembre', 10],
  ['diciembre', 11],
])

export function normalizeAjoText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

export function parseAjoAmounts(text) {
  const source = String(text || '')
  const searchable = source
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, (value) => ' '.repeat(value.length))
    .replace(/\b(?:el\s+)?\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+20\d{2})?\b/gi,
      (value) => ' '.repeat(value.length))
  const matches = [...searchable.matchAll(/(?:\$\s*)?(\d[\d,]*(?:\.\d{1,2})?)(?:\s*(?:pesos?|mxn))?/gi)]
  return matches.map((match, index) => {
    const end = matches[index + 1]?.index ?? source.length
    const amount = match[1].replaceAll(',', '')
    const description = source.slice(match.index + match[0].length, end)
      .replace(/^\s*(?:en|de|por|para)\s+/i, '')
      .replace(/\s+y\s*$/i, '')
      .replace(/^[,.;:\s]+|[,.;:\s]+$/g, '')
      .replace(/^(?:el|la|los|las|un|una)\s+/i, '')
      .trim()
    return { amount, description: description.slice(0, 150) }
  }).filter(({ amount }) => Number(amount) > 0)
}

export function parseAjoDate(text, now = new Date()) {
  const input = normalizeAjoText(text)
  if (/\bayer\b/.test(input)) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    return date.toISOString().slice(0, 10)
  }
  const exact = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(input)
  if (exact) return validDate(Number(exact[1]), Number(exact[2]) - 1, Number(exact[3]))
  const dated = /\b(?:el\s+)?(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+(20\d{2}))?\b/.exec(input)
  if (dated) return validDate(Number(dated[3] || now.getFullYear()), monthNames.get(dated[2]), Number(dated[1]))
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function parseAjoGoalDate(text, now = new Date()) {
  const input = normalizeAjoText(text)
  const exact = /\b(?:el\s+)?(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+(20\d{2}))?\b/.exec(input)
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(input)
  if (iso) return validDate(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  if (exact) return validDate(Number(exact[3] || now.getFullYear()), monthNames.get(exact[2]), Number(exact[1]))
  return null
}

function validDate(year, month, day) {
  const date = new Date(year, month, day)
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const actionIntents = new Set(['expense', 'explain', 'search', 'afford', 'receipt', 'goal', 'subscriptions',
  'balance', 'spending', 'largest', 'payments', 'debts', 'goals', 'classify', 'payment', 'review'])

export function detectAjoIntent(text, action = '') {
  if (actionIntents.has(action)) return action
  const input = normalizeAjoText(text)
  if (/\b(como ves|como van|como estan|revisa|revisar|analiza|analizar|resumen|balance del mes)\b/.test(input)
    && /\b(registros?|movimientos?|finanzas|mes|gastos?)\b/.test(input)) return 'review'
  if (/\b(clasificar|clasifica|categorizar|categoria para)\b/.test(input)) return 'classify'
  if (/\b(registrar pago|pagar tarjeta|abonar a)\b/.test(input)) return 'payment'
  if (/\b(gasto mas grande|mayor gasto|gaste mas|gasto mayor)\b/.test(input)) return 'largest'
  if (/\b(alcanza|me queda|hasta el dia|apartar|aparto)\b/.test(input)) return 'afford'
  if (/\b(cuanto (?:dinero )?(?:tengo|hay)|saldos?|dinero tengo|mis cuentas|dinero disponible)\b/.test(input)) return 'balance'
  if (/\b(cuanto (?:gaste|gastamos)|gastos? de esa cuenta|gastado|gaste de)\b/.test(input)) return 'spending'
  if (/\b(gaste|gastamos|registrar gasto|anotar gasto)\b/.test(input)) return 'expense'
  if (/\b(proximos pagos|pagos pendientes|vencimientos|que debo pagar)\b/.test(input)) return 'payments'
  if (/\b(mis deudas|cuanto debo|me deben|prestamos)\b/.test(input)) return 'debts'
  if (/\b(mis metas|ver metas|como van mis metas|mis ahorros|ahorro apartado)\b/.test(input)) return 'goals'
  if (/\b(ticket|recibo|nota de compra)\b/.test(input)) return 'receipt'
  if (/\b(suscripci[oó]n|recurrente|repetid[oa]s|cada mes|cobros)\b/.test(input)) return 'subscriptions'
  if (/\b(meta|ahorrar|juntar|reunir)\b/.test(input)) return 'goal'
  if (/\b(busca|buscar|movimientos?|transferencias?|del mes pasado|bbva)\b/.test(input)) return 'search'
  if (/\b(quincena|comparar)\b/.test(input)) return 'explain'
  if (/\b(gastos? de|gastos? del|movimientos?)\b/.test(input)) return 'search'
  if (parseAjoAmounts(text).length) return 'expense'
  return null
}
