import { pipeline } from 'node:stream/promises'
import { pool } from '../../server/db.js'
import { openSafe, userRoot } from './filesystem.js'
import { requireAlbum, requireFolder } from './repository.js'
import { storageError, uuid } from './errors.js'

export async function downloadArchive(_request, response, userId, albumId, folderId) {
  let archiver
  try { archiver = (await import('archiver')).default }
  catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
    throw storageError('Falta instalar archiver para descargar ZIP. Consulta almacenamiento/README.md.', 503)
  }
  const root = await userRoot(pool, userId)
  let rows
  if (albumId) {
    await requireAlbum(pool, userId, uuid(albumId))
    ;[rows] = await pool.execute(`SELECT a.id, a.nombre AS name, b.sha256, b.bytes FROM alm_album_archivo aa
      JOIN alm_archivo a ON a.id_usuario = aa.id_usuario AND a.id = aa.id_archivo
      JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
      WHERE aa.id_usuario = ? AND aa.id_album = ? AND a.estado = 'activo' ORDER BY aa.posicion LIMIT 10001`, [userId, albumId])
  } else {
    if (folderId) await requireFolder(pool, userId, uuid(folderId))
    ;[rows] = await pool.execute(`WITH RECURSIVE carpetas AS (
      SELECT id, 0 AS nivel FROM alm_carpeta WHERE id_usuario = ? AND id = ?
      UNION ALL SELECT c.id, p.nivel + 1 FROM alm_carpeta c JOIN carpetas p ON c.id_padre = p.id WHERE c.id_usuario = ? AND p.nivel < 100
    ) SELECT a.id, a.nombre AS name, b.sha256, b.bytes FROM alm_archivo a
      JOIN alm_blob b ON b.id_usuario = a.id_usuario AND b.id = a.id_blob
      WHERE a.id_usuario = ? AND a.estado = 'activo' AND
      (? IS NULL OR a.id_carpeta IN (SELECT id FROM carpetas)) ORDER BY a.creado_en LIMIT 10001`,
    [userId, folderId || null, userId, userId, folderId || null])
  }
  if (rows.length > 10000) throw storageError('El ZIP admite hasta 10 000 archivos por solicitud. Descarga una carpeta o álbum más pequeño.', 413)
  const archive = archiver('zip', { store: true, forceZip64: true })
  archive.on('warning', (error) => archive.destroy(error))
  const handles = new Set()
  response.writeHead(200, {
    'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="almacenamiento.zip"',
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  })
  const sending = pipeline(archive, response)
  // Attach rejection handling immediately, including when a client disconnects during entry setup.
  const interrupted = sending.then(() => {
    throw storageError('El destino de la descarga se cerró antes de completar el ZIP.', 499)
  })
  interrupted.catch((error) => { if (!response.writableFinished) console.error('[Almacenamiento] Descarga ZIP cerrada:', error.code || error.name) })
  try {
    for (const [index, row] of rows.entries()) {
      if (response.destroyed) throw storageError('Descarga interrumpida.', 499)
      const handle = await openSafe(root, 'originales', row.sha256)
      handles.add(handle)
      const info = await handle.stat()
      if (info.size !== Number(row.bytes)) throw storageError('Un original tiene tamaño distinto al registrado.', 409)
      const stream = handle.createReadStream({ autoClose: true })
      stream.once('close', () => handles.delete(handle))
      // Disambiguate repeated filenames and flatten hierarchy without creating unsafe ZIP paths.
      archive.append(stream, { name: `${index + 1}-${row.name}`, date: new Date('1980-01-01T00:00:00Z') })
      // Do not open thousands of descriptors at once: wait until this entry has been consumed.
      await Promise.race([new Promise((resolve, reject) => {
        stream.once('end', resolve)
        stream.once('error', reject)
        response.once('close', onClose)
        function onClose() { if (!response.writableFinished) { stream.destroy(); reject(storageError('Descarga interrumpida.', 499)) } }
        stream.once('close', () => response.removeListener('close', onClose))
      }), interrupted])
    }
    await archive.finalize()
    await sending
  } catch (error) {
    archive.destroy(error)
    await sending.catch((streamError) => { console.error('[Almacenamiento] ZIP interrumpido:', streamError.code || streamError.name) })
    throw error
  } finally { for (const handle of handles) await handle.close() }
}
