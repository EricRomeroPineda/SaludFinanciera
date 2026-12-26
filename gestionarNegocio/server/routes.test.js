import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { pool } from '../../server/db.js'
import { createBusiness, deleteBusiness, getBusinesses, getBusinessDeletionPreview, handleBusinessRoute } from './routes.js'
import { getRecordImageInfo, handleRecordImageRoute } from '../../server/record-images.js'

after(() => pool.end())

function database(t, changes = {}) {
  const state = { statements: [], committed: false, rolledBack: false, verified: true, accountOwner: 7, ...changes }
  const execute = async (sql, params) => {
    state.statements.push({ sql, params })
    if (state.fail?.(sql)) throw new Error('Fallo de registro')
    if (sql.startsWith('SELECT correo')) return [[{ correo: 'Ana@Example.com', correo_verificado: state.verified ? 1 : 0 }]]
    if (sql.startsWith('SELECT id FROM cuenta')) return [params[1] === state.accountOwner ? [{ id: params[0] }] : []]
    if (sql.startsWith('INSERT INTO negocio ')) return [{ insertId: 9 }]
    if (sql.startsWith('INSERT')) return [{ affectedRows: 1 }]
    assert.fail(sql)
  }
  t.mock.method(pool, 'getConnection', async () => ({
    execute, beginTransaction: async () => {}, commit: async () => { state.committed = true },
    rollback: async () => { state.rolledBack = true }, release() {},
  }))
  return state
}

async function storage(t) {
  const root = await mkdtemp(join(tmpdir(), 'sf-business-'))
  const previous = process.env.PROFILE_PHOTO_DIR
  process.env.PROFILE_PHOTO_DIR = root
  t.after(async () => {
    if (previous === undefined) delete process.env.PROFILE_PHOTO_DIR
    else process.env.PROFILE_PHOTO_DIR = previous
    await rm(root, { recursive: true, force: true })
  })
  return root
}

test('an exclusive business account is created at zero without changing personal accounts', async (t) => {
  const state = database(t)
  assert.deepEqual(await createBusiness(7, { name: ' Mi tienda ', type: 'point-of-sale', moneyMode: 'business' }), { id: 9 })
  const insert = state.statements.find(({ sql }) => sql.startsWith('INSERT INTO negocio '))
  assert.deepEqual(insert.params, [7, 'Mi tienda', 'point-of-sale', null])
  assert.ok(state.statements.some(({ sql, params }) => sql === 'INSERT INTO negocio_cuenta (id_negocio) VALUES (?)' && params[0] === 9))
  assert.ok(state.statements.every(({ sql }) => !/UPDATE cuenta|INSERT INTO cuenta/.test(sql)))
  assert.equal(state.committed, true)
})

test('personal account selection checks ownership under lock and does not create an exclusive account', async (t) => {
  const state = database(t)
  await createBusiness(7, { name: 'Inversión', type: 'classic-investment', moneyMode: 'personal', accountId: 12, userId: 8 })
  assert.deepEqual(state.statements.find(({ sql }) => sql.startsWith('SELECT id FROM cuenta')).params, [12, 7])
  assert.match(state.statements.find(({ sql }) => sql.startsWith('SELECT id FROM cuenta')).sql, /FOR UPDATE/)
  assert.deepEqual(state.statements.find(({ sql }) => sql.startsWith('INSERT INTO negocio ')).params, [7, 'Inversión', 'classic-investment', 12])
  assert.ok(state.statements.every(({ sql }) => !sql.startsWith('INSERT INTO negocio_cuenta')))
  state.accountOwner = 8
  await assert.rejects(createBusiness(7, { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'personal', accountId: 12 }), { statusCode: 404 })
  assert.equal(state.rolledBack, true)
})

test('invalid names, types, account mode and image bodies are rejected before database writes', async (t) => {
  const state = database(t)
  const base = { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' }
  for (const changes of [{ name: '' }, { name: 'a'.repeat(101) }, { type: 'unknown' }, { moneyMode: '' },
    { moneyMode: 'personal', accountId: '' }, { accountId: 12 }, { image: 'not base64!' }, { image: {} }]) {
    await assert.rejects(createBusiness(7, { ...base, ...changes }), { statusCode: 400 })
  }
  assert.deepEqual(state.statements, [])
})

test('the business image uses the existing engine and verified user folder in the registration transaction', async (t) => {
  const root = await storage(t)
  const state = database(t)
  const image = await sharp({ create: { width: 160, height: 80, channels: 3, background: '#147d64' } }).png().toBuffer()
  await createBusiness(7, { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business', image: image.toString('base64') })
  const saved = state.statements.find(({ sql }) => sql.startsWith('INSERT INTO usuario_imagen_registro'))
  assert.deepEqual(saved.params.slice(0, 3), [7, 'business', 9])
  assert.match(saved.params[3], /^ana@example\.com\/tarjetas\/[a-f0-9-]{36}\.webp$/)
  const metadata = await sharp(await readFile(join(root, saved.params[3]))).metadata()
  assert.equal(metadata.format, 'webp')
  assert.equal(metadata.width, 160)
  assert.equal(state.committed, true)
  t.mock.method(pool, 'execute', async (sql, params) => {
    if (sql.includes('FROM negocio r')) {
      assert.deepEqual(params, [9, 7])
      assert.doesNotMatch(sql, /familia_integrante/)
      return [[{ ownerId: 7, name: 'Mi tienda', type: 'business' }]]
    }
    if (sql.startsWith('SELECT archivo')) {
      assert.deepEqual(params, [7, 'business', 9])
      return [[{ archivo: saved.params[3] }]]
    }
    if (sql.startsWith('SELECT correo')) return [[{ correo: 'ana@example.com', correo_verificado: 1 }]]
    assert.fail(sql)
  })
  const info = await getRecordImageInfo(7, 'business', 9)
  assert.equal(info.canEdit, true)
  assert.equal(info.custom, true)
  assert.match(info.imageUrl, /^\/api\/record-images\/business\/9\/[a-f0-9-]{36}\.webp$/)
  assert.equal(await handleRecordImageRoute({ method: 'GET' }, {
    writeHead(status, headers) {
      assert.equal(status, 200)
      assert.equal(headers['Content-Type'], 'image/webp')
      assert.equal(headers['Cache-Control'], 'private, no-cache')
    },
    end(buffer) { assert.ok(Buffer.isBuffer(buffer)) },
  }, new URL(info.imageUrl, 'http://localhost'), { getUserId: async () => 7, sendJson() {} }), true)
})

test('unverified images and failed registration roll back without leaving image files', async (t) => {
  const root = await storage(t)
  const state = database(t, { verified: false })
  const input = { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' }
  const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#147d64' } }).png().toBuffer()
  await assert.rejects(createBusiness(7, { ...input, image: image.toString('base64') }), { statusCode: 403 })
  assert.ok(state.statements.every(({ sql }) => !sql.startsWith('INSERT')))
  state.verified = true
  state.fail = (sql) => sql.startsWith('INSERT INTO usuario_imagen_registro')
  await assert.rejects(createBusiness(7, { ...input, image: image.toString('base64') }), /Fallo de registro/)
  const saved = state.statements.find(({ sql }) => sql.startsWith('INSERT INTO usuario_imagen_registro'))
  await assert.rejects(readFile(join(root, saved.params[3])), { code: 'ENOENT' })
  assert.equal(state.committed, false)
  assert.equal(state.rolledBack, true)
  state.fail = null
  await assert.rejects(createBusiness(7, { ...input, image: Buffer.from('invalid-image').toString('base64') }), { statusCode: 400 })
})

test('listing scopes businesses and selectable accounts to the session user', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.deepEqual(params, [7])
    if (sql.startsWith('SELECT n.id')) {
      assert.match(sql, /WHERE n.id_usuario = \?/)
      assert.match(sql, /c.id_usuario = n.id_usuario/)
      return [[{ id: 9, name: 'Mi tienda', type: 'point-of-sale', balance: '0.00' }]]
    }
    if (sql.startsWith('SELECT id,')) {
      assert.match(sql, /WHERE id_usuario = \?/)
      return [[{ id: 12, name: 'Mi débito' }]]
    }
    return [[{ correo: 'ana@example.com', correo_verificado: 1 }]]
  })
  const data = await getBusinesses(7)
  assert.equal(data.businesses.length, 1)
  assert.equal(data.accounts.length, 1)
  assert.equal(data.canCustomizeImage, true)
})

test('business image access is private even when the viewer is a family member', async (t) => {
  t.mock.method(pool, 'execute', async (sql, params) => {
    assert.match(sql, /FROM negocio r/)
    assert.doesNotMatch(sql, /familia_integrante/)
    assert.deepEqual(params, [9, 8])
    return [[]]
  })
  await assert.rejects(getRecordImageInfo(8, 'business', 9), { statusCode: 404 })
})

test('business routes authenticate before reading input and allow the bounded image body', async (t) => {
  const url = new URL('http://localhost/api/businesses')
  const helpers = { getUserId: async () => null, readJson: () => assert.fail('Must authenticate'), sendJson() {} }
  assert.equal(await handleBusinessRoute({ method: 'POST' }, {}, url, helpers), true)
  assert.equal(await handleBusinessRoute({ method: 'GET' }, {}, url, helpers), true)
  database(t)
  await handleBusinessRoute({ method: 'POST' }, {}, url, {
    getUserId: async () => 7,
    readJson: async (_, limit) => {
      assert.equal(limit, 8 * 1024 * 1024)
      return { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business' }
    },
    sendJson: (_, status, payload) => {
      assert.equal(status, 201)
      assert.deepEqual(payload, { id: 9 })
    },
  })

  function deletionDatabase(t, changes = {}) {
    const state = {
      statements: [], committed: false, rolledBack: false, deleted: false,
      balance: '125.50', accountId: null, destinationOwner: 7, destinationType: 'Débito',
      images: [], ...changes,
    }
    const execute = async (sql, params) => {
      state.statements.push({ sql, params })
      if (state.fail?.(sql)) throw new Error('Fallo al eliminar')
      if (sql.startsWith('SELECT id FROM usuario')) return [[{ id: 7 }]]
      if (sql.startsWith('SELECT id, nombre AS name')) {
        assert.deepEqual(params, [9, 7])
        assert.match(sql, /WHERE id = \? AND id_usuario = \? FOR UPDATE/)
        return [state.deleted ? [] : [{ id: 9, name: 'Mi tienda', type: 'point-of-sale', accountId: state.accountId }]]
      }
      if (sql.startsWith('SELECT saldo AS balance') || sql.startsWith('SELECT nombre AS name, disponible AS balance')) {
        assert.match(sql, /FOR UPDATE/)
        return [[{ balance: state.balance, name: state.accountId ? 'Cuenta personal' : undefined }]]
      }
      if (sql.startsWith('SELECT id, tipo FROM cuenta')) {
        assert.deepEqual(params, [12, 7])
        return [state.destinationOwner === 7 ? [{ id: 12, tipo: state.destinationType }] : []]
      }
      if (sql.startsWith('SELECT id, disponible, tipo')) {
        assert.deepEqual(params, [7, 12])
        return [[{ id: 12, disponible: '100.00', tipo: state.destinationType }]]
      }
      if (sql.startsWith('SELECT archivo')) return [state.images]
      if (sql.startsWith('INSERT INTO movimiento')) return [{ insertId: 31 }]
      if (/^(INSERT|DELETE|UPDATE)/.test(sql)) return [{ affectedRows: 1 }]
      assert.fail(sql)
    }
    t.mock.method(pool, 'getConnection', async () => ({
      execute, beginTransaction: async () => {},
      commit: async () => { state.committed = true; state.deleted = true },
      rollback: async () => { state.rolledBack = true },
      release() {},
    }))
    return state
  }

  const deletionInput = (changes = {}) => ({
    confirm: true, mode: 'discard', confirmationText: 'aceptar',
    expectedBalance: '125.50', expectedAccountId: null, ...changes,
  })

  test('deletion preview is owner-only and does not invent profits from the balance', async () => {
    const queries = []
    const data = await getBusinessDeletionPreview(7, 9, {
      async execute(sql, params) {
        queries.push({ sql, params })
        if (sql.includes('FROM negocio WHERE')) {
          assert.deepEqual(params, [9, 7])
          assert.match(sql, /id_usuario = \?/)
          return [[{ id: 9, name: 'Mi tienda', accountId: null }]]
        }
        return [[{ balance: '125.50' }]]
      },
    })
    assert.equal(queries.length, 2)
    assert.equal(data.balance, '125.50')
    assert.equal(data.profit, null)
    assert.match(data.historyNote, /no se pueden calcular ganancias/)
    await assert.rejects(getBusinessDeletionPreview(8, 9, {
      async execute() { return [[]] },
    }), { statusCode: 404 })
  })

  test('discard removes only the owned business and its image reference, without touching personal money or history', async (t) => {
    const state = deletionDatabase(t)
    const result = await deleteBusiness(7, 9, deletionInput())
    assert.equal(state.committed, true)
    assert.equal(result.movementId, null)
    assert.equal(result.personalAccountPreserved, false)
    assert.ok(state.statements.some(({ sql, params }) => sql.startsWith('DELETE FROM negocio ') && params[0] === 9 && params[1] === 7))
    assert.ok(state.statements.some(({ sql, params }) => sql.startsWith('DELETE FROM usuario_imagen_registro')
      && params.join(',') === '7,business,9'))
    assert.ok(state.statements.every(({ sql }) => !/UPDATE cuenta|DELETE FROM cuenta|INSERT INTO movimiento/.test(sql)))
  })

  test('transfer uses the existing financial movement engine and commits with deletion', async (t) => {
    const state = deletionDatabase(t)
    const result = await deleteBusiness(7, 9, deletionInput({ mode: 'transfer', accountId: 12 }))
    assert.equal(result.movementId, 31)
    assert.equal(state.committed, true)
    const credit = state.statements.find(({ sql }) => sql.startsWith('UPDATE cuenta SET disponible'))
    assert.deepEqual(credit.params, ['125.50', 12, 7])
    const movement = state.statements.find(({ sql }) => sql.startsWith('INSERT INTO movimiento'))
    assert.deepEqual(movement.params.slice(0, 7), [7, null, null, null, null, 12, '125.50'])
    assert.equal(movement.params.at(-1), 'Cierre de negocio: Mi tienda')
    const credits = state.statements.filter(({ sql }) => sql.startsWith('UPDATE cuenta')).length
    await assert.rejects(deleteBusiness(7, 9, deletionInput({ mode: 'transfer', accountId: 12 })), { statusCode: 404 })
    assert.equal(state.statements.filter(({ sql }) => sql.startsWith('UPDATE cuenta')).length, credits)
  })

  test('a zero balance validates the destination but creates no zero-valued movement', async (t) => {
    const state = deletionDatabase(t, { balance: '0.00' })
    await deleteBusiness(7, 9, deletionInput({ mode: 'transfer', accountId: 12, expectedBalance: '0.00' }))
    assert.equal(state.committed, true)
    assert.ok(state.statements.some(({ sql }) => sql.startsWith('SELECT id, tipo FROM cuenta')))
    assert.ok(state.statements.every(({ sql }) => !/INSERT INTO movimiento|UPDATE cuenta/.test(sql)))
  })

  test('transfer rejects foreign accounts, credit accounts, negative balances and missing destinations', async (t) => {
    const state = deletionDatabase(t, { destinationOwner: 8 })
    const input = deletionInput({ mode: 'transfer', accountId: 12 })
    await assert.rejects(deleteBusiness(7, 9, input), { statusCode: 404 })
    state.destinationOwner = 7
    state.destinationType = 'Crédito'
    await assert.rejects(deleteBusiness(7, 9, input), { statusCode: 400 })
    state.destinationType = 'Débito'
    state.balance = '-10.00'
    await assert.rejects(deleteBusiness(7, 9, { ...input, expectedBalance: '-10.00' }), { statusCode: 409 })
    await assert.rejects(deleteBusiness(7, 9, { ...input, expectedBalance: '-10.00', accountId: null }), { statusCode: 400 })
    assert.equal(state.committed, false)
    assert.ok(state.statements.every(({ sql }) => !/^(INSERT|UPDATE|DELETE)/.test(sql)))
  })

  test('invalid confirmation and changed previews cannot delete or transfer anything', async (t) => {
    const state = deletionDatabase(t)
    for (const input of [null, deletionInput({ confirm: false }), deletionInput({ mode: 'unknown' })]) {
      await assert.rejects(deleteBusiness(7, 9, input), { statusCode: 400 })
    }
    assert.equal(state.statements.length, 0)
    for (const confirmationText of ['', 'Mi tienda', 'ACEPTAR', 'aceptar ']) {
      await assert.rejects(deleteBusiness(7, 9, deletionInput({ confirmationText })), { statusCode: 400 })
    }
    await assert.rejects(deleteBusiness(7, 9, deletionInput({ expectedBalance: '125.49' })), { statusCode: 409 })
    await assert.rejects(deleteBusiness(7, 9, deletionInput({ expectedAccountId: 12 })), { statusCode: 409 })
    assert.equal(state.committed, false)
    assert.ok(state.statements.every(({ sql }) => !/^(INSERT|UPDATE|DELETE)/.test(sql)))
  })

  test('both deletion options preserve an already-linked personal account and never duplicate its balance', async (t) => {
    const state = deletionDatabase(t, { accountId: 12 })
    for (const mode of ['transfer', 'discard']) {
      state.deleted = false
      const result = await deleteBusiness(7, 9, deletionInput({ mode, expectedAccountId: 12 }))
      assert.equal(result.personalAccountPreserved, true)
      assert.equal(result.movementId, null)
    }
    assert.ok(state.statements.every(({ sql }) => !/UPDATE cuenta|DELETE FROM cuenta|INSERT INTO movimiento/.test(sql)))
  })

  test('a failed deletion rolls back the financial credit', async (t) => {
    const state = deletionDatabase(t, { fail: (sql) => sql.startsWith('DELETE FROM negocio ') })
    await assert.rejects(deleteBusiness(7, 9, deletionInput({ mode: 'transfer', accountId: 12 })), /Fallo al eliminar/)
    assert.equal(state.committed, false)
    assert.equal(state.rolledBack, true)
    assert.ok(state.statements.some(({ sql }) => sql.startsWith('INSERT INTO movimiento')))
  })

  test('deletion removes the custom image through the existing storage engine after commit', async (t) => {
    const root = await storage(t)
    const created = database(t)
    const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#147d64' } }).png().toBuffer()
    await createBusiness(7, { name: 'Mi tienda', type: 'point-of-sale', moneyMode: 'business', image: image.toString('base64') })
    const reference = created.statements.find(({ sql }) => sql.startsWith('INSERT INTO usuario_imagen_registro')).params[3]
    const state = deletionDatabase(t, {
      images: [{ archivo: reference }], fail: (sql) => sql.startsWith('DELETE FROM negocio '),
    })
    t.mock.method(pool, 'execute', async (sql, params) => {
      assert.equal(state.committed, true)
      assert.match(sql, /^DELETE FROM archivo_borrado_pendiente/)
      assert.deepEqual(params, [reference])
      return [{ affectedRows: 1 }]
    })
    await assert.rejects(deleteBusiness(7, 9, deletionInput()), /Fallo al eliminar/)
    assert.ok((await readFile(join(root, reference))).length > 0)
    state.fail = null
    await deleteBusiness(7, 9, deletionInput())
    await assert.rejects(readFile(join(root, reference)), { code: 'ENOENT' })
  })

  test('failed image cleanup reports a warning and preserves the deletion queue', async (t) => {
    const state = deletionDatabase(t, { images: [{ archivo: 'invalid-reference' }] })
    let logged = false
    t.mock.method(console, 'error', () => { logged = true })
    t.mock.method(pool, 'execute', () => assert.fail('The pending reference must remain queued'))
    const result = await deleteBusiness(7, 9, deletionInput())
    assert.equal(state.committed, true)
    assert.equal(result.ok, true)
    assert.equal(logged, true)
    assert.match(result.warning, /pendiente de limpieza/)
  })

  test('deletion and preview routes authenticate before accessing data or reading confirmation', async () => {
    const helpers = {
      getUserId: async () => null,
      readJson: () => assert.fail('Must authenticate first'),
      sendJson: () => assert.fail('Must authenticate first'),
    }
    for (const [method, path] of [['GET', '/api/businesses/9/deletion-preview'], ['DELETE', '/api/businesses/9']]) {
      assert.equal(await handleBusinessRoute({ method }, {}, new URL(path, 'http://localhost'), helpers), true)
    }
    assert.equal(await handleBusinessRoute({ method: 'DELETE' }, {}, new URL('/api/businesses', 'http://localhost'), helpers), false)
  })

})
