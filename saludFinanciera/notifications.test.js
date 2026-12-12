import assert from 'node:assert/strict'
import { test } from 'node:test'
import { financeNotifications } from './notifications.js'
import { loanWhatsAppUrl } from '../shared/loan-whatsapp.js'

const today = new Date(2026, 11, 7, 12)
const card = { id: 1, name: 'Tarjeta', type: 'Tarjeta de crédito', paymentDueDate: '2026-12-07', paymentToAvoidInterest: '100' }
const loan = { id: 2, name: 'Ana', type: 'me_deben', remaining: '50', commitmentDate: '2026-12-07',
  communicationEnabled: 1, whatsAppPhone: '525512345678', whatsAppMessage: 'Hola {persona}, saldo {saldo} para {fecha}.' }
const subscription = { id: 3, name: 'Internet', status: 'activa', cost: '100', frequency: 'Mensual', billingDay: 7, startDate: '2026-01-01' }
const plan = { id: 4, name: 'Meta', goal: '100', saved: '10', contribution: '10', periodUnit: 'mes',
  contributionDay: 7, startDate: '2026-01-01', scheduleEnabled: true }

test('important notifications cover each financial section and reuse the card WhatsApp link', () => {
  const notifications = financeNotifications({ accounts: [card], loans: [loan], subscriptions: [subscription], plans: [plan] }, today)
  assert.deepEqual(new Set(notifications.map((item) => item.kind)), new Set(['account', 'loan', 'subscription', 'plan']))
  assert.ok(notifications.every((item) => item.days === 0 && item.date === '2026-12-07'))
  const contact = notifications.find((item) => item.kind === 'loan')
  assert.equal(contact.title, 'Hoy es la fecha de compromiso de tu deudor')
  assert.equal(contact.whatsAppUrl, loanWhatsAppUrl(loan))
  assert.equal(financeNotifications({ loans: [{ ...loan, type: 'debo' }] }, today)[0].title, 'Hoy es tu día de pago')
})

test('only overdue, today and the next two days are included; paid, inactive and free records are excluded', () => {
  const notifications = financeNotifications({
    accounts: [
      { ...card, id: 1, paymentDueDate: '2026-12-06' },
      { ...card, id: 2, paymentDueDate: '2026-12-08' },
      { ...card, id: 3, paymentDueDate: '2026-12-09' },
      { ...card, id: 4, paymentDueDate: '2026-12-10' },
      { ...card, id: 5, paymentTransfers: '100' },
      { ...card, id: 6, confirmedPaymentDueDate: '2026-12-07', confirmedPaymentAmount: '100' },
      { ...card, id: 7, type: 'Efectivo' },
    ],
    loans: [{ ...loan, remaining: 0 }, { ...loan, commitmentDate: '2026-12-10' }],
    subscriptions: [{ ...subscription, status: 'cancelada' }, { ...subscription, billingDay: 10 }],
    plans: [{ ...plan, scheduleEnabled: false }, { ...plan, saved: 100 }, { ...plan, lastContributionDate: '2026-12-07' }],
  }, today)
  assert.deepEqual(notifications.map((item) => [item.kind, item.recordId, item.days]), [
    ['account', 1, -1], ['account', 2, 1], ['account', 3, 2],
  ])
  assert.deepEqual(financeNotifications(null, today), [])
})

test('family notifications have unique owner keys, retain context and never offer WhatsApp', () => {
  const items = financeNotifications({ loans: [{ ...loan, ownerId: 7 }, { ...loan, ownerId: 8 }] }, today, true)
  assert.equal(new Set(items.map((item) => item.id)).size, 2)
  assert.ok(items.every((item) => item.familyView && !Object.hasOwn(item, 'whatsAppUrl')))
  assert.equal(financeNotifications({ loans: [{ ...loan, communicationEnabled: 0 }] }, today)[0].whatsAppUrl, undefined)
})

test('scheduled notifications respect weekly, annual, custom and end-of-month rules', () => {
  const monthEnd = new Date(2027, 1, 28, 12)
  const items = financeNotifications({
    subscriptions: [{ ...subscription, billingDay: 31 }],
    plans: [
      { ...plan, id: 4, contributionDay: 31 },
      { ...plan, id: 5, periodUnit: 'anio', annualDate: '2024-02-29' },
      { ...plan, id: 6, periodUnit: 'personalizado', startDate: '2027-02-26', intervalDays: 2 },
      { ...plan, id: 7, periodUnit: 'semana', contributionDay: 7 },
    ],
  }, monthEnd)
  assert.equal(items.length, 5)
  assert.ok(items.every((item) => item.date === '2027-02-28'))
})

test('statement notifications cover today and two upcoming days independently of payments', () => {
  const accounts = [
    { ...card, id: 1, statementDate: '2026-12-07', paymentTransfers: '100' },
    { ...card, id: 2, statementDate: '2026-12-08', paymentToAvoidInterest: null },
    { ...card, id: 3, statementDate: '2026-12-09', confirmedPaymentDueDate: card.paymentDueDate, confirmedPaymentAmount: '100' },
    { ...card, id: 4, statementDate: '2026-12-10', paymentTransfers: '100' },
    { ...card, id: 5, statementDate: '2026-12-06', paymentTransfers: '100' },
    { ...card, id: 6, statementDate: '2026-12-07', type: 'Efectivo' },
    { ...card, id: 7, statementDate: '2026-02-30', paymentTransfers: '100' },
  ]
  const items = financeNotifications({ accounts }, today)
  assert.deepEqual(items.map((item) => [item.recordId, item.days]), [[1, 0], [2, 1], [3, 2]])
  assert.ok(items.every((item) => item.kind === 'account' && item.title.includes('Fecha de corte')))
  assert.ok(items.every((item) => !item.message.includes('$') && !item.message.includes('NaN')))
})

test('statement and payment alerts for the same card have independent identities including family owners', () => {
  const accounts = [7, 8].map((ownerId) => ({ ...card, ownerId, statementDate: card.paymentDueDate }))
  const items = financeNotifications({ accounts }, today, true)
  assert.equal(items.length, 4)
  assert.equal(new Set(items.map((item) => item.id)).size, 4)
  assert.ok(items.every((item) => item.familyView && item.kind === 'account' && item.recordId === card.id))
})

test('statement notification window crosses years and accepts leap days without inventing a monthly recurrence', () => {
  const data = (statementDate) => ({ accounts: [{ ...card, paymentTransfers: '100', statementDate }] })
  assert.equal(financeNotifications(data('2027-01-01'), new Date(2026, 11, 30, 12))[0].days, 2)
  assert.equal(financeNotifications(data('2028-02-29'), new Date(2028, 1, 29, 12))[0].days, 0)
  assert.deepEqual(financeNotifications(data('2026-11-07'), today), [])
})
