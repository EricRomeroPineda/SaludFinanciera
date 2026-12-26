import { createHash } from 'node:crypto'

// Call only after checking the session, ownership and the current image reference.
export function sendPrivateImage(request, response, buffer) {
  const etag = `"${createHash('sha256').update(buffer).digest('hex')}"`
  const headers = {
    'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Cookie',
    'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
  }
  if ((request.headers?.['if-none-match'] || '').split(',').some((value) => value.trim().replace(/^W\//, '') === etag)) {
    response.writeHead(304, headers)
    response.end()
    return
  }
  response.writeHead(200, { ...headers, 'Content-Type': 'image/webp', 'Content-Length': buffer.length })
  response.end(request.method === 'HEAD' ? undefined : buffer)
}
