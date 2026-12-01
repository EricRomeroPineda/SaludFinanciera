import { pipeline } from 'node:stream/promises'
import { getFile } from './repository.js'
import { openSafe, userRoot } from './filesystem.js'
import { storageError } from './errors.js'

export async function streamFile(connection, request, response, userId, id, thumbnail = false, download = false) {
  const file = await getFile(connection, userId, id, true)
  const root = await userRoot(connection, userId)
  if (thumbnail && !file.thumbnail) throw storageError('Este archivo no tiene miniatura.', 404)
  const handle = await openSafe(root, thumbnail ? 'miniaturas' : 'originales', `${file.sha256}${thumbnail ? '.webp' : ''}`)
  try {
    const info = await handle.stat()
    if (!info.isFile() || (!thumbnail && info.size !== file.size)) throw storageError('El original no está disponible íntegramente.', 409)
    let start = 0, end = info.size - 1, status = 200
    const range = request.headers.range
    if (range && !thumbnail) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (!match || (!match[1] && !match[2])) throw storageError('Rango de descarga no válido.', 416)
      if (match[1]) {
        start = Number(match[1])
        end = match[2] ? Math.min(Number(match[2]), end) : end
      } else {
        const suffix = Number(match[2])
        if (!Number.isSafeInteger(suffix) || suffix <= 0) throw storageError('Rango de descarga no válido.', 416)
        start = Math.max(0, info.size - suffix)
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= info.size) {
        throw storageError('Rango fuera del archivo.', 416)
      }
      status = 206
    }
    // Unknown or active content is always attachment; it never inherits the application's origin.
    const inline = thumbnail || file.type === 'foto' || file.type === 'video'
    response.writeHead(status, {
      'Content-Type': thumbnail ? 'image/webp' : file.mime,
      'Content-Length': end - start + 1,
      'Cache-Control': 'private, no-store',
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': `${!download && inline ? 'inline' : 'attachment'}; filename="archivo"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`,
      ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${info.size}` } : {}),
    })
    if (request.method === 'HEAD') response.end()
    else await pipeline(handle.createReadStream({ start, end, autoClose: false }), response)
  } finally { await handle.close() }
}
