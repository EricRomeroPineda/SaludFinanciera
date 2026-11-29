import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { pool } from './db.js'
import { extractReceiptFields, handleAjoRoute, saveConfirmedMovement } from './ajo.js'

test('Ajo routes authenticate before reading a message or confirmation body', async () => {
  for (const [method, path] of [
    ['POST', '/api/ajo'],
    ['POST', '/api/ajo/confirm-movement'],
    ['POST', '/api/ajo/receipt-ocr'],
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
