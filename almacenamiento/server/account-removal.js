import { randomUUID } from 'node:crypto'
import { lstat, readdir, rename, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { pool } from '../../server/db.js'
import { checkDirectory, storageBase } from './filesystem.js'
import { storageError, uuid } from './errors.js'

async function tableExists(connection, table) {
  const [[row]] = await connection.execute(`SELECT COUNT(*) AS count FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name = ?`, [table])
  return Number(row.count) > 0
}

export async function queueStorageAccountRemoval(connection, userId) {
  // Accounts without the optional storage schema retain the existing removal flow.
  if (!await tableExists(connection, 'alm_espacio')) return
  const [[space]] = await connection.execute('SELECT carpeta FROM alm_espacio WHERE id_usuario = ? FOR UPDATE', [userId])
  if (!space) return
  if (!await tableExists(connection, 'alm_baja_pendiente')) {
    throw storageError('Aplica manualmente 027-storage-account-removal.sql antes de eliminar una cuenta con almacenamiento.', 409)
  }
  await connection.execute('INSERT INTO alm_baja_pendiente (id, id_usuario, carpeta) VALUES (?, ?, ?)',
    [randomUUID(), userId, space.carpeta])
  for (const table of ['alm_enlace', 'alm_transferencia', 'alm_album_archivo', 'alm_album',
    'alm_archivo', 'alm_blob', 'alm_respaldo', 'alm_dispositivo', 'alm_purga', 'alm_actividad']) {
    await connection.execute(`DELETE FROM ${table} WHERE id_usuario = ?`, [userId])
  }
  // Detach self-references before deleting folders; foreign keys remain enabled.
  await connection.execute('UPDATE alm_carpeta SET id_padre = NULL WHERE id_usuario = ?', [userId])
  await connection.execute('DELETE FROM alm_carpeta WHERE id_usuario = ?', [userId])
  await connection.execute('DELETE FROM alm_espacio WHERE id_usuario = ?', [userId])
}

async function inspectTree(directory, device) {
  const info = await lstat(directory)
  if (info.isSymbolicLink() || !info.isDirectory() || info.dev !== device) {
    throw storageError('Limpieza de cuenta bloqueada: directorio no seguro.', 503)
  }
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const child = await lstat(path)
    if (child.isSymbolicLink() || child.dev !== device || (!child.isDirectory() && (!child.isFile() || child.nlink !== 1))) {
      throw storageError('Limpieza de cuenta bloqueada: archivo o montaje no seguro.', 503)
    }
    if (child.isDirectory()) await inspectTree(path, device)
  }
}

async function removeTree(directory, device) {
  // Never follow symlinks or descend onto other mounted devices, including on retries.
  const info = await lstat(directory)
  if (!info.isDirectory() || info.isSymbolicLink() || info.dev !== device) throw storageError('Directorio de baja no seguro.', 503)
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const child = await lstat(path)
    if (child.dev !== device || child.isSymbolicLink()) throw storageError('Referencia de baja no segura.', 503)
    if (child.isDirectory()) await removeTree(path, device)
    else {
      if (!child.isFile() || child.nlink !== 1) throw storageError('Archivo de baja no seguro.', 503)
      await unlink(path)
    }
  }
  await rmdir(directory)
}

async function removeQueuedDirectory(row) {
  const id = uuid(row.id)
  if (typeof row.carpeta !== 'string' || !/^[a-z0-9@._+%!-]+$/i.test(row.carpeta) || ['.', '..'].includes(row.carpeta)) {
    throw storageError('Referencia de carpeta de baja no válida.', 503)
  }
  const base = await storageBase()
  const parent = join(base, row.carpeta)
  try { await checkDirectory(parent) }
  catch (error) { if (error.code === 'ENOENT') return; throw error }
  const root = join(parent, 'almacenamiento')
  const tombstone = join(parent, `almacenamiento-baja-${id}`)
  const device = (await lstat(parent)).dev
  try {
    await lstat(tombstone)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    try { await lstat(root) }
    catch (missing) { if (missing.code === 'ENOENT') return; throw missing }
    await inspectTree(root, device)
    await rename(root, tombstone)
  }
  await inspectTree(tombstone, device)
  await removeTree(tombstone, device)
}

export async function cleanPendingStorageAccounts() {
  if (!await tableExists(pool, 'alm_baja_pendiente')) return 0
  // Serialize startup/post-removal cleaners across Node processes using the same database.
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute('SELECT id, carpeta FROM alm_baja_pendiente ORDER BY creado_en LIMIT 100 FOR UPDATE')
    for (const row of rows) {
      try {
        await removeQueuedDirectory(row)
        await connection.execute('DELETE FROM alm_baja_pendiente WHERE id = ?', [row.id])
      } catch (error) {
        console.error('[Almacenamiento] Baja física pendiente:', error.code || error.name)
      }
    }
    await connection.commit()
  } catch (error) { await connection.rollback(); throw error }
  finally { connection.release() }
  const [[pending]] = await pool.execute('SELECT COUNT(*) AS count FROM alm_baja_pendiente')
  return Number(pending.count)
}
