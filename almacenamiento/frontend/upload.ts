import { apiRequest } from '../../src/api.js'
import { storageRequest } from './service'

interface Destination { folderId: string | null; albumId: string | null; deviceId: string | null; backupId: string | null }
interface TransferState { id: string; received: number; state: string; chunkBytes: number }
export interface UploadProgress { name: string; bytes: number; total: number; speed: number; remainingSeconds: number | null }

export class WebUploader {
  paused = false
  async upload(file: File, destination: Destination, onProgress: (progress: UploadProgress) => void) {
    const signature = JSON.stringify([file.name, file.size, file.lastModified, destination])
    // Resumption stores only identifiers, never file contents, paths or credentials.
    const key = `private-storage-transfer:${signature}`
    let id: string
    try { id = sessionStorage.getItem(key) || crypto.randomUUID(); sessionStorage.setItem(key, id) }
    catch { throw new Error('El navegador no permite guardar el identificador de reanudación. Habilita sessionStorage para subir sin duplicaciones accidentales.') }
    const state = await storageRequest<TransferState>('/transfers', 'POST', { id, name: file.name, size: file.size,
      lastModified: file.lastModified, localSource: file.name, ...destination })
    if (state.state === 'completa') { sessionStorage.removeItem(key); return }
    if (state.state !== 'pendiente') throw new Error('La transferencia fue cancelada. Revisa la lista de transferencias antes de volver a subir.')
    const started = performance.now()
    // Re-check the already uploaded prefix byte-for-byte, not just filename/size/mtime.
    // This costs bandwidth but prevents mixing two different reselected local originals.
    for (let offset = 0; offset < file.size; offset += state.chunkBytes) {
      if (this.paused) throw new Error('Subida pausada. Conserva el archivo local y vuelve a seleccionarlo para reanudar.')
      const end = Math.min(file.size, offset + state.chunkBytes)
      const buffer = file.slice(offset, end)
      let saved: { received: number } | undefined
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          saved = await apiRequest<{ received: number }>(`/api/storage/transfers/${state.id}/chunk?offset=${offset}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: buffer,
          })
          break
        } catch (error) {
          const status = error instanceof Error && 'status' in error ? Number(error.status) : 0
          if (attempt === 2 || (status > 0 && status < 500 && status !== 429)) throw error
          await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 1000))
        }
      }
      if (!saved || saved.received < end) throw new Error('El servidor no confirmó este fragmento. Vuelve a seleccionar el original para reanudar.')
      const speed = end / Math.max(.001, (performance.now() - started) / 1000)
      onProgress({ name: file.name, bytes: end, total: file.size, speed, remainingSeconds: (file.size - end) / speed })
    }
    if (this.paused) throw new Error('Subida pausada antes de finalizar. Vuelve a seleccionar el original para confirmar el respaldo.')
    await storageRequest(`/transfers/${state.id}/finish`, 'POST', {})
    sessionStorage.removeItem(key)
  }
}
