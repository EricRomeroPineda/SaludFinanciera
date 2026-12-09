import assert from 'node:assert/strict'
import test from 'node:test'
import { server } from './index.js'

test('HTTP server routes WhatsApp receipts before session and JSON processing', async (t) => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/whatsapp/webhook`, {
    method: 'POST', body: 'invalid JSON',
  })
  assert.equal(response.status, 401)
  assert.deepEqual(await response.json(), { error: 'Webhook no autorizado.' })
})
