import { constants } from 'node:fs'
import { copyFile, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { pool } from '../../server/db.js'
import { capacity, chunkBytes, digestFile, maximumFileBytes, openSafe, safePath, userRoot } from './filesystem.js'
import { integer, name, storageError, uuid } from './errors.js'
import { albumAdd, audit, getFile, requireAlbum, requireFolder, withOwner } from './repository.js'

async function transfer(connection, userId, id) {
  const [[row]] = await connection.execute('SELECT * FROM alm_transferencia WHERE id_usuario = ? AND id = ? FOR UPDATE', [userId, uuid(id)])
  if (!row) throw storageError('Transferencia no encontrada.', 404)
  return row
}

export async function startTransfer(userId, body) {
  const id = uuid(body.id)
  const title = name(body.name)
  integer(body.size, 1, maximumFileBytes)
  const modified = body.lastModified == null ? null : integer(body.lastModified, 0, Number.MAX_SAFE_INTEGER)
  const source = body.localSource == null ? null : name(body.localSource, 500)
  return withOwner(userId, async (connection) => {
    const root = await userRoot(connection, userId)
    const [[existing]] = await connection.execute('SELECT * FROM alm_transferencia WHERE id_usuario = ? AND id = ?', [userId, id])
    if (existing) {
      if (existing.nombre !== title || Number(existing.bytes) !== body.size || Number(existing.modificado_local || 0) !== Number(modified || 0)) {
        throw storageError('Este identificador corresponde a otro archivo.', 409)
      }
      return { id, received: Number(existing.recibidos), state: existing.estado, fileId: existing.id_archivo, chunkBytes }
    }
    const folderId = await requireFolder(connection, userId, body.folderId)
    if (body.albumId) await requireAlbum(connection, userId, body.albumId)
    if (body.backupId || body.deviceId) {
      if (!body.backupId || !body.deviceId) throw storageError('Indica el dispositivo y el respaldo.')
      const [[backup]] = await connection.execute(`SELECT id FROM alm_respaldo WHERE id_usuario = ? AND id = ?
        AND id_dispositivo = ? AND estado = 'en_curso'`, [userId, uuid(body.backupId), uuid(body.deviceId)])
      if (!backup) throw storageError('Respaldo no disponible.', 409)
    }
    const [[pending]] = await connection.execute(`SELECT COUNT(*) AS count, COALESCE(SUM(bytes - recibidos), 0) AS reserved
      FROM alm_transferencia WHERE id_usuario = ? AND estado = 'pendiente'`, [userId])
    if (Number(pending.count) >= 100) throw storageError('Hay 100 transferencias pendientes. Completa o cancela algunas antes de continuar.', 409)
    await capacity(root, body.size + Number(pending.reserved))
    const handle = await openSafe(root, 'temporales', id, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL)
    await handle.close()
    await connection.execute(`INSERT INTO alm_transferencia
      (id, id_usuario, nombre, bytes, id_carpeta, id_album, id_dispositivo, id_respaldo, origen_local, modificado_local)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, title, body.size, folderId, body.albumId || null, body.deviceId || null, body.backupId || null, source, modified])
    await audit(connection, userId, 'transferencia_iniciada', id)
    return { id, received: 0, state: 'pendiente', chunkBytes }
  })
}

export async function appendChunk(userId, id, offset, buffer) {
  integer(offset, 0, maximumFileBytes)
  if (!buffer.length || buffer.length > chunkBytes) throw storageError('El fragmento debe tener entre 1 byte y 1 MiB.', 413)
  return withOwner(userId, async (connection) => {
    const row = await transfer(connection, userId, id)
    if (row.estado !== 'pendiente') throw storageError('La transferencia no está pendiente.', 409)
    const root = await userRoot(connection, userId)
    const received = Number(row.recibidos)
    if (offset > received || offset + buffer.length > Number(row.bytes)) throw storageError('Posición de fragmento no válida.', 409)
    const handle = await openSafe(root, 'temporales', row.id, constants.O_RDWR)
    try {
      if (offset < received) {
        if (offset + buffer.length > received) throw storageError('El fragmento se solapa con una posición no confirmada.', 409)
        const saved = Buffer.alloc(buffer.length)
        const result = await handle.read(saved, 0, saved.length, offset)
        if (result.bytesRead !== buffer.length || !saved.equals(buffer)) throw storageError('El fragmento reintentado no coincide.', 409)
        return { received }
      }
      await capacity(root, buffer.length)
      let written = 0
      while (written < buffer.length) {
        const result = await handle.write(buffer, written, buffer.length - written, offset + written)
        if (!result.bytesWritten) throw storageError('El disco no confirmó la escritura.', 503)
        written += result.bytesWritten
      }
      await handle.sync()
    } finally { await handle.close() }
    await connection.execute(`UPDATE alm_transferencia SET recibidos = ?, actualizado_en = CURRENT_TIMESTAMP(3)
      WHERE id_usuario = ? AND id = ?`, [offset + buffer.length, userId, row.id])
    return { received: offset + buffer.length }
  })
}

function identify(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return ['image/jpeg', 'foto']
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ['image/png', 'foto']
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return ['image/webp', 'foto']
  if (/^GIF8[79]a/.test(buffer.toString('ascii', 0, 6))) return ['image/gif', 'foto']
  if (buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12)
    if (['avif', 'avis', 'heic', 'heix', 'mif1'].includes(brand)) return ['application/octet-stream', 'otro']
    if (brand === 'qt  ') return ['video/quicktime', 'video']
    return ['video/mp4', 'video']
  }
  if (buffer.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))) return ['video/webm', 'video']
  if (buffer.toString('ascii', 0, 5) === '%PDF-') return ['application/pdf', 'documento']
  return ['application/octet-stream', 'otro']
}

async function inspect(root, id, size) {
  const handle = await openSafe(root, 'temporales', id)
  try {
    const header = Buffer.alloc(Math.min(size, 64))
    await handle.read(header, 0, header.length, 0)
    const [mime, type] = identify(header)
    const metadata = {}
    let thumb = null
    if (type === 'foto') {
      if (size > 64 * 1024 ** 2) throw storageError('Las fotografías admiten hasta 64 MiB para procesarlas con recursos acotados.', 413)
      const buffer = await handle.readFile()
      const image = sharp(buffer, { limitInputPixels: 100000000, animated: false })
      const info = await image.metadata()
      Object.assign(metadata, { width: info.width, height: info.height, format: info.format, orientation: info.orientation, pages: info.pages || 1 })
      if (info.exif) {
        let exifr
        try { exifr = await import('exifr') }
        catch (error) {
          if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
          throw storageError('Falta instalar exifr para leer los metadatos. Consulta almacenamiento/README.md.', 503)
        }
        const exif = await exifr.default.parse(buffer, { gps: true, tiff: true, exif: true })
        if (exif) Object.assign(metadata, { capturedAt: exif.DateTimeOriginal || exif.CreateDate || null,
          make: exif.Make || null, model: exif.Model || null, latitude: exif.latitude ?? null, longitude: exif.longitude ?? null })
      }
      thumb = await image.rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer()
    }
    return { mime, type, metadata, thumb }
  } finally { await handle.close() }
}

export async function finishTransfer(userId, id) {
  return withOwner(userId, async (connection) => {
    const row = await transfer(connection, userId, id)
    if (row.estado === 'completa') return { file: await getFile(connection, userId, row.id_archivo) }
    if (row.estado !== 'pendiente' || Number(row.recibidos) !== Number(row.bytes)) throw storageError('Faltan fragmentos por recibir.', 409)
    const root = await userRoot(connection, userId)
    const hash = await digestFile(root, 'temporales', row.id)
    if (hash.size !== Number(row.bytes)) throw storageError('El tamaño recibido no coincide. No se confirmó el respaldo.', 409)
    let [[blob]] = await connection.execute('SELECT id, sha256 FROM alm_blob WHERE id_usuario = ? AND sha256 = ?', [userId, hash.sha256])
    if (!blob) {
      const details = await inspect(root, row.id, hash.size)
      await capacity(root, hash.size + (details.thumb?.length || 0))
      const source = await safePath(root, 'temporales', row.id)
      const target = await safePath(root, 'originales', hash.sha256)
      try { await copyFile(source, target, constants.COPYFILE_EXCL) }
      catch (error) { if (error.code !== 'EEXIST') throw error }
      // Confirm bytes on disk, including recovery from a previous commit failure.
      const stored = await digestFile(root, 'originales', hash.sha256)
      if (stored.sha256 !== hash.sha256 || stored.size !== hash.size) throw storageError('El original no pasó la verificación SHA-256.', 409)
      const originalHandle = await openSafe(root, 'originales', hash.sha256)
      try { await originalHandle.sync() } finally { await originalHandle.close() }
      if (details.thumb) {
        const handle = await openSafe(root, 'miniaturas', `${hash.sha256}.webp`, constants.O_WRONLY | constants.O_CREAT)
        try {
          await handle.truncate(0)
          await handle.writeFile(details.thumb)
          await handle.sync()
        } finally { await handle.close() }
      }
      blob = { id: randomUUID(), sha256: hash.sha256 }
      await connection.execute(`INSERT INTO alm_blob
        (id, id_usuario, sha256, bytes, mime, tipo, metadatos, miniatura, analisis_estado)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [blob.id, userId, hash.sha256, hash.size, details.mime, details.type, JSON.stringify(details.metadata), details.thumb ? 1 : 0,
        details.type === 'foto' ? 'pendiente' : 'omitido'])
    } else {
      const stored = await digestFile(root, 'originales', hash.sha256)
      if (stored.sha256 !== hash.sha256 || stored.size !== hash.size) throw storageError('La copia existente no pasó la verificación de integridad.', 409)
    }
    const fileId = randomUUID()
    await connection.execute(`INSERT INTO alm_archivo
      (id, id_usuario, id_blob, id_carpeta, nombre, id_dispositivo, id_respaldo, origen_local, modificado_local)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [fileId, userId, blob.id, row.id_carpeta, row.nombre, row.id_dispositivo, row.id_respaldo, row.origen_local, row.modificado_local])
    if (row.id_album) await albumAdd(connection, userId, row.id_album, fileId)
    await connection.execute(`UPDATE alm_transferencia SET estado = 'completa', id_archivo = ?,
      actualizado_en = CURRENT_TIMESTAMP(3) WHERE id_usuario = ? AND id = ?`, [fileId, userId, row.id])
    await audit(connection, userId, 'original_verificado_sha256', fileId)
    // Keep the staging copy until an explicit cleanup request, so commit failures remain resumable.
    return { file: await getFile(connection, userId, fileId) }
  })
}

export async function cancelTransfer(userId, id) {
  return withOwner(userId, async (connection) => {
    const row = await transfer(connection, userId, id)
    if (row.estado === 'completa') throw storageError('El archivo ya fue guardado; usa la papelera.', 409)
    await connection.execute("UPDATE alm_transferencia SET estado = 'cancelada' WHERE id_usuario = ? AND id = ?", [userId, row.id])
    await audit(connection, userId, 'transferencia_cancelada', row.id)
    return { cancelled: true, temporaryCleanupRequired: true }
  })
}

export async function cleanupTransfers(userId) {
  return withOwner(userId, async (connection) => {
    const root = await userRoot(connection, userId)
    const [rows] = await connection.execute("SELECT id FROM alm_transferencia WHERE id_usuario = ? AND estado IN ('completa','cancelada')", [userId])
    let count = 0
    for (const row of rows) {
      try { await unlink(await safePath(root, 'temporales', row.id)); count++ }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }
    await audit(connection, userId, 'limpieza_temporales_confirmada')
    return { removed: count }
  })
}

export async function listTransfers(userId) {
  const [rows] = await pool.execute(`SELECT id, nombre AS name, bytes AS size, recibidos AS received, estado AS state,
    creado_en AS createdAt, actualizado_en AS updatedAt, id_archivo AS fileId
    FROM alm_transferencia WHERE id_usuario = ? ORDER BY creado_en DESC LIMIT 100`, [userId])
  return rows.map((row) => ({ ...row, size: Number(row.size), received: Number(row.received) }))
}
