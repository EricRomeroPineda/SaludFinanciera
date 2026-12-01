export type StorageTab = 'home' | 'photos' | 'albums' | 'files' | 'devices' | 'backups' | 'cleanup' | 'free' | 'favorites' | 'trash' | 'settings'
export interface StoredFile {
  id: string
  name: string
  blobId: string
  folderId: string | null
  type: 'foto' | 'video' | 'documento' | 'otro'
  mime: string
  size: number
  sha256: string
  state: 'activo' | 'papelera' | 'purga'
  backedUpAt: string
  deletedAt: string | null
  favorite: boolean
  thumbnail: boolean
  deviceId: string | null
  backupId: string | null
  metadata: { width?: number; height?: number; capturedAt?: string; make?: string; model?: string; latitude?: number; longitude?: number } | null
  analysis: { reasons?: { category: string; reason: string }[]; sharpness?: number; brightness?: number; method?: string } | null
  analysisState: string
  analysisError: string | null
}
export interface Folder { id: string; parentId: string | null; name: string }
export interface Album { id: string; name: string; description: string; coverId: string | null; photos: number; videos: number; createdAt: string; updatedAt: string }
export interface Transfer { id: string; name: string; size: number; received: number; state: string; fileId: string | null; createdAt: string }
export interface Device { id: string; name: string; platform: string; lastBackup: string | null }
export interface Backup { id: string; deviceId: string; state: string; scope: string; files: number; bytes: number; createdAt: string; completedAt: string | null }
export interface Settings { retentionDays: number; analysisEnabled: boolean; blurThreshold: number; darkThreshold: number; similarityDistance: number }
export interface Dashboard {
  prepared: boolean
  disk?: { total: number; available: number; used: number; percent: number; readable: boolean; writable: boolean } | null
  availabilityError?: string | null
  physical?: { count: number; bytes: number }
  distribution?: { type: string; count: number; bytes: number }[]
  counts?: { albums: number; devices: number; pending: number; lastBackup: string | null }
  trash?: { recoverable: number }
  activity?: { action: string; reference: string; createdAt: string }[]
  analysis?: { state: string; count: number }[]
  analysisStatus?: { running: boolean; error: string | null }
}
export interface Cleanup {
  suggestions: { file: StoredFile; reasons: { category: string; reason: string }[]; confidence: null }[]
  duplicates: StoredFile[][]
  similar: { files: StoredFile[]; distance: number; suggestedKeep: string; reason: string }[]
  scanned: number
  limit: number
  explanation: string
}
export interface SharedLink { id: string; fileId: string | null; albumId: string | null; expiresAt: string; revoked: boolean }
