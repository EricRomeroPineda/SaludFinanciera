import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { pool } from '../../server/db.js'
import { installAjoFixtures } from '../server/ajo-fixtures.js'
import { handleAjoRoute } from '../../server/ajo.js'

registerHooks({
  load(url, context, next) {
    if (url.endsWith('.css?inline')) return { format: 'module', source: 'export default ""', shortCircuit: true }
    return next(url, context)
  },
})
const components = new Map()
globalThis.customElements = { define: (name, component) => components.set(name, component) }
const { AjoChat } = await import('./ajo-chat.js')
await import('./salud-financiera.js')
const { AjoRating } = await import('./ajo-rating.js')
const methods = (prototype) => Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(prototype))
  .filter(([name, descriptor]) => name !== 'constructor' && typeof descriptor.value === 'function')
  .map(([name, descriptor]) => [name, descriptor.value]))
const flatten = (value) => Array.isArray(value) ? value.map(flatten).join('')
  : value?.strings ? value.strings.reduce((output, part, index) => output + part + flatten(value.values[index]), '')
    : value == null || typeof value === 'function' ? '' : String(value)

function state(changes = {}) {
  return {
    ...methods(AjoChat.prototype), messages: [], context: {}, sessionId: 7, analysisEnabled: true, showOptions: true, opened: true,
    busy: false, useGemini: false, receiptFile: null, requestUpdate() {}, dispatchEvent() {},
    renderRoot: { querySelector: () => null }, ...changes,
  }
}

test('restoring chat removes obsolete provider warnings without discarding local financial answers', (t) => {
  const saved = {
    messages: [
      { id: 'local', role: 'assistant', text: 'Respuesta local conservada.', data: { intent: 'balance' } },
      { id: 'old', role: 'assistant', text: 'Gemini rechazó la autenticación (HTTP 401). Ajo conservó la respuesta local; puedes seguir consultando tus finanzas.' },
      { id: 'transient', role: 'assistant', text: 'Aviso temporal', transientAi: true },
    ],
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  let persisted
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: () => JSON.stringify(saved),
    setItem: (_, value) => { persisted = JSON.parse(value) },
  } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })
  const chat = state()
  chat.restoreConversation()
  assert.deepEqual(chat.messages.map((message) => message.id), ['local'])
  chat.messages.push({ id: 'new', role: 'assistant', text: 'Fallo nuevo', transientAi: true })
  chat.persistConversation()
  assert.deepEqual(persisted.messages.map((message) => message.id), ['local'])
})

test('a new Gemini attempt replaces transient errors while preserving financial replies', async (t) => {
  let aiStatus = 'error'
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    intent: 'balance', message: 'Respuesta financiera local.', available: 2000,
    gemini: { status: aiStatus, message: aiStatus === 'error' ? 'Fallo temporal de IA' : 'Consejo actualizado' },
  })))
  const chat = state({ useGemini: true })
  await chat.sendMessage('Consulta sintetica')
  assert.equal(chat.messages.filter((message) => message.transientAi).length, 1)
  assert.ok(chat.messages.some((message) => message.data?.available === 2000))
  aiStatus = 'ready'
  await chat.sendMessage('Otra consulta sintetica')
  assert.equal(chat.messages.filter((message) => message.transientAi).length, 0)
  assert.equal(chat.messages.filter((message) => message.data?.available === 2000).length, 2)
  assert.ok(chat.messages.some((message) => message.text === 'Consejo actualizado'))
})

test('monthly rating displays the evaluated month, score color, saved date and next evaluation', () => {
  const rating = { month: '2026-11', score: 20, income: '1000', expenses: '800', evaluatedAt: '2026-11-30 12:00:00',
    nextEvaluation: '2026-12-31', days: 31 }
  for (const [score, color] of [[20, 'green'], [10, 'orange'], [0, 'red']]) {
    const markup = flatten(AjoRating.prototype.render.call({ rating: { ...rating, score } }))
    assert.ok(markup.includes(`class=${color}`))
    assert.match(markup, /noviembre de 2026/)
    assert.match(markup, /2026-11-30 12:00:00/)
    assert.match(markup, /2026-12-31 \(31 días\)/)
    assert.ok(markup.includes(`value=${score}`))
    assert.match(markup, /alt="Ajo, tu asistente financiero"/)
    assert.match(markup, /Tus datos registrados de noviembre de 2026/)
    assert.match(markup, /\$1,000\.00/)
    assert.match(markup, /\$800\.00/)
  }
  const missing = flatten(AjoRating.prototype.render.call({ rating: { ...rating, score: null } }))
  assert.match(missing, /Datos insuficientes/)
  assert.doesNotMatch(missing, /<progress/)
})

function api(t) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 29, 12) })
  const data = installAjoFixtures(t, pool)
  let userId = 7
  const requests = []
  t.mock.method(globalThis, 'fetch', async (path, options = {}) => {
    requests.push({ path, options })
    let status = 200
    let payload
    try {
      const handled = await handleAjoRoute({ method: options.method || 'GET' }, {}, new URL(path, 'http://localhost'), {
        getUserId: async () => userId,
        readJson: async () => JSON.parse(options.body),
        sendJson: (_, code, result) => { status = code; payload = result },
      })
      assert.equal(handled, true)
    } catch (error) {
      status = error.statusCode || 500
      payload = { error: error.message }
    }
    return new Response(JSON.stringify(payload), { status })
  })
  return { data, requests, login: (id) => { userId = id } }
}

test('chat journey: typed account question, real-name choice, esa cuenta, then largest expense', async (t) => {
  api(t)
  const chat = state()
  await chat.sendMessage('¿Cuánto tengo en BBVA?')
  const choice = chat.messages.at(-1).data
  assert.equal(choice.intent, 'account-choice')
  await chat.sendMessage(choice.resume.message, choice.resume.action, '', { accountId: 71 })
  assert.equal(chat.context.accountId, 71)
  await chat.sendMessage('¿Y cuánto gasté de esa cuenta esta quincena?')
  assert.equal(chat.messages.at(-1).data.total, 201.99)
  await chat.sendMessage('Muéstrame el gasto más grande')
  assert.equal(chat.messages.at(-1).data.movements[0].id, 701)
  assert.equal(chat.context.accountId, 71)
  assert.equal(chat.busy, false)
  assert.equal(chat.showOptions, false)
})

test('launcher generates once and rotates at 20 seconds without further Gemini calls', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    calls++
    assert.equal(path, '/api/ajo/advice')
    assert.deepEqual(JSON.parse(options.body), { useGemini: true })
    return new Response(JSON.stringify({ status: 'ready', messages: ['Consejo uno', 'Consejo dos', 'Consejo tres'] }))
  })
  const chat = state({ useGemini: true })
  await chat.refreshLauncherAdvice()
  assert.equal(calls, 1)
  assert.match(flatten(chat.render()), /Consejo uno/)
  t.mock.timers.tick(20000)
  assert.match(flatten(chat.render()), /Consejo dos/)
  t.mock.timers.tick(20000)
  assert.match(flatten(chat.render()), /Consejo tres/)
  assert.equal(calls, 1)
  chat.stopAdvice()
  t.mock.timers.tick(20000)
  assert.equal(chat.adviceIndex, 2)
  let refreshed = 0
  chat.refreshLauncherAdvice = () => { refreshed++ }
  chat.scheduleAdvice()
  t.mock.timers.tick(300)
  chat.scheduleAdvice()
  t.mock.timers.tick(599)
  assert.equal(refreshed, 0)
  t.mock.timers.tick(1)
  assert.equal(refreshed, 1)
  chat.useGemini = false
  chat.scheduleAdvice()
  t.mock.timers.tick(20000)
  assert.equal(refreshed, 1)
  assert.equal(calls, 1)
})

test('obsolete launcher advice cannot return after logout or clearing the session', async (t) => {
  let resolve
  t.mock.method(globalThis, 'fetch', () => new Promise((done) => { resolve = done }))
  const chat = state({ useGemini: true })
  const pending = chat.refreshLauncherAdvice()
  chat.clearConversation()
  resolve(new Response(JSON.stringify({ status: 'ready', messages: ['Datos anteriores'] })))
  await pending
  assert.deepEqual(chat.launcherAdvice, [])
  assert.equal(chat.adviceLoading, false)
})

test('menu does not query advice or chat data; clicking Ajo requests the finance section', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('No financial queries in menu'))
  const events = []
  const chat = state({ analysisEnabled: false, useGemini: true,
    dispatchEvent: (event) => events.push(event.type) })
  chat.scheduleAdvice()
  await chat.refreshLauncherAdvice()
  chat.open()
  assert.deepEqual(events, ['ajo-open-finance'])
})
test('AI control remains in the header and options describe both modes with dated local commentary', async (t) => {
  api(t)
  const chat = state()
  let markup = flatten(chat.render())
  assert.match(markup.split('</header>')[0], /aria-label="Usar IA"/)
  assert.match(markup, /role="tooltip">Con IA:/)
  assert.match(markup, /Opciones sin IA/)
  chat.useGemini = true
  markup = flatten(chat.render())
  assert.match(markup, /Opciones con IA/)
  assert.match(markup, /Explicar mi quincena · IA/)
  chat.useGemini = false
  await chat.chooseAction('explain')
  const message = chat.messages.at(-1)
  assert.equal(message.data.intent, 'explain')
  assert.ok(message.data.commentary.includes(message.data.periods.current.start))
  assert.ok(message.data.commentary.includes(message.data.periods.current.end))
  assert.ok(message.data.commentary.includes(message.data.periods.previous.start))
  assert.ok(flatten(chat.renderData(message)).includes(message.data.commentary))
})

test('AI is enabled for new sessions while a saved opt-out remains respected', (t) => {
  const store = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })

  const freshSession = state({ analysisEnabled: false })
  freshSession.updated(new Set(['sessionId']))
  assert.equal(freshSession.useGemini, true)

  store.set('ajo-ai-consent:7', 'false')
  const optedOutSession = state({ analysisEnabled: false })
  optedOutSession.updated(new Set(['sessionId']))
  assert.equal(optedOutSession.useGemini, false)
})

test('chat journey: suggestion opens a preview; confirmation refreshes advice and comparison and fires screen refresh', async (t) => {
  const { data } = api(t)
  const events = []
  const chat = state({ dispatchEvent: (event) => events.push(event.type) })
  await chat.sendMessage('', 'explain')
  await chat.refreshSuggestion()
  assert.equal(chat.suggestion.kind, 'classification')
  await chat.runAction(chat.suggestion.action)
  const preview = chat.messages.at(-1)
  assert.equal(preview.data.intent, 'classify')
  assert.equal(data.updates, 0)
  chat.updateData(preview.id, { ...preview.data, categoryId: 21 })
  await chat.confirmClassification(chat.messages.find((row) => row.id === preview.id))
  assert.equal(data.updates, 1)
  assert.equal(chat.messages.find((row) => row.id === preview.id).data.saved, true)
  assert.notEqual(chat.suggestion.kind, 'classification')
  assert.ok(events.includes('finance-data-changed'))
  const explanation = chat.messages.find((row) => row.data?.intent === 'explain').data
  assert.equal(explanation.categories.find((row) => row.name === 'Comida').current, 901.99)
})

test('discarded suggestion stays hidden on reopening and becomes visible when its situation changes', async (t) => {
  const store = new Map()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  Object.defineProperty(globalThis, 'localStorage', { value: {
    getItem: (key) => store.get(key), setItem: (key, value) => store.set(key, value),
  }, configurable: true })
  const chat = state({ suggestion: { id: 'situation-a' } })
  chat.dismissSuggestion()
  assert.equal(chat.suggestionDismissed(), true)
  const reopened = state({ suggestion: { id: 'situation-a' } })
  assert.equal(reopened.suggestionDismissed(), true)
  reopened.suggestion = { id: 'situation-b' }
  assert.equal(reopened.suggestionDismissed(), false)
})

test('suggestion and actions do not replace the composer or remove free typing', () => {
  const chat = state({ suggestion: { id: 'a', message: 'Consejo ficticio', evidence: 'Dato ficticio', action: { label: 'Actuar' } },
    suggestionDismissed: () => false })
  const markup = flatten(chat.render())
  assert.match(markup, /Sugerencia de Ajo/)
  assert.match(markup, /Consejo ficticio/)
  assert.match(markup, /Dato ficticio/)
  assert.match(markup, /Actuar/)
  assert.match(markup, /<footer class="composer">/)
  assert.match(markup, /Pregúntame o cuéntame un gasto/)
  assert.match(AjoChat.styles.cssText, /grid-template-rows: auto auto minmax\(0, 1fr\) auto/)
  assert.match(AjoChat.styles.cssText, /@media \(max-width: 650px\)/)
})

test('navigation opens the actual account and preserves account/period filters in the movement register', async () => {
  const prototype = components.get('salud-financiera').prototype
  const calendar = { loadMonth: async () => {}, selectedDay: '' }
  const account = { id: 71, name: 'BBVA Nómina' }
  const finance = {
    ...methods(prototype), dashboard: { accounts: [account] }, refreshDashboard: async () => {},
    updateComplete: Promise.resolve(), renderRoot: { querySelector: () => calendar },
  }
  await finance.navigateFromAjo({ target: 'account', accountId: 71 })
  assert.equal(finance.activeTab, 'cards')
  assert.equal(finance.selectedCard, account)
  await finance.navigateFromAjo({ target: 'movements', accountId: 71, period: { start: '2026-11-16', end: '2026-11-29' } })
  assert.equal(finance.activeTab, 'movements')
  assert.equal(calendar.assistantFilter.accountId, 71)
  assert.equal(calendar.assistantFilter.period.start, '2026-11-16')
  assert.equal(calendar.scope, 'all')
  await finance.navigateFromAjo({ target: 'account', accountId: 81 })
  assert.match(finance.error, /no está disponible/)
})

test('delete conversation asks confirmation, clears only chat storage and keeps a fresh chat open', (t) => {
  const removed = []
  let confirmed = false
  for (const [name, value] of Object.entries({
    sessionStorage: { removeItem: (key) => removed.push(key) }, confirm: () => confirmed,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else delete globalThis[name]
    })
  }
  const input = { value: 'Borrador' }
  const receipt = { value: 'ticket.png' }
  const chat = state({
    messages: [{ id: 'old', text: 'Saldo privado' }], context: { accountId: 71 },
    receiptFile: {}, refreshSuggestion() {}, refreshFinancialCards() {},
    renderRoot: { querySelector: (selector) => selector === 'textarea' ? input : receipt },
  })
  assert.match(flatten(chat.render()), /aria-label="Borrar conversación"/)
  chat.resetChat()
  assert.equal(chat.messages[0].id, 'old')
  assert.equal(removed.length, 0)
  confirmed = true
  chat.resetChat()
  assert.deepEqual(removed, [chat.storageKey()])
  assert.equal(chat.messages.length, 1)
  assert.equal(chat.messages[0].id, 'welcome')
  assert.deepEqual(chat.context, {})
  assert.equal(chat.receiptFile, null)
  assert.equal(chat.opened, true)
  assert.equal(chat.showOptions, true)
  assert.equal(input.value, '')
  assert.equal(receipt.value, '')
})

test('a late response from a previous user cannot restore their financial data after clearing the session', async (t) => {
  let resolve
  t.mock.method(globalThis, 'fetch', () => new Promise((done) => { resolve = done }))
  const chat = state()
  const pending = chat.sendMessage('¿Cuánto dinero tengo?')
  chat.clearConversation()
  chat.sessionId = 8
  resolve(new Response(JSON.stringify({ intent: 'balance', message: 'Respuesta anterior',
    context: { accountId: 71 }, accounts: [{ name: 'Cuenta privada de A' }] })))
  await pending
  assert.equal(chat.messages.length, 1)
  assert.equal(chat.messages[0].id, 'welcome')
  assert.deepEqual(chat.context, {})
  assert.equal(chat.busy, false)
})

test('the movement action filters the real register and financial revisions reload subscriptions', () => {
  const calendar = {
    ...methods(components.get('financial-calendar').prototype), scope: 'all', loading: false,
    assistantFilter: { accountId: 71, accountName: 'BBVA Nómina', period: { start: '2026-11-16', end: '2026-11-29' } },
    data: { movements: [
      { id: 1, date: '2026-11-20', originAccountId: 71, amount: 5 },
      { id: 2, date: '2026-11-15', originAccountId: 71, amount: 500 },
      { id: 3, date: '2026-11-20', originAccountId: 81, amount: 900 },
    ] },
  }
  const markup = flatten(calendar.renderMonthlyTable('Noviembre'))
  assert.match(markup, /\$5\.00/)
  assert.doesNotMatch(markup, /\$500\.00|\$900\.00/)
  assert.match(markup, /Quitar filtro/)
  let reloads = 0
  const subscriptions = { started: true, load: () => { reloads++ } }
  components.get('finance-subscriptions').prototype.updated.call(subscriptions, new Set(['revision']))
  assert.equal(reloads, 1)
})
