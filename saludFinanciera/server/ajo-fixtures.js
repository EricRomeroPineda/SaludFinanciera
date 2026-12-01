// Synthetic records shared by Ajo's service and route tests.
export function installAjoFixtures(t, pool) {
  const data = {
    family: false,
    accounts: {
      7: [
        { id: 71, name: 'BBVA Nómina', type: 'Tarjeta de débito', available: '1600.00' },
        { id: 72, name: 'BBVA Viajes', type: 'Tarjeta de débito', available: '400.00' },
        { id: 73, name: 'Crédito Azul', type: 'Tarjeta de crédito', available: '8000', total: '10000',
          paymentDueDate: '2026-12-10', paymentToAvoidInterest: '1000', paymentTransfers: '400' },
      ],
      8: [{ id: 81, name: 'Cuenta privada de B', type: 'Efectivo', available: '9000.00' }],
    },
    movements: {
      7: [
        { id: 701, amount: '201.99', date: '2026-11-25', originAccountId: 71, originAccount: 'BBVA Nómina', categoryId: null },
        { id: 702, amount: '700.00', date: '2026-11-24', originAccountId: 72, originAccount: 'BBVA Viajes', categoryId: 21, category: 'Comida', categoryType: 'gasto' },
        { id: 703, amount: '1000.00', date: '2026-11-10', originAccountId: 71, originAccount: 'BBVA Nómina', categoryId: 21, category: 'Comida', categoryType: 'gasto' },
      ],
      8: [{ id: 801, amount: '811.11', date: '2026-11-25', originAccountId: 81, originAccount: 'Cuenta privada de B' }],
    },
    categories: {
      7: [{ id: 21, name: 'Comida', type: 'gasto', isPersonal: 1 }],
      8: [{ id: 22, name: 'Privada B', type: 'gasto', isPersonal: 1 }],
    },
    plans: {
      7: [{ id: 1, name: 'Fondo', goal: '1000', saved: '300', remaining: '700', contribution: '200', contributionDay: 15,
        periodUnit: 'mes', startDate: '2026-11-01' }],
      8: [],
    },
    loans: { 7: [], 8: [] },
    subscriptions: { 7: [], 8: [] },
    updates: 0,
    adviceCache: {},
    queries: [],
  }
  const execute = async (sql, params = []) => {
    data.queries.push({ sql, params })
    if (sql.startsWith('INSERT INTO ajo_consejo_cache')) return [{ affectedRows: 1 }]
    if (sql.includes('FROM ajo_consejo_cache')) return [[data.adviceCache[params[0]] || { payload: null, expiresAt: 0 }]]
    if (sql.startsWith('UPDATE ajo_consejo_cache')) {
      data.adviceCache[params[2]] = { payload: params[0], expiresAt: params[1] }
      return [{ affectedRows: 1 }]
    }
    if (sql.includes('FROM familia f')) return [data.family && [7, 8].includes(Number(params[0]))
      ? [{ id: 90, name: 'Familia ficticia', creatorId: 7 }] : []]
    if (sql.includes('FROM familia_integrante i INNER JOIN usuario')) return [[{ id: 7, name: 'A' }, { id: 8, name: 'B' }]]
    const userId = Number(params[0])
    if (sql.includes('FROM movimiento m INNER JOIN cuenta c') || sql.includes('FROM movimiento m\n       INNER JOIN cuenta c')) {
      const row = (data.movements[params[1]] || []).find((row) => row.id === Number(params[0]) && row.originAccountId && !row.destinationAccountId
        && !row.archivedFamily && !row.loanId && !row.planId && !row.subscriptionId)
      return [row ? [{ ...row, accountName: row.originAccount }] : []]
    }
    if (sql.startsWith('SELECT id FROM categorias WHERE id')) {
      return [[...(data.categories[params[1]] || []).filter((row) => row.id === Number(params[0]))]]
    }
    if (sql.startsWith('UPDATE movimiento SET id_categoria')) {
      const row = (data.movements[params[2]] || []).find((row) => row.id === Number(params[1]))
      if (!row) throw new Error('Fixture: unscoped update')
      row.categoryId = Number(params[0])
      row.category = data.categories[params[2]].find((cat) => cat.id === row.categoryId).name
      row.categoryType = 'gasto'
      data.updates++
      return [{ affectedRows: 1 }]
    }
    if (sql.includes('FROM cuenta')) return [structuredClone(data.accounts[userId] || [])]
    if (sql.includes('FROM categorias')) return [structuredClone(data.categories[userId] || [])]
    if (sql.includes('FROM plan_futuro AS p')) return [structuredClone(data.plans[userId] || [])]
    if (sql.includes('FROM suscripciones AS s')) return [structuredClone(data.subscriptions[userId] || [])]
    if (sql.includes('FROM prestamo p')) return [structuredClone(data.loans[userId] || [])]
    if (sql.startsWith('SELECT m.id, m.monto AS amount')) return [structuredClone(data.movements[userId] || [])]
    if (sql.includes('FROM movimiento AS m') || sql.includes('FROM movimiento_presupuesto AS b')) return [[]]
    throw new Error(`Unexpected fixture query: ${sql}`)
  }
  t.mock.method(pool, 'execute', execute)
  t.mock.method(pool, 'getConnection', async () => ({
    execute, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
  }))
  return data
}
