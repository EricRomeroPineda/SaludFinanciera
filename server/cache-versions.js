import { createHmac } from 'node:crypto'
import { pool } from './db.js'

export const cacheSections = ['finance', 'family', 'business', 'storage', 'momentum', 'catalog', 'profile', 'admin']
const listeners = new Map()

export function changedSections(path) {
  if (/^\/api\/(?:auth|users|admin\/users|account-removal)/.test(path)) return cacheSections
  if (/^\/api\/(?:family|invitations)/.test(path)) return ['family', 'finance', 'catalog']
  if (/^\/api\/businesses/.test(path)) return ['business', 'catalog']
  if (/^\/api\/(?:storage|almacenamiento)/.test(path)) return ['storage']
  if (/^\/api\/(?:momentum|admin\/momentum)/.test(path)) return ['momentum']
  if (/^\/api\/(?:card-images|admin\/card-catalog)/.test(path)) return ['catalog']
  if (/^\/api\/(?:background|profile-photo)/.test(path)) return ['profile']
  if (/^\/api\/(?:dashboard|accounts|movements|plans|subscriptions|loans|categories|calendar|finance|record-images|evidence|ajo)/.test(path)) {
    return ['finance', 'business', 'catalog']
  }
  return cacheSections
}

export function publishCacheChange(userId, path) {
  const sections = changedSections(path)
  const payload = `event: change\ndata: ${JSON.stringify({ sections })}\n\n`
  for (const response of listeners.get(Number(userId)) || []) {
    if (!response.destroyed) response.write(payload)
  }
}

export async function getCacheVersions(userId, now = Date.now()) {
  const [rows] = await pool.execute('SELECT apartado, CAST(version AS CHAR) AS version FROM cache_apartado_version')
  if (cacheSections.some((section) => !rows.some((row) => row.apartado === section))) {
    throw new Error('Faltan versiones de caché. Revisa la migración 041-section-cache.sql.')
  }
  const versions = {}
  for (const section of cacheSections) {
    const version = rows.find((row) => row.apartado === section).version
    versions[section] = createHmac('sha256', process.env.SESSION_SECRET)
      .update(`${userId}:${section}:${version}:${Math.floor(now / 86400000)}`).digest('hex')
  }
  return { userId, versions }
}

export async function handleCacheVersionRoute(request, response, url, { getUserId, sendJson, validateSession }) {
  if (request.method !== 'GET' || !['/api/cache/versions', '/api/cache/events'].includes(url.pathname)) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  if (url.pathname === '/api/cache/events') {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    })
    response.write(': connected\n\n')
    const key = Number(userId)
    if (!listeners.has(key)) listeners.set(key, new Set())
    listeners.get(key).add(response)
    const heartbeat = setInterval(async () => {
      try {
        if (response.destroyed) return
        if (await validateSession(request) !== userId) {
          response.end()
          return
        }
        response.write(': keepalive\n\n')
      } catch (error) {
        console.error('[CACHE] No se pudo verificar una conexión de eventos:', error.code || error.message)
        response.end()
      }
    }, 25000)
    response.once('close', () => {
      clearInterval(heartbeat)
      const current = listeners.get(key)
      current?.delete(response)
      if (!current?.size) listeners.delete(key)
    })
    return true
  }
  sendJson(response, 200, await getCacheVersions(userId))
  return true
}
