import { pool } from './db.js'
import sharp from 'sharp'
import { recordImageShape } from '../shared/record-image-shapes.js'
import { readImage } from './evidence.js'
import { catalogImageUrl, getCatalogRules } from './card-catalog.js'
import { resolveCardRule } from '../shared/card-catalog.js'
import { invalid, positiveId } from '../saludFinanciera/server/validation.js'
import { normalizeRecordImage, readRecordImage, removeRecordImage, writeRecordImage } from './record-image-files.js'

const records = {
  account: { table: 'cuenta', name: 'r.nombre', type: 'r.tipo' },
  plan: { table: 'plan_futuro', name: 'r.nombre', type: "'plan'" },
  subscription: { table: 'suscripciones', name: 'r.nombre', type: 'r.tipo' },
  business: { table: 'negocio', name: 'r.nombre', type: "'business'" },
  loan: { table: 'prestamo', name: 'c.nombre', type: 'c.tipo',
    join: 'LEFT JOIN cuenta c ON c.id = r.id_cuenta AND c.id_usuario = r.id_usuario' },
}

async function authorize(connection, userId, relation, id, write = false) {
  if (!Object.hasOwn(records, relation)) throw invalid('Tipo de tarjeta inválido.')
  const record = records[relation]
  const [rows] = await connection.execute(
    `SELECT r.id_usuario AS ownerId, ${record.name} AS name, ${record.type} AS type
     FROM ${record.table} r ${record.join || ''}
     WHERE r.id = ? AND (r.id_usuario = ?${write || relation === 'business' ? '' : ` OR EXISTS (
       SELECT 1 FROM familia_integrante viewer
       INNER JOIN familia_integrante owner ON owner.id_familia = viewer.id_familia
       WHERE viewer.id_usuario = ? AND owner.id_usuario = r.id_usuario
     )`})${write ? ' FOR UPDATE' : ''}`,
    write || relation === 'business' ? [id, userId] : [id, userId, userId],
  )
  if (!rows.length) throw invalid('No se encontró el registro o no tienes permiso para consultar su imagen.', 404)
  return rows[0]
}

async function verifiedUser(connection, userId, lock = false) {
  const [users] = await connection.execute(
    `SELECT correo, correo_verificado FROM usuario WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [userId],
  )
  const user = users[0]
  if (!user?.correo || Number(user.correo_verificado) !== 1) {
    throw invalid('Verifica tu correo en Mi perfil para personalizar las imágenes de tus tarjetas.', 403)
  }
  return user
}

export function recordImageUrl(relation, id, reference) {
  return `/api/record-images/${relation}/${id}/${reference.split('/').at(-1)}`
}

export async function getRecordImageInfo(userId, relation, id, familyView = false) {
  const record = await authorize(pool, userId, relation, id)
  const [images] = await pool.execute(
    'SELECT archivo FROM usuario_imagen_registro WHERE id_usuario = ? AND relacion = ? AND id_registro = ?',
    [record.ownerId, relation, id],
  )
  const [users] = await pool.execute('SELECT correo, correo_verificado FROM usuario WHERE id = ?', [userId])
  const custom = images[0]?.archivo
  let shape = 'square'
  if (custom) {
    try {
      const metadata = await sharp(await readRecordImage(custom)).metadata()
      shape = recordImageShape(metadata.width, metadata.height)
    } catch (error) {
      console.error('[IMAGEN PERSONAL] No se pudo consultar el formato:', error.code || error.message)
      throw invalid('No se pudo leer la imagen personal. Revisa el archivo y los permisos del servidor.', 503)
    }
  }
  const rule = relation !== 'business' && !custom && record.name && record.type
    ? resolveCardRule(await getCatalogRules(), record.name, record.type) : null
  return {
    imageUrl: custom ? recordImageUrl(relation, id, custom) : rule ? catalogImageUrl(rule) : null,
    custom: Boolean(custom),
    shape,
    canEdit: !familyView && Number(record.ownerId) === Number(userId)
      && Boolean(users[0]?.correo) && Number(users[0]?.correo_verificado) === 1,
  }
}

export async function queueRecordImageRemoval(connection, userId, relation = null, id = null) {
  const condition = relation ? ' AND relacion = ? AND id_registro = ?' : ''
  const params = relation ? [userId, relation, id] : [userId]
  await connection.execute(
    `INSERT INTO archivo_borrado_pendiente (tipo, referencia)
     SELECT 'tarjeta', archivo FROM usuario_imagen_registro WHERE id_usuario = ?${condition}`, params,
  )
  await connection.execute(`DELETE FROM usuario_imagen_registro WHERE id_usuario = ?${condition}`, params)
}

export async function saveRecordImage(userId, relation, id, buffer) {
  await verifiedUser(pool, userId)
  await authorize(pool, userId, relation, id, true)
  const normalized = await normalizeRecordImage(buffer)
  const connection = await pool.getConnection()
  let reference
  let previous
  let committed = false
  try {
    await connection.beginTransaction()
    const user = await verifiedUser(connection, userId, true)
    await authorize(connection, userId, relation, id, true)
    const [images] = await connection.execute(
      'SELECT archivo FROM usuario_imagen_registro WHERE id_usuario = ? AND relacion = ? AND id_registro = ? FOR UPDATE',
      [userId, relation, id],
    )
    previous = images[0]?.archivo
    reference = await writeRecordImage(userId, user.correo, normalized)
    if (previous) await connection.execute(
      "INSERT INTO archivo_borrado_pendiente (tipo, referencia) VALUES ('tarjeta', ?)", [previous],
    )
    await connection.execute(
      `INSERT INTO usuario_imagen_registro (id_usuario, relacion, id_registro, archivo) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE archivo = VALUES(archivo)`, [userId, relation, id, reference],
    )
    await connection.commit()
    committed = true
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
    if (reference && !committed) await removeRecordImage(reference)
  }
  let warning = ''
  if (previous && !await removeRecordImage(previous)) {
    warning = 'La imagen se guardó, pero la anterior quedó pendiente de limpieza en el servidor.'
  }
  return { imageUrl: recordImageUrl(relation, id, reference), custom: true, warning }
}

export async function deleteRecordImage(userId, relation, id) {
  const connection = await pool.getConnection()
  let previous
  try {
    await connection.beginTransaction()
    await verifiedUser(connection, userId, true)
    await authorize(connection, userId, relation, id, true)
    const [images] = await connection.execute(
      'SELECT archivo FROM usuario_imagen_registro WHERE id_usuario = ? AND relacion = ? AND id_registro = ? FOR UPDATE',
      [userId, relation, id],
    )
    previous = images[0]?.archivo
    await queueRecordImageRemoval(connection, userId, relation, id)
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally { connection.release() }
  const warning = previous && !await removeRecordImage(previous)
    ? 'Se restauró la imagen del catálogo, pero el archivo personal quedó pendiente de limpieza.' : ''
  return { ok: true, warning }
}

export async function handleRecordImageRoute(request, response, url, { getUserId, sendJson }) {
  const match = /^\/api\/record-images\/(account|plan|subscription|loan|business)\/([1-9]\d*)(?:\/([a-f0-9-]{36}\.webp))?$/.exec(url.pathname)
  if (!match || !['GET', 'HEAD', 'POST', 'DELETE'].includes(request.method)) return false
  const [, relation, idText, filename] = match
  const userId = await getUserId(request, response)
  if (!userId) return true
  const id = positiveId(idText, 'El registro')
  if (filename) {
    if (!['GET', 'HEAD'].includes(request.method)) throw invalid('Operación de imagen no válida.', 405)
    const record = await authorize(pool, userId, relation, id)
    const [rows] = await pool.execute(
      'SELECT archivo FROM usuario_imagen_registro WHERE id_usuario = ? AND relacion = ? AND id_registro = ?',
      [record.ownerId, relation, id],
    )
    if (!rows[0] || rows[0].archivo.split('/').at(-1) !== filename) throw invalid('No se encontró la imagen.', 404)
    let image
    try { image = await readRecordImage(rows[0].archivo) } catch (error) {
      if (error.code === 'ENOENT') throw invalid('El archivo de imagen no está disponible.', 404)
      console.error('[IMAGEN PERSONAL] No se pudo leer:', error.code || error.message)
      throw invalid('No se pudo leer la imagen. Revisa el disco y sus permisos.', 503)
    }
    response.writeHead(200, {
      'Content-Type': 'image/webp', 'Content-Length': image.length, 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
    })
    response.end(request.method === 'HEAD' ? undefined : image)
  } else if (request.method === 'GET') {
    sendJson(response, 200, await getRecordImageInfo(userId, relation, id, url.searchParams.get('view') === 'family'))
  } else if (['POST', 'DELETE'].includes(request.method)) {
    if (url.searchParams.get('view') === 'family') throw invalid('La vista familiar es de solo consulta.', 403)
    await verifiedUser(pool, userId)
    await authorize(pool, userId, relation, id, true)
    try {
      sendJson(response, request.method === 'POST' ? 201 : 200, request.method === 'POST'
        ? await saveRecordImage(userId, relation, id, await readImage(request))
        : await deleteRecordImage(userId, relation, id))
    } catch (error) {
      if (error.statusCode) throw error
      console.error('[IMAGEN PERSONAL] No se pudo guardar:', error.code || error.message)
      throw invalid('No se pudo guardar la imagen. Revisa la carpeta del servidor y sus permisos.', 503)
    }
  } else throw invalid('Operación de imagen no válida.', 405)
  return true
}
