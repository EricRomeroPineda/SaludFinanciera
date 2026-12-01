import sharp from 'sharp'
import { pool } from '../../server/db.js'
import { digestFile, openSafe, userRoot } from './filesystem.js'
import { audit, settings, withOwner } from './repository.js'
import { storageError } from './errors.js'

// One bounded image at a time; no external API, subprocess, model download or startup worker.
const running = new Set()
const errors = new Map()
const analysisVersion = 'local-quality-dhash-v1'

async function analyzeImage(root, blob, config) {
  const handle = await openSafe(root, 'originales', blob.sha256)
  try {
    if (Number(blob.bytes) > 64 * 1024 ** 2) throw storageError('Imagen mayor al límite de análisis de 64 MiB.')
    const hash = await digestFile(root, 'originales', blob.sha256)
    if (hash.sha256 !== blob.sha256 || hash.size !== Number(blob.bytes)) throw storageError('Integridad del original no confirmada.')
    const buffer = await handle.readFile()
    const image = sharp(buffer, { limitInputPixels: 100000000 }).rotate()
    const metadata = await image.metadata()
    const { data, info } = await image.clone().resize(256, 256, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).greyscale().raw().toBuffer({ resolveWithObject: true })
    let total = 0, squared = 0, edges = 0, edgeSquared = 0, samples = 0, dark = 0, light = 0
    for (const value of data) { total += value; squared += value * value; if (value < 20) dark++; if (value > 240) light++ }
    for (let y = 1; y < info.height - 1; y++) for (let x = 1; x < info.width - 1; x++) {
      const index = y * info.width + x
      const laplacian = data[index - 1] + data[index + 1] + data[index - info.width] + data[index + info.width] - 4 * data[index]
      edges += laplacian; edgeSquared += laplacian * laplacian; samples++
    }
    const brightness = total / data.length
    const sharpness = samples ? edgeSquared / samples - (edges / samples) ** 2 : 0
    const small = await image.clone().resize(9, 8, { fit: 'fill' }).flatten({ background: '#ffffff' }).greyscale().raw().toBuffer()
    let bits = 0n
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      bits = (bits << 1n) | (small[y * 9 + x] > small[y * 9 + x + 1] ? 1n : 0n)
    }
    const reasons = []
    if (sharpness < config.blurThreshold) reasons.push({ category: 'posible_desenfoque', reason: 'Poco detalle según varianza del Laplaciano reducido. Puede ser una imagen intencionalmente suave.' })
    if (brightness < config.darkThreshold && dark / data.length > .4) reasons.push({ category: 'oscura', reason: 'Predominio de píxeles oscuros; no implica que la fotografía sea descartable.' })
    if (light / data.length > .65) reasons.push({ category: 'muy_clara', reason: 'Predominio de píxeles claros; revisar exposición o documentos de fondo blanco.' })
    if (Math.max(metadata.width || 0, metadata.height || 0) < 800) reasons.push({ category: 'baja_resolucion', reason: 'El lado mayor tiene menos de 800 píxeles.' })
    return { version: analysisVersion, method: 'Heurísticas locales; no es clasificación semántica ni confianza probabilística.',
      brightness, sharpness, contrast: Math.sqrt(Math.max(0, squared / data.length - brightness ** 2)),
      dhash: bits.toString(16).padStart(16, '0'), width: metadata.width, height: metadata.height,
      reasons, analyzedAt: new Date().toISOString() }
  } finally { await handle.close() }
}

async function run(userId) {
  let processed = 0
  while (processed < 100) {
    const config = await settings(pool, userId)
    if (!config.analysisEnabled) break
    const root = await userRoot(pool, userId)
    const [rows] = await pool.execute(`SELECT b.id, b.sha256, b.bytes FROM alm_blob b
      WHERE b.id_usuario = ? AND b.tipo = 'foto' AND b.analisis_estado = 'pendiente'
      AND EXISTS (SELECT 1 FROM alm_archivo a WHERE a.id_usuario = b.id_usuario AND a.id_blob = b.id AND a.estado = 'activo')
      ORDER BY b.creado_en LIMIT 1`, [userId])
    const blob = rows[0]
    if (!blob) break
    const [claim] = await pool.execute(`UPDATE alm_blob SET analisis_estado = 'procesando', analisis_inicio = CURRENT_TIMESTAMP(3)
      WHERE id_usuario = ? AND id = ? AND analisis_estado = 'pendiente'`, [userId, blob.id])
    if (!claim.affectedRows) continue
    try {
      const analysis = await analyzeImage(root, blob, config)
      await pool.execute("UPDATE alm_blob SET analisis = ?, analisis_estado = 'listo', analisis_error = NULL WHERE id_usuario = ? AND id = ?",
        [JSON.stringify(analysis), userId, blob.id])
    } catch (error) {
      console.error('[Almacenamiento] Error de análisis:', error.code || error.name)
      await pool.execute("UPDATE alm_blob SET analisis_estado = 'error', analisis_error = ? WHERE id_usuario = ? AND id = ?",
        [error.expose ? error.message.slice(0, 300) : 'No se pudo analizar la imagen; revisa el original, formato y memoria del servidor.', userId, blob.id])
    }
    processed++
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

export async function startAnalysis(userId) {
  if (running.size && !running.has(userId)) throw storageError('Ya hay un análisis local en curso. Reintenta cuando termine.', 409)
  if (running.has(userId)) return { running: true }
  running.add(userId)
  try {
    const config = await settings(pool, userId)
    if (!config.analysisEnabled) throw storageError('Activa el análisis local en Configuración antes de iniciarlo.', 409)
    await userRoot(pool, userId)
    // Recover work interrupted by an earlier process without rerunning successful analyses.
    await pool.execute(`UPDATE alm_blob SET analisis_estado = 'pendiente' WHERE id_usuario = ?
      AND analisis_estado = 'procesando' AND analisis_inicio < CURRENT_TIMESTAMP - INTERVAL 30 MINUTE`, [userId])
    errors.delete(userId)
  } catch (error) { running.delete(userId); throw error }
  run(userId).catch((error) => {
    console.error('[Almacenamiento] Análisis interrumpido:', error.code || error.name)
    errors.set(userId, 'Análisis interrumpido. Revisa disponibilidad del disco y MySQL antes de reintentar.')
  }).finally(() => running.delete(userId))
  return { running: true, batchLimit: 100 }
}

export function analysisStatus(userId) { return { running: running.has(userId), error: errors.get(userId) || null } }

export async function retryAnalysis(userId) {
  return withOwner(userId, async (connection) => {
    await connection.execute("UPDATE alm_blob SET analisis_estado = 'pendiente', analisis_error = NULL WHERE id_usuario = ? AND analisis_estado = 'error'", [userId])
    await audit(connection, userId, 'reintento_analisis')
    return { queued: true }
  })
}
