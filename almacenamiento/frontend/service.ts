import { apiRequest } from '../../src/api.js'

export async function storageRequest<T>(path: string, method = 'GET', body?: object): Promise<T> {
  return apiRequest<T>(`/api/storage${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
}
export const fileUrl = (id: string, thumbnail = false) => `/api/storage/files/${encodeURIComponent(id)}/${thumbnail ? 'thumbnail' : 'content'}`
export function formatBytes(value: number | string | undefined) {
  let bytes = Number(value || 0), unit = 0
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  while (bytes >= 1024 && unit < units.length - 1) { bytes /= 1024; unit++ }
  return `${bytes.toLocaleString('es-MX', { maximumFractionDigits: 1 })} ${units[unit]}`
}
export function formatDate(value: string | null | undefined) {
  if (!value) return 'Sin registro'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('es-MX')
}
