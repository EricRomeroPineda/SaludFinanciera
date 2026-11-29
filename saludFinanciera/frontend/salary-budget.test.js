import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

registerHooks({
  load(url, context, next) {
    if (url.endsWith('.css?inline')) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})
const components = new Map()
globalThis.customElements = { define: (name, component) => components.set(name, component) }
await import('./salud-financiera.js')
const finance = components.get('salud-financiera').prototype
const calculator = components.get('salary-budget-form').prototype
const methods = (prototype) => Object.fromEntries(Object.getOwnPropertyNames(prototype)
  .filter((name) => typeof prototype[name] === 'function').map((name) => [name, prototype[name]]))
function text(value) {
  if (Array.isArray(value)) return value.map(text).join('')
  if (value?.strings) return value.strings.reduce((output, part, index) => output + part + text(value.values[index]), '')
  if (value?.values) return text(value.values)
  return value == null || typeof value === 'function' ? '' : String(value)
}
const dashboard = {
  categories: [{ id: 9, name: 'Nómina', type: 'ingreso' }, { id: 10, name: 'Venta', type: 'ingreso' }],
  accounts: [], plans: [], loans: [], subscriptions: [],
}

test('salary income asks about calculation but other categories and expenses do not', () => {
  const state = {
    ...methods(finance), dashboard, movementOperation: 'income', movementCategoryId: 9,
  }
  assert.match(text(state.renderMovementForm()), /<salary-budget-form/)
  state.movementCategoryId = 10
  assert.doesNotMatch(text(state.renderMovementForm()), /<salary-budget-form/)
  state.movementCategoryId = 9
  state.movementOperation = 'expense'
  assert.doesNotMatch(text(state.renderMovementForm()), /<salary-budget-form/)
})

test('calculator requires a choice, supports refusal and restores editable saved percentages', () => {
  const state = { ...methods(calculator), choice: '', percentages: { needs: 50, wants: 30, savings: 20 }, amount: 1000 }
  assert.throws(() => state.getBudget(), /Indica si quieres/)
  state.choice = 'no'
  assert.equal(state.getBudget(), null)
  state.choice = 'yes'
  assert.deepEqual(state.getBudget(), { needs: 50, wants: 30, savings: 20 })
  assert.match(text(state.render()), /50 % a necesidades/)
  assert.match(text(state.render()), /\$500\.00/)
  state.percentages = { needs: 60, wants: 25, savings: 15 }
  assert.deepEqual(state.getBudget(), { needs: 60, wants: 25, savings: 15 })
  state.movement = { budgetNeeds: '55', budgetWants: '25', budgetSavings: '20' }
  state.willUpdate(new Map([['movement', undefined]]))
  assert.equal(state.choice, 'yes')
  assert.deepEqual(state.getBudget(), { needs: 55, wants: 25, savings: 20 })
  state.percentages.needs = '56'
  assert.throws(() => state.getBudget(), /sumar 100/)
  assert.match(text(state.render()), /role="alert"/)
})

test('saving requires the answer and sends either custom percentages or an explicit opt-out', async (t) => {
  t.mock.method(globalThis, 'FormData', function () {
    return new Map([['categoryId', '9'], ['amount', '1000'], ['destinationAccountId', '2'], ['date', '2026-11-29']])
  })
  let answer
  let payload
  let calls = 0
  const state = {
    ...methods(finance), dashboard, movementOperation: 'income',
    renderRoot: { querySelector: (selector) => selector === 'salary-budget-form'
      ? { getBudget: () => calculator.getBudget.call(answer) } : null },
    refreshDashboard: async () => {},
  }
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls++
    payload = JSON.parse(options.body)
    return new Response(JSON.stringify({ id: 42 }))
  })
  answer = { choice: '' }
  await state.handleSaveMovement({ preventDefault() {}, currentTarget: {} })
  assert.equal(calls, 0)
  assert.match(state.error, /Indica si quieres/)
  answer = { choice: 'yes', percentages: { needs: 60, wants: 25, savings: 15 } }
  await state.handleSaveMovement({ preventDefault() {}, currentTarget: {} })
  assert.deepEqual(payload.budget, answer.percentages)
  assert.equal(payload.operation, 'income')
  answer = { choice: 'no' }
  await state.handleSaveMovement({ preventDefault() {}, currentTarget: {} })
  assert.equal(payload.budget, null)
})

test('the last section of Panorama shows up to three saved distributions without altering actual savings', () => {
  const salaryBudgets = Array.from({ length: 4 }, (_, index) => ({
    id: index + 1, category: `Sueldo ${index + 1}`, amount: '1000', date: '2026-11-29',
    budgetNeeds: 60, budgetWants: 25, budgetSavings: 15,
  }))
  const state = {
    ...methods(finance), today: new Date(2026, 10, 29),
    dashboard: { ...dashboard, salaryBudgets, summary: {}, movements: [] },
  }
  const markup = text(state.renderOverview())
  assert.match(markup, /Necesidades \(60 %\): <strong>\$600\.00/)
  assert.match(markup, /Ahorro \(15 %\): <strong>\$150\.00/)
  assert.match(markup, /Sueldo 3/)
  assert.doesNotMatch(markup, /Sueldo 4/)
  assert.ok(markup.indexOf('Tus últimos ingresos') > markup.indexOf('suscripciones ·'))
  assert.match(markup, /Ahorro total<\/p>\s*<strong>\$0\.00/)
  state.dashboard.salaryBudgets = []
  assert.equal(state.renderSalaryBudgets(), '')
})
