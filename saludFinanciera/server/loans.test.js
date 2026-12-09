import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { createLoan, deleteLoan, getLoans, updateLoan } from './loans.js'
import { deleteMovement, getRelatedMovements, saveMovement } from './movements.js'
import { handleFinanceRoute } from './routes.js'

const input = {
  name: 'Ana', type: 'me_deben', principal: '100.00', startDate: '2026-11-19',
  commitmentDate: '2026-12-19', accountId: 2, recordDisbursement: true, notes: 'Préstamo personal',
}

function ledger(t) {
  const state = {
    accounts: [{ id: 2, userId: 7, available: 1000 }, { id: 3, userId: 8, available: 500 }],
    loans: [], movements: [], nextLoan: 1, nextMovement: 1,
  }
  const calls = []
  let snapshot
  const connection = {
    async beginTransaction() { snapshot = structuredClone(state) },
    async commit() { snapshot = null },
    async rollback() { Object.assign(state, snapshot); snapshot = null },
    release() {},
    async execute(sql, params) {
      calls.push({ sql, params })
      if (sql.includes('usuario_imagen_registro')) return [{ affectedRows: 0 }]
      if (sql.includes('FROM movimiento_evidencia')) return [[]]
      if (sql.startsWith('INSERT INTO prestamo')) {
        const [userId, name, type, principal, startDate, commitmentDate, accountId, legacy, notes, depositDetails,
          communicationEnabled, whatsAppPhone, whatsAppMessage] = params
        const id = state.nextLoan++
        state.loans.push({ id, userId, name, type, principal, startDate, commitmentDate, accountId, legacy, notes, depositDetails,
          communicationEnabled, whatsAppPhone, whatsAppMessage })
        return [{ insertId: id }]
      }
      if (sql.includes('FROM prestamo WHERE id_usuario')) {
        return [state.loans.filter((loan) => loan.userId === params[0] && params.slice(1).includes(loan.id))
          .map((loan) => ({ id: loan.id, tipo: loan.type, monto: loan.principal, startDate: loan.startDate }))]
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM prestamo WHERE id =')) {
        return [state.loans.filter((loan) => loan.id === params[0] && loan.userId === params[1])]
      }
      if (sql.startsWith('UPDATE prestamo SET notificacion_whatsapp_automatica')) {
        const loan = state.loans.find((loan) => loan.id === params[0] && loan.userId === params[1])
        if (loan) loan.automaticNotification = 0
        return [{ affectedRows: loan ? 1 : 0 }]
      }
      if (sql.startsWith('UPDATE prestamo SET monto')) {
        const loan = state.loans.find((loan) => loan.id === params[1] && loan.userId === params[2])
        if (loan) loan.principal = params[0]
        return [{ affectedRows: loan ? 1 : 0 }]
      }
      if (sql.startsWith('UPDATE prestamo')) {
        const [name, commitmentDate, accountId, notes, depositDetails, communicationEnabled, whatsAppPhone, whatsAppMessage, id, userId] = params
        Object.assign(state.loans.find((loan) => loan.id === id && loan.userId === userId),
          { name, commitmentDate, accountId, notes, depositDetails, communicationEnabled, whatsAppPhone, whatsAppMessage })
        return [{ affectedRows: 1 }]
      }
      if (sql.startsWith('DELETE FROM prestamo')) {
        state.loans = state.loans.filter((loan) => loan.id !== params[0] || loan.userId !== params[1])
        return [{ affectedRows: 1 }]
      }
      if (sql.includes('SELECT id FROM cuenta WHERE')) {
        return [state.accounts.filter((account) => account.id === params[0] && account.userId === params[1])]
      }
      if (sql.includes('SELECT id, disponible, tipo FROM cuenta')) {
        return [state.accounts.filter((account) => account.userId === params[0] && params.slice(1).includes(account.id))
          .map((account) => ({ id: account.id, disponible: account.available, tipo: 'Tarjeta de débito' }))]
      }
      if (sql.startsWith('UPDATE cuenta SET disponible')) {
        const [amount, id, userId] = params
        const account = state.accounts.find((row) => row.id === id && row.userId === userId)
        const subtract = sql.includes('disponible -')
        if (!account || (subtract && account.available < Number(amount))) return [{ affectedRows: 0 }]
        account.available = Math.round((account.available + Number(amount) * (subtract ? -1 : 1)) * 100) / 100
        return [{ affectedRows: 1 }]
      }
      if (sql.includes('SELECT COALESCE(SUM(monto), 0)')) {
        const paid = state.movements.filter((row) => row.id_usuario === params[0] && row.id_prestamo === params[1] &&
          row.clase_prestamo === 'abono' && row.id !== params[2]).reduce((total, row) => total + Math.round(Number(row.monto) * 100), 0) / 100
        return [[{ paid: paid.toFixed(2) }]]
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM movimiento WHERE id =')) {
        return [state.movements.filter((row) => row.id === params[0] && row.id_usuario === params[1])]
      }
      if (sql.includes('SELECT id FROM movimiento WHERE id_prestamo')) {
        return [state.movements.filter((row) => row.id_prestamo === params[0] && row.id_usuario === params[1])]
      }
      if (sql.startsWith('INSERT INTO movimiento')) {
        const [id_usuario, id_plan_futuro, id_suscripcion, id_categoria, id_cuenta_origen, id_cuenta_destino, monto, fecha, id_prestamo, clase_prestamo] = params
        const id = state.nextMovement++
        state.movements.push({ id, id_usuario, id_plan_futuro, id_suscripcion, id_categoria, id_cuenta_origen, id_cuenta_destino, monto, fecha, id_prestamo, clase_prestamo })
        return [{ insertId: id }]
      }
      if (sql.startsWith('UPDATE movimiento')) {
        const [id_plan_futuro, id_suscripcion, id_categoria, id_cuenta_origen, id_cuenta_destino, monto, fecha, id_prestamo, clase_prestamo, id_usuario_destino, id, userId] = params
        Object.assign(state.movements.find((row) => row.id === id && row.id_usuario === userId),
          { id_plan_futuro, id_suscripcion, id_categoria, id_cuenta_origen, id_cuenta_destino, monto, fecha, id_prestamo, clase_prestamo, id_usuario_destino })
        return [{ affectedRows: 1 }]
      }
      if (sql.startsWith('DELETE FROM movimiento')) {
        state.movements = state.movements.filter((row) => row.id !== params[0] || row.id_usuario !== params[1])
        return [{ affectedRows: 1 }]
      }
      assert.fail(sql)
    },
  }
  t.mock.method(pool, 'getConnection', async () => connection)
  return { state, calls }
}

function payment(loanId, amount = '40', type = 'me_deben') {
  return {
    loanId, amount, date: '2026-11-20', operation: type === 'me_deben' ? 'income' : 'expense',
    ...(type === 'me_deben' ? { destinationAccountId: 2 } : { originAccountId: 2 }),
  }
}

for (const type of ['me_deben', 'debo']) {
  test(`new loan ${type} moves money once, repayments reverse the direction, edits and deletion update balances`, async (t) => {
    const { state } = ledger(t)
    const { id, movementId } = await createLoan(7, { ...input, type })
    assert.equal(state.accounts[0].available, type === 'me_deben' ? 900 : 1100)
    assert.equal(state.movements[0].id_prestamo, id)
    assert.equal(state.movements[0].clase_prestamo, 'desembolso')
    assert.equal(state.movements[0].id, movementId)
    const { id: repayment } = await saveMovement(7, payment(id, '40', type))
    assert.equal(state.accounts[0].available, type === 'me_deben' ? 940 : 1060)
    await saveMovement(7, payment(id, '60', type), repayment)
    assert.equal(state.accounts[0].available, type === 'me_deben' ? 960 : 1040)
    assert.equal(state.loans[0].principal, '100.00')
    await deleteMovement(7, repayment)
    assert.equal(state.accounts[0].available, type === 'me_deben' ? 900 : 1100)
    assert.equal(state.movements.length, 1)
  })
}

test('historical loans create no movement and do not change balances; no payments before registration start', async (t) => {
  const { state } = ledger(t)
  const { id, movementId } = await createLoan(7, { ...input, accountId: null, recordDisbursement: false })
  assert.equal(movementId, null)
  assert.equal(state.accounts[0].available, 1000)
  assert.equal(state.movements.length, 0)
  await assert.rejects(saveMovement(7, { ...payment(id), date: '2026-11-18' }), { statusCode: 400 })
  await saveMovement(7, payment(id, '100'))
  assert.equal(state.accounts[0].available, 1100)
})

test('overpayments, incorrect direction, foreign accounts and foreign loans fail without any balance mutation', async (t) => {
  const { state } = ledger(t)
  const { id } = await createLoan(7, input)
  await saveMovement(7, payment(id, '80'))
  const snapshot = structuredClone(state)
  for (const [userId, data, statusCode] of [
    [7, payment(id, '20.01'), 409],
    [7, { ...payment(id), operation: 'expense', originAccountId: 2, destinationAccountId: null }, 400],
    [7, { ...payment(id, '10'), destinationAccountId: 3 }, 404],
    [8, payment(id, '10'), 404],
    [7, { ...payment(id, '10'), categoryId: 1 }, 400],
    [7, { ...payment(id, '10'), planId: 1 }, 400],
    [7, { ...payment(id, '10'), subscriptionId: 1 }, 400],
    [7, { ...payment(id, '10'), loanKind: 'desembolso' }, 400],
  ]) {
    await assert.rejects(saveMovement(userId, data), { statusCode })
    assert.deepEqual(state, snapshot)
  }
})

test('failed new loan disbursement rolls back the loan itself and never leaves half-saved balances', async (t) => {
  const { state } = ledger(t)
  await assert.rejects(createLoan(7, { ...input, principal: '1000.01' }), { statusCode: 409 })
  assert.equal(state.loans.length, 0)
  assert.equal(state.movements.length, 0)
  assert.equal(state.accounts[0].available, 1000)
  await assert.rejects(createLoan(7, { ...input, accountId: 3 }), { statusCode: 404 })
  assert.equal(state.loans.length, 0)
  await assert.rejects(createLoan(7, { ...input, accountId: null }), { statusCode: 400 })
  assert.equal(state.loans.length, 0)
})

test('desembolsos cannot be edited or deleted; correcting principal preserves direction and account balance', async (t) => {
  const { state } = ledger(t)
  const { id, movementId } = await createLoan(7, input)
  await assert.rejects(saveMovement(7, payment(id), movementId), { statusCode: 409 })
  await assert.rejects(deleteMovement(7, movementId), { statusCode: 409 })
  await updateLoan(7, id, { ...input, name: 'Ana nueva', commitmentDate: '2027-01-19', principal: '999', type: 'debo' })
  assert.equal(state.loans[0].name, 'Ana nueva')
  assert.equal(state.loans[0].commitmentDate, '2027-01-19')
  assert.equal(state.loans[0].principal, '999')
  assert.equal(state.loans[0].type, 'me_deben')
  assert.equal(state.accounts[0].available, 900)
  assert.equal(state.movements[0].monto, '100.00')
  await assert.rejects(deleteLoan(7, id), { statusCode: 409 })
  await assert.rejects(updateLoan(8, id, input), { statusCode: 404 })
  await assert.rejects(deleteLoan(8, id), { statusCode: 404 })
})

test('correcting principal preserves payments and rejects amounts below paid, invalid amounts and other owners', async (t) => {
  const { state } = ledger(t)
  const { id } = await createLoan(7, { ...input, recordDisbursement: false })
  await saveMovement(7, payment(id, '40'))
  const movements = structuredClone(state.movements)
  const accounts = structuredClone(state.accounts)
  await updateLoan(7, id, { ...input, principal: '60.50' })
  assert.equal(state.loans[0].principal, '60.50')
  assert.deepEqual(state.movements, movements)
  assert.deepEqual(state.accounts, accounts)
  await assert.rejects(updateLoan(7, id, { ...input, principal: '39.99' }), { statusCode: 409 })
  assert.equal(state.loans[0].principal, '60.50')
  await updateLoan(7, id, { ...input, principal: '40.00' })
  assert.equal(state.loans[0].principal, '40.00')
  for (const principal of ['0', '-1', 'abc', '40.001', null]) {
    await assert.rejects(updateLoan(7, id, { ...input, principal }), { statusCode: 400 })
  }
  await assert.rejects(updateLoan(8, id, { ...input, principal: '80' }), { statusCode: 404 })
  const { principal, ...metadata } = input
  await updateLoan(7, id, { ...metadata, name: 'Ana nueva' })
  assert.equal(state.loans[0].principal, '40.00')
})

test('deleting historical loans without movements is permitted and cents remain exact at payoff', async (t) => {
  const { state } = ledger(t)
  const { id } = await createLoan(7, { ...input, principal: '0.30', recordDisbursement: false })
  await saveMovement(7, payment(id, '0.10'))
  await saveMovement(7, payment(id, '0.20'))
  assert.equal(state.accounts[0].available, 1000.3)
  await assert.rejects(saveMovement(7, payment(id, '0.01')), { statusCode: 409 })
  await deleteMovement(7, 1)
  await deleteMovement(7, 2)
  await deleteLoan(7, id)
  assert.equal(state.loans.length, 0)
  assert.equal(state.accounts[0].available, 1000)
})

test('reassigning a repayment locks both loan IDs in order and excludes its old amount when validating edits', async (t) => {
  const { state, calls } = ledger(t)
  const first = await createLoan(7, { ...input, recordDisbursement: false })
  const second = await createLoan(7, { ...input, recordDisbursement: false })
  const { id } = await saveMovement(7, payment(first.id, '100'))
  await saveMovement(7, payment(first.id, '90'), id)
  await saveMovement(7, payment(second.id, '80'), id)
  assert.equal(state.movements[0].id_prestamo, second.id)
  assert.equal(state.accounts[0].available, 1080)
  const locks = calls.filter(({ sql }) => sql.includes('FROM prestamo WHERE id_usuario'))
  assert.deepEqual(locks.at(-1).params, [7, first.id, second.id])
})

test('loan reads sum only repayments and all history queries retain owner filtering and movement IDs', async (t) => {
  const calls = []
  t.mock.method(pool, 'execute', async (sql, params) => { calls.push({ sql, params }); return [[]] })
  await getLoans(7)
  assert.match(calls[0].sql, /clase_prestamo = 'abono'/)
  assert.match(calls[0].sql, /p.monto - COALESCE\(a.paid, 0\) AS remaining/)
  assert.match(calls[0].sql, /p.comunicacion_whatsapp AS communicationEnabled/)
  assert.match(calls[0].sql, /p.telefono_whatsapp AS whatsAppPhone/)
  assert.match(calls[0].sql, /p.mensaje_whatsapp AS whatsAppMessage/)
  assert.deepEqual(calls[0].params, [7, 7])
  await getRelatedMovements(7, 'loan', 5)
  assert.match(calls[1].sql, /SELECT m.id/)
  assert.match(calls[1].sql, /WHERE \(m.id_usuario = \? OR m.id_usuario_destino = \?\) AND m.id_prestamo = \?/)
  assert.doesNotMatch(calls[1].sql, /LIMIT/)
  assert.deepEqual(calls[1].params, [7, 7, 5])
})

test('loan creation rejects missing/invalid dates, zero amounts, unknown types and ambiguous mode', async () => {
  for (const change of [
    { name: '' }, { type: 'otro' }, { principal: '0' }, { principal: '-1' },
    { startDate: '2026-02-30' }, { commitmentDate: '2026-11-18' }, { commitmentDate: '' },
    { recordDisbursement: undefined },
  ]) await assert.rejects(createLoan(7, { ...input, ...change }), { statusCode: 400 })
})

test('optional WhatsApp communication is normalized, saved on edits and cleared when disabled without moving money', async (t) => {
  const { state, calls } = ledger(t)
  const contact = { communicationEnabled: true, communicationMode: 'manual', whatsAppPhone: '+52 (55) 1234-5678',
    whatsAppMessage: ' Hola {persona}, tu saldo es {saldo}, para {fecha}. ' }
  const { id } = await createLoan(7, { ...input, recordDisbursement: false, ...contact })
  assert.equal(state.loans[0].whatsAppPhone, '525512345678')
  assert.equal(state.loans[0].whatsAppMessage, contact.whatsAppMessage.trim())
  assert.equal(state.loans[0].communicationEnabled, 1)
  await updateLoan(7, id, { ...input, ...contact, whatsAppMessage: 'Mensaje nuevo' })
  assert.equal(state.loans[0].whatsAppMessage, 'Mensaje nuevo')
  await updateLoan(7, id, { ...input, communicationEnabled: false })
  assert.equal(state.loans[0].communicationEnabled, 0)
  assert.equal(state.loans[0].whatsAppPhone, null)
  assert.equal(state.loans[0].whatsAppMessage, null)
  assert.equal(state.movements.length, 0)
  assert.equal(state.accounts[0].available, 1000)
  for (const { sql, params } of calls) assert.equal((sql.match(/\?/g) || []).length, params.length)
})

test('invalid WhatsApp contacts and unavailable automatic mode are rejected before saving', async () => {
  const contact = { communicationEnabled: true, whatsAppPhone: '525512345678', whatsAppMessage: 'Hola' }
  for (const change of [
    { whatsAppPhone: '' }, { whatsAppPhone: '0012345678' }, { whatsAppPhone: '1234567890123456' },
    { whatsAppPhone: '55abc12345678' }, { whatsAppMessage: '' }, { whatsAppMessage: 'x'.repeat(1001) },
    { whatsAppMessage: 'Hola\u0000' }, { communicationEnabled: 'true' }, { communicationMode: 'automatic' },
  ]) {
    await assert.rejects(createLoan(7, { ...input, ...contact, ...change }), { statusCode: 400 })
    await assert.rejects(updateLoan(7, 1, { ...input, ...contact, ...change }), { statusCode: 400 })
  }
})

test('loan routes require authentication and family view never permits loan mutations', async () => {
  for (const [method, path] of [['GET', '/api/loans'], ['POST', '/api/loans'], ['PUT', '/api/loans/8'], ['DELETE', '/api/loans/8']]) {
    assert.equal(await handleFinanceRoute({ method }, {}, new URL(`http://localhost${path}`), {
      getUserId: async () => null,
      readJson: () => assert.fail('Must not read'),
      sendJson: () => assert.fail('Must not succeed'),
    }), true)
    if (method !== 'GET') {
      await assert.rejects(handleFinanceRoute({ method }, {}, new URL(`http://localhost${path}?view=family`), {
        getUserId: async () => 7,
        readJson: () => assert.fail('Must not read'),
        sendJson: () => assert.fail('Must not succeed'),
      }), { statusCode: 403 })
    }
  }
})
