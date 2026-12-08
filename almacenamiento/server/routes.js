import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { pool } from '../../server/db.js'
import { requireAdministrator } from '../../server/user-roles.js'
import storageSection from '../frontend/section.js'
import { capacity, digestFile, userRoot, chunkBytes } from './filesystem.js'
import { integer, name, storageError, uuid, transaction } from './errors.js'
import { albumAdd, audit, fileFields, getFile, requireAlbum, requireFolder, serializeFile, settings, withOwner } from './repository.js'
import { appendChunk, cancelTransfer, cleanupTransfers, finishTransfer, listTransfers, startTransfer } from './transfers.js'
import { streamFile } from './media.js'
import { analysisStatus, retryAnalysis, startAnalysis } from './analysis.js'
import { cleanupPurges, purgeFile } from './trash.js'
import { downloadArchive } from './archive.js'

const rootPath = '/api/storage'
const hashToken = (token) => createHash('sha256').update(token).digest('hex')
const bool = (value) => {
  if (typeof value !== 'boolean') throw storageError('Estado booleano no válido.')
  return value ? 1 : 0
}
function sameOrigin(request) {
  if (['GET', 'HEAD'].includes(request.method)) return
  if (request.headers['sec-fetch-site'] === 'cross-site') throw storageError('Solicitud de otro sitio bloqueada.', 403)
  // Browsers send Origin on these mutations. No request-body endpoint is anonymous.
  const origin = request.headers.origin
  if (!origin) throw storageError('La operación requiere un navegador del mismo origen.', 403)
  let host
  try { host = new URL(origin).host } catch { throw storageError('Origen no válido.', 403) }
  const configured = process.env.APP_BASE_URL
  const allowed = configured ? new URL(configured).origin : null
  if (host !== request.headers.host && origin !== allowed) throw storageError('Origen no autorizado.', 403)
}
async function bytes(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > chunkBytes) throw storageError('El fragmento excede 1 MiB.', 413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function dashboard(userId) {
  const [[space]] = await pool.execute('SELECT carpeta FROM alm_espacio WHERE id_usuario = ?', [userId])
  if (!space) return { prepared: false, capabilities: capabilities() }
  let disk = null, availabilityError = null
  try { disk = await capacity(await userRoot(pool, userId)) }
  catch (error) {
    console.error('[Almacenamiento] Directorio no disponible:', error.code || error.name)
    availabilityError = error.expose ? error.message : 'El disco no está disponible o faltan permisos. No se usará un directorio alternativo.'
  }
  const [distribution] = await pool.execute(`SELECT b.tipo AS type, COUNT(*) AS count, COALESCE(SUM(b.bytes),0) AS bytes
    FROM alm_archivo a JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
    WHERE a.id_usuario = ? AND a.estado = 'activo' GROUP BY b.tipo`, [userId])
  const [[physical]] = await pool.execute(`SELECT COUNT(*) AS count, COALESCE(SUM(bytes),0) AS bytes
    FROM alm_blob WHERE id_usuario = ?`, [userId])
  const [[counts]] = await pool.execute(`SELECT
    (SELECT COUNT(*) FROM alm_album WHERE id_usuario = ?) AS albums,
    (SELECT COUNT(*) FROM alm_dispositivo WHERE id_usuario = ?) AS devices,
    (SELECT COUNT(*) FROM alm_transferencia WHERE id_usuario = ? AND estado = 'pendiente') AS pending,
    (SELECT MAX(terminado_en) FROM alm_respaldo WHERE id_usuario = ? AND estado = 'completo') AS lastBackup`, [userId, userId, userId, userId])
  const [[trash]] = await pool.execute(`SELECT COALESCE(SUM(b.bytes),0) AS recoverable FROM alm_blob b
    WHERE b.id_usuario = ? AND EXISTS (SELECT 1 FROM alm_archivo a WHERE a.id_usuario = b.id_usuario AND a.id_blob = b.id)
    AND NOT EXISTS (SELECT 1 FROM alm_archivo a WHERE a.id_usuario = b.id_usuario AND a.id_blob = b.id AND a.estado <> 'papelera')`, [userId])
  const [activity] = await pool.execute('SELECT accion AS action, referencia AS reference, creado_en AS createdAt FROM alm_actividad WHERE id_usuario = ? ORDER BY id DESC LIMIT 20', [userId])
  const [analysis] = await pool.execute('SELECT analisis_estado AS state, COUNT(*) AS count FROM alm_blob WHERE id_usuario = ? GROUP BY analisis_estado', [userId])
  return { prepared: true, disk, availabilityError, physical, distribution, counts, trash,
    activity, analysis, analysisStatus: analysisStatus(userId), capabilities: capabilities() }
}
function capabilities() {
  return { webOnly: true, nativeBackup: false, backgroundBackup: false, localDeletion: false,
    independentCopyVerified: false, semanticSearch: false, ocr: false, localQualityAnalysis: true,
    analysisMethod: 'Laplaciano/exposición y dHash; no clasificador semántico.', chunkBytes }
}

async function listFiles(userId, params) {
  const clauses = ['a.id_usuario = ?', "a.estado = ?"]
  const values = [userId, params.get('trash') === 'true' ? 'papelera' : 'activo']
  if (params.get('favorite') === 'true') clauses.push('a.favorito = 1')
  if (params.get('gallery') === 'true') clauses.push("b.tipo IN ('foto','video')")
  const type = params.get('type')
  if (type) {
    if (!['foto', 'video', 'documento', 'otro'].includes(type)) throw storageError('Tipo no válido.')
    clauses.push('b.tipo = ?'); values.push(type)
  }
  if (params.has('folder')) {
    if (params.get('folder')) { clauses.push('a.id_carpeta = ?'); values.push(uuid(params.get('folder'))) }
    else clauses.push('a.id_carpeta IS NULL')
  }
  if (params.get('album')) {
    const album = uuid(params.get('album'))
    await requireAlbum(pool, userId, album)
    clauses.push('EXISTS (SELECT 1 FROM alm_album_archivo aa WHERE aa.id_usuario = a.id_usuario AND aa.id_archivo = a.id AND aa.id_album = ?)')
    values.push(album)
  }
  const search = params.get('q')?.trim()
  if (search) {
    if (search.length > 200) throw storageError('La búsqueda admite hasta 200 caracteres.')
    clauses.push("(LOCATE(LOWER(?), LOWER(a.nombre)) > 0 OR LOCATE(LOWER(?), LOWER(CAST(b.metadatos AS CHAR))) > 0)")
    values.push(search, search)
  }
  for (const [parameter, operator] of [['from', '>='], ['to', '<=']]) {
    const date = params.get(parameter)
    if (!date) continue
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) throw storageError('Fecha no válida.')
    clauses.push(`DATE(a.creado_en) ${operator} ?`); values.push(date)
  }
  const orders = { recent: 'a.creado_en DESC, a.id', oldest: 'a.creado_en, a.id', name: 'a.nombre, a.id', size: 'b.bytes DESC, a.id',
    album: '(SELECT aa.posicion FROM alm_album_archivo aa WHERE aa.id_usuario = a.id_usuario AND aa.id_archivo = a.id AND aa.id_album = ?) , a.id' }
  const order = params.get('sort') || 'recent'
  if (!orders[order] || (order === 'album' && !params.get('album'))) throw storageError('Orden no válido.')
  const page = integer(Number(params.get('page') || 0), 0, 1000000)
  const where = clauses.join(' AND ')
  const [[count]] = await pool.execute(`SELECT COUNT(*) AS total FROM alm_archivo a JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob WHERE ${where}`, values)
  const [rows] = await pool.execute(`SELECT ${fileFields} FROM alm_archivo a
    JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob WHERE ${where}
    ORDER BY ${orders[order]} LIMIT 60 OFFSET ${page * 60}`, [...values, ...(order === 'album' ? [params.get('album')] : [])])
  return { files: rows.map(serializeFile), total: Number(count.total), page, pageSize: 60 }
}

async function patchFile(userId, id, body) {
  return withOwner(userId, async (connection) => {
    const file = await getFile(connection, userId, id)
    if (file.state === 'purga') throw storageError('Archivo bloqueado para revisión administrativa.', 409)
    if ('name' in body) await connection.execute('UPDATE alm_archivo SET nombre = ? WHERE id_usuario = ? AND id = ?', [name(body.name), userId, id])
    if ('favorite' in body) await connection.execute('UPDATE alm_archivo SET favorito = ? WHERE id_usuario = ? AND id = ?', [bool(body.favorite), userId, id])
    if ('dismissed' in body) await connection.execute('UPDATE alm_archivo SET recomendacion_descartada = ? WHERE id_usuario = ? AND id = ?', [bool(body.dismissed), userId, id])
    if ('folderId' in body) {
      const folder = await requireFolder(connection, userId, body.folderId)
      await connection.execute('UPDATE alm_archivo SET id_carpeta = ? WHERE id_usuario = ? AND id = ?', [folder, userId, id])
    }
    if (body.action === 'trash') {
      if (body.confirm !== true) throw storageError('Confirma enviar el original lógico a la papelera.')
      await connection.execute("UPDATE alm_archivo SET estado = 'papelera', eliminado_en = CURRENT_TIMESTAMP(3) WHERE id_usuario = ? AND id = ?", [userId, id])
    } else if (body.action === 'restore') {
      await connection.execute("UPDATE alm_archivo SET estado = 'activo', eliminado_en = NULL WHERE id_usuario = ? AND id = ?", [userId, id])
    } else if (body.action !== undefined) throw storageError('Acción no disponible.')
    await audit(connection, userId, body.action || 'archivo_actualizado', id)
    return { file: await getFile(connection, userId, id) }
  })
}

async function listAlbums(userId) {
  const [rows] = await pool.execute(`SELECT al.id, al.nombre AS name, al.descripcion AS description,
    al.id_portada AS coverId, al.creado_en AS createdAt, al.actualizado_en AS updatedAt,
    (SELECT COUNT(*) FROM alm_album_archivo aa JOIN alm_archivo a ON a.id_usuario = aa.id_usuario AND a.id = aa.id_archivo
      JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
      WHERE aa.id_usuario = al.id_usuario AND aa.id_album = al.id AND a.estado = 'activo' AND b.tipo = 'foto') AS photos,
    (SELECT COUNT(*) FROM alm_album_archivo aa JOIN alm_archivo a ON a.id_usuario = aa.id_usuario AND a.id = aa.id_archivo
      JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
      WHERE aa.id_usuario = al.id_usuario AND aa.id_album = al.id AND a.estado = 'activo' AND b.tipo = 'video') AS videos
    FROM alm_album al WHERE al.id_usuario = ? ORDER BY al.actualizado_en DESC`, [userId])
  return { albums: rows }
}
async function saveAlbum(userId, body, id = randomUUID(), update = false) {
  return withOwner(userId, async (connection) => {
    if (update) await requireAlbum(connection, userId, id)
    const title = name(body.name)
    if (typeof body.description !== 'string' || body.description.length > 1000) throw storageError('La descripción admite hasta 1000 caracteres.')
    if (body.coverId) {
      const cover = await getFile(connection, userId, body.coverId, true)
      const [[member]] = await connection.execute('SELECT id_archivo FROM alm_album_archivo WHERE id_usuario = ? AND id_album = ? AND id_archivo = ?', [userId, id, cover.id])
      if (!member || !cover.thumbnail) throw storageError('Selecciona como portada una foto de este álbum con miniatura.')
    }
    if (update) await connection.execute(`UPDATE alm_album SET nombre = ?, descripcion = ?, id_portada = ?, actualizado_en = CURRENT_TIMESTAMP(3)
      WHERE id_usuario = ? AND id = ?`, [title, body.description, body.coverId || null, userId, id])
    else await connection.execute('INSERT INTO alm_album (id, id_usuario, nombre, descripcion) VALUES (?, ?, ?, ?)', [id, userId, title, body.description])
    await audit(connection, userId, update ? 'album_actualizado' : 'album_creado', id)
    return { id }
  })
}

async function cleanupCandidates(userId) {
  // Bounded page: does not label incomplete results as an exhaustive AI scan.
  const [rows] = await pool.execute(`SELECT ${fileFields} FROM alm_archivo a JOIN alm_blob b
    ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
    WHERE a.id_usuario = ? AND a.estado = 'activo' AND a.recomendacion_descartada = 0 ORDER BY a.creado_en DESC LIMIT 300`, [userId])
  const files = rows.map(serializeFile)
  const hashes = new Map(), suggestions = []
  for (const file of files) {
    const matches = hashes.get(file.sha256) || []
    matches.push(file); hashes.set(file.sha256, matches)
    if (file.analysis?.reasons?.length) suggestions.push({ file, reasons: file.analysis.reasons, confidence: null })
  }
  const duplicates = [...hashes.values()].filter((group) => group.length > 1)
  const similar = []
  const distance = (a, b) => { let value = BigInt(`0x${a}`) ^ BigInt(`0x${b}`), bits = 0; while (value) { bits++; value &= value - 1n } return bits }
  const config = await settings(pool, userId)
  const visual = files.filter((file) => /^[a-f0-9]{16}$/.test(file.analysis?.dhash || ''))
  for (let i = 0; i < visual.length && similar.length < 100; i++) for (let j = i + 1; j < visual.length && similar.length < 100; j++) {
    if (visual[i].sha256 === visual[j].sha256) continue
    const difference = distance(visual[i].analysis.dhash, visual[j].analysis.dhash)
    if (difference <= config.similarityDistance) {
      const rank = (file) => (file.metadata?.width || 0) * (file.metadata?.height || 0) * Math.max(1, file.analysis?.sharpness || 0)
      similar.push({ files: [visual[i], visual[j]], distance: difference,
        suggestedKeep: rank(visual[i]) >= rank(visual[j]) ? visual[i].id : visual[j].id,
        reason: 'Prioriza resolución × detalle medido. Compara los originales; no es una decisión automática.' })
    }
  }
  return { suggestions, duplicates, similar, scanned: files.length, limit: 300, recoverableDuplicateBytes: 0,
    explanation: 'Los duplicados exactos ya comparten un archivo físico. Borrar referencias duplicadas no libera bytes del original. No se suma el espacio de imágenes similares: requiere decidir qué originales conservar.' }
}

async function createLink(userId, body) {
  return withOwner(userId, async (connection) => {
    if (!!body.fileId === !!body.albumId) throw storageError('Selecciona un archivo o un álbum.')
    if (body.fileId) await getFile(connection, userId, body.fileId, true)
    if (body.albumId) await requireAlbum(connection, userId, body.albumId)
    const days = integer(body.days, 1, 30)
    const token = randomBytes(32).toString('base64url'), id = randomUUID()
    await connection.execute(`INSERT INTO alm_enlace (id, id_usuario, token_hash, id_archivo, id_album, vence_en)
      VALUES (?, ?, ?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL ? DAY))`,
    [id, userId, hashToken(token), body.fileId || null, body.albumId || null, days])
    await audit(connection, userId, 'enlace_creado', id)
    return { id, path: `/api/storage/shared/${token}`, expiresInDays: days }
  })
}

async function sharedRoute(request, response, match, sendJson) {
  if (!['GET', 'HEAD'].includes(request.method)) throw storageError('Método no permitido.', 405)
  const token = match[1]
  const [[link]] = await pool.execute(`SELECT id_usuario AS userId, id_archivo AS fileId, id_album AS albumId
    FROM alm_enlace WHERE token_hash = ? AND revocado = 0 AND vence_en > CURRENT_TIMESTAMP(3)`, [hashToken(token)])
  if (!link) throw storageError('El enlace no existe, venció o fue revocado.', 404)
  response.setHeader('Referrer-Policy', 'no-referrer')
  if (link.fileId) {
    if (match[2]) throw storageError('Archivo no encontrado.', 404)
    await streamFile(pool, request, response, link.userId, link.fileId, false, true)
  } else if (match[2]) {
    const [[member]] = await pool.execute('SELECT id_archivo FROM alm_album_archivo WHERE id_usuario = ? AND id_album = ? AND id_archivo = ?', [link.userId, link.albumId, uuid(match[2])])
    if (!member) throw storageError('Archivo no incluido en el enlace.', 404)
    await streamFile(pool, request, response, link.userId, member.id_archivo, false, true)
  } else {
    const album = await requireAlbum(pool, link.userId, link.albumId)
    const [files] = await pool.execute(`SELECT a.id, a.nombre AS name FROM alm_album_archivo aa
      JOIN alm_archivo a ON a.id_usuario = aa.id_usuario AND a.id = aa.id_archivo
      WHERE aa.id_usuario = ? AND aa.id_album = ? AND a.estado = 'activo' ORDER BY aa.posicion LIMIT 1000`, [link.userId, link.albumId])
    sendJson(response, 200, { album: album.name, files: files.map((file) => ({ name: file.name, download: `/api/storage/shared/${token}/${file.id}` })), limit: 1000 })
  }
}

export async function handleStorageRoute(request, response, url, tools) {
  if (url.pathname !== rootPath && !url.pathname.startsWith(`${rootPath}/`)) return false
  const { getUserId, readJson, sendJson } = tools
  try {
    const shared = /^\/api\/storage\/shared\/([A-Za-z0-9_-]{43})(?:\/([a-f0-9-]{36}))?$/.exec(url.pathname)
    if (shared && !storageSection.maintenance) { await sharedRoute(request, response, shared, sendJson); return true }
    const userId = await getUserId(request, response)
    if (!userId) return true
    if (storageSection.maintenance) await requireAdministrator(userId)
    if (shared) { await sharedRoute(request, response, shared, sendJson); return true }
    sameOrigin(request)
    const path = url.pathname.slice(rootPath.length), method = request.method
    const reply = (value, status = 200) => sendJson(response, status, value)
    if ((path === '' || path === '/dashboard') && method === 'GET') reply(await dashboard(userId))
    else if (path === '/prepare' && method === 'POST') {
      await transaction(pool, async (connection) => {
        await connection.execute('SELECT id FROM usuario WHERE id = ? FOR UPDATE', [userId])
        await userRoot(connection, userId, true)
        await audit(connection, userId, 'espacio_preparado')
      })
      reply({ prepared: true })
    } else if (path === '/files' && method === 'GET') reply(await listFiles(userId, url.searchParams))
    else if (path === '/archive' && method === 'GET') {
      await downloadArchive(request, response, userId, url.searchParams.get('album'), url.searchParams.get('folder'))
    } else if (path === '/trash/cleanup' && method === 'POST') {
      if ((await readJson(request)).confirmPermanent !== true) throw storageError('Confirma la purga física pendiente.')
      reply(await cleanupPurges(userId))
    } else if (/^\/files\/[a-f0-9-]{36}$/.test(path) && method === 'DELETE') {
      reply(await purgeFile(userId, uuid(path.split('/')[2]), await readJson(request)))
    } else if (/^\/files\/[a-f0-9-]{36}\/(content|thumbnail)$/.test(path) && ['GET', 'HEAD'].includes(method)) {
      const [, , id, kind] = path.split('/')
      await streamFile(pool, request, response, userId, uuid(id), kind === 'thumbnail', url.searchParams.get('download') === 'true')
    } else if (/^\/files\/[a-f0-9-]{36}$/.test(path) && method === 'PATCH') {
      reply(await patchFile(userId, uuid(path.split('/')[2]), await readJson(request)))
    } else if (/^\/files\/[a-f0-9-]{36}\/verify$/.test(path) && method === 'POST') {
      const file = await getFile(pool, userId, uuid(path.split('/')[2]), true)
      const root = await userRoot(pool, userId)
      const hash = await digestFile(root, 'originales', file.sha256)
      const verified = hash.sha256 === file.sha256 && hash.size === file.size
      reply({ verified, size: hash.size, sha256: hash.sha256, independentCopyVerified: false,
        localDeletionAllowed: false, reason: 'No hay segunda copia independiente verificada. La web no elimina archivos locales.' })
    } else if (/^\/files\/[a-f0-9-]{36}\/copy$/.test(path) && method === 'POST') {
      const body = await readJson(request)
      reply(await withOwner(userId, async (connection) => {
        const source = await getFile(connection, userId, uuid(path.split('/')[2]), true)
        const folder = await requireFolder(connection, userId, body.folderId)
        const id = randomUUID()
        await connection.execute('INSERT INTO alm_archivo (id, id_usuario, id_blob, id_carpeta, nombre) VALUES (?, ?, ?, ?, ?)', [id, userId, source.blobId, folder, name(body.name || source.name)])
        await audit(connection, userId, 'copia_logica_creada', id)
        return { file: await getFile(connection, userId, id) }
      }), 201)
    } else if (path === '/folders' && method === 'GET') {
      const [folders] = await pool.execute('SELECT id, id_padre AS parentId, nombre AS name FROM alm_carpeta WHERE id_usuario = ? ORDER BY nombre LIMIT 1000', [userId])
      reply({ folders, limit: 1000 })
    } else if (path === '/folders' && method === 'POST') {
      const body = await readJson(request)
      reply(await withOwner(userId, async (connection) => {
        const id = randomUUID(), parent = await requireFolder(connection, userId, body.parentId)
        await connection.execute('INSERT INTO alm_carpeta (id, id_usuario, id_padre, nombre) VALUES (?, ?, ?, ?)', [id, userId, parent, name(body.name)])
        await audit(connection, userId, 'carpeta_creada', id)
        return { id }
      }), 201)
    } else if (/^\/folders\/[a-f0-9-]{36}$/.test(path) && method === 'PATCH') {
      const body = await readJson(request), id = uuid(path.split('/')[2])
      reply(await withOwner(userId, async (connection) => {
        await requireFolder(connection, userId, id)
        const parent = await requireFolder(connection, userId, body.parentId)
        let current = parent, depth = 0
        while (current) {
          if (current === id || ++depth > 100) throw storageError('No puedes crear un ciclo de carpetas ni más de 100 niveles.')
          const [[row]] = await connection.execute('SELECT id_padre AS parentId FROM alm_carpeta WHERE id_usuario = ? AND id = ?', [userId, current])
          current = row?.parentId
        }
        await connection.execute('UPDATE alm_carpeta SET nombre = ?, id_padre = ? WHERE id_usuario = ? AND id = ?', [name(body.name), parent, userId, id])
        await audit(connection, userId, 'carpeta_actualizada', id)
        return { updated: true }
      }))
    } else if (path === '/transfers' && method === 'GET') reply({ transfers: await listTransfers(userId) })
    else if (path === '/transfers' && method === 'POST') reply(await startTransfer(userId, await readJson(request)), 201)
    else if (/^\/transfers\/[a-f0-9-]{36}\/chunk$/.test(path) && method === 'PUT') {
      reply(await appendChunk(userId, uuid(path.split('/')[2]), Number(url.searchParams.get('offset')), await bytes(request)))
    } else if (/^\/transfers\/[a-f0-9-]{36}\/finish$/.test(path) && method === 'POST') {
      reply(await finishTransfer(userId, uuid(path.split('/')[2])))
    } else if (/^\/transfers\/[a-f0-9-]{36}$/.test(path) && method === 'DELETE') {
      const body = await readJson(request)
      if (body.confirm !== true) throw storageError('Confirma cancelar la transferencia.')
      reply(await cancelTransfer(userId, uuid(path.split('/')[2])))
    } else if (path === '/transfers/cleanup' && method === 'POST') {
      if ((await readJson(request)).confirm !== true) throw storageError('Confirma borrar solo temporales completados o cancelados.')
      reply(await cleanupTransfers(userId))
    } else if (path === '/albums' && method === 'GET') reply(await listAlbums(userId))
    else if (path === '/albums' && method === 'POST') reply(await saveAlbum(userId, await readJson(request)), 201)
    else if (/^\/albums\/[a-f0-9-]{36}$/.test(path) && method === 'PUT') reply(await saveAlbum(userId, await readJson(request), uuid(path.split('/')[2]), true))
    else if (/^\/albums\/[a-f0-9-]{36}$/.test(path) && method === 'DELETE') {
      const id = uuid(path.split('/')[2]), body = await readJson(request)
      if (body.confirm !== true) throw storageError('Confirma eliminar solo el álbum, conservando originales.')
      reply(await withOwner(userId, async (connection) => {
        await requireAlbum(connection, userId, id)
        await connection.execute('UPDATE alm_transferencia SET id_album = NULL WHERE id_usuario = ? AND id_album = ?', [userId, id])
        await connection.execute('DELETE FROM alm_album WHERE id_usuario = ? AND id = ?', [userId, id])
        await audit(connection, userId, 'album_eliminado_originales_conservados', id)
        return { removed: true }
      }))
    } else if (/^\/albums\/[a-f0-9-]{36}\/files$/.test(path) && method === 'POST') {
      const body = await readJson(request), id = uuid(path.split('/')[2])
      if (!Array.isArray(body.fileIds) || body.fileIds.length < 1 || body.fileIds.length > 60) throw storageError('Selecciona de 1 a 60 archivos.')
      reply(await withOwner(userId, async (connection) => {
        await requireAlbum(connection, userId, id)
        for (const fileId of body.fileIds) {
          if (body.remove === true) {
            await connection.execute('DELETE FROM alm_album_archivo WHERE id_usuario = ? AND id_album = ? AND id_archivo = ?', [userId, id, uuid(fileId)])
            await connection.execute('UPDATE alm_album SET id_portada = NULL WHERE id_usuario = ? AND id = ? AND id_portada = ?', [userId, id, fileId])
          } else await albumAdd(connection, userId, id, uuid(fileId))
        }
        await audit(connection, userId, body.remove ? 'fotos_quitadas_album' : 'fotos_agregadas_album', id)
        return { updated: true }
      }))
    } else if (/^\/albums\/[a-f0-9-]{36}\/order$/.test(path) && method === 'PUT') {
      const id = uuid(path.split('/')[2]), body = await readJson(request)
      if (!Array.isArray(body.fileIds) || body.fileIds.length > 60) throw storageError('Ordena hasta 60 elementos por operación.')
      reply(await withOwner(userId, async (connection) => {
        await requireAlbum(connection, userId, id)
        for (const [index, fileId] of body.fileIds.entries()) {
          const [result] = await connection.execute('UPDATE alm_album_archivo SET posicion = ? WHERE id_usuario = ? AND id_album = ? AND id_archivo = ?', [index, userId, id, uuid(fileId)])
          if (!result.affectedRows) throw storageError('El archivo no pertenece al álbum.', 409)
        }
        return { ordered: true }
      }))
    } else if (path === '/settings' && method === 'GET') reply({ settings: await settings(pool, userId), capabilities: capabilities() })
    else if (path === '/settings' && method === 'PUT') {
      const body = await readJson(request)
      const config = { retentionDays: integer(body.retentionDays, 1, 365), analysisEnabled: !!bool(body.analysisEnabled),
        blurThreshold: integer(body.blurThreshold, 1, 500), darkThreshold: integer(body.darkThreshold, 1, 100),
        similarityDistance: integer(body.similarityDistance, 0, 16), autoAnalyze: false }
      reply(await withOwner(userId, async (connection) => {
        await connection.execute('UPDATE alm_espacio SET configuracion = ? WHERE id_usuario = ?', [JSON.stringify(config), userId])
        await audit(connection, userId, 'configuracion_actualizada')
        return { settings: config }
      }))
    } else if (path === '/analysis' && method === 'POST') reply(await startAnalysis(userId), 202)
    else if (path === '/analysis/retry' && method === 'POST') reply(await retryAnalysis(userId))
    else if (path === '/cleanup' && method === 'GET') reply(await cleanupCandidates(userId))
    else if (path === '/links' && method === 'POST') reply(await createLink(userId, await readJson(request)), 201)
    else if (path === '/links' && method === 'GET') {
      const [links] = await pool.execute(`SELECT id, id_archivo AS fileId, id_album AS albumId, vence_en AS expiresAt,
        revocado AS revoked FROM alm_enlace WHERE id_usuario = ? ORDER BY creado_en DESC LIMIT 100`, [userId])
      reply({ links })
    } else if (/^\/links\/[a-f0-9-]{36}$/.test(path) && method === 'DELETE') {
      reply(await withOwner(userId, async (connection) => {
        await connection.execute('UPDATE alm_enlace SET revocado = 1 WHERE id_usuario = ? AND id = ?', [userId, uuid(path.split('/')[2])])
        await audit(connection, userId, 'enlace_revocado', uuid(path.split('/')[2]))
        return { revoked: true }
      }))
    } else if (path === '/devices' && method === 'GET') {
      const [devices] = await pool.execute(`SELECT d.id, d.nombre AS name, d.plataforma AS platform, d.creado_en AS createdAt,
        (SELECT MAX(terminado_en) FROM alm_respaldo r WHERE r.id_usuario = d.id_usuario AND r.id_dispositivo = d.id AND r.estado = 'completo') AS lastBackup
        FROM alm_dispositivo d WHERE d.id_usuario = ? ORDER BY d.creado_en DESC`, [userId])
      reply({ devices })
    } else if (path === '/devices' && method === 'POST') {
      const body = await readJson(request), id = randomUUID()
      reply(await withOwner(userId, async (connection) => {
        await connection.execute("INSERT INTO alm_dispositivo (id, id_usuario, nombre, plataforma) VALUES (?, ?, ?, 'web')", [id, userId, name(body.name)])
        await audit(connection, userId, 'navegador_vinculado', id)
        return { id }
      }), 201)
    } else if (path === '/backups' && method === 'GET') {
      const [backups] = await pool.execute(`SELECT r.id, r.id_dispositivo AS deviceId, r.estado AS state, r.alcance AS scope,
        r.creado_en AS createdAt, r.terminado_en AS completedAt,
        (SELECT COUNT(*) FROM alm_archivo a WHERE a.id_usuario = r.id_usuario AND a.id_respaldo = r.id) AS files,
        (SELECT COALESCE(SUM(b.bytes),0) FROM alm_archivo a JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
          WHERE a.id_usuario = r.id_usuario AND a.id_respaldo = r.id) AS bytes
        FROM alm_respaldo r WHERE r.id_usuario = ? ORDER BY r.creado_en DESC LIMIT 100`, [userId])
      reply({ backups })
    } else if (path === '/backups' && method === 'POST') {
      const body = await readJson(request), id = randomUUID()
      reply(await withOwner(userId, async (connection) => {
        const [[device]] = await connection.execute('SELECT id FROM alm_dispositivo WHERE id_usuario = ? AND id = ?', [userId, uuid(body.deviceId)])
        if (!device) throw storageError('Vincula primero este navegador.', 409)
        await connection.execute("INSERT INTO alm_respaldo (id, id_usuario, id_dispositivo, alcance) VALUES (?, ?, ?, 'Solo archivos seleccionados por el usuario en la web')", [id, userId, device.id])
        await audit(connection, userId, 'respaldo_web_iniciado', id)
        return { id }
      }), 201)
    } else if (/^\/backups\/[a-f0-9-]{36}\/finish$/.test(path) && method === 'POST') {
      reply(await withOwner(userId, async (connection) => {
        const id = uuid(path.split('/')[2]), body = await readJson(request)
        const [[backup]] = await connection.execute('SELECT estado FROM alm_respaldo WHERE id_usuario = ? AND id = ?', [userId, id])
        if (!backup) throw storageError('Respaldo no encontrado.', 404)
        const [[pending]] = await connection.execute("SELECT COUNT(*) AS count FROM alm_transferencia WHERE id_usuario = ? AND id_respaldo = ? AND estado = 'pendiente'", [userId, id])
        if (Number(pending.count)) throw storageError('Hay transferencias pendientes; no se puede marcar completo.', 409)
        if (body.confirm !== true) throw storageError('Confirma que terminaste la selección de archivos.')
        await connection.execute("UPDATE alm_respaldo SET estado = 'completo', terminado_en = CURRENT_TIMESTAMP(3) WHERE id_usuario = ? AND id = ?", [userId, id])
        await audit(connection, userId, 'respaldo_web_completado', id)
        return { completed: true }
      }))
    } else throw storageError('Ruta de almacenamiento no encontrada.', 404)
  } catch (error) {
    if (response.headersSent) {
      console.error('[Almacenamiento] Streaming interrumpido:', error.code || error.name)
      response.destroy()
    } else {
      if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error.code)) {
        throw storageError('El esquema de almacenamiento no está instalado o no corresponde a esta versión. Aplica manualmente 026-private-storage.sql.', 503)
      }
      if (['ENOENT', 'EACCES', 'EROFS', 'ENOSPC', 'ENOTDIR', 'ELOOP'].includes(error.code)) {
        console.error('[Almacenamiento] Disco no disponible:', error.code)
        throw storageError('No se pudo acceder al almacenamiento autorizado. Revisa montaje, espacio y permisos de Lenovo; no se guardó en otra carpeta.', 503)
      }
      if (!error.statusCode) {
        // Avoid the global logger recording bearer tokens from a shared URL on internal errors.
        console.error('[Almacenamiento] Operación fallida:', error.code || error.name)
        sendJson(response, 500, { error: 'No se pudo completar la operación de almacenamiento. Revisa los registros del servicio.' })
        return true
      }
      throw error
    }
  }
  return true
}
