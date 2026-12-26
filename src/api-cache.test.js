import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apiRequest } from './api.js'
import { apiCacheSection, checkApiCacheVersions, startApiCache, stopApiCache, watchApiCache } from './api-cache.js'

const scopes = ['finance', 'family', 'business', 'storage', 'momentum', 'catalog', 'profile', 'admin']
const initial = () => Object.fromEntries(scopes.map((key) => [key, 'v1']))

function setup(t) {
  stopApiCache()
  t.after(stopApiCache)
  const state = { userId: 7, versions: initial(), calls: [], balance: '10.00', fail: false }
  t.mock.method(globalThis, 'fetch', async (path, options = {}) => {
    state.calls.push(path)
    if (path === '/api/cache/versions') return new Response(JSON.stringify(state.fail
      ? { error: 'Inicia sesión' } : { userId: state.userId, versions: state.versions }), { status: state.fail ? 401 : 200 })
    if (options.method === 'POST') return new Response(JSON.stringify({ ok: true }))
    return new Response(JSON.stringify({ balance: state.balance }))
  })
  startApiCache(7)
  return state
}

test('each eligible section checks versions and reuses data only when unchanged', async (t) => {
  const state = setup(t)
  for (const path of ['/api/dashboard', '/api/family', '/api/businesses', '/api/storage/files?sort=recent',
    '/api/momentum/store', '/api/admin/users', '/api/record-images/business/9', '/api/auth/background?section=menu']) {
    const first = await apiRequest(path)
    first.balance = 'Locally edited'
    assert.equal((await apiRequest(path)).balance, '10.00')
    assert.equal(state.calls.filter((value) => value === path).length, 1)
  }
  state.versions.finance = 'v2'
  state.balance = '20.00'
  assert.equal((await apiRequest('/api/dashboard')).balance, '20.00')
  assert.equal(state.calls.filter((path) => path === '/api/dashboard').length, 2)
  assert.equal(state.calls.filter((path) => path === '/api/family').length, 1)
})

test('routes, query filters and users do not share cache entries', async (t) => {
  const state = setup(t)
  await apiRequest('/api/dashboard')
  await apiRequest('/api/dashboard?view=family')
  await apiRequest('/api/dashboard')
  startApiCache(8)
  state.userId = 8
  await apiRequest('/api/dashboard')
  assert.equal(state.calls.filter((path) => path === '/api/dashboard').length, 2)
  assert.equal(state.calls.filter((path) => path.includes('view=family')).length, 1)
})

test('authentication, timers and shared or binary resources are never JSON cached', async (t) => {
  const state = setup(t)
  for (const path of ['/api/auth/me', '/api/momentum', '/api/storage/shared/token',
    '/api/storage/files/9/content', '/api/profile-photo/7/test.webp']) {
    await apiRequest(path)
    await apiRequest(path)
    assert.equal(state.calls.filter((value) => value === path).length, 2)
  }
  assert.equal(state.calls.includes('/api/cache/versions'), false)
})

test('writes invalidate cache and failed session checks never return cached balances', async (t) => {
  const state = setup(t)
  await apiRequest('/api/businesses')
  await apiRequest('/api/businesses', { method: 'POST', body: '{}' })
  await apiRequest('/api/businesses')
  assert.equal(state.calls.filter((path) => path === '/api/businesses').length, 3)
  state.fail = true
  await assert.rejects(apiRequest('/api/businesses'), /Inicia sesión/)
  state.fail = false
  startApiCache(7)
  await apiRequest('/api/businesses')
  assert.equal(state.calls.filter((path) => path === '/api/businesses').length, 4)
})

test('versions changed during a download do not preserve stale data in cache', async (t) => {
  const state = setup(t)
  let downloads = 0
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path === '/api/cache/versions') return new Response(JSON.stringify({ userId: 7, versions: state.versions }))
    downloads++
    state.versions.finance = `v${downloads + 1}`
    return new Response(JSON.stringify({ downloads }))
  })
  await apiRequest('/api/dashboard')
  await apiRequest('/api/dashboard')
  assert.equal(downloads, 2)
})

test('a delayed authentication failure from an old session cannot stop the new session', async (t) => {
  const state = setup(t)
  let release
  const delayed = new Promise((resolve) => { release = resolve })
  t.mock.method(globalThis, 'fetch', async () => state.userId === 7 ? delayed
    : new Response(JSON.stringify({ userId: state.userId, versions: state.versions })))
  const oldCheck = checkApiCacheVersions()
  startApiCache(8)
  state.userId = 8
  assert.equal((await checkApiCacheVersions()).userId, 8)
  release(new Response(JSON.stringify({ error: 'Sesión anterior expirada' }), { status: 401 }))
  await assert.rejects(oldCheck, /sesión cambió/)
  assert.equal((await checkApiCacheVersions()).userId, 8)
})

test('fallback checks run every five minutes, refresh changed sections and stop on logout', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const state = setup(t)
  await checkApiCacheVersions()
  let refreshed = 0
  const stop = watchApiCache(['business'], () => { refreshed++ })
  t.after(stop)
  state.versions.business = 'v2'
  t.mock.timers.tick(299999)
  assert.equal(state.calls.length, 1)
  t.mock.timers.tick(1)
  await checkApiCacheVersions()
  t.mock.timers.tick(200)
  await Promise.resolve()
  assert.equal(refreshed, 1)
  stopApiCache()
  const count = state.calls.length
  t.mock.timers.tick(300000)
  assert.equal(state.calls.length, count)
})

test('browser event stream checks only changed versions and closes at session end', async (t) => {
  stopApiCache()
  const original = globalThis.EventSource
  const channels = []
  globalThis.EventSource = class {
    constructor(url) { this.url = url; this.listeners = new Map(); this.closed = false; channels.push(this) }
    addEventListener(name, callback) { this.listeners.set(name, callback) }
    emit(name, data) { this.listeners.get(name)?.({ data: JSON.stringify(data) }) }
    close() { this.closed = true }
  }
  t.after(() => {
    stopApiCache()
    if (original === undefined) delete globalThis.EventSource
    else globalThis.EventSource = original
  })
  const state = setup(t)
  assert.equal(channels[0].url, '/api/cache/events')
  await checkApiCacheVersions()
  let refreshed = 0
  const stop = watchApiCache(['finance'], () => { refreshed++ })
  t.after(stop)
  state.versions.finance = 'v2'
  channels[0].emit('change', { sections: ['finance'] })
  await checkApiCacheVersions()
  await new Promise((resolve) => setTimeout(resolve, 210))
  assert.equal(refreshed, 1)
  stopApiCache()
  assert.equal(channels[0].closed, true)
})

test('editing forms defer refresh without discarding their drafts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const state = setup(t)
  await checkApiCacheVersions()
  let editing = true
  let refreshed = 0
  const host = { renderRoot: { addEventListener() {}, removeEventListener() {},
    querySelector: () => editing ? {} : null, querySelectorAll: () => [] } }
  const stop = watchApiCache(['business'], () => { refreshed++ }, host)
  t.after(stop)
  state.versions.business = 'v2'
  await checkApiCacheVersions()
  t.mock.timers.tick(200)
  await Promise.resolve()
  assert.equal(refreshed, 0)
  editing = false
  t.mock.timers.tick(1000)
  await Promise.resolve()
  assert.equal(refreshed, 1)
})

test('drafts in nested components defer parent refresh until their form is reset', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const state = setup(t)
  await checkApiCacheVersions()
  const listeners = new Map()
  const form = { tagName: 'FORM' }
  const nested = { querySelector: () => null, querySelectorAll: (selector) => selector === 'form' ? [form] : [] }
  const host = { renderRoot: {
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name) => listeners.delete(name),
    querySelector: () => null,
    querySelectorAll: (selector) => selector === '*' ? [{ shadowRoot: nested }] : [],
  } }
  let refreshed = 0
  const stop = watchApiCache(['finance'], () => { refreshed++ }, host)
  t.after(stop)
  listeners.get('input')({ composedPath: () => [{ tagName: 'INPUT' }, form] })
  state.versions.finance = 'v2'
  await checkApiCacheVersions()
  t.mock.timers.tick(200)
  await Promise.resolve()
  assert.equal(refreshed, 0)
  listeners.get('reset')({ target: form })
  t.mock.timers.tick(1000)
  await Promise.resolve()
  assert.equal(refreshed, 1)
  stop()
  assert.equal(listeners.size, 0)
})

test('only read-only JSON routes are associated with cache sections', () => {
  assert.equal(apiCacheSection('/api/calendar?month=2026-12'), 'finance')
  assert.equal(apiCacheSection('/api/calendar/whatsapp?offset=50'), 'finance')
  assert.equal(apiCacheSection('/api/storage/transfers/9/chunk'), null)
  assert.equal(apiCacheSection('/api/auth/me'), null)
})
