export function isSalaryCategory(name) {
  const normalized = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  return /(?:^| )(?:nomina|sueldo|salario|pago (?:de |del |por )?trabajo)(?: |$)/.test(normalized)
}

export function budgetPercentages(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Indica los tres porcentajes del presupuesto.')
  const percentages = ['needs', 'wants', 'savings'].map((key) => {
    const text = String(input[key] ?? '').trim()
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text) || Number(text) > 100) {
      throw new Error('Cada porcentaje debe estar entre 0 y 100, con hasta dos decimales.')
    }
    return Math.round(Number(text) * 100)
  })
  if (percentages.reduce((sum, value) => sum + value, 0) !== 10000) {
    throw new Error('Los porcentajes de necesidades, gustos y ahorro deben sumar 100 %.')
  }
  return { needs: percentages[0] / 100, wants: percentages[1] / 100, savings: percentages[2] / 100 }
}

export function calculateSalaryBudget(amount, input) {
  const percentages = budgetPercentages(input)
  const cents = Math.round(Number(amount) * 100)
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error('El monto del ingreso no es válido.')
  const parts = Object.entries(percentages).map(([key, percentage]) => {
    const exact = BigInt(cents) * BigInt(Math.round(percentage * 100))
    return { key, cents: Number(exact / 10000n), remainder: Number(exact % 10000n) }
  })
  let remainder = cents - parts.reduce((sum, part) => sum + part.cents, 0)
  for (const part of [...parts].sort((a, b) => b.remainder - a.remainder)) {
    if (remainder-- > 0) part.cents++
  }
  return Object.fromEntries(parts.map((part) => [part.key, part.cents / 100]))
}
