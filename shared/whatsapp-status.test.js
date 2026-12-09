import assert from 'node:assert/strict'
import { test } from 'node:test'
import { whatsAppStatus } from './whatsapp-status.js'

test('read indicators require a receipt and never infer reading from sending', () => {
  assert.equal(whatsAppStatus('enviado', 0).read, false)
  assert.equal(whatsAppStatus('enviado', 0).marks, '✓')
  assert.deepEqual(whatsAppStatus('enviado', 2), { label: 'Entregado', marks: '✓✓', read: false })
  assert.deepEqual(whatsAppStatus('enviado', 3), { label: 'Leído', marks: '✓✓', read: true })
  assert.equal(whatsAppStatus('fallido', 3).read, false)
  assert.equal(whatsAppStatus(null, null).label, 'Sin aviso para este compromiso')
})
