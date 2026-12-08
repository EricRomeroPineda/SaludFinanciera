import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loanWhatsAppMessage, loanWhatsAppTemplates, loanWhatsAppUrl, normalizeWhatsAppPhone } from './loan-whatsapp.js'

test('WhatsApp requires an international phone and safely encodes custom messages', () => {
  assert.equal(normalizeWhatsAppPhone('+52 (55) 1234-5678'), '525512345678')
  for (const phone of [null, '', '123', '0123456789', '1234567890123456', '52123?text=otro', 'abc525512345678']) {
    assert.equal(normalizeWhatsAppPhone(phone), null)
  }
  const loan = { communicationEnabled: 1, whatsAppPhone: '+52 5512345678', name: 'Ana & Luis',
    remaining: '50.25', commitmentDate: '2026-12-08', whatsAppMessage: 'Hola {persona}\nSaldo: {saldo}. Fecha: {fecha} & gracias.' }
  const url = new URL(loanWhatsAppUrl(loan))
  assert.equal(url.origin, 'https://wa.me')
  assert.equal(url.pathname, '/525512345678')
  assert.equal(url.searchParams.get('text'), 'Hola Ana & Luis\nSaldo: $50.25. Fecha: 2026-12-08 & gracias.')
  assert.throws(() => loanWhatsAppUrl({ ...loan, communicationEnabled: 0 }), /Configura/)
})

test('collection and payment templates reflect current balance and keep personal text intact', () => {
  for (const type of ['debo', 'me_deben']) {
    const loan = { name: 'Ana {saldo}', type, remaining: 20, commitmentDate: '2026-12-10' }
    const message = loanWhatsAppMessage(loan, loanWhatsAppTemplates[type])
    assert.ok(message.includes('Ana {saldo}'))
    assert.ok(message.includes('$20.00'))
    assert.ok(message.includes('2026-12-10'))
    assert.notEqual(message, loanWhatsAppMessage({ ...loan, remaining: 10 }))
  }
  assert.equal(loanWhatsAppMessage({}, 'Mi mensaje sin variables'), 'Mi mensaje sin variables')
})
