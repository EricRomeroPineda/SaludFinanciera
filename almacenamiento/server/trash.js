import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import { safePath, userRoot } from './filesystem.js'
import { audit, getFile, withOwner } from './repository.js'
import { storageError } from './errors.js'

// Persist the intent before touching disk. A crash can leave cleanup queued, never erase a live reference.
export async function purgeFile(userId, id, body) {
  if (body.confirmPermanent !== true) throw storageError('Confirma la eliminación definitiva de la nube.')
  await withOwner(userId, async (connection) => {
    const file = await getFile(connection, userId, id)
    if (file.state !== 'papelera') throw storageError('Solo puedes eliminar definitivamente archivos que estén en la papelera.', 409)
    await userRoot(connection, userId)
    await connection.execute('UPDATE alm_album SET id_portada = NULL WHERE id_usuario = ? AND id_portada = ?', [userId, id])
    await connection.execute('DELETE FROM alm_archivo WHERE id_usuario = ? AND id = ?', [userId, id])
    const [[references]] = await connection.execute('SELECT COUNT(*) AS count FROM alm_archivo WHERE id_usuario = ? AND id_blob = ?', [userId, file.blobId])
    if (!Number(references.count)) {
      await connection.execute('INSERT INTO alm_purga (id, id_usuario, sha256) VALUES (?, ?, ?)', [randomUUID(), userId, file.sha256])
      await connection.execute('DELETE FROM alm_blob WHERE id_usuario = ? AND id = ?', [userId, file.blobId])
    }
    await audit(connection, userId, 'eliminacion_definitiva_confirmada', id)
  })
  return { removed: true, physicalCleanupPending: true }
}

export async function cleanupPurges(userId) {
  return withOwner(userId, async (connection) => {
    const root = await userRoot(connection, userId)
    const [queued] = await connection.execute('SELECT id, sha256 FROM alm_purga WHERE id_usuario = ? ORDER BY creado_en LIMIT 100', [userId])
    let count = 0, retained = 0
    for (const item of queued) {
      const [[live]] = await connection.execute('SELECT id FROM alm_blob WHERE id_usuario = ? AND sha256 = ?', [userId, item.sha256])
      if (!live) {
        for (const [area, key] of [['originales', item.sha256], ['miniaturas', `${item.sha256}.webp`]]) {
          try { await unlink(await safePath(root, area, key)) }
          catch (error) { if (error.code !== 'ENOENT') throw error }
        }
        count++
      } else retained++
      await connection.execute('DELETE FROM alm_purga WHERE id_usuario = ? AND id = ?', [userId, item.id])
    }
    await audit(connection, userId, 'purga_fisica_confirmada')
    return { removedBlobs: count, retainedBecauseReferenced: retained, batchLimit: 100 }
  })
}
