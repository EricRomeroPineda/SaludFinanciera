export function microactions(title) {
  const topic = title.trim().slice(0, 140)
  return [
    `Abrir lo necesario para: ${topic}`,
    `Escribir el primer paso de: ${topic}`,
    `Hacer una primera parte pequeña de: ${topic}`,
  ]
}

export function remainingMs(timer, serverNow) {
  const additional = timer.status === 'running' ? Math.max(0, serverNow - timer.serverNow) : 0
  return Math.max(0, timer.durationSeconds * 1000 - timer.elapsedMs - additional)
}

export function clockLabel(ms) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

export function newCommandId(crypto = globalThis.crypto) {
  if (crypto.randomUUID) return crypto.randomUUID()
  // getRandomValues also works on HTTP LAN origins where randomUUID is unavailable.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
