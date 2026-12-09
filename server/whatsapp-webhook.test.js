import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from './db.js'
import { handleWhatsAppWebhook, whatsAppReceiptStatus } from './whatsapp-webhook.js'

test('receipt labels distinguish acceptance, delivery and read acknowledgments', () => {
  assert.equal(whatsAppReceiptStatus('SERVER_ACK'), 1)
  assert.equal(whatsAppReceiptStatus('DELIVERY_ACK'), 2)
  assert.equal(whatsAppReceiptStatus('READ'), 3)
  assert.equal(whatsAppReceiptStatus(4), 3)
  assert.equal(whatsAppReceiptStatus('PENDING'), null)
})

test('webhook authenticates before reading data and accepts only the configured instance', async (t) => {
  const old = process.env.WHATSAPP_WEBHOOK_SECRET
  const instance = process.env.WHATSAPP_INSTANCE
  process.env.WHATSAPP_WEBHOOK_SECRET = 'x'.repeat(32)
  process.env.WHATSAPP_INSTANCE = 'Test'
  t.after(() => {
    if (old === undefined) delete process.env.WHATSAPP_WEBHOOK_SECRET
    else process.env.WHATSAPP_WEBHOOK_SECRET = old
    if (instance === undefined) delete process.env.WHATSAPP_INSTANCE
    else process.env.WHATSAPP_INSTANCE = instance
  })
  let status
  await handleWhatsAppWebhook({ method: 'POST', headers: {} }, {}, new URL('http://localhost/api/whatsapp/webhook'), {
    readJson: () => assert.fail('Must not read'), sendJson: (_response, code) => { status = code },
  })
  assert.equal(status, 401)
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => {
    calls.push({ sql, params })
    return [{ affectedRows: 1 }]
  })
  await handleWhatsAppWebhook({ method: 'POST', headers: { 'x-whatsapp-webhook-secret': 'x'.repeat(32) } },
    {}, new URL('http://localhost/api/whatsapp/webhook'), {
      readJson: async () => ({ instance: 'Test', event: 'messages.update',
        data: [{ keyId: 'message-1', status: 'READ' }, { key: { id: 'message-2' }, status: 3 }] }),
      sendJson: (_response, code) => { status = code },
    })
  assert.equal(status, 200)
  assert.deepEqual(calls.map(({ params }) => params), [['message-1', 3], ['message-2', 2]])
  assert.match(calls[0].sql, /GREATEST/)
})
