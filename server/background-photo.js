import { constants } from 'node:fs'
import { open, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { pool } from './db.js'
import { normalizeEvidence } from './evidence-files.js'
import { readImage } from './evidence.js'
import { ensureUserStorage, userFolder, userStoragePath } from './user-storage.js'
import { backgroundModes, backgroundSections, backgroundOpacity, backgroundImageOpacity } from '../shared/background.js'
import { invalid } from '../saludFinanciera/server/validation.js'

const pattern = /^\/api\/background-photo\/([1-9]\d*)\/([^/]+)\/([a-f0-9-]{36}\.webp)$/

function location(photo) {
  const match = pattern.exec(photo || '')
  if (!match) throw invalid('Referencia de fondo inválida.', 404)
  return userStoragePath(decodeURIComponent(match[2]), 'perfil', match[3])
}

export async function removeBackgroundPhoto(photo) {
  try {
    await unlink(location(photo))
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return true
    console.error('[FONDO] No se pudo eliminar la imagen:', error.code || error.message)
    return false
  }
}

async function readBackgroundPhoto(photo) {
  let file
  try {
    file = await open(location(photo), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw invalid('Archivo de fondo inválido.', 404)
    return await file.readFile()
  } finally {
    await file?.close()
  }
}

async function verifiedUser(executor, userId, lock = false) {
  const [rows] = await executor.execute(
    `SELECT correo, correo_verificado FROM usuario WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [userId],
  )
  if (!rows.length) throw invalid('No se encontró el usuario.', 404)
  if (!rows[0].correo || !Number(rows[0].correo_verificado)) throw invalid('Verifica tu correo para usar una foto de fondo.', 403)
  return rows[0]
}

function validateSection(section) {
  if (!Object.hasOwn(backgroundSections, section)) throw invalid('El apartado del fondo no es válido.')
}

export async function getBackground(userId, section = 'menu') {
  validateSection(section)
  const [rows] = await pool.execute('SELECT foto AS photo, modo AS mode, opacidad AS opacity, opacidad_imagen AS imageOpacity FROM usuario_fondo WHERE id_usuario = ? AND apartado = ?', [userId, section])
  return rows[0] || { photo: null, mode: 'stretched', opacity: 92, imageOpacity: 20 }
}

export async function saveBackground(userId, mode, buffer = null, remove = false, section = 'menu', opacity = 92, imageOpacity = 20) {
  validateSection(section)
  if (!backgroundOpacity(opacity)) throw invalid('La opacidad debe ser un entero entre 60 y 100.')
  if (!backgroundImageOpacity(imageOpacity)) throw invalid('La opacidad de la imagen debe ser un entero entre 0 y 100.')
  if (!remove && !Object.hasOwn(backgroundModes, mode)) throw invalid('Selecciona Mosaico, Centrado o Extendido.')
  await verifiedUser(pool, userId)
  const image = buffer === null ? null : await sharp(await normalizeEvidence(buffer))
    .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85 }).toBuffer()
  if (image?.length > 5 * 1024 * 1024) throw invalid('La imagen procesada supera 5 MB. Selecciona una foto más pequeña.', 413)
  const connection = await pool.getConnection()
  let photo
  let previous
  try {
    await connection.beginTransaction()
    const user = await verifiedUser(connection, userId, true)
    const [rows] = await connection.execute('SELECT foto AS photo, modo AS mode FROM usuario_fondo WHERE id_usuario = ? AND apartado = ? FOR UPDATE', [userId, section])
    previous = rows[0]?.photo
    if (image) {
      const folder = userFolder(userId, user.correo)
      photo = `/api/background-photo/${userId}/${encodeURIComponent(folder)}/${randomUUID()}.webp`
      if (photo.length > 500) throw invalid('El correo es demasiado largo para guardar el fondo.')
      await ensureUserStorage(folder)
      await writeFile(location(photo), image, { flag: 'wx', mode: 0o600 })
    } else if (!remove && !previous) {
      throw invalid('Selecciona una imagen antes de guardar el fondo.')
    }
    if (previous && (photo || remove)) {
      await connection.execute("INSERT INTO archivo_borrado_pendiente (tipo, referencia) VALUES ('perfil', ?)", [previous])
    }
    if (remove) {
      await connection.execute('DELETE FROM usuario_fondo WHERE id_usuario = ? AND apartado = ?', [userId, section])
    } else {
      await connection.execute(
        `INSERT INTO usuario_fondo (id_usuario, foto, modo, apartado, opacidad, opacidad_imagen) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE foto = VALUES(foto), modo = VALUES(modo), opacidad = VALUES(opacidad), opacidad_imagen = VALUES(opacidad_imagen)`,
        [userId, photo || previous, mode, section, opacity, imageOpacity],
      )
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    if (photo && error.code !== 'EEXIST') await removeBackgroundPhoto(photo)
    throw error
  } finally {
    connection.release()
  }
  let warning = ''
  if (previous && (photo || remove)) {
    if (await removeBackgroundPhoto(previous)) {
      try {
        await pool.execute("DELETE FROM archivo_borrado_pendiente WHERE tipo = 'perfil' AND referencia = ?", [previous])
      } catch (error) {
        console.error('[FONDO] Limpieza pendiente de confirmar:', error.code || error.message)
        warning = 'El fondo se guardó, pero queda pendiente confirmar la limpieza del archivo anterior.'
      }
    } else warning = 'El fondo se guardó, pero la imagen anterior quedó pendiente de limpieza.'
  }
  return { photo: remove ? null : photo || previous, mode: remove ? 'stretched' : mode,
    opacity: remove ? 92 : opacity, imageOpacity: remove ? 20 : imageOpacity, warning }
}

export async function handleBackgroundRoute(request, response, url, { getUserId, readJson, sendJson }) {
  const settings = url.pathname === '/api/auth/background' && ['GET', 'POST', 'PUT', 'DELETE'].includes(request.method)
  const match = pattern.exec(url.pathname)
  if (!settings && !(match && ['GET', 'HEAD'].includes(request.method))) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  try {
    if (settings) {
      const section = url.searchParams.get('section') ?? 'menu'
      validateSection(section)
      if (request.method === 'GET') sendJson(response, 200, await getBackground(userId, section))
      else {
        await verifiedUser(pool, userId)
        const remove = request.method === 'DELETE'
        const settings = request.method === 'PUT' ? await readJson(request) : null
        const mode = request.method === 'POST' ? url.searchParams.get('mode') : remove ? null : settings?.mode
        const opacity = request.method === 'POST' ? Number(url.searchParams.get('opacity') ?? 92) : settings?.opacity ?? 92
        const imageOpacity = request.method === 'POST' ? Number(url.searchParams.get('imageOpacity') ?? 20)
          : settings?.imageOpacity === undefined ? 20 : settings.imageOpacity
        if (!backgroundImageOpacity(imageOpacity)) throw invalid('La opacidad de la imagen debe ser un entero entre 0 y 100.')
        if (!backgroundOpacity(opacity)) throw invalid('La opacidad debe ser un entero entre 60 y 100.')
        if (!remove && !Object.hasOwn(backgroundModes, mode)) throw invalid('Selecciona Mosaico, Centrado o Extendido.')
        const buffer = request.method === 'POST' ? await readImage(request) : null
        sendJson(response, 200, await saveBackground(userId, mode, buffer, remove, section, opacity, imageOpacity))
      }
    } else {
      if (Number(match[1]) !== Number(userId)) throw invalid('Solo puedes consultar tu propio fondo.', 403)
      const [rows] = await pool.execute('SELECT foto AS photo FROM usuario_fondo WHERE id_usuario = ? AND foto = ? LIMIT 1', [userId, url.pathname])
      const photo = rows[0]?.photo
      if (!photo) throw invalid('No se encontró la imagen de fondo.', 404)
      let image
      try {
        image = await readBackgroundPhoto(photo)
      } catch (error) {
        if (error.code === 'ENOENT') throw invalid('No se encontró el archivo de fondo.', 404)
        throw error
      }
      response.writeHead(200, {
        'Content-Type': 'image/webp', 'Content-Length': image.length, 'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
      })
      response.end(request.method === 'HEAD' ? undefined : image)
    }
  } catch (error) {
    if (error.statusCode) throw error
    console.error('[FONDO] No se pudo procesar la imagen:', error.code || error.message)
    throw invalid('No se pudo cargar o guardar el fondo. Revisa el almacenamiento y los registros del servidor.', 503)
  }
  return true
}
