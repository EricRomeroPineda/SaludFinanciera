import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sendWhatsAppText, whatsAppConfigured } from './whatsapp.js'

function configure(t) {
  const values = {
    WHATSAPP_ENABLED: 'true', WHATSAPP_API_URL: 'http://127.0.0.1:8080',
    WHATSAPP_INSTANCE: 'Test Instance', WHATSAPP_API_KEY: 'test-only-key',
  }
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]))
  Object.assign(process.env, values)
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

test('Evolution API receives one authenticated text request and confirms acceptance', async (t) => {
  configure(t)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, 'http://127.0.0.1:8080/message/sendText/Test%20Instance')
    assert.equal(options.headers.apikey, 'test-only-key')
    assert.deepEqual(JSON.parse(options.body), { number: '525555555555', text: 'Un evento' })
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal)
    return new Response(JSON.stringify({ key: { id: 'message-1' } }), { status: 201 })
  })
  assert.equal(whatsAppConfigured(), true)
  await sendWhatsAppText('525555555555', 'Un evento')
})

test('provider rejections and missing confirmations fail without exposing provider bodies or credentials', async (t) => {
  configure(t)
  let response = new Response('private provider response', { status: 401 })
  t.mock.method(globalThis, 'fetch', async () => response)
  await assert.rejects(sendWhatsAppText('525555555555', 'Evento'), /HTTP 401/)
  response = new Response(JSON.stringify({ status: 'unknown' }))
  await assert.rejects(sendWhatsAppText('525555555555', 'Evento'), /no confirmó/)
  response = new Response('not-json')
  await assert.rejects(sendWhatsAppText('525555555555', 'Evento'), /confirmación válida/)
})

test('network errors are surfaced and a disabled integration does not send', async (t) => {
  configure(t)
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('private network details') })
  await assert.rejects(sendWhatsAppText('525555555555', 'Evento'), /No se pudo confirmar/)
  process.env.WHATSAPP_ENABLED = 'false'
  assert.equal(whatsAppConfigured(), false)
  await assert.rejects(sendWhatsAppText('525555555555', 'Evento'), /no está habilitado/)
})
