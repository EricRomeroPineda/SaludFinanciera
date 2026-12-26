import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateGeminiContent, geminiConfiguration, safeGeminiError, logGeminiConfiguration } from './gemini.js'

function configuration(t) {
  for (const name of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GOOGLE_API_KEY']) {
    const previous = process.env[name]
    t.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
  }
  process.env.GEMINI_API_KEY = '  AQ-fictional-test-key  '
  process.env.GOOGLE_API_KEY = 'different-fictional-google-key'
  process.env.GEMINI_MODEL = 'models/gemini-2.5-flash'
}

test('Developer API generation accepts AQ keys, trims them and never uses GOOGLE_API_KEY or bearer auth', async (t) => {
  configuration(t)
  const logs = []
  t.mock.method(console, 'info', (...args) => logs.push(args))
  const result = await generateGeminiContent('Synthetic test only', { maxOutputTokens: 1024, temperature: 0.3 }, {
    async fetchImpl(url, options) {
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent')
      assert.equal(options.method, 'POST')
      assert.equal(options.headers['x-goog-api-key'], 'AQ-fictional-test-key')
      assert.equal(options.headers.Authorization, undefined)
      assert.equal(options.redirect, 'error')
      const body = JSON.parse(options.body)
      assert.equal(body.contents[0].parts[0].text, 'Synthetic test only')
      assert.equal(body.generationConfig.maxOutputTokens, 1024)
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [
        { thought: true, text: 'Not an answer' }, { text: 'OK' },
      ] } }] }))
    },
  })
  assert.equal(result, 'OK')
  assert.doesNotMatch(JSON.stringify(logs), /AQ-fictional-test-key|different-fictional-google-key|Synthetic test/)
})

test('diagnostics never print raw provider messages, metadata, keys, or prompts', async (t) => {
  configuration(t)
  const logs = []
  t.mock.method(console, 'error', (...args) => logs.push(args))
  await assert.rejects(generateGeminiContent('private-financial-prompt', {}, {
    async fetchImpl() {
      return new Response(JSON.stringify({ error: {
        code: 401, status: 'UNAUTHENTICATED',
        message: 'AQ-fictional-test-key private-financial-prompt',
        details: [
          { reason: 'CREDENTIALS_MISSING', metadata: { credential: 'private-secret' } },
          { reason: 'private-secret' },
        ],
      } }), { status: 401 })
    },
  }), (error) => {
    assert.equal(error.statusCode, 502)
    assert.match(error.message, /autenticación.*HTTP 401.*GEMINI_API_KEY/)
    assert.match(error.message, /Referencia:/)
    assert.doesNotMatch(error.message, /AQ-fictional-test-key|private-secret|private-financial-prompt/)
    return true
  })
  const output = JSON.stringify(logs)
  assert.match(output, /UNAUTHENTICATED|CREDENTIALS_MISSING/)
  assert.match(output, /httpStatus/)
  assert.doesNotMatch(output, /AQ-fictional-test-key|private-secret|private-financial-prompt/)
})

test('generation reports its actual HTTP status, network failures, invalid JSON and empty content', async (t) => {
  configuration(t)
  t.mock.method(console, 'error', () => {})
  for (const status of [400, 403, 404, 429, 503]) {
    await assert.rejects(generateGeminiContent('test', {}, {
      fetchImpl: async () => new Response('{}', { status }),
    }), new RegExp(`HTTP ${status}`))
  }
  await assert.rejects(generateGeminiContent('test', {}, {
    fetchImpl: async () => { throw new Error('key=private-secret') },
  }), (error) => /NETWORK_ERROR/.test(error.message) && !error.message.includes('private-secret'))
  await assert.rejects(generateGeminiContent('test', {}, {
    fetchImpl: async () => { throw new DOMException('private-secret', 'TimeoutError') },
  }), (error) => /TIMEOUT/.test(error.message) && !error.message.includes('private-secret'))
  await assert.rejects(generateGeminiContent('test', {}, {
    fetchImpl: async () => new Response('private-non-json-message', { status: 401 }),
  }), /HTTP 401/)
  for (const payload of [null, {}, { candidates: [{ content: { parts: {} } }] }]) {
    await assert.rejects(generateGeminiContent('test', {}, {
      fetchImpl: async () => new Response(JSON.stringify(payload)),
    }), /respuesta vacía/)
  }
})

test('missing keys stay local and invalid model URLs are rejected before fetch', async (t) => {
  configuration(t)
  delete process.env.GEMINI_API_KEY
  assert.equal(await generateGeminiContent('test', {}, { fetchImpl: () => assert.fail('No key') }), null)
  process.env.GEMINI_MODEL = 'https://invalid.example/model'
  assert.throws(geminiConfiguration, /GEMINI_MODEL no es válido/)
})

test('default generation model uses the provider recommendation when GEMINI_MODEL is absent', (t) => {
  configuration(t)
  delete process.env.GEMINI_MODEL
  assert.equal(geminiConfiguration().model, 'gemini-3.5-flash-lite')
})

test('configuration logs identify environment sources and ignored GOOGLE_API_KEY without logging values', (t) => {
  configuration(t)
  const logs = []
  t.mock.method(console, 'info', (...args) => logs.push(args))
  logGeminiConfiguration()
  const output = JSON.stringify(logs)
  assert.match(output, /envFile|keySource|inheritedKeyOverridesFile/)
  assert.match(output, /googleApiKeyUsed/)
  assert.doesNotMatch(output, /AQ-fictional-test-key|different-fictional-google-key/)
  assert.deepEqual(safeGeminiError({ error: { status: 'private-secret', details: [{ reason: 'private-secret' }] } }).reasons, [])
})
