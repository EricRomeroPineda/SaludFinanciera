import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  detectAjoIntent,
  parseAjoAmounts,
  parseAjoDate,
  parseAjoGoalDate,
} from './ajo.js'

test('Ajo recognizes multiple editable expenses and does not lose their descriptions', () => {
  assert.deepEqual(parseAjoAmounts('Ayer gasté 350 en el súper y 80 en taxi'), [
    { amount: '350', description: 'súper' },
    { amount: '80', description: 'taxi' },
  ])
  assert.equal(detectAjoIntent('Gasté $200 en gasolina'), 'expense')
})

test('Ajo parses Mexican currency, natural dates and exact goal dates without treating dates as amounts', () => {
  assert.deepEqual(parseAjoAmounts('Quiero juntar $8,000 para el 15 de diciembre de 2026 y ya tengo $2,000'), [
    { amount: '8000', description: '15 de diciembre de 2026 y ya tengo' },
    { amount: '2000', description: '' },
  ])
  assert.equal(parseAjoGoalDate('Quiero juntar $8,000 para el 15 de diciembre de 2026'), '2026-12-15')
  assert.equal(parseAjoDate('Gasté 350 ayer', new Date('2026-11-29T12:00:00')), '2026-11-28')
})

test('typed questions and quick actions map to the same assistant intents', () => {
  assert.equal(detectAjoIntent('Transferencias de más de $500 del mes pasado'), 'search')
  assert.equal(detectAjoIntent('¿Me alcanza si aparto $1,500 hasta el día 15?'), 'afford')
  assert.equal(detectAjoIntent('¿Cómo va mi quincena?'), 'explain')
  assert.equal(detectAjoIntent('Gastos de gasolina'), 'search')
  assert.equal(detectAjoIntent('', 'expense'), 'expense')
  assert.equal(detectAjoIntent('Hola'), null)
  assert.equal(detectAjoIntent('como ves mis registro de este mes'), 'review')
  assert.equal(detectAjoIntent('¿Cómo van mis movimientos del mes pasado?'), 'review')
  assert.equal(detectAjoIntent('Resumen de mis finanzas este mes'), 'review')
})
