import { constants } from 'node:fs'
import { mkdir, open, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { normalizeEvidence } from './evidence-files.js'
import { userFolder, userStoragePath } from './user-storage.js'
import { invalid } from '../saludFinanciera/server/validation.js'

function imagePath(reference) {
  const match = /^([^/]+)\/tarjetas\/([a-f0-9-]{36}\.webp)$/.exec(reference || '')
  if (!match) throw invalid('Referencia de imagen personalizada inválida.', 404)
  return userStoragePath(match[1], 'tarjetas', match[2])
}

export async function normalizeRecordImage(buffer) {
  return sharp(await normalizeEvidence(buffer))
    .resize({ width: 900, height: 600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 90 }).toBuffer()
}

export async function writeRecordImage(userId, email, buffer) {
  const reference = `${userFolder(userId, email)}/tarjetas/${randomUUID()}.webp`
  if (reference.length > 500) throw invalid('El correo es demasiado largo para guardar la imagen.')
  const file = imagePath(reference)
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  try {
    await writeFile(file, buffer, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') await removeRecordImage(reference)
    throw error
  }
  return reference
}

export async function readRecordImage(reference) {
  let file
  try {
    file = await open(imagePath(reference), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw invalid('Archivo de imagen personalizada inválido.', 404)
    return await file.readFile()
  } finally {
    await file?.close()
  }
}

export async function removeRecordImage(reference) {
  try {
    await unlink(imagePath(reference))
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return true
    console.error('[IMAGEN PERSONAL] No se pudo borrar el archivo:', error.code || error.message)
    return false
  }
}
