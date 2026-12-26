import { createHmac } from 'node:crypto'
import { pool } from './db.js'

export const cacheSections = ['finance', 'family', 'business', 'storage', 'momentum', 'catalog', 'profile', 'admin']

export async function getCacheVersions(userId, now = Date.now()) {
  const [rows] = await pool.execute('SELECT apartado, CAST(version AS CHAR) AS version FROM cache_apartado_version')
  if (cacheSections.some((section) => !rows.some((row) => row.apartado === section))) {
    throw new Error('Faltan versiones de caché. Revisa la migración 041-section-cache.sql.')
  }
  const versions = {}
  for (const section of cacheSections) {
    // The minute boundary also expires date-based calculations and external file metadata.
    const version = rows.find((row) => row.apartado === section).version
    versions[section] = createHmac('sha256', process.env.SESSION_SECRET)
      .update(`${userId}:${section}:${version}:${Math.floor(now / 60000)}`).digest('hex')
  }
  return { userId, versions }
}

export async function handleCacheVersionRoute(request, response, url, { getUserId, sendJson }) {
  if (request.method !== 'GET' || url.pathname !== '/api/cache/versions') return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  sendJson(response, 200, await getCacheVersions(userId))
  return true
}
