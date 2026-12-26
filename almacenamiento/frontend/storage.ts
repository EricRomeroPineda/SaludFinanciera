import { LitElement, html, css, nothing } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import type { Album, Backup, Cleanup, Dashboard, Device, Folder, Settings, SharedLink, StorageTab, StoredFile, Transfer } from './models'
import type { UploadProgress } from './upload'
import { WebUploader } from './upload'
import { fileUrl, formatBytes, formatDate, storageRequest } from './service'
import { watchApiCache } from '../../src/api-cache.js'

const navigation: [StorageTab, string][] = [
  ['home', 'Inicio'], ['photos', 'Fotos y videos'], ['albums', 'Álbumes'], ['files', 'Archivos'],
  ['devices', 'Dispositivos'], ['backups', 'Respaldos'], ['cleanup', 'Limpieza inteligente'],
  ['free', 'Liberar espacio'], ['favorites', 'Favoritos'], ['trash', 'Papelera'], ['settings', 'Configuración'],
]

export class PrivateStorage extends LitElement {
  static properties = {
    tab: { state: true }, dashboard: { state: true }, files: { state: true }, folders: { state: true }, albums: { state: true },
    transfers: { state: true }, devices: { state: true }, backups: { state: true }, cleanup: { state: true },
    settings: { state: true }, links: { state: true }, loading: { state: true }, busy: { state: true },
    error: { state: true }, notice: { state: true }, selected: { state: true }, folderId: { state: true },
    albumId: { state: true }, deviceId: { state: true }, backupId: { state: true }, query: { state: true },
    sort: { state: true }, type: { state: true }, grouping: { state: true }, page: { state: true }, total: { state: true },
    previewId: { state: true }, zoom: { state: true }, progress: { state: true }, sharedPath: { state: true },
  }
  declare tab: StorageTab
  declare dashboard: Dashboard | null
  declare files: StoredFile[]
  declare folders: Folder[]
  declare albums: Album[]
  declare transfers: Transfer[]
  declare devices: Device[]
  declare backups: Backup[]
  declare cleanup: Cleanup | null
  declare settings: Settings | null
  declare links: SharedLink[]
  declare loading: boolean
  declare busy: boolean
  declare error: string
  declare notice: string
  declare selected: string[]
  declare folderId: string | null
  declare albumId: string | null
  declare deviceId: string | null
  declare backupId: string | null
  declare query: string
  declare sort: string
  declare type: string
  declare grouping: string
  declare page: number
  declare total: number
  declare previewId: string | null
  declare zoom: number
  declare progress: UploadProgress | null
  declare sharedPath: string
  private uploader = new WebUploader()
  private generation = 0
  private touchStart: number | null = null
  private previewTrigger: HTMLElement | null = null
  private stopCacheWatch?: () => void

  static styles = css`
    :host { display: block; color: var(--ink); }
    * { box-sizing: border-box; } h1, h2, h3, p { overflow-wrap: anywhere; }
    h1 { font-size: clamp(24px, 4vw, 34px); margin: 0 0 8px; }
    h2 { font-size: 20px; } h3 { font-size: 16px; }
    p { line-height: 1.6; } small, .muted { color: var(--muted); }
    button, input, select, textarea { font: inherit; }
    button, .upload { min-height: 44px; padding: 10px 14px; cursor: pointer; border: 1px solid var(--line);
      border-radius: 10px; background: var(--soft); color: var(--ink); }
    button:disabled { opacity: .6; cursor: not-allowed; }
    .primary { background: var(--green); color: var(--on-accent, #fff); border-color: var(--green); font-weight: 700; }
    a { color: var(--green); overflow-wrap: anywhere; }
    :focus-visible { outline: 3px solid var(--green); outline-offset: 3px; }
    input, select, textarea { min-width: 0; max-width: 100%; padding: 10px; border: 1px solid var(--line);
      border-radius: 8px; color: var(--ink); background: var(--page); }
    label { display: grid; gap: 7px; margin: 10px 0; }
    label.check { display: flex; align-items: center; gap: 8px; }
    input[type=checkbox] { width: 22px; height: 22px; accent-color: var(--green); }
    .layout { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 24px; }
    nav { display: flex; flex-direction: column; gap: 6px; align-self: start; position: sticky; top: 16px; }
    nav button { text-align: left; background: var(--surface); }
    nav [aria-current=page] { color: var(--green); border-color: var(--green); font-weight: 750; background: var(--soft); }
    section, article, .hero { border: 1px solid var(--line); border-radius: 16px; padding: 20px; background: var(--surface); min-width: 0; }
    .hero { margin-bottom: 20px; background: var(--soft); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0; }
    .actions label { margin: 0; }
    .metrics, .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 14px; margin: 16px 0; }
    .metric strong { display: block; font-size: 24px; margin-top: 8px; }
    .card { position: relative; content-visibility: auto; contain-intrinsic-size: auto 320px; }
    .card img, .placeholder { display: grid; place-items: center; width: 100%; height: 150px; object-fit: cover; background: var(--soft); border-radius: 10px; }
    .media-button { display: block; width: 100%; padding: 0; overflow: hidden; border: 0; background: transparent; }
    .card h3 { margin-bottom: 6px; } .card p { margin: 5px 0; }
    .card .actions { gap: 5px; } .card button { font-size: 13px; }
    .error { padding: 14px; border-radius: 10px; background: var(--negative-bg, var(--soft)); color: var(--negative, var(--ink)); }
    .notice { padding: 14px; border-radius: 10px; background: var(--soft); border: 1px solid var(--line); }
    .drop { border: 2px dashed var(--line); padding: 16px; border-radius: 12px; }
    .upload { display: inline-flex; align-items: center; gap: 8px; position: relative; }
    .upload input { width: 100%; max-width: 260px; }
    progress { width: 100%; accent-color: var(--green); }
    ul { padding-left: 20px; } li { padding: 7px 0; overflow-wrap: anywhere; }
    dialog { width: min(96vw, 1100px); max-height: 94dvh; border: 1px solid var(--line); border-radius: 16px;
      color: var(--ink); background: var(--surface); padding: 20px; }
    dialog::backdrop { background: #000b; }
    .viewer { overflow: auto; max-height: 65dvh; text-align: center; touch-action: pan-y pinch-zoom; }
    .viewer img { max-width: 100%; max-height: 60dvh; object-fit: contain; transform-origin: center; }
    .viewer video { width: 100%; max-height: 60dvh; }
    dl { display: grid; grid-template-columns: minmax(100px, 1fr) minmax(0, 3fr); gap: 8px; }
    dd { margin: 0; overflow-wrap: anywhere; } dt { font-weight: 700; }
    .skeleton { height: 120px; background: var(--soft); border: 1px solid var(--line); border-radius: 12px; }
    .settings { max-width: 650px; }
    @media (max-width: 800px) {
      .layout { grid-template-columns: 1fr; }
      nav { position: static; flex-direction: row; overflow-x: auto; padding-bottom: 8px; }
      nav button { flex-shrink: 0; }
    }
    @media (max-width: 450px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .card { padding: 10px; } }
  `
  constructor() {
    super()
    this.tab = 'home'; this.dashboard = null; this.files = []; this.folders = []; this.albums = []
    this.transfers = []; this.devices = []; this.backups = []; this.cleanup = null; this.settings = null
    this.links = []; this.loading = false; this.busy = false; this.error = ''; this.notice = ''; this.selected = []
    this.folderId = null; this.albumId = null; this.deviceId = null; this.backupId = null
    this.query = ''; this.sort = 'recent'; this.type = ''; this.grouping = 'month'; this.page = 0; this.total = 0
    this.previewId = null; this.zoom = 1; this.progress = null; this.sharedPath = ''
  }
  connectedCallback() {
    super.connectedCallback()
    this.stopCacheWatch = watchApiCache(['storage', 'admin'], () => this.blocked || this.progress ? false : this.load(), this)
    void this.load()
  }
  disconnectedCallback() {
    super.disconnectedCallback()
    this.stopCacheWatch?.()
    this.generation++
    this.uploader.paused = true
  }
  get blocked() { return this.loading || this.busy }
  get album() { return this.albums.find((item) => item.id === this.albumId) }
  private message(error: unknown) { return error instanceof Error ? error.message : 'No se pudo completar la operación.' }
  async load() {
    if (this.loading) return
    this.loading = true
    const generation = ++this.generation
    try {
      const dashboard = await storageRequest<Dashboard>('/dashboard')
      if (!this.isConnected || generation !== this.generation) return
      this.dashboard = dashboard
      if (!dashboard.prepared) return
      const [folders, albums, transfers, devices, backups, settings, links] = await Promise.all([
        storageRequest<{ folders: Folder[] }>('/folders'), storageRequest<{ albums: Album[] }>('/albums'),
        storageRequest<{ transfers: Transfer[] }>('/transfers'), storageRequest<{ devices: Device[] }>('/devices'),
        storageRequest<{ backups: Backup[] }>('/backups'), storageRequest<{ settings: Settings }>('/settings'),
        storageRequest<{ links: SharedLink[] }>('/links'),
      ])
      if (!this.isConnected || generation !== this.generation) return
      this.folders = folders.folders; this.albums = albums.albums; this.transfers = transfers.transfers
      this.devices = devices.devices; this.backups = backups.backups; this.settings = settings.settings; this.links = links.links
      await this.loadFiles()
      if (this.tab === 'cleanup') this.cleanup = await storageRequest<Cleanup>('/cleanup')
    } catch (error) { if (this.isConnected) this.error = this.message(error) }
    finally { this.loading = false }
  }
  private async loadFiles() {
    const params = new URLSearchParams({ page: String(this.page), sort: this.sort, q: this.query })
    if (this.tab === 'photos' || this.albumId) params.set('gallery', 'true')
    if (this.tab === 'favorites') params.set('favorite', 'true')
    if (this.tab === 'trash') params.set('trash', 'true')
    if (this.tab === 'files') params.set('folder', this.folderId || '')
    if (this.albumId) params.set('album', this.albumId)
    if (this.type) params.set('type', this.type)
    const result = await storageRequest<{ files: StoredFile[]; total: number }>(`/files?${params}`)
    if (!this.isConnected) return
    this.files = result.files; this.total = result.total; this.selected = []
  }
  async navigate(tab: StorageTab) {
    if (this.blocked) return
    this.tab = tab; this.page = 0; this.albumId = null; this.folderId = null; this.sort = 'recent'; this.type = ''; this.query = ''
    this.error = ''; this.notice = ''
    await this.load()
  }
  async action(operation: () => Promise<unknown>, notice: string) {
    if (this.blocked) return
    this.busy = true; this.error = ''; this.notice = ''
    try { await operation(); if (this.isConnected && notice) this.notice = notice }
    catch (error) { if (this.isConnected) this.error = this.message(error) }
    finally { this.busy = false }
    if (this.isConnected) await this.load()
  }
  async upload(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const files = Array.from(input.files || [])
    input.value = ''
    await this.uploadFiles(files)
  }
  async uploadFiles(files: File[]) {
    if (this.blocked || !files.length) return
    this.busy = true; this.error = ''; this.notice = ''; this.uploader.paused = false
    let confirmed = 0
    try {
      for (const file of files) {
        if (this.uploader.paused) throw new Error('Cola pausada. Selecciona de nuevo los archivos pendientes para continuar.')
        await this.uploader.upload(file, { folderId: this.folderId, albumId: this.albumId, deviceId: this.backupId ? this.deviceId : null, backupId: this.backupId },
          (progress) => { if (this.isConnected) this.progress = progress })
        confirmed++
      }
      this.notice = `${confirmed} archivos confirmados por el servidor con verificación SHA-256.`
    } catch (error) { this.error = `${this.message(error)} Archivos confirmados en esta selección: ${confirmed}. No borres los originales locales.` }
    finally { this.busy = false; this.progress = null }
    if (this.isConnected) await this.load()
  }
  private uploadControls() {
    return html`<div class="drop" @dragover=${(event: DragEvent) => event.preventDefault()} @drop=${(event: DragEvent) => {
      event.preventDefault(); void this.uploadFiles(Array.from(event.dataTransfer?.files || []))
    }}>
      <div class="actions">
        <label class="upload">Seleccionar archivos locales
          <input type="file" multiple ?disabled=${this.blocked} @change=${this.upload} />
        </label>
        <label class="upload">Fotos y videos
          <input type="file" accept="image/*,video/*" multiple ?disabled=${this.blocked} @change=${this.upload} />
        </label>
        <label class="upload">Cámara
          <input type="file" accept="image/*" capture="environment" ?disabled=${this.blocked} @change=${this.upload} />
        </label>
      </div>
      <small>Arrastra archivos aquí. Se conservan los originales. El selector del sistema permite elegir recientes cuando el navegador lo ofrece; la web no lee la galería sin permiso.</small>
      ${this.albumId ? html`<p>Destino: álbum ${this.album?.name}. También aparecerán en la galería general.</p>` : nothing}
      ${this.backupId ? html`<p>Respaldo manual activo: ${this.backupId}. Solo se incluyen los archivos que selecciones.</p>` : nothing}
    </div>`
  }
  private toggle(id: string) { this.selected = this.selected.includes(id) ? this.selected.filter((item) => item !== id) : [...this.selected, id] }
  private async patch(file: StoredFile, fields: object, notice: string) {
    await this.action(() => storageRequest(`/files/${file.id}`, 'PATCH', fields), notice)
  }
  private async batch(action: 'trash' | 'restore') {
    if (!this.selected.length || !confirm(action === 'trash'
      ? '¿Enviar estas referencias de archivo a la papelera de la nube? No se eliminarán archivos del dispositivo.'
      : '¿Restaurar estos archivos de la papelera de la nube?')) return
    const ids = [...this.selected]
    await this.action(async () => { for (const id of ids) await storageRequest(`/files/${id}`, 'PATCH', { action, confirm: true }) },
      'Operaciones confirmadas. Si una selección se interrumpe, revisa la lista antes de repetirla.')
  }
  private async addSelected(albumId = this.albumId) {
    if (!this.selected.length || !albumId) return
    await this.action(() => storageRequest(`/albums/${albumId}/files`, 'POST', { fileIds: this.selected }), 'Archivos agregados al álbum sin duplicar originales.')
  }
  private async newAlbum() {
    const title = prompt('Nombre del álbum')
    if (!title) return
    const description = prompt('Descripción del álbum', '')
    if (description === null) return
    await this.action(() => storageRequest('/albums', 'POST', { name: title, description }), 'Álbum creado.')
  }
  private async editAlbum() {
    if (!this.album) return
    const title = prompt('Nombre del álbum', this.album.name)
    if (!title) return
    const description = prompt('Descripción', this.album.description)
    if (description === null) return
    const album = this.album
    await this.action(() => storageRequest(`/albums/${album.id}`, 'PUT', { name: title, description, coverId: album.coverId }), 'Álbum actualizado.')
  }
  private async share(fileId: string | null = null) {
    if (!fileId && !this.albumId) return
    if (!confirm('Cualquier persona con el enlace podrá descargar el contenido durante 7 días, sin iniciar sesión. Puedes revocarlo en Configuración. ¿Crear enlace?')) return
    await this.action(async () => {
      const result = await storageRequest<{ path: string }>('/links', 'POST', { fileId, albumId: fileId ? null : this.albumId, days: 7 })
      this.sharedPath = new URL(result.path, location.origin).href
    }, 'Enlace creado. Cópialo desde el campo mostrado; no se guarda el token en la lista de enlaces.')
  }
  private async openPreview(file: StoredFile, event: Event) {
    this.previewTrigger = event.currentTarget as HTMLElement
    this.previewId = file.id; this.zoom = 1
    await this.updateComplete
    const dialog = this.renderRoot.querySelector<HTMLDialogElement>('#preview')
    if (dialog && !dialog.open) dialog.showModal()
  }
  private closePreview() {
    this.renderRoot.querySelector<HTMLDialogElement>('#preview')?.close()
    this.previewId = null
    this.previewTrigger?.focus()
  }
  private stepPreview(direction: number) {
    const index = this.files.findIndex((file) => file.id === this.previewId)
    const file = this.files[index + direction]
    if (file) { this.previewId = file.id; this.zoom = 1 }
  }
  private renderCard(file: StoredFile, selectable = true) {
    return html`<article class="card">
      ${selectable ? html`<label class="check"><input type="checkbox" .checked=${this.selected.includes(file.id)}
        ?disabled=${this.blocked} @change=${() => this.toggle(file.id)} />Seleccionar</label>` : nothing}
      <button class="media-button" aria-label=${`Abrir ${file.name}`} @click=${(event: Event) => this.openPreview(file, event)}>
        ${file.thumbnail && file.state === 'activo'
          ? html`<img loading="lazy" decoding="async" width="240" height="150" src=${fileUrl(file.id, true)} alt=${file.name} />`
          : html`<span class="placeholder">${file.type === 'video' ? 'Video' : file.type === 'foto' ? 'Foto' : 'Archivo'}</span>`}
      </button>
      <h3>${file.name}</h3>
      <p class="muted">${formatBytes(file.size)} · ${file.type}</p>
      <small>${file.state === 'papelera' ? `En papelera desde ${formatDate(file.deletedAt)}` : `Respaldado: ${formatDate(file.backedUpAt)}`}</small>
      <div class="actions">
        ${file.state === 'activo' ? html`
          <button ?disabled=${this.blocked} aria-pressed=${String(file.favorite)} @click=${() => this.patch(file, { favorite: !file.favorite }, 'Favorito actualizado.')}>${file.favorite ? 'Quitar favorito' : 'Favorito'}</button>
          <a href=${`${fileUrl(file.id)}?download=true`} download>Descargar</a>
        ` : html`<button ?disabled=${this.blocked} @click=${() => this.patch(file, { action: 'restore' }, 'Archivo restaurado.')}>Restaurar</button>`}
      </div>
    </article>`
  }
  private renderFiles() {
    const groups = new Map<string, StoredFile[]>()
    for (const file of this.files) {
      const date = file.metadata?.capturedAt || file.backedUpAt
      const parsed = new Date(date)
      const key = this.grouping === 'none' || this.tab === 'files' ? 'Archivos'
        : Number.isNaN(parsed.getTime()) ? 'Fecha desconocida'
          : parsed.toLocaleDateString('es-MX', this.grouping === 'year' ? { year: 'numeric' } : this.grouping === 'day'
            ? { year: 'numeric', month: 'long', day: 'numeric' } : { year: 'numeric', month: 'long' })
      const items = groups.get(key) || []
      items.push(file); groups.set(key, items)
    }
    return html`
      <form class="actions" @submit=${async (event: Event) => { event.preventDefault(); this.page = 0; await this.load() }}>
        <label>Buscar por nombre o metadatos<input type="search" maxlength="200" .value=${this.query}
          @input=${(event: Event) => { this.query = (event.target as HTMLInputElement).value }} /></label>
        <label>Tipo<select .value=${this.type} @change=${(event: Event) => { this.type = (event.target as HTMLSelectElement).value }}>
          <option value="">Todos</option><option value="foto">Fotos</option><option value="video">Videos</option>
          <option value="documento">Documentos PDF</option><option value="otro">Otros</option></select></label>
        <label>Orden<select .value=${this.sort} @change=${(event: Event) => { this.sort = (event.target as HTMLSelectElement).value }}>
          <option value="recent">Respaldo reciente</option><option value="oldest">Respaldo antiguo</option><option value="name">Nombre</option><option value="size">Tamaño</option>
          ${this.albumId ? html`<option value="album">Orden manual del álbum</option>` : nothing}</select></label>
        <label>Agrupar<select .value=${this.grouping} @change=${(event: Event) => { this.grouping = (event.target as HTMLSelectElement).value }}>
          <option value="month">Mes de captura o respaldo</option><option value="day">Día</option><option value="year">Año</option><option value="none">Sin agrupar</option></select></label>
        <button type="submit" ?disabled=${this.blocked}>Aplicar</button>
      </form>
      <div class="actions">
        <label class="check"><input type="checkbox" ?disabled=${this.blocked || !this.files.length}
          .checked=${!!this.files.length && this.selected.length === this.files.length}
          @change=${() => { this.selected = this.selected.length === this.files.length ? [] : this.files.map((file) => file.id) }} />Seleccionar página</label>
        <span>${this.selected.length} seleccionados · ${this.total} en esta consulta</span>
        <button ?disabled=${this.blocked || !this.selected.length} @click=${() => this.batch(this.tab === 'trash' ? 'restore' : 'trash')}>
          ${this.tab === 'trash' ? 'Restaurar seleccionados' : 'Papelera de la nube'}</button>
        ${this.tab !== 'trash' ? html`<label>Agregar seleccionados al álbum<select ?disabled=${this.blocked || !this.selected.length}
          @change=${(event: Event) => { const select = event.target as HTMLSelectElement; if (select.value) void this.addSelected(select.value); select.value = '' }}>
          <option value="">Seleccionar álbum…</option>${this.albums.map((album) => html`<option value=${album.id}>${album.name}</option>`)}</select></label>` : nothing}
      ${this.albumId && this.page === 0 && this.total <= 60 ? html`<button ?disabled=${this.blocked || !this.files.length}
        @click=${() => this.action(() => storageRequest(`/albums/${this.albumId}/order`, 'PUT',
          { fileIds: this.files.map((file) => file.id) }), 'Orden visible guardado como orden del álbum.')}>Guardar orden visible en el álbum</button>` : nothing}
      </div>
      ${[...groups].map(([group, files]) => html`<h3>${group}</h3><div class="grid">${repeat(files, (file) => file.id, (file) => this.renderCard(file))}</div>`)}
      ${!this.files.length && !this.loading ? html`<p class="notice">No hay archivos en esta vista.</p>` : nothing}
      <div class="actions">
        <button ?disabled=${this.blocked || this.page === 0} @click=${async () => { this.page--; await this.load() }}>Anterior</button>
        <span>Página ${this.page + 1} · hasta 60 elementos por página</span>
        <button ?disabled=${this.blocked || (this.page + 1) * 60 >= this.total} @click=${async () => { this.page++; await this.load() }}>Siguiente</button>
      </div>`
  }
  private metric(label: string, value: string | number) { return html`<article class="metric"><span class="muted">${label}</span><strong>${value}</strong></article>` }
  private renderHome() {
    const data = this.dashboard
    if (!data) return nothing
    return html`
      <p class="notice">${data.availabilityError || (data.disk?.readable && data.disk?.writable ? 'Directorio de Lenovo accesible para lectura y escritura.' : 'Revisa permisos antes de subir.')}
        Capacidad del volumen compartido: no es una cuota privada.</p>
      <div class="metrics">
        ${this.metric('Capacidad del volumen', data.disk ? formatBytes(data.disk.total) : 'No disponible')}
        ${this.metric('Uso de todo el volumen', data.disk ? formatBytes(data.disk.used) : 'No disponible')}
        ${this.metric('Disponible en volumen', data.disk ? formatBytes(data.disk.available) : 'No disponible')}
        ${this.metric('Originales físicos de tu nube', formatBytes(data.physical?.bytes))}
        ${this.metric('Álbumes', data.counts?.albums || 0)}${this.metric('Navegadores vinculados', data.counts?.devices || 0)}
        ${this.metric('Transferencias pendientes', data.counts?.pending || 0)}
        ${this.metric('Originales solo en papelera', formatBytes(data.trash?.recoverable))}
      </div>
      ${data.disk ? html`<label>Ocupación del volumen: ${data.disk.percent.toFixed(1)} %<progress max="100" value=${data.disk.percent}></progress></label>` : nothing}
      <h3>Distribución de tus archivos lógicos</h3>
      ${(data.distribution || []).map((item) => html`<p>${item.type}: ${item.count} archivos · ${formatBytes(item.bytes)}</p>`)}
      <small>Las referencias de álbumes no duplican bytes físicos. Copias lógicas pueden aparecer en el conteo sin ocupar un original adicional.</small>
      <p>Último respaldo manual completado: ${formatDate(data.counts?.lastBackup)}</p>
      <h3>Análisis local</h3>
      <p>${data.analysisStatus?.running ? 'Procesando imágenes en segundo plano en el servidor.' : 'Sin análisis en ejecución.'}</p>
      ${data.analysisStatus?.error ? html`<p class="error">${data.analysisStatus.error}</p>` : nothing}
      ${(data.analysis || []).map((item) => html`<span>${item.state}: ${item.count} · </span>`)}
      <h3>Actividad reciente</h3><ul>${(data.activity || []).map((item) => html`<li>${item.action} · ${formatDate(item.createdAt)}</li>`)}</ul>`
  }
  private renderAlbums() {
    return html`<div class="actions"><button ?disabled=${this.blocked} @click=${this.newAlbum}>Crear álbum</button>
      ${this.albumId ? html`<button ?disabled=${this.blocked} @click=${async () => { this.albumId = null; this.page = 0; this.sort = 'recent'; await this.load() }}>Todos los álbumes</button>` : nothing}
    </div>
    ${this.albumId ? html`
      <h2>${this.album?.name}</h2><p>${this.album?.description}</p>
      <div class="actions">
        <button ?disabled=${this.blocked} @click=${this.editAlbum}>Editar álbum</button>
        <button ?disabled=${this.blocked} @click=${() => this.share()}>Compartir por 7 días</button>
        <a href=${`/api/storage/archive?album=${this.albumId}`}>Descargar álbum ZIP</a>
        <button ?disabled=${this.blocked} @click=${async () => {
          const id = this.albumId
          if (!id || !confirm('¿Eliminar este álbum conservando todas sus fotografías y videos?')) return
          await this.action(async () => { await storageRequest(`/albums/${id}`, 'DELETE', { confirm: true }); this.albumId = null }, 'Álbum eliminado. Originales conservados.')
        }}>Eliminar solo el álbum</button>
        <button ?disabled=${this.blocked || !this.selected.length} @click=${() => this.action(() =>
          storageRequest(`/albums/${this.albumId}/files`, 'POST', { fileIds: this.selected, remove: true }), 'Fotografías quitadas del álbum; originales conservados.')}>Quitar seleccionados del álbum</button>
        <button ?disabled=${this.blocked} @click=${async () => { this.tab = 'photos'; this.albumId = null; this.page = 0; await this.load(); this.notice = 'Selecciona fotos de la galería y usa Agregar seleccionados al álbum.' }}>Agregar desde galería o respaldados</button>
      </div>
      ${this.uploadControls()}${this.renderFiles()}
    ` : html`<div class="grid">${this.albums.map((album) => html`<article>
      ${album.coverId ? html`<img width="180" height="120" style="object-fit:cover;max-width:100%;border-radius:12px" loading="lazy" src=${fileUrl(album.coverId, true)} alt=${`Portada de ${album.name}`} />` : nothing}
      <h3>${album.name}</h3><p>${album.description}</p><p>${album.photos} fotos · ${album.videos} videos</p>
      <small>Creado: ${formatDate(album.createdAt)}<br />Actualizado: ${formatDate(album.updatedAt)}</small>
      <div class="actions"><button ?disabled=${this.blocked} @click=${async () => { this.albumId = album.id; this.page = 0; await this.load() }}>Abrir álbum</button></div>
    </article>`)}</div>${!this.albums.length ? html`<p>Crea tu primer álbum. Las fotografías pueden pertenecer a varios álbumes sin duplicarse físicamente.</p>` : nothing}`}`
  }
  private renderFolders() {
    return html`<div class="actions">
      <label>Carpeta actual<select .value=${this.folderId || ''} ?disabled=${this.blocked} @change=${async (event: Event) => {
        this.folderId = (event.target as HTMLSelectElement).value || null; this.page = 0; await this.load()
      }}><option value="">Raíz</option>${this.folders.map((folder) => html`<option value=${folder.id}>${folder.name}</option>`)}</select></label>
      <button ?disabled=${this.blocked} @click=${async () => {
        const title = prompt('Nombre de la nueva carpeta')
        if (title) await this.action(() => storageRequest('/folders', 'POST', { name: title, parentId: this.folderId }), 'Carpeta creada.')
      }}>Nueva carpeta</button>
      <a href=${`/api/storage/archive${this.folderId ? `?folder=${this.folderId}` : ''}`}>Descargar carpeta ZIP</a>
      ${this.folderId ? html`<button ?disabled=${this.blocked} @click=${async () => {
        const folder = this.folders.find((item) => item.id === this.folderId)
        const title = prompt('Nuevo nombre de la carpeta', folder?.name)
        if (title) await this.action(() => storageRequest(`/folders/${this.folderId}`, 'PATCH', { name: title, parentId: folder?.parentId }), 'Carpeta renombrada.')
      }}>Renombrar carpeta actual</button>` : nothing}
    </div>
    <p class="muted">Subcarpetas</p><div class="actions">
      ${this.folders.filter((folder) => folder.parentId === this.folderId).map((folder) => html`<button ?disabled=${this.blocked}
        @click=${async () => { this.folderId = folder.id; this.page = 0; await this.load() }}>${folder.name} →</button>`)}
    </div>
    ${this.uploadControls()}${this.renderFiles()}`
  }
  private renderDevices() {
    return html`<p class="notice">Solo web: vincula un navegador para identificar subidas manuales. Esto no concede acceso a las carpetas del móvil ni programa respaldos nativos.</p>
    <button ?disabled=${this.blocked} @click=${async () => {
      const title = prompt('Nombre para este navegador')
      if (title) await this.action(() => storageRequest('/devices', 'POST', { name: title }), 'Navegador registrado.')
    }}>Vincular navegador</button>
    <div class="grid">${this.devices.map((device) => html`<article><h3>${device.name}</h3><p>${device.platform}</p>
      <p>Último respaldo manual: ${formatDate(device.lastBackup)}</p></article>`)}</div>`
  }
  private renderBackups() {
    return html`<p class="notice">Respaldo manual de archivos seleccionados. Mantén esta página abierta. Cerrar la pestaña interrumpe las transferencias; no es un respaldo completo del dispositivo ni automático.</p>
    <div class="actions">
      <label>Navegador de origen<select ?disabled=${this.blocked || !!this.backupId} .value=${this.deviceId || ''} @change=${(event: Event) => {
        this.deviceId = (event.target as HTMLSelectElement).value || null
      }}><option value="">Seleccionar…</option>${this.devices.map((device) => html`<option value=${device.id}>${device.name}</option>`)}</select></label>
      <button ?disabled=${this.blocked || !this.deviceId || !!this.backupId} @click=${() => this.action(async () => {
        const result = await storageRequest<{ id: string }>('/backups', 'POST', { deviceId: this.deviceId }); this.backupId = result.id
      }, 'Respaldo manual abierto. Selecciona los archivos que deseas incluir.')}>Iniciar respaldo manual</button>
      <button ?disabled=${this.blocked || !this.backupId} @click=${() => {
        if (!confirm('¿Confirmas que terminaste de seleccionar archivos? Solo se marcará completo si no hay transferencias pendientes.')) return
        void this.action(async () => { await storageRequest(`/backups/${this.backupId}/finish`, 'POST', { confirm: true }); this.backupId = null }, 'Respaldo manual completado.')
      }}>Finalizar selección</button>
    </div>
    ${this.backupId ? this.uploadControls() : nothing}
    <h3>Historial</h3>
    ${this.backups.map((backup) => html`<article><h3>${formatDate(backup.createdAt)}</h3><p>${backup.scope}</p>
      <p>${backup.state} · ${backup.files} archivos · ${formatBytes(backup.bytes)}</p>
      ${backup.state === 'en_curso' ? html`<button ?disabled=${this.blocked} @click=${() => { this.backupId = backup.id; this.deviceId = backup.deviceId; this.notice = 'Respaldo seleccionado. Vuelve a elegir los originales para reanudar las transferencias.' }}>Continuar respaldo</button>` : nothing}</article>`)}
    <h3>Transferencias</h3>
    <p>“Pendiente” significa que falta confirmar la transferencia, no que siga transfiriendo cuando esta página está cerrada.</p>
    ${this.transfers.map((transfer) => html`<article><strong>${transfer.name}</strong><p>${transfer.state} · ${formatBytes(transfer.received)} de ${formatBytes(transfer.size)}</p>
      <progress max=${transfer.size} value=${transfer.received}></progress>
      ${transfer.state === 'pendiente' ? html`<button ?disabled=${this.blocked} @click=${() => {
        if (confirm('¿Cancelar esta transferencia? No se borrarán los originales locales.')) void this.action(() =>
          storageRequest(`/transfers/${transfer.id}`, 'DELETE', { confirm: true }), 'Transferencia cancelada; el temporal se conserva hasta que confirmes su limpieza.')
      }}>Cancelar transferencia</button>` : nothing}</article>`)}
    <button ?disabled=${this.blocked} @click=${() => {
      if (confirm('¿Borrar solo los temporales de subidas completadas o canceladas? Los originales verificados no se eliminan.')) void this.action(() =>
        storageRequest('/transfers/cleanup', 'POST', { confirm: true }), 'Temporales limpiados.')
    }}>Limpiar temporales completados o cancelados</button>`
  }
  private renderCleanup() {
    const data = this.cleanup
    return html`<p class="notice">Análisis local de calidad y similitud. Son heurísticas, no IA semántica: no identifican memes, publicidad ni personas. Nada se elimina automáticamente.</p>
      <div class="actions"><button ?disabled=${this.blocked} @click=${() => this.action(() => storageRequest('/analysis', 'POST', {}), 'Lote solicitado. Consulta Inicio y actualiza para ver el progreso.')}>Analizar hasta 100 originales pendientes</button>
      <button ?disabled=${this.blocked} @click=${() => this.action(() => storageRequest('/analysis/retry', 'POST', {}), 'Errores devueltos a la cola. Inicia un lote para reintentarlos.')}>Reencolar errores</button></div>
      <p>Activa o pausa el análisis desde Configuración. Resultados limitados a los 300 archivos más recientes de tu nube.</p>
      ${data ? html`<p>${data.explanation}</p><p>Archivos considerados: ${data.scanned}/${data.limit}</p>
      <h3>Calidad para revisar (${data.suggestions.length})</h3>
      <div class="grid">${data.suggestions.map((item) => html`<section>${this.renderCard(item.file, false)}
        ${item.reasons.map((reason) => html`<p><strong>${reason.category}</strong>: ${reason.reason}</p>`)}
        <p>Confianza probabilística: no disponible.</p>
        <div class="actions">
          <button ?disabled=${this.blocked} @click=${() => this.patch(item.file, { dismissed: true }, 'Recomendación descartada.')}>Conservar / descartar recomendación</button>
          <button ?disabled=${this.blocked} @click=${() => {
            if (confirm('¿Enviar este archivo a la papelera de la nube?')) void this.patch(item.file, { action: 'trash', confirm: true }, 'Archivo enviado a la papelera.')
          }}>Papelera de la nube</button>
        </div></section>`)}</div>
      <h3>Referencias con SHA-256 idéntico (${data.duplicates.length})</h3>
      ${data.duplicates.map((group) => html`<div class="grid">${group.map((file) => this.renderCard(file, false))}</div>`)}
      <h3>Pares visualmente similares (${data.similar.length})</h3>
      ${data.similar.map((pair) => html`<section><p>Distancia dHash ${pair.distance}/64. ${pair.reason}</p>
        <p>Conservación sugerida: ${pair.files.find((file) => file.id === pair.suggestedKeep)?.name}</p>
        <div class="grid">${pair.files.map((file) => this.renderCard(file, false))}</div></section>`)}
      ` : nothing}`
  }
  private renderSettings() {
    const config = this.settings
    if (!config) return nothing
    const updateNumber = (field: 'retentionDays' | 'blurThreshold' | 'darkThreshold' | 'similarityDistance', event: Event) => {
      this.settings = { ...config, [field]: Number((event.target as HTMLInputElement).value) }
    }
    return html`<form class="settings" @submit=${(event: Event) => {
      event.preventDefault(); void this.action(() => storageRequest('/settings', 'PUT', this.settings || {}), 'Configuración guardada.')
    }}>
      <label>Retención propuesta de papelera (días)<input required type="number" min="1" max="365" .value=${String(config.retentionDays)} @input=${(event: Event) => updateNumber('retentionDays', event)} /></label>
      <p>No se programan purgas automáticas. La retención es informativa; no autoriza borrados.</p>
      <label class="check"><input type="checkbox" .checked=${config.analysisEnabled} @change=${(event: Event) => {
        this.settings = { ...config, analysisEnabled: (event.target as HTMLInputElement).checked }
      }} />Permitir análisis local. Desactivar pausa el lote después de la imagen en curso.</label>
      <label>Umbral de posible desenfoque<input type="number" required min="1" max="500" .value=${String(config.blurThreshold)} @input=${(event: Event) => updateNumber('blurThreshold', event)} /></label>
      <label>Umbral de luminosidad baja<input type="number" required min="1" max="100" .value=${String(config.darkThreshold)} @input=${(event: Event) => updateNumber('darkThreshold', event)} /></label>
      <label>Distancia máxima dHash<input type="number" required min="0" max="16" .value=${String(config.similarityDistance)} @input=${(event: Event) => updateNumber('similarityDistance', event)} /></label>
      <button type="submit" ?disabled=${this.blocked}>Guardar configuración</button>
    </form>
    <p class="notice">No se envían fotografías a Gemini ni a otros servicios. No hay reconocimiento facial, OCR ni embeddings instalados. Las rutas se definen en el backend; no pueden cambiarse desde esta pantalla.</p>
    <h3>Enlaces compartidos</h3>${this.links.map((link) => html`<article><p>${link.fileId ? 'Archivo' : 'Álbum'} · vence ${formatDate(link.expiresAt)} · ${link.revoked ? 'Revocado' : 'Emitido'}</p>
      <button ?disabled=${this.blocked || !!link.revoked} @click=${() => {
        if (confirm('¿Revocar este enlace? Las copias ya descargadas no se pueden revocar.')) void this.action(() => storageRequest(`/links/${link.id}`, 'DELETE', {}), 'Enlace revocado.')
      }}>Revocar</button></article>`)}`
  }
  private renderPreview() {
    const file = this.files.find((item) => item.id === this.previewId)
      || this.cleanup?.suggestions.find((item) => item.file.id === this.previewId)?.file
      || this.cleanup?.similar.flatMap((pair) => pair.files).find((item) => item.id === this.previewId)
      || this.cleanup?.duplicates.flat().find((item) => item.id === this.previewId)
    return html`<dialog id="preview" aria-label="Vista de archivo" @cancel=${(event: Event) => { event.preventDefault(); this.closePreview() }}
      @keydown=${(event: KeyboardEvent) => { if (event.key === 'ArrowLeft') this.stepPreview(-1); if (event.key === 'ArrowRight') this.stepPreview(1) }}>
      <div class="actions"><button @click=${this.closePreview}>Cerrar</button><button @click=${() => this.stepPreview(-1)}>Anterior</button>
        <button @click=${() => this.stepPreview(1)}>Siguiente</button>
        <button @click=${() => { this.zoom = Math.max(1, this.zoom - .5) }}>Alejar</button>
        <button @click=${() => { this.zoom = Math.min(4, this.zoom + .5) }}>Acercar</button></div>
      ${file ? html`<h2>${file.name}</h2><div class="viewer" @touchstart=${(event: TouchEvent) => { this.touchStart = event.touches.length === 1 ? event.touches[0].clientX : null }}
        @touchend=${(event: TouchEvent) => {
          if (this.zoom === 1 && this.touchStart !== null && event.changedTouches[0]) {
            const distance = event.changedTouches[0].clientX - this.touchStart
            if (Math.abs(distance) > 80) this.stepPreview(distance > 0 ? -1 : 1)
          }
          this.touchStart = null
        }}>
        ${file.state !== 'activo' ? html`<p>Restaura el archivo antes de visualizarlo o descargarlo.</p>`
          : file.type === 'foto' ? html`<img style=${`transform:scale(${this.zoom})`} src=${fileUrl(file.id)} alt=${file.name} />`
            : file.type === 'video' ? html`<video controls preload="metadata" src=${fileUrl(file.id)}></video>`
              : html`<p>Este formato se descarga sin ejecutarse dentro de la aplicación.</p>`}
      </div>
      <dl><dt>Tamaño</dt><dd>${formatBytes(file.size)}</dd><dt>Formato</dt><dd>${file.mime}</dd>
        <dt>Resolución</dt><dd>${file.metadata?.width || '—'} × ${file.metadata?.height || '—'}</dd>
        <dt>Captura</dt><dd>${formatDate(file.metadata?.capturedAt)}</dd><dt>Respaldo</dt><dd>${formatDate(file.backedUpAt)}</dd>
        <dt>Dispositivo</dt><dd>${this.devices.find((device) => device.id === file.deviceId)?.name || 'Subida web sin dispositivo vinculado'}</dd>
        <dt>Cámara</dt><dd>${file.metadata?.make || '—'} ${file.metadata?.model || ''}</dd>
        <dt>Ubicación EXIF</dt><dd>${file.metadata?.latitude ?? 'Sin coordenadas'} ${file.metadata?.longitude ?? ''}</dd>
        <dt>SHA-256</dt><dd>${file.sha256}</dd><dt>Análisis</dt><dd>${file.analysisState} ${file.analysisError || ''}</dd></dl>
      ${file.state === 'activo' ? html`<div class="actions">
        <a href=${`${fileUrl(file.id)}?download=true`} download>Descargar original</a>
        <button ?disabled=${this.blocked} @click=${() => this.share(file.id)}>Compartir</button>
        <button ?disabled=${this.blocked} @click=${async () => {
          const title = prompt('Nuevo nombre', file.name)
          if (title) await this.patch(file, { name: title }, 'Archivo renombrado.')
        }}>Renombrar</button>
        <label>Mover a carpeta<select ?disabled=${this.blocked} .value=${file.folderId || ''} @change=${(event: Event) => this.patch(file,
          { folderId: (event.target as HTMLSelectElement).value || null }, 'Archivo movido.')}>
          <option value="">Raíz</option>${this.folders.map((folder) => html`<option value=${folder.id}>${folder.name}</option>`)}</select></label>
        <button ?disabled=${this.blocked} @click=${() => this.action(() => storageRequest(`/files/${file.id}/copy`, 'POST',
          { name: `Copia ${file.name}`.slice(0, 200), folderId: file.folderId }), 'Copia lógica creada sin duplicar el original físico.')}>Copiar</button>
        <button ?disabled=${this.blocked} @click=${() => this.action(async () => {
          const result = await storageRequest<{ verified: boolean; reason: string }>(`/files/${file.id}/verify`, 'POST', {})
          if (!result.verified) throw new Error('El original no pasó la verificación de integridad. No borres la copia local.')
          this.notice = `SHA-256 y tamaño coinciden. ${result.reason}`
        }, '')}>Verificar integridad</button>
        <button ?disabled=${this.blocked} @click=${() => {
          if (confirm('¿Enviar este archivo a la papelera de la nube? No se elimina ninguna copia local.')) {
            this.closePreview()
            void this.patch(file, { action: 'trash', confirm: true }, 'Archivo enviado a la papelera de la nube.')
          }
        }}>Papelera de la nube</button>
        ${this.album && file.thumbnail ? html`<button ?disabled=${this.blocked} @click=${() => this.action(() =>
          storageRequest(`/albums/${this.albumId}`, 'PUT', { name: this.album?.name, description: this.album?.description, coverId: file.id }), 'Portada actualizada.')}>Usar como portada</button>` : nothing}
      </div>` : nothing}` : nothing}
    </dialog>`
  }
  render() {
    const title = navigation.find(([id]) => id === this.tab)?.[1]
    return html`<header class="hero"><h1>Tu nube privada</h1><p>Archivos y recuerdos en tu servidor. Solo se sube lo que tú seleccionas.</p></header>
    <div class="layout"><nav aria-label="Almacenamiento">${navigation.map(([id, label]) => html`<button
      aria-current=${this.tab === id ? 'page' : nothing} ?disabled=${this.blocked} @click=${() => this.navigate(id)}>${label}</button>`)}</nav>
    <main>
      <div class="actions"><h2>${title}</h2><button ?disabled=${this.blocked} @click=${async () => { this.error = ''; await this.load() }}>Actualizar</button></div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : nothing}
      ${this.loading ? html`<div role="status" aria-label="Cargando almacenamiento"><div class="metrics"><div class="skeleton"></div><div class="skeleton"></div></div></div>` : nothing}
      ${this.sharedPath ? html`<label>Enlace privado (quien lo tenga puede descargar)<input readonly .value=${this.sharedPath} @focus=${(event: FocusEvent) => (event.target as HTMLInputElement).select()} /></label>` : nothing}
      ${this.progress ? html`<section role="status"><p>${this.progress.name} · ${formatBytes(this.progress.bytes)} / ${formatBytes(this.progress.total)}</p>
        <progress max=${this.progress.total} value=${this.progress.bytes}></progress>
        <p>${formatBytes(this.progress.speed)}/s · ${Math.ceil(this.progress.remainingSeconds || 0)} s estimados</p>
        <button @click=${() => { this.uploader.paused = true }}>Pausar después del fragmento actual</button></section>` : nothing}
      ${this.dashboard && !this.dashboard.prepared ? html`<section><h2>Preparar tu espacio</h2>
        <p>Se creará únicamente la subcarpeta almacenamiento dentro de tu carpeta de usuario. Requiere el SQL instalado y la raíz persistente configurada en Lenovo.</p>
        <button class="primary" ?disabled=${this.blocked} @click=${() => this.action(() => storageRequest('/prepare', 'POST', {}), 'Espacio preparado.')}>Preparar almacenamiento privado</button>
      </section>` : this.dashboard?.prepared ? html`
        ${this.tab === 'home' ? this.renderHome() : nothing}
        ${this.tab === 'photos' ? html`${this.uploadControls()}${this.renderFiles()}` : nothing}
        ${this.tab === 'files' ? this.renderFolders() : nothing}
        ${this.tab === 'albums' ? this.renderAlbums() : nothing}
        ${this.tab === 'favorites' ? this.renderFiles() : nothing}
        ${this.tab === 'trash' ? html`<p class="notice">Papelera de la nube. Retención propuesta: ${this.settings?.retentionDays} días. No se elimina nada automáticamente. La eliminación definitiva requiere dos confirmaciones explícitas y conserva originales que aún tengan otras referencias.</p>
          <div class="actions"><button ?disabled=${this.blocked || !this.selected.length} @click=${() => {
            if (!confirm('¿Eliminar definitivamente de la nube las referencias seleccionadas? Ya no podrás restaurarlas desde la papelera.')) return
            if (prompt('Escribe ELIMINAR para confirmar la eliminación definitiva de la nube') !== 'ELIMINAR') return
            const ids = [...this.selected]
            void this.action(async () => { for (const id of ids) await storageRequest(`/files/${id}`, 'DELETE', { confirmPermanent: true }) },
              'Referencias eliminadas. La liberación física queda en cola hasta confirmar Limpiar purgas pendientes.')
          }}>Eliminar definitivamente seleccionados</button>
          <button ?disabled=${this.blocked} @click=${() => {
            if (confirm('¿Procesar la cola de purga definitiva ya autorizada? Esto borra del servidor solo originales sin referencias y sus miniaturas. No afecta al dispositivo.')) {
              void this.action(() => storageRequest('/trash/cleanup', 'POST', { confirmPermanent: true }), 'Lote de purga procesado. Los originales que tienen referencias se conservan.')
            }
          }}>Limpiar purgas pendientes</button></div>${this.renderFiles()}` : nothing}
        ${this.tab === 'devices' ? this.renderDevices() : nothing}
        ${this.tab === 'backups' ? this.renderBackups() : nothing}
        ${this.tab === 'cleanup' ? this.renderCleanup() : nothing}
        ${this.tab === 'free' ? html`<section><h2>Eliminación local no disponible en la web</h2><p>El navegador no tiene permisos nativos para eliminar fotos de la galería del móvil. Además, no hay una segunda copia independiente verificada. Por seguridad, esta aplicación no ofrece eliminación local ni masiva.</p><p>Descargar o respaldar no borra el original del dispositivo. Esta integración corresponderá al repositorio de la app nativa.</p></section>` : nothing}
        ${this.tab === 'settings' ? this.renderSettings() : nothing}
      ` : nothing}
    </main></div>${this.renderPreview()}`
  }
}
customElements.define('private-storage', PrivateStorage)
