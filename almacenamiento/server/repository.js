import { pool } from '../../server/db.js'
import { storageError, uuid, transaction } from './errors.js'

export const jsonValue = (value) => typeof value === 'string' ? JSON.parse(value) : value
export const defaults = {
  retentionDays: 30, analysisEnabled: false, blurThreshold: 65, darkThreshold: 35,
  similarityDistance: 8, autoAnalyze: false,
}

export async function settings(connection, userId) {
  const [[row]] = await connection.execute('SELECT configuracion FROM alm_espacio WHERE id_usuario = ?', [userId])
  if (!row) throw storageError('Prepara tu almacenamiento primero.', 409)
  return { ...defaults, ...jsonValue(row.configuracion) }
}

export function withOwner(userId, operation) {
  return transaction(pool, async (connection) => {
    const [[user]] = await connection.execute('SELECT id FROM usuario WHERE id = ? FOR UPDATE', [userId])
    if (!user) throw storageError('La cuenta ya no existe.', 401)
    const [[owner]] = await connection.execute('SELECT id_usuario FROM alm_espacio WHERE id_usuario = ? FOR UPDATE', [userId])
    if (!owner) throw storageError('Prepara tu almacenamiento primero.', 409)
    return operation(connection)
  })
}

export function audit(connection, userId, action, reference = null) {
  return connection.execute('INSERT INTO alm_actividad (id_usuario, accion, referencia) VALUES (?, ?, ?)', [userId, action, reference])
}

export async function requireFolder(connection, userId, id) {
  if (id === null || id === undefined || id === '') return null
  const [[row]] = await connection.execute('SELECT id, id_padre AS parentId, nombre AS name FROM alm_carpeta WHERE id_usuario = ? AND id = ?', [userId, uuid(id)])
  if (!row) throw storageError('Carpeta no encontrada.', 404)
  return row.id
}

export async function requireAlbum(connection, userId, id) {
  const [[album]] = await connection.execute('SELECT id, nombre AS name FROM alm_album WHERE id_usuario = ? AND id = ?', [userId, uuid(id)])
  if (!album) throw storageError('Álbum no encontrado.', 404)
  return album
}

export const fileFields = `a.id, a.nombre AS name, a.id_blob AS blobId, a.id_carpeta AS folderId,
  a.favorito AS favorite, a.estado AS state, a.eliminado_en AS deletedAt,
  a.creado_en AS backedUpAt, a.id_dispositivo AS deviceId, a.id_respaldo AS backupId,
  a.origen_local AS localSource, a.modificado_local AS localModified,
  b.bytes AS size, b.mime, b.tipo AS type, b.sha256, b.metadatos AS metadata,
  b.miniatura AS thumbnail, b.analisis_estado AS analysisState, b.analisis AS analysis,
  b.analisis_error AS analysisError, a.recomendacion_descartada AS dismissed`
export function serializeFile(row) {
  return { ...row, size: Number(row.size), favorite: Boolean(row.favorite), thumbnail: Boolean(row.thumbnail),
    dismissed: Boolean(row.dismissed), metadata: jsonValue(row.metadata), analysis: jsonValue(row.analysis) }
}

export async function getFile(connection, userId, id, activeOnly = false) {
  const [[row]] = await connection.execute(`SELECT ${fileFields}
    FROM alm_archivo a JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
    WHERE a.id_usuario = ? AND a.id = ? ${activeOnly ? "AND a.estado = 'activo'" : ''}`, [userId, uuid(id)])
  if (!row) throw storageError('Archivo no encontrado.', 404)
  return serializeFile(row)
}

export async function albumAdd(connection, userId, albumId, fileId) {
  await requireAlbum(connection, userId, albumId)
  const file = await getFile(connection, userId, fileId, true)
  if (!['foto', 'video'].includes(file.type)) throw storageError('Los álbumes admiten fotografías y videos.')
  await connection.execute(`INSERT IGNORE INTO alm_album_archivo (id_usuario, id_album, id_archivo, posicion)
    SELECT ?, ?, ?, COALESCE(MAX(posicion), 0) + 1 FROM alm_album_archivo WHERE id_usuario = ? AND id_album = ?`,
  [userId, albumId, fileId, userId, albumId])
  await connection.execute('UPDATE alm_album SET actualizado_en = CURRENT_TIMESTAMP(3) WHERE id_usuario = ? AND id = ?', [userId, albumId])
}
