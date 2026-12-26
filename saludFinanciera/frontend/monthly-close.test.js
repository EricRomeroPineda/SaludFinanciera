import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildFinancialClose } from '../monthly-close.js'

globalThis.customElements ||= { define() {} }
const { FinanceMonthlyClose } = await import('./monthly-close.js')
const text = (value) => Array.isArray(value) ? value.map(text).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + text(value.values[index]), '')
    : value == null || typeof value === 'function' ? '' : String(value)

test('historical months display only the frozen financial snapshot and the complete monthly ledger', () => {
  const component = new FinanceMonthlyClose()
  component.period = '2026-12'
  const close = buildFinancialClose([
    { entidad: 'account', datos: { id: 1, userId: 7, name: 'Cartera histórica', type: 'Efectivo', available: '80.00' } },
    { entidad: 'movement', datos: {
      id: 1, userId: 7, amount: '20.00', date: '2026-12-15 12:00:00', destinationAccountId: 1,
      description: 'Ingreso histórico',
    } },
  ], 7, '2026-12')
  const markup = text(component.renderClose({ status: 'closed', close, available: {
    movements: [{ id: 2, date: '2026-12-21', amount: '30.00', description: 'Ingreso retroactivo' }],
    activity: { income: '30.00', expenses: '0.00', investment: '0.00' },
  } }))
  assert.match(markup, /Panorama del periodo/)
  assert.match(markup, /Ingreso retroactivo/)
  assert.match(markup, /Margen de movimientos/)
  assert.match(markup, /Corte cerrado/)
  assert.match(markup, /Cartera histórica/)
  assert.match(markup, /\$80\.00/)
  assert.match(markup, /Ingreso histórico/)
  assert.match(markup, /Ahorro acumulado del año/)
  assert.match(markup, /Descargar corte completo/)
  assert.doesNotMatch(markup, /<slot>|Registrar abono|Confirmar pago manualmente/)
})

test('months without a real close never display current balances as historical facts', () => {
  const component = new FinanceMonthlyClose()
  component.period = '2025-12'
  component.dashboard = {
    accounts: [{ name: 'Cuenta actual secreta', available: '987654.00' }],
    activityByMonth: [{ month: '2025-12', income: '10.00', expenses: '2.00', investment: '1.00' }],
  }
  const markup = text(component.renderClose({ status: 'missing', trackingSince: '2026-12-26',
    available: { movements: [{ date: '2025-12-04', description: 'Movimiento de diciembre', amount: '10.00' }],
      activity: { income: '10.00', expenses: '2.00', investment: '1.00' } } }))
  assert.match(markup, /Sin corte histórico/)
  assert.match(markup, /No es un corte ni reconstruye saldos/)
  assert.match(markup, /\$10\.00/)
  assert.match(markup, /Movimiento de diciembre/)
  assert.match(markup, /Panorama del periodo/)
  assert.match(markup, /Margen de movimientos/)
  assert.match(markup, /Detalle de movimientos registrados/)
  assert.doesNotMatch(markup, /Cuenta actual secreta|987,654/)
  assert.match(text(component.renderClose({ status: 'live' })), /<slot>/)
})

test('older family views show each member’s surviving movements without historical balances', () => {
  const component = new FinanceMonthlyClose()
  component.period = '2026-11'
  component.resultKey = '2026-11|month|true'
  component.displayKey = component.resultKey
  component.familyView = true
  component.loading = false
  component.result = { status: 'family', members: [{ name: 'Integrante', status: 'missing',
    trackingSince: '2026-12-26', available: { movements: [
      { date: '2026-11-11', description: 'Movimiento familiar', amount: '15.00' },
    ], activity: { income: '15.00', expenses: '0.00', investment: '0.00' } } }] }
  const markup = text(component.render())
  assert.match(markup, /Integrante|Movimiento familiar/)
  assert.match(markup, /Movimiento familiar/)
  assert.doesNotMatch(markup, /<slot>|Saldo disponible al cierre/)
})

test('switching months does not show the old response under a new period', async (t) => {
  const pending = []
  t.mock.method(globalThis, 'fetch', (path) => new Promise((resolve) => pending.push({ path, resolve })))
  const component = new FinanceMonthlyClose()
  component.period = '2026-12'
  const first = component.load()
  component.period = '2027-01'
  assert.match(text(component.render()), /Consultando corte mensual/)
  const second = component.load()
  pending[1].resolve(new Response(JSON.stringify({ status: 'live' })))
  await second
  pending[0].resolve(new Response(JSON.stringify({ status: 'missing' })))
  await first
  assert.equal(component.result.status, 'live')
  assert.match(text(component.render()), /<slot>/)
  assert.ok(pending[1].path.includes('period=2027-01&scope=month'))
})

test('refreshing the same month keeps its panorama visible while newer data loads', async (t) => {
  let release
  t.mock.method(globalThis, 'fetch', () => new Promise((resolve) => { release = resolve }))
  const component = new FinanceMonthlyClose()
  component.period = '2026-11'
  component.resultKey = '2026-11|month|false'
  component.displayKey = component.resultKey
  component.loading = false
  component.result = { status: 'missing', trackingSince: '2026-12-26', available: {
    movements: [{ date: '2026-11-05', description: 'Movimiento anterior', amount: '10.00' }],
    activity: { income: '10.00', expenses: '0.00', investment: '0.00' },
  } }
  const refresh = component.load()
  assert.match(text(component.render()), /Movimiento anterior/)
  assert.doesNotMatch(text(component.render()), /Consultando corte mensual/)
  release(new Response(JSON.stringify({ status: 'missing', trackingSince: '2026-12-26', available: {
    movements: [{ date: '2026-11-09', description: 'Movimiento nuevo', amount: '20.00' }],
    activity: { income: '20.00', expenses: '0.00', investment: '0.00' },
  } })))
  await refresh
  assert.match(text(component.render()), /Movimiento nuevo/)
})

test('failed close queries expose errors instead of falling back to current balances', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    error: 'Falta instalar la migración 042.',
  }), { status: 503 }))
  const component = new FinanceMonthlyClose()
  component.period = '2026-12'
  await component.load()
  assert.match(text(component.render()), /Falta instalar la migración 042/)
  assert.doesNotMatch(text(component.render()), /<slot>/)
})
