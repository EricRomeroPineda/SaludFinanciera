import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { pool } from './db.js'
import { extractReceiptFields, handleAjoRoute, saveConfirmedMovement } from './ajo.js'
import { installAjoFixtures } from '../saludFinanciera/server/ajo-fixtures.js'

test('Ajo routes authenticate before reading a message or confirmation body', async () => {
  for (const [method, path] of [
    ['POST', '/api/ajo'],
    ['POST', '/api/ajo/advice'],
    ['POST', '/api/ajo/monthly-rating'],
    ['POST', '/api/ajo/confirm-movement'],
    ['POST', '/api/ajo/receipt-ocr'],
    ['GET', '/api/ajo/suggestion'],
    ['POST', '/api/ajo/classify'],
  ]) {
    let bodyRead = false
    const response = {}
    const handled = await handleAjoRoute({ method }, response, new URL(`http://localhost${path}`), {
      getUserId: async (_, response) => {
        response.status = 401
        return null
      },
      readJson: async () => { bodyRead = true; return {} },
      sendJson: () => assert.fail('La ruta no debe leer ni enviar el cuerpo si no hay sesión'),
    })

    assert.equal(handled, true)
    assert.equal(response.status, 401)
    assert.equal(bodyRead, false)
  }
})

test('launcher advice shares only allowlisted indicators and requires explicit AI consent', async (t) => {
      installAjoFixtures(t, pool)
      t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 29, 12) })
      const original = process.env.GEMINI_API_KEY
      process.env.GEMINI_API_KEY = 'fictitious-test-key'
      t.after(() => {
        if (original === undefined) delete process.env.GEMINI_API_KEY
        else process.env.GEMINI_API_KEY = original
      })
      let calls = 0
      t.mock.method(globalThis, 'fetch', async (_url, options) => {
        calls++
        assert.doesNotMatch(options.body, /BBVA|201\.99|8000|1600|CLABE|2026|Taxi|Comida|private|secret/)
        assert.match(options.body, /above-recorded-income|below-recorded-income|equal-recorded-income/)
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Revisa tus gastos.\nCompleta tus registros.\nPlanea tu siguiente paso.' }] } }],
        }), { headers: { 'Content-Type': 'application/json' } })
      })
      const helpers = {
        getUserId: async () => 7,
        readJson: async () => ({ useGemini: true, userId: 8, indicators: { secret: 'private' } }),
        sendJson: (_response, status, result) => {
          assert.equal(status, 200)
          assert.equal(result.status, 'ready')
          assert.equal(result.messages.length, 3)
        },
      }
      const url = new URL('http://localhost/api/ajo/advice')
      await assert.rejects(handleAjoRoute({ method: 'POST' }, {}, url, {
        ...helpers, readJson: async () => ({ useGemini: false }),
      }), { statusCode: 400 })
      assert.equal(calls, 0)
      await handleAjoRoute({ method: 'POST' }, {}, url, helpers)
      assert.equal(calls, 1)
      await handleAjoRoute({ method: 'POST' }, {}, url, helpers)
      assert.equal(calls, 1)
      t.mock.timers.setTime(new Date(2026, 10, 29, 12, 30).getTime())
      await handleAjoRoute({ method: 'POST' }, {}, url, helpers)
      assert.equal(calls, 2)
      t.mock.timers.setTime(new Date(2026, 11, 1, 12).getTime())
      await handleAjoRoute({ method: 'POST' }, {}, url, {
        ...helpers, sendJson: (_response, status, result) => {
          assert.equal(status, 200)
          assert.equal(result.status, 'ready')
          assert.ok(result.messages.every((message) => message.startsWith('Aún no hay registros este mes. Sobre el mes pasado:')))
        },
      })
      t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 503 }))
      t.mock.timers.setTime(new Date(2026, 11, 1, 12, 30).getTime())
      await handleAjoRoute({ method: 'POST' }, {}, url, {
        ...helpers, sendJson: (_response, status, result) => {
          assert.equal(status, 200)
          assert.equal(result.status, 'error')
          assert.deepEqual(result.messages, [])
          assert.match(result.message, /503/)
        },
      })
    })

test('advice replaces outdated cached advice, includes local amounts and removes duplicate Gemini lines', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.adviceCache[7] = {
    payload: JSON.stringify({ status: 'ready', messages: ['Tus gastos son visibles.'] }),
    expiresAt: Date.now() + 1800000,
  }
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 29, 12) })
  const original = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = 'fictitious-test-key'
  t.after(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = original
  })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    calls++
    assert.match(options.body, /unknown-without-recorded-income/)
    assert.match(options.body, /Está prohibido pedir información/)
    assert.match(options.body, /No condiciones el análisis a completar datos/)
    assert.doesNotMatch(options.body, /1901|1,901|BBVA|Comida/)
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '1. Pon un límite a tus próximas compras.\n2. Reserva un monto antes de comprar.\n3. Pon un límite a tus próximas compras.' }] } }],
    }), { headers: { 'Content-Type': 'application/json' } })
  })
  const helpers = {
    getUserId: async () => 7,
    readJson: async () => ({ useGemini: true }),
    sendJson: (_, status, result) => {
      assert.equal(status, 200)
      assert.equal(result.messages.length, 2)
      assert.match(result.messages[0], /\$1,901\.99/)
      assert.match(result.messages[1], /no hay ingresos registrados/)
      assert.doesNotMatch(result.messages.join(' '), /gastos son visibles/)
    },
  }
  const url = new URL('http://localhost/api/ajo/advice')
  await handleAjoRoute({ method: 'POST' }, {}, url, helpers)
  await handleAjoRoute({ method: 'POST' }, {}, url, helpers)
  assert.equal(calls, 1)
})

test('advice permits suggesting a first record only when both reference months have no movements', async (t) => {
  const data = installAjoFixtures(t, pool)
  data.movements[7] = []
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 29, 12) })
  const original = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = 'fictitious-test-key'
  t.after(() => {
    if (original === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = original
  })
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.match(options.body, /Solo en este caso puedes sugerir registrar el primer movimiento/)
    assert.doesNotMatch(options.body, /Hay movimientos suficientes/)
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Registra tu primer movimiento para comenzar.' }] } }],
    }), { headers: { 'Content-Type': 'application/json' } })
  })
  await handleAjoRoute({ method: 'POST' }, {}, new URL('http://localhost/api/ajo/advice'), {
    getUserId: async () => 7,
    readJson: async () => ({ useGemini: true }),
    sendJson: (_, status, result) => {
      assert.equal(status, 200)
      assert.equal(result.status, 'ready')
      assert.match(result.messages[0], /Tampoco hay registros del mes pasado/)
    },
  })
})

test('Ajo data stays available when Gemini is unconfigured, out of quota, or offline; no financial fields leave Node', async (t) => {
  installAjoFixtures(t, pool)
  const originalKey = process.env.GEMINI_API_KEY
  t.after(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalKey
  })
  process.env.GEMINI_API_KEY = 'fictitious-test-key'
  const prompts = []
  for (const mode of ['quota', 'offline', 'missing']) {
    if (mode === 'missing') delete process.env.GEMINI_API_KEY
    t.mock.method(globalThis, 'fetch', async (_, options) => {
      prompts.push(options.body)
      if (mode === 'offline') throw new Error('Servicio no disponible')
      return new Response('{}', { status: 429 })
    })
    let result
    await handleAjoRoute({ method: 'POST' }, {}, new URL('http://localhost/api/ajo'), {
      getUserId: async () => 7,
      readJson: async () => ({ message: '¿Cuánto dinero tengo?', useGemini: true, userId: 8 }),
      sendJson: (_, status, payload) => { assert.equal(status, 200); result = payload },
    })
    assert.equal(result.intent, 'balance')
    assert.equal(result.available, 2000)
    assert.equal(result.accounts.length, 3)
    assert.ok(['error', 'unconfigured'].includes(result.gemini.status))
  }
  assert.equal(prompts.length, 2)
  for (const body of prompts) assert.doesNotMatch(body, /1600|8000|BBVA|CLABE|Cuánto|movements|accounts/)
})

test('Gemini model configuration and provider errors preserve local answers without exposing provider bodies', async (t) => {
  installAjoFixtures(t, pool)
  const originalKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  t.after(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalKey
    if (originalModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = originalModel
  })
  process.env.GEMINI_API_KEY = ' fictitious-test-key '
  process.env.GEMINI_MODEL = 'models/test-model'
  let status = 404
  let reason
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests++
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent')
    assert.equal(options.headers['x-goog-api-key'], 'fictitious-test-key')
    return new Response(JSON.stringify(status === 200
      ? { candidates: [{ content: { parts: [{ text: 'Orientación ficticia.' }] } }] }
      : { error: { message: 'private-provider-details', details: reason ? [{ reason }] : [] } }),
    { status, headers: { 'Content-Type': 'application/json' } })
  })
  const ask = async () => {
    let result
    await handleAjoRoute({ method: 'POST' }, {}, new URL('http://localhost/api/ajo'), {
      getUserId: async () => 7,
      readJson: async () => ({ message: '¿Cuánto dinero tengo?', useGemini: true }),
      sendJson: (_, code, payload) => { assert.equal(code, 200); result = payload },
    })
    assert.equal(result.available, 2000)
    assert.doesNotMatch(result.gemini.message, /private-provider-details|fictitious-test-key/)
    return result.gemini
  }
  for (const [code, expected] of [[400, /solicitud.*HTTP 400.*GEMINI_MODEL/], [404, /test-model.*HTTP 404.*GEMINI_MODEL/],
    [401, /autenticación.*HTTP 401.*GEMINI_API_KEY/], [403, /HTTP 403.*permisos/],
    [429, /cuota.*HTTP 429/], [503, /HTTP 503/]]) {
    status = code
    const result = await ask()
    assert.equal(result.status, 'error')
    assert.match(result.message, expected)
    assert.match(result.message, /puedes seguir consultando/)
  }
  status = 400
  for (const value of ['API_KEY_INVALID', 'API_KEY_EXPIRED']) {
    reason = value
    assert.match((await ask()).message, /clave de API.*HTTP 400.*GEMINI_API_KEY/)
  }
  status = 200
  assert.deepEqual(await ask(), { status: 'ready', message: 'Orientación ficticia.' })
  process.env.GEMINI_MODEL = 'https://invalid.example/model'
  const before = requests
  assert.match((await ask()).message, /GEMINI_MODEL no es válido/)
  assert.equal(requests, before)
})

test('classification route requires confirmation and rejects foreign resources using the server session', async (t) => {
  const data = installAjoFixtures(t, pool)
  const helpers = (input) => ({
    getUserId: async () => 7,
    readJson: async () => input,
    sendJson: () => {},
  })

  const url = new URL('http://localhost/api/ajo/classify')
  await assert.rejects(handleAjoRoute({ method: 'POST' }, {}, url, helpers({ movementId: 701, categoryId: 21 })), { statusCode: 400 })
  await assert.rejects(handleAjoRoute({ method: 'POST' }, {}, url, helpers({ movementId: 801, categoryId: 22, confirm: true, userId: 8 })), { statusCode: 404 })
  assert.equal(data.updates, 0)
})

test('unclear questions do not call Gemini to produce an unrelated generic reply', async (t) => {
  installAjoFixtures(t, pool)
  t.mock.method(globalThis, 'fetch', () => assert.fail('No provider call for an unclear question'))
  await handleAjoRoute({ method: 'POST' }, {}, new URL('http://localhost/api/ajo'), {
    getUserId: async () => 7, readJson: async () => ({ message: 'Hola', useGemini: true }),
    sendJson: (_, status, result) => {
      assert.equal(status, 200)
      assert.equal(result.intent, null)
      assert.equal(result.gemini, undefined)
    },
  })
})

test('local receipt OCR extracts a Mexican date, merchant and total without external services', () => {
  assert.deepEqual(extractReceiptFields('Abarrotes La Esquina\nFecha: 28/11/2026\nSubtotal $100\nTOTAL: $116.00'), {
    amount: '116.00',
    date: '2026-11-28',
    description: 'Abarrotes La Esquina',
  })
  assert.equal(extractReceiptFields('Tienda\nFecha 31/02/2026\nTotal: 10').date, '')
})

test('Ajo migration stores descriptions and persists per-user idempotency keys', async () => {
  const migration = await readFile(new URL('./migrations/020-ajo-assistant.sql', import.meta.url), 'utf8')
  assert.match(migration, /ADD COLUMN descripcion VARCHAR\(150\) NULL/)
  assert.match(migration, /PRIMARY KEY \(id_usuario, clave\)/)
  assert.match(migration, /REFERENCES movimiento\(id\) ON DELETE SET NULL/)
})

test('confirming the same expense twice returns its movement without changing the balance twice', async (t) => {
  const confirmations = new Map()
  let movementInserts = 0
  let balanceUpdates = 0
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
    execute: async (sql, params) => {
      if (sql.startsWith('INSERT INTO ajo_confirmacion')) {
        const key = `${params[0]}:${params[1]}`
        if (!confirmations.has(key)) confirmations.set(key, { movementId: null })
        return [{ affectedRows: 1 }]
      }
      if (sql.startsWith('SELECT id_movimiento AS movementId')) {
        return [[{ movementId: confirmations.get(`${params[0]}:${params[1]}`).movementId }]]
      }
      if (sql.startsWith('SELECT id, disponible, tipo FROM cuenta')) {
        return [[{ id: 2, disponible: '1000.00', tipo: 'Efectivo' }]]
      }
      if (sql.startsWith('UPDATE cuenta SET disponible')) {
        balanceUpdates++
        return [{ affectedRows: 1 }]
      }
      if (sql.startsWith('INSERT INTO movimiento')) {
        movementInserts++
        assert.match(sql, /descripcion/)
        return [{ insertId: 99 }]
      }
      if (sql.startsWith('UPDATE ajo_confirmacion SET id_movimiento')) {
        confirmations.get(`${params[1]}:${params[2]}`).movementId = params[0]
        return [{ affectedRows: 1 }]
      }
      assert.fail(`Unexpected query: ${sql}`)
    },
  }))
  const input = {
    requestId: '4c2b85f0-d29b-4a43-8e90-33e4cb4d8182',
    amount: '200', date: '2026-11-29', originAccountId: 2,
    description: 'Gasolina',
  }
  assert.deepEqual(await saveConfirmedMovement(7, input), { ok: true, id: 99, duplicate: false })
  assert.deepEqual(await saveConfirmedMovement(7, input), { ok: true, id: 99, duplicate: true })
  assert.equal(movementInserts, 1)
  assert.equal(balanceUpdates, 1)
})

test('confirmed card payments use existing movement rules and an idempotency key without accepting a foreign destination', async (t) => {
  let savedId = null
  let inserts = 0
  let updates = 0
  let foreignDestination = false
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
    execute: async (sql, params) => {
      if (sql.startsWith('INSERT INTO ajo_confirmacion')) return [{ affectedRows: 1 }]
      if (sql.startsWith('SELECT id_movimiento AS movementId')) return [[{ movementId: savedId }]]
      if (sql.startsWith('SELECT id, disponible, tipo FROM cuenta')) {
        assert.deepEqual(params, [7, 71, foreignDestination ? 81 : 73])
        assert.match(sql, /id_usuario = \?/)
        return [[{ id: 71, disponible: '1600', tipo: 'Tarjeta de débito' },
          ...(!foreignDestination ? [{ id: 73, disponible: '8000', tipo: 'Tarjeta de crédito' }] : [])]]
      }
      if (sql.startsWith('UPDATE cuenta SET disponible')) {
        updates++
        return [{ affectedRows: 1 }]
      }
      if (sql.startsWith('INSERT INTO movimiento')) {
        assert.equal(params[4], 71)
        assert.equal(params[5], 73)
        assert.equal(params[6], '600.00')
        inserts++
        return [{ insertId: 950 }]
      }
      if (sql.startsWith('UPDATE ajo_confirmacion SET id_movimiento')) {
        savedId = params[0]
        return [{ affectedRows: 1 }]
      }
      assert.fail(`Unexpected query: ${sql}`)
    },
  }))
  const input = {
    requestId: '4c2b85f0-d29b-4a43-8e90-33e4cb4d8182', operation: 'transfer',
    amount: '600', date: '2026-11-29', originAccountId: 71, destinationAccountId: 73,
    description: 'Pago ficticio',
  }
  assert.equal((await saveConfirmedMovement(7, input)).duplicate, false)
  assert.equal((await saveConfirmedMovement(7, input)).duplicate, true)
  assert.equal(inserts, 1)
  assert.equal(updates, 2)
  foreignDestination = true
  savedId = null
  await assert.rejects(saveConfirmedMovement(7, { ...input, destinationAccountId: 81 }), { statusCode: 404 })
  assert.equal(inserts, 1)
  assert.equal(updates, 2)
})
