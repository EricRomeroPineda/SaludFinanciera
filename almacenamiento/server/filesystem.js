import { constants } from 'node:fs'
import { access, lstat, mkdir, open, realpath, stat, statfs } from 'node:fs/promises'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { userFolder } from '../../server/user-storage.js'
import { storageError, uuid } from './errors.js'

export const areas = ['originales', 'miniaturas', 'temporales', 'modelos', 'indices', 'registros']
export const chunkBytes = 1024 * 1024
export const maximumFileBytes = 16 * 1024 ** 3
const reserveBytes = 256 * 1024 ** 2

// No fallback: a missing mount/configuration must never redirect uploads onto the system disk.
export async function storageBase() {
  const configured = process.env.PROFILE_PHOTO_DIR
  if (!configured || !isAbsolute(configured)) throw storageError('Configura PROFILE_PHOTO_DIR con la raíz persistente existente en Lenovo.', 503)
  const base = resolve(configured)
  if (base === parse(base).root) throw storageError('La raíz del disco no puede ser el directorio de perfiles.', 503)
  await checkDirectory(base)
  // Lenovo's authorized root must live on a mounted data filesystem, not the OS fallback mountpoint.
  if (process.platform === 'linux') {
    const [device, operatingSystem] = await Promise.all([stat(base), stat(parse(base).root)])
    if (device.dev === operatingSystem.dev) throw storageError('El directorio configurado está en el disco del sistema. Monta el volumen de datos de Lenovo antes de continuar.', 503)
  }
  return base
}

export async function checkDirectory(directory) {
  const absolute = resolve(directory)
  let current = parse(absolute).root
  for (const part of absolute.slice(current.length).split(sep).filter(Boolean)) {
    current = join(current, part)
    const info = await lstat(current)
    if (info.isSymbolicLink() || !info.isDirectory()) throw storageError('Almacenamiento bloqueado: directorio no seguro o enlace simbólico.', 503)
  }
  if (await realpath(absolute) !== absolute) throw storageError('No se permiten redirecciones del directorio de almacenamiento.', 503)
}

export async function userRoot(connection, userId, create = false) {
  const [[user]] = await connection.execute('SELECT correo, correo_verificado FROM usuario WHERE id = ?', [userId])
  if (!user) throw storageError('Usuario no encontrado.', 404)
  // Match the existing profile/evidence convention. Verification after first use is handled explicitly.
  const folder = userFolder(userId, Number(user.correo_verificado) ? user.correo : null)
  if (create) {
    const [[pending]] = await connection.execute('SELECT COUNT(*) AS count FROM alm_baja_pendiente WHERE carpeta = ?', [folder])
    if (Number(pending.count)) throw storageError('Hay una eliminación anterior pendiente en esta carpeta. El administrador debe completar su limpieza antes de reutilizarla.', 409)
  }
  const [[space]] = await connection.execute('SELECT carpeta FROM alm_espacio WHERE id_usuario = ?', [userId])
  if (space && space.carpeta !== folder) {
    throw storageError('El correo cambió desde que se preparó la nube. El administrador debe trasladar únicamente la subcarpeta almacenamiento y actualizar alm_espacio antes de continuar.', 409)
  }
  const base = await storageBase()
  const parent = join(base, folder)
  const root = join(parent, 'almacenamiento')
  const rel = relative(base, root)
  if (rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw storageError('Directorio de usuario no válido.', 503)
  if (create) {
    await mkdir(parent, { mode: 0o700 }).catch((error) => { if (error.code !== 'EEXIST') throw error })
    await checkDirectory(parent)
    await mkdir(root, { mode: 0o700 }).catch((error) => { if (error.code !== 'EEXIST') throw error })
    await checkDirectory(root)
    for (const area of areas) {
      await mkdir(join(root, area), { mode: 0o700 }).catch((error) => { if (error.code !== 'EEXIST') throw error })
      await checkDirectory(join(root, area))
    }
    await connection.execute('INSERT INTO alm_espacio (id_usuario, carpeta) VALUES (?, ?) ON DUPLICATE KEY UPDATE id_usuario = id_usuario',
      [userId, folder])
  } else {
    if (!space) throw storageError('Prepara tu almacenamiento antes de subir archivos.', 409)
    await checkDirectory(root)
  }
  return root
}

export async function safePath(root, area, key) {
  if (!areas.includes(area) || !/^(?:[a-f0-9]{64}|[a-f0-9-]{36})(?:\.webp)?$/.test(key)) throw storageError('Referencia física no válida.')
  await checkDirectory(root)
  await checkDirectory(join(root, area))
  const path = join(root, area, key)
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink() || !info.isFile() || info.nlink !== 1) throw storageError('Archivo bloqueado: referencia física no segura.', 503)
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  return path
}

export async function openSafe(root, area, key, flags = constants.O_RDONLY) {
  return open(await safePath(root, area, key), flags | constants.O_NOFOLLOW)
}

export async function capacity(root, incoming = 0) {
  const stat = await statfs(root, { bigint: true })
  const total = Number(stat.blocks * stat.bsize)
  const available = Number(stat.bavail * stat.bsize)
  const used = Number((stat.blocks - stat.bfree) * stat.bsize)
  if (incoming && available - incoming < reserveBytes) throw storageError('Espacio insuficiente: se conserva una reserva de seguridad de 256 MiB.', 507)
  const readable = await access(root, constants.R_OK).then(() => true, (error) => {
    if (error.code === 'EACCES') return false
    throw error
  })
  const writable = await access(root, constants.W_OK).then(() => true, (error) => {
    if (error.code === 'EACCES') return false
    throw error
  })
  return { total, available, used, percent: total ? used / total * 100 : 0, readable, writable }
}

export async function digestFile(root, area, key) {
  const handle = await openSafe(root, area, key)
  try {
    const hash = createHash('sha256')
    let size = 0
    for await (const chunk of handle.createReadStream({ autoClose: false })) { hash.update(chunk); size += chunk.length }
    return { sha256: hash.digest('hex'), size }
  } finally { await handle.close() }
}

export const transferKey = (id) => uuid(id)
