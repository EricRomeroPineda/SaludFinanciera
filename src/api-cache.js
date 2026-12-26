const sections = ['finance', 'family', 'business', 'storage', 'momentum', 'catalog', 'profile', 'admin']
const entries = new Map()
const watchers = new Set()
let userId = null
let generation = 0
let versions = null
let checking = null
let timer = null
let events = null

export function apiCacheSection(path) {
  const url = new URL(path, 'http://localhost')
  const route = url.pathname
  if (['/api/dashboard', '/api/calendar', '/api/movements', '/api/family-transfer-accounts'].includes(route)
    || route === '/api/finance/monthly-close'
    || /^\/api\/(?:subscriptions|plans|loans|categories)(?:\/\d+)?$/.test(route)
    || route.startsWith('/api/calendar/whatsapp')) return 'finance'
  if (route === '/api/family') return 'family'
  if (route === '/api/businesses') return 'business'
  if (/^\/api\/storage(?:\/(?:dashboard|files|folders|albums|devices|backups|settings|cleanup|links))?$/.test(route)) return 'storage'
  if (/^\/api\/momentum\/store(?:\/groups)?$/.test(route)) return 'momentum'
  if (/^\/api\/admin\/momentum/.test(route)) return 'momentum'
  if (route === '/api/admin/users') return 'admin'
  if (route === '/api/card-images/resolve' || route.startsWith('/api/admin/card-catalog')
    || /^\/api\/record-images\/(?:account|plan|subscription|loan|business)\/\d+$/.test(route)) return 'catalog'
  if (route === '/api/auth/background') return 'profile'
  return null
}

function notify(changed, error = '') {
  for (const watcher of watchers) watcher(changed, error)
}

export function stopApiCache() {
  generation++
  userId = null
  versions = null
  checking = null
  entries.clear()
  clearInterval(timer)
  timer = null
  events?.close()
  events = null
  globalThis.removeEventListener?.('focus', checkOnFocus)
  globalThis.document?.removeEventListener('visibilitychange', checkOnFocus)
}

function checkOnFocus() {
  if (!globalThis.document?.hidden && userId) void checkApiCacheVersions().catch(reportCheckError)
}

function reportCheckError(error) {
  notify(sections, `No se pudo comprobar la actualización: ${error.message}`)
}

export function startApiCache(id) {
  if (userId === id) return
  stopApiCache()
  userId = id
  timer = setInterval(checkOnFocus, 300000)
  globalThis.addEventListener?.('focus', checkOnFocus)
  globalThis.document?.addEventListener('visibilitychange', checkOnFocus)
  if (typeof EventSource !== 'undefined') {
    events = new EventSource('/api/cache/events')
    events.addEventListener('open', checkOnFocus)
    events.addEventListener('change', (event) => {
      try {
        const changed = JSON.parse(event.data).sections
        if (!Array.isArray(changed) || !changed.length || changed.some((section) => !sections.includes(section))) {
          throw new Error('El aviso de sincronización no es válido.')
        }
        if (checking) void checking.then(checkOnFocus, checkOnFocus)
        else checkOnFocus()
      } catch (error) {
        reportCheckError(error)
      }
    })
  }
}

export async function checkApiCacheVersions() {
  if (!userId) return null
  if (checking) return checking
  const requestGeneration = generation
  const expectedUser = userId
  const pending = (async () => {
    const response = await fetch('/api/cache/versions', { credentials: 'same-origin', cache: 'no-store' })
    const payload = await response.json()
    if (requestGeneration !== generation) throw new Error('La sesión cambió durante la consulta.')
    if (!response.ok) {
      if (response.status === 401) stopApiCache()
      throw new Error(payload.error || 'No se pudieron consultar las versiones de caché.')
    }
    if (payload.userId !== expectedUser) {
      stopApiCache()
      throw new Error('La sesión cambió. Recarga la página para continuar.')
    }
    if (!payload.versions || sections.some((section) => typeof payload.versions[section] !== 'string')) {
      throw new Error('La respuesta de versiones de caché no es válida.')
    }
    const changed = versions ? sections.filter((section) => versions[section] !== payload.versions[section]) : []
    versions = payload.versions
    for (const [key, entry] of entries) if (changed.includes(entry.section)) entries.delete(key)
    if (changed.length) queueMicrotask(() => { if (requestGeneration === generation) notify(changed) })
    return { userId: expectedUser, versions: { ...versions }, generation: requestGeneration }
  })()
  checking = pending
  try { return await pending } finally { if (checking === pending) checking = null }
}

export async function cachedApiRequest(path, options, request) {
  const method = (options.method || 'GET').toUpperCase()
  if (method !== 'GET') {
    const requestGeneration = generation
    try { return await request(path, options) } finally {
      // An interrupted write may have committed; never retain success-shaped stale data.
      if (userId && requestGeneration === generation
        && !['/api/ajo', '/api/ajo/advice', '/api/ajo/monthly-rating', '/api/ajo/receipt-ocr',
        '/api/admin/card-catalog/preview'].includes(new URL(path, 'http://localhost').pathname)) {
        entries.clear()
        versions = null
        notify(sections)
      }
    }
  }
  const section = apiCacheSection(path)
  if (!userId || !section || options.signal || options.headers || options.cache === 'no-store') return request(path, options)
  const before = await checkApiCacheVersions()
  if (!before) return request(path, options)
  const key = `${before.userId}:${path}`
  const cached = entries.get(key)
  if (cached?.version === before.versions[section]) return structuredClone(cached.data)
  const data = await request(path, options)
  const after = await checkApiCacheVersions()
  if (!after || after.generation !== before.generation) throw new Error('La sesión cambió durante la carga.')
  if (after.versions[section] === before.versions[section]) {
    entries.set(key, { section, version: after.versions[section], data: structuredClone(data) })
    if (entries.size > 150) entries.delete(entries.keys().next().value)
  }
  return data
}

export function watchApiCache(wanted, refresh, host = null) {
  let stopped = false
  let pending = false
  let running = false
  let timeout
  const dirtyForms = new WeakSet()
  const root = host?.renderRoot
  const trackDraft = (event) => {
    const form = event.composedPath?.().find((element) => element.tagName === 'FORM')
      || event.target?.closest?.('form')
    if (form) dirtyForms.add(form)
  }
  const resetDraft = (event) => dirtyForms.delete(event.target)
  root?.addEventListener('input', trackDraft, true)
  root?.addEventListener('change', trackDraft, true)
  root?.addEventListener('reset', resetDraft, true)
  const editing = (current = root) => current && (current.querySelector('form:focus-within, dialog[open]')
    || [...current.querySelectorAll('form')].some((form) => dirtyForms.has(form))
    || [...current.querySelectorAll('*')].some((element) => element.shadowRoot && editing(element.shadowRoot)))
  const run = async () => {
    if (stopped || !pending || running) return
    running = true
    pending = false
    try {
      if (editing() || await refresh() === false) pending = true
    } catch (error) {
      console.error('[CACHE] No se pudo sincronizar el apartado:', error.message)
    } finally {
      running = false
      if (pending && !stopped) timeout = setTimeout(run, 1000)
    }
  }
  const listener = (changed, error) => {
    if (!wanted.some((section) => changed.includes(section))) return
    if (error) console.error('[CACHE]', error)
    pending = true
    clearTimeout(timeout)
    timeout = setTimeout(run, 200)
  }
  watchers.add(listener)
  return () => {
    stopped = true
    watchers.delete(listener)
    root?.removeEventListener('input', trackDraft, true)
    root?.removeEventListener('change', trackDraft, true)
    root?.removeEventListener('reset', resetDraft, true)
    clearTimeout(timeout)
  }
}
