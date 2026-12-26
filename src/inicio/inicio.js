import { LitElement, html, unsafeCSS } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { styleMap } from 'lit/directives/style-map.js'
import { apiRequest } from '../api.js'
import '../../saludFinanciera/frontend/salud-financiera.js'
import '../../saludFinanciera/frontend/ajo-chat.js'
import '../../saludFinanciera/frontend/ajo-rating.js'
import appearanceStyles from './appearance.css?inline'
import styles from './styles.css?inline'
import responsiveStyles from './responsive.css?inline'
import { themes } from '../../shared/profile.js'
import { backgroundModes, backgroundSections, backgroundOpacity, backgroundImageOpacity, isBackgroundPhoto } from '../../shared/background.js'
import packageInfo from '../../package.json' with { type: 'json' }
import defaultAvatar from '../assets/default-avatar.svg'
import './familia.js'
import './email-settings.js'
import '../../saludFinanciera/frontend/calendar-whatsapp.js'
import './photo-editor.js'
import './access-recovery.js'
import '../../saludFinanciera/frontend/card-catalog-admin.js'
import { invalidateCardImages } from '../../saludFinanciera/frontend/card-catalog-image.js'
import { clearGoogleCalendarAuthorization } from '../../saludFinanciera/frontend/google-calendar-client.js'
import { userRoleLabel } from '../../shared/user-roles.js'
import './user-management.js'
import './account-removal.js'
import { upcomingSections } from '../sections/sections.js'
import { sectionIcon } from '../sections/icons.js'
import '../sections/section-preview.js'
import '../../gestionarNegocio/frontend/business-home.js'
import { startApiCache, stopApiCache, watchApiCache } from '../api-cache.js'
import '../../venceLaProcrastinacion/frontend/momentum.js'
import '../../venceLaProcrastinacion/frontend/store.js'
import '../../almacenamiento/frontend/storage.ts'

class Inicio extends LitElement {
  static styles = [unsafeCSS(appearanceStyles), unsafeCSS(styles), unsafeCSS(responsiveStyles)]
  static properties = {
    user: { state: true },
    authMode: { state: true },
    activeTab: { state: true },
    activeSection: { state: true },
    loading: { state: true },
    submitting: { state: true },
    error: { state: true },
    photoDraft: { state: true },
    photoFile: { state: true },
    photoPreview: { state: true },
    notice: { state: true },
    savingTheme: { state: true },
    brokenPhoto: { state: true },
    appearance: { state: true },
    showThemePicker: { state: true },
    styleError: { state: true },
    emailLink: { state: true },
    showNotifications: { state: true },
    financeNotificationsState: { state: true },
    notificationError: { state: true },
    background: { state: true }, backgroundMode: { state: true }, backgroundPreview: { state: true },
    backgroundFile: { state: true }, backgroundBusy: { state: true }, backgroundLoading: { state: true },
    backgroundError: { state: true }, backgroundNotice: { state: true },
    backgroundOpacity: { state: true },
    backgroundImageOpacity: { state: true },
  }

  constructor() {
    super()
    this.user = null
    this.authMode = 'login'
    this.activeTab = 'overview'
    this.activeSection = 'menu'
    this.loading = true
    this.submitting = false
    this.error = ''
    this.photoDraft = ''
    this.notice = ''
    this.savingTheme = false
    this.brokenPhoto = false
    this.appearance = null
    this.showThemePicker = false
    this.styleError = ''
    this.showNotifications = false
    this.financeNotificationsState = null
    this.notificationError = ''
    this.background = { photo: null, mode: 'stretched' }
    this.backgroundMode = 'stretched'
    this.backgroundOpacity = 92
    this.backgroundImageOpacity = 20
    this.backgroundPreview = ''
    this.backgroundFile = null
    this.backgroundBusy = false
    this.backgroundLoading = false
    this.backgroundError = ''
    this.backgroundNotice = ''
  }

  get effectiveAppearance() {
    return this.user?.appearance || this.appearance || (this.user?.theme === 'oscuro' ? 'night' : 'day')
  }

  get backgroundSection() {
    return this.activeSection === 'finance' && this.activeTab === 'profile' ? 'profile' : this.activeSection || 'menu'
  }

  async toggleAppearance() {
    if (this.savingTheme || this.submitting || this.backgroundBusy) return
    const appearance = this.effectiveAppearance === 'night' ? 'day' : 'night'
    if (!this.user) {
      this.appearance = appearance
      return
    }
    this.savingTheme = true
    this.styleError = ''
    try {
      const { user } = await apiRequest('/api/auth/theme', {
        method: 'PUT', body: JSON.stringify({ appearance }),
      })
      this.user = user
      this.appearance = null
    } catch (error) {
      this.styleError = error.message
    } finally {
      this.savingTheme = false
    }
  }

  updated(changed) {
    if (changed.has('user') && changed.get('user')?.id !== this.user?.id) {
      if (this.user?.id) startApiCache(Number(this.user.id))
      else stopApiCache()
    }
    const sectionChanged = (changed.has('activeSection') || changed.has('activeTab')) &&
      this.loadedBackgroundSection !== this.backgroundSection
    if (sectionChanged || (changed.has('user') && changed.get('user')?.id !== this.user?.id)) {
      this.backgroundVersion = (this.backgroundVersion || 0) + 1
      this.background = { photo: null, mode: 'stretched' }
      this.clearBackgroundDraft()
      this.backgroundError = ''
      this.backgroundNotice = ''
      this.backgroundLoading = false
      this.loadedBackgroundSection = this.backgroundSection
      this.showThemePicker = false
      if (this.user) this.loadBackground()
    }
    if (changed.has('background') || sectionChanged || (changed.has('user') && changed.get('user')?.id !== this.user?.id)) {
      const photo = this.background?.photo
      const mode = backgroundModes[this.background?.mode]
      if (this.user && isBackgroundPhoto(photo) && mode) {
        this.setAttribute('data-photo-background', '')
        this.style.setProperty('--user-background-image', `url("${photo}")`)
        this.style.setProperty('--user-background-size', mode.size)
        this.style.setProperty('--user-background-repeat', mode.repeat)
        this.style.setProperty('--user-background-position', mode.position)
        this.style.setProperty('--photo-panel-opacity', `${this.background.opacity ?? 92}%`)
        this.style.setProperty('--photo-image-veil', `${100 - (this.background.imageOpacity ?? 20)}%`)
      } else {
        this.removeAttribute('data-photo-background')
        for (const property of ['image', 'size', 'repeat', 'position']) this.style.removeProperty(`--user-background-${property}`)
        this.style.removeProperty('--photo-panel-opacity')
        this.style.removeProperty('--photo-image-veil')
      }
    }
    if (changed.has('activeSection') || changed.has('activeTab') ||
      (changed.has('user') && changed.get('user')?.id !== this.user?.id)) {
      this.showNotifications = false
      this.notificationError = ''
      if (this.activeSection !== 'finance' || this.activeTab === 'profile' ||
        (changed.has('user') && changed.get('user')?.id !== this.user?.id)) this.financeNotificationsState = null
    }
    if (changed.has('showNotifications')) {
      const dialog = this.renderRoot.querySelector('#notifications-dialog')
      if (this.showNotifications && dialog && !dialog.open) dialog.showModal()
      else if (!this.showNotifications && dialog?.open) dialog.close()
    }
    if (changed.has('showThemePicker')) {
      const dialog = this.renderRoot.querySelector('#theme-picker')
      if (this.showThemePicker && dialog && !dialog.open) dialog.showModal()
      else if (!this.showThemePicker && dialog?.open) dialog.close()
      if (!this.showThemePicker) {
        this.clearBackgroundDraft()
        this.backgroundOpacity = this.background?.opacity ?? 92
        this.backgroundImageOpacity = this.background?.imageOpacity ?? 20
      }
    }
    if (changed.has('backgroundOpacity') && this.background?.photo && backgroundOpacity(this.backgroundOpacity)) {
      this.style.setProperty('--photo-panel-opacity', `${this.backgroundOpacity}%`)
    }
    if (changed.has('backgroundImageOpacity') && this.background?.photo && backgroundImageOpacity(this.backgroundImageOpacity)) {
      this.style.setProperty('--photo-image-veil', `${100 - this.backgroundImageOpacity}%`)
    }
    if (changed.has('user') || changed.has('appearance')) {
      this.setAttribute('data-appearance', this.effectiveAppearance)
    }
    if (changed.has('user')) {
      if (changed.get('user')?.id !== this.user?.id) {
        invalidateCardImages()
        clearGoogleCalendarAuthorization()
      }
      const theme = themes.some(({ id }) => id === this.user?.theme) ? this.user.theme : 'verde'
      this.setAttribute('data-theme', theme)
      if (changed.get('user')?.photo !== this.user?.photo) this.brokenPhoto = false
    }
  }

  connectedCallback() {
    super.connectedCallback()
    this.stopCacheWatch = watchApiCache(['profile', 'admin'], async () => {
      if (!this.user) return
      if (this.submitting || this.showThemePicker || this.backgroundBusy) return false
      try {
        const { user } = await apiRequest('/api/auth/me')
        if (this.isConnected && this.user?.id === user.id) this.user = user
        await this.loadBackground()
      } catch (error) {
        if (error.status === 401) {
          this.user = null
          this.activeSection = 'menu'
        }
        this.styleError = `No se pudo sincronizar el perfil: ${error.message}`
      }
    }, this)
    this.ajoNavigationListener = (event) => this.navigateFromAjo(event.detail)
    this.ajoOpenFinanceListener = () => this.openFinancialSection()
    this.addEventListener('ajo-open-finance', this.ajoOpenFinanceListener)
    this.financeChangedListener = async (event) => {
      const source = event.composedPath()[0]
      this.renderRoot.querySelector('ajo-chat')?.scheduleAdvice()
      if (source?.localName === 'ajo-chat') {
        await this.renderRoot.querySelector('salud-financiera')?.loadDashboard()
      } else {
        const ajo = this.renderRoot.querySelector('ajo-chat')
        if (ajo?.opened && !ajo.busy) await Promise.all([ajo.refreshSuggestion(), ajo.refreshFinancialCards()])
      }
    }
    this.addEventListener('ajo-navigate', this.ajoNavigationListener)
    this.addEventListener('finance-data-changed', this.financeChangedListener)
    this.emailLinkListener = () => this.readEmailLink()
    window.addEventListener('hashchange', this.emailLinkListener)
    this.readEmailLink()
    this.restoreSession()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.stopCacheWatch?.()
    stopApiCache()
    this.removeEventListener('ajo-navigate', this.ajoNavigationListener)
    this.removeEventListener('ajo-open-finance', this.ajoOpenFinanceListener)
    this.removeEventListener('finance-data-changed', this.financeChangedListener)
    window.removeEventListener('hashchange', this.emailLinkListener)
    if (this.photoPreview) URL.revokeObjectURL(this.photoPreview)
    this.backgroundVersion = (this.backgroundVersion || 0) + 1
    this.clearBackgroundDraft()
  }

  readEmailLink() {
    const params = new URLSearchParams(window.location.hash.slice(1))
    const query = new URLSearchParams(window.location.search)
    for (const purpose of ['verify-email', 'reset-recovery', 'reset-password']) {
      const token = params.get(purpose) || query.get(purpose)
      if (token) {
        this.emailLink = { purpose, token }
        window.history.replaceState(null, '', window.location.pathname)
        break
      }
    }
  }

  async restoreSession() {
    try {
      const { user } = await apiRequest('/api/auth/me')
      this.user = user
      this.activeSection = 'menu'
      this.appearance = null
      this.styleError = ''
      this.showThemePicker = false
    } catch (error) {
      if (error.status !== 401) this.error = error.message
    } finally {
      this.loading = false
    }
  }

  async handleAuthSubmit(event) {
    event.preventDefault()
    this.error = ''
    this.submitting = true

    const formData = new FormData(event.currentTarget)
    const recovering = this.authMode === 'recover'
    const route = `/api/auth/${recovering ? 'recover' : this.authMode}`
    const payload = {
      name: formData.get('name'),
      password: formData.get('password'),
    }
    const registering = this.authMode === 'register'
    if (registering) {
      payload.photo = null
      payload.email = formData.get('email')
    }
    if (this.authMode !== 'login') payload.recoveryKey = formData.get('recoveryKey')

    try {
      const { user } = await apiRequest(route, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (recovering) {
        this.setAuthMode('login')
        this.notice = 'Contraseña restablecida. Inicia sesión con tu nueva contraseña.'
        return
      }
      this.user = user
      if (registering) {
        this.notice = 'Cuenta creada. Verifica tu correo desde Mi perfil; si no lo verificas, no podrás recuperar tu acceso.'
        if (this.photoFile) {
          try {
            const { photo } = await apiRequest('/api/auth/photo', {
              method: 'POST', headers: { 'Content-Type': this.photoFile.type }, body: this.photoFile,
            })
            this.user = { ...user, photo }
            this.photoFile = null
            if (this.photoPreview) URL.revokeObjectURL(this.photoPreview)
            this.photoPreview = ''
          } catch (error) {
            this.error = `Tu cuenta se creó, pero no se pudo guardar la foto: ${error.message}. Puedes volver a subirla desde Mi perfil.`
          }
        }
      }
      this.appearance = null
      this.photoDraft = this.user.photo || ''
      this.activeTab = registering ? 'profile' : 'overview'
      this.activeSection = registering ? 'finance' : 'menu'
    } catch (error) {
      this.error = error.message
    } finally {
      this.submitting = false
    }
  }

  async handleLogout() {
    clearGoogleCalendarAuthorization()
    this.error = ''
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
      if (this.user?.id) globalThis.sessionStorage?.removeItem(`ajo-conversation:${this.user.id}`)
      if (this.photoPreview) URL.revokeObjectURL(this.photoPreview)
      this.photoPreview = ''
      this.photoFile = null
      this.user = null
      this.appearance = null
      this.authMode = 'login'
      this.activeSection = 'menu'
      this.showThemePicker = false
      this.styleError = ''
      this.photoDraft = ''
      this.notice = ''
    } catch (error) {
      this.error = error.message
    }
  }

  setAuthMode(mode) {
    if (this.photoPreview) URL.revokeObjectURL(this.photoPreview)
    this.photoFile = null
    this.photoPreview = ''
    this.authMode = mode
    this.error = ''
    this.notice = ''
    this.photoDraft = ''
    this.renderRoot.querySelector('.auth-form')?.reset()
  }

  async handleThemeChange(event) {
    if (this.savingTheme || this.submitting || this.backgroundBusy) return
    const theme = event.currentTarget.value
    this.error = ''
    this.notice = ''
    this.savingTheme = true
    this.styleError = ''
    try {
      const { user } = await apiRequest('/api/auth/theme', {
        method: 'PUT',
        body: JSON.stringify({ theme }),
      })
      this.user = user
      this.appearance = null
      this.showThemePicker = false
    } catch (error) {
      this.styleError = error.message
    } finally {
      this.savingTheme = false
    }
  }

  async handleProfileSubmit(event) {
    event.preventDefault()
    const form = event.currentTarget
    this.error = ''
    this.notice = ''
    this.submitting = true
    const formData = new FormData(form)
    let uploaded = false
    try {
      if (this.photoFile) {
        const { photo } = await apiRequest('/api/auth/photo', {
          method: 'POST', headers: { 'Content-Type': this.photoFile.type }, body: this.photoFile,
        })
        this.user = { ...this.user, photo }
        this.photoDraft = photo
        this.photoFile = null
        if (this.photoPreview) URL.revokeObjectURL(this.photoPreview)
        this.photoPreview = ''
        uploaded = true
      }
      const { user } = await apiRequest(`/api/users/${this.user.id}/profile`, {
        method: 'PUT',
        body: JSON.stringify({
          photo: formData.has('photoUrl') ? String(formData.get('photoUrl') || '').trim() : this.user.photo ?? null,
          theme: themes.some(({ id }) => id === this.user.theme) ? this.user.theme : 'verde',
          ...(formData.has('name') ? { name: String(formData.get('name') || '').trim() } : {}),
        }),
      })
      this.user = user
      this.photoDraft = user.photo
      this.notice = 'Perfil guardado.'
    } catch (error) {
      this.error = uploaded ? `La foto se guardó, pero no se pudo actualizar el perfil: ${error.message}` : error.message
    } finally {
      this.submitting = false
    }
  }

  renderPhotoFields() {
    return html`
      <div class="profile-photo-editor">
        <img class="profile-photo preview-photo" src=${this.photoPreview || this.user?.photo || defaultAvatar}
          alt="Vista previa de tu foto" referrerpolicy="no-referrer"
          @error=${(event) => {
            if (!event.target.src.endsWith(defaultAvatar)) {
              event.target.src = defaultAvatar
              this.error = 'No se pudo mostrar la foto guardada. Puedes elegir otra desde el lápiz.'
            }
          }} />
        <button class="photo-pencil quiet-button" type="button" aria-label="Editar foto de perfil" title="Editar foto de perfil"
          ?disabled=${this.submitting} @click=${() => this.renderRoot.querySelector('photo-editor').open()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="m16 3 5 5L8 21H3v-5L16 3Z M13 6l5 5" />
          </svg>
        </button>
      </div>
      <small>Foto opcional. Pulsa el lápiz para seleccionar y ajustar tu foto.</small>
      <photo-editor .src=${this.photoPreview || this.user?.photo || ''} @photo-edited=${(event) => {
        if (this.photoPreview) URL.revokeObjectURL(this.photoPreview)
        this.photoFile = event.detail
        this.photoPreview = URL.createObjectURL(event.detail)
        this.error = ''
      }}></photo-editor>
    `
  }

  render() {
    if (this.emailLink) return html`<main class="dashboard">
      ${keyed(this.emailLink.token, html`<email-settings .purpose=${this.emailLink.purpose} .token=${this.emailLink.token}></email-settings>`)}
    </main>`
    if (this.loading) {
      return html`<main class="loading-screen"><span class="spinner"></span><p>Cargando Salud Financiera…</p></main>`
    }

    if (!this.user) return this.renderAuth()
    if (this.activeSection === 'procrastination') return html`${this.renderHeader()}<main class="dashboard">
      <button class="quiet-button back-to-menu" type="button" @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
      ${keyed(this.user.id, html`<ajo-momentum></ajo-momentum>`)}
    </main>`
    if (this.activeSection === 'momentum-store-admin') return html`${this.renderHeader()}<main class="dashboard">
      <button class="quiet-button back-to-menu" type="button" @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
      ${this.user.role === 'admin' ? html`<momentum-store admin></momentum-store>`
        : html`<p class="error-message" role="alert">Solo un administrador puede gestionar estos grupos.</p>`}
    </main>`
    if (this.activeSection === 'storage') return html`${this.renderHeader()}<main class="dashboard">
      <button class="quiet-button back-to-menu" type="button" @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
      ${upcomingSections.find((section) => section.id === 'storage').maintenance && this.user.role !== 'admin'
        ? html`<section aria-labelledby="storage-maintenance-heading">
            <h1 id="storage-maintenance-heading">Almacenamiento · En mantenimiento</h1>
            <p role="status">Temporalmente deshabilitado. Tus archivos se conservan; el acceso estará disponible cuando termine el mantenimiento.</p>
          </section>`
        : keyed(this.user.id, html`<private-storage></private-storage>`)}
    </main>`
    if (this.activeSection === 'business') return html`${this.renderHeader()}<main class="dashboard">
      ${keyed(this.user.id, html`<business-home .sessionId=${Number(this.user.id)}>
        <button slot="main-menu" class="quiet-button" type="button"
          @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
      </business-home>`)}
    </main><ajo-chat .sessionId=${Number(this.user.id)}></ajo-chat>`
    const previewSection = upcomingSections.find((section) => section.id === this.activeSection)
    if (previewSection) return html`${this.renderHeader()}<main class="dashboard">
      <button class="quiet-button back-to-menu" type="button" @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
      <section-preview .section=${previewSection}></section-preview>
    </main><ajo-chat .sessionId=${Number(this.user.id)}></ajo-chat>`
    if (this.activeSection === 'user-management') {
      return html`${this.renderHeader()}<main class="dashboard">
        <button class="quiet-button back-to-menu" type="button" @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
        ${this.user.role === 'admin' ? html`<user-management @user-role-updated=${(event) => {
          if (Number(event.detail.id) === Number(this.user.id)) this.user = { ...this.user, role: event.detail.role }
        }} @account-removed=${this.handleAccountRemoved}></user-management>` : html`<p class="error-message" role="alert">Solo un administrador puede gestionar cuentas.</p>`}
      </main><ajo-chat .sessionId=${Number(this.user.id)}></ajo-chat>`
    }
    if (this.activeSection === 'card-catalog') {
      return html`${this.renderHeader()}<main class="dashboard">
        <button class="quiet-button back-to-menu" type="button" @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
        ${this.user.role === 'admin' ? html`<card-catalog-admin></card-catalog-admin>`
          : html`<p class="error-message" role="alert">Solo un administrador puede configurar este catálogo.</p>`}
      </main><ajo-chat .sessionId=${Number(this.user.id)}></ajo-chat>`
    }
    return this.activeSection === 'menu' ? this.renderMenu() : this.renderDashboard()
  }

  openFinancialSection(tab = 'overview') {
    this.activeSection = 'finance'
    this.activeTab = tab
    this.error = ''
    this.notice = ''
    if (tab === 'profile') this.photoDraft = this.user.photo || ''
  }

  async navigateFromAjo(action) {
    this.openFinancialSection()
    await this.updateComplete
    const finance = this.renderRoot.querySelector('salud-financiera')
    if (finance) await finance.navigateFromAjo(action)
  }

  renderHeader() {
    return html`
      <header class=${`app-header${this.activeSection === 'finance' && this.activeTab !== 'profile' ? ' finance-header' : ''}`}>
        <a class="brand" href="/" aria-label=${this.activeSection === 'menu' ? 'lifekit.work' : 'Salud Financiera'}>
          <span class="brand-icon" aria-hidden="true">${this.activeSection === 'menu' ? 'L' : '$'}</span>
          ${this.activeSection === 'menu' ? html`lifekit<span>.work</span>` : html`Salud <span>Financiera</span>`}
        </a>
        <div class="user-actions">
          ${this.renderThemeToggle()}
          ${this.renderNotificationsToggle()}
          <button class="user-profile-button" type="button" aria-label=${`Abrir perfil de ${this.user.name}`}
            title="Mi perfil" @click=${() => this.openFinancialSection('profile')}>
            <img class="profile-photo"
              src=${this.user.photo && !this.brokenPhoto ? this.user.photo : defaultAvatar}
              alt=${`Foto de ${this.user.name}`} referrerpolicy="no-referrer"
              @error=${() => {
                if (!this.user.photo || this.brokenPhoto) return
                this.brokenPhoto = true
                this.error = 'No se pudo cargar tu foto de perfil. Revisa que la URL sea pública y apunte a una imagen en Mi perfil.'
              }} />
            <span class="user-greeting">Hola, <strong>${this.user.name}</strong></span>
          </button>
          <span class="user-role-badge" data-role=${this.user.role} aria-label=${`Tipo de cuenta: ${userRoleLabel(this.user.role)}`}>${userRoleLabel(this.user.role)}</span>
          <button class="quiet-button" type="button" @click=${this.handleLogout}>Cerrar sesión</button>
        </div>
      </header>
      ${this.activeSection === 'finance' && this.activeTab !== 'profile' ? html`<div class="ajo-rating-space"><ajo-rating></ajo-rating></div>` : ''}
      ${this.styleError && !this.showThemePicker ? html`<p class="error-message style-error" role="alert">${this.styleError}</p>` : ''}
      ${this.backgroundError && !this.showThemePicker ? html`<p class="error-message style-error" role="alert">${this.backgroundError}</p>` : ''}
      ${this.background?.photo ? html`<img class="background-probe" src=${this.background.photo} alt="" @error=${() => {
        this.backgroundError = 'No se pudo cargar el fondo guardado. Abre la paleta para reemplazarlo o quitarlo.'
        this.style.removeProperty('--user-background-image')
        this.removeAttribute('data-photo-background')
      }} />` : ''}
      ${this.renderThemePicker()}
      ${this.renderNotificationsDialog()}
    `
  }

  renderAppearanceToggle() {
    const night = this.effectiveAppearance === 'night'
    const label = night ? 'Activar vista de día' : 'Activar vista de noche'
    return html`
      <button class="quiet-button appearance-toggle" type="button" aria-label=${label}
        title=${label} aria-pressed=${String(night)} ?disabled=${this.savingTheme || this.submitting || this.backgroundBusy} @click=${this.toggleAppearance}>
        ${night ? html`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></svg>`
          : html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" /></svg>`}
        <span>${night ? 'Día' : 'Noche'}</span>
      </button>
    `
  }

  renderThemeToggle() {
    return html`<button class="quiet-button appearance-toggle theme-toggle" type="button"
      aria-label="Elegir color del tema" title="Elegir color del tema" aria-haspopup="dialog"
      ?disabled=${this.savingTheme || this.submitting}
      @click=${() => {
        this.styleError = ''
        this.backgroundNotice = ''
        this.backgroundMode = this.background?.mode || 'stretched'
        this.backgroundOpacity = this.background?.opacity ?? 92
        this.backgroundImageOpacity = this.background?.imageOpacity ?? 20
        this.backgroundPreview = this.background?.photo || ''
        this.showThemePicker = true
      }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1.1-2.6H18a3 3 0 0 0 3-3 9 9 0 0 0-9-9Z" />
        <circle cx="7.5" cy="10" r=".7" /><circle cx="10" cy="6.5" r=".7" /><circle cx="14.5" cy="7" r=".7" /><circle cx="17.5" cy="10.5" r=".7" /></svg>
    </button>`
  }

  renderThemePicker() {
    return html`<dialog id="theme-picker" class="theme-dialog" aria-labelledby="theme-picker-title"
      @cancel=${(event) => {
        event.preventDefault()
        if (!this.savingTheme && !this.backgroundBusy) this.showThemePicker = false
      }}>
      <div class="section-heading"><h2 id="theme-picker-title">Color del tema</h2>
        <button class="quiet-button" type="button" ?disabled=${this.savingTheme || this.backgroundBusy}
          @click=${() => { this.showThemePicker = false }}>Cerrar</button></div>
      <p>El color se aplica al fondo, paneles y controles. Día y noche se guardan por separado del color.</p>
      <div class="palette-appearance"><span>Vista actual: ${this.effectiveAppearance === 'night' ? 'Noche' : 'Día'}</span>
        ${this.renderAppearanceToggle()}</div>
      <div class="theme-options">${themes.map(({ id, label }) => html`
        <button class="theme-option" data-color=${id} type="button" value=${id}
          aria-pressed=${String(this.user?.theme === id)} ?disabled=${this.savingTheme || this.submitting || this.backgroundBusy}
          @click=${this.handleThemeChange}><span class="theme-swatch" aria-hidden="true"></span>${label}</button>
      `)}</div>
      ${this.renderBackgroundControls()}
      ${this.savingTheme ? html`<p role="status">Guardando apariencia…</p>` : ''}
      ${this.styleError ? html`<p class="error-message" role="alert">${this.styleError}</p>` : ''}
    </dialog>`
  }

  clearBackgroundDraft() {
    if (this.backgroundPreview?.startsWith('blob:')) URL.revokeObjectURL(this.backgroundPreview)
    this.backgroundPreview = ''
    this.backgroundFile = null
  }

  async loadBackground() {
    const version = this.backgroundVersion = (this.backgroundVersion || 0) + 1
    this.backgroundLoading = true
    this.backgroundError = ''
    try {
      const section = this.backgroundSection || 'menu'
      const background = await apiRequest(`/api/auth/background?section=${encodeURIComponent(section)}`)
      if (version !== this.backgroundVersion) return
      if ((background.photo && !isBackgroundPhoto(background.photo)) || !Object.hasOwn(backgroundModes, background.mode) ||
        !backgroundOpacity(background.opacity ?? 92) || !backgroundImageOpacity(background.imageOpacity ?? 20)) {
        throw new Error('La configuración de fondo recibida no es válida.')
      }
      this.background = background
      if (this.showThemePicker && !this.backgroundFile) {
        this.backgroundPreview = background.photo || ''
        this.backgroundMode = background.mode
        this.backgroundOpacity = background.opacity ?? 92
        this.backgroundImageOpacity = background.imageOpacity ?? 20
      }
    } catch (error) {
      if (version === this.backgroundVersion) this.backgroundError = error.message
    } finally {
      if (version === this.backgroundVersion) this.backgroundLoading = false
    }
  }

  selectBackground(event) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || this.backgroundBusy) return
    this.backgroundError = ''
    this.backgroundNotice = ''
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      this.backgroundError = 'Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.'
      return
    }
    this.clearBackgroundDraft()
    this.backgroundFile = file
    this.backgroundPreview = URL.createObjectURL(file)
  }

  async saveBackground(remove = false) {
    if (this.backgroundBusy || this.backgroundLoading || this.savingTheme) return
    if (!Number(this.user?.emailVerified)) {
      this.backgroundError = 'Verifica tu correo para usar una foto de fondo.'
      return
    }
    const version = this.backgroundVersion
    const section = this.backgroundSection || 'menu'
    this.backgroundBusy = true
    this.backgroundError = ''
    this.backgroundNotice = ''
    try {
      const file = this.backgroundFile
      const background = await apiRequest(`/api/auth/background?section=${encodeURIComponent(section)}${!remove && file ? `&mode=${this.backgroundMode}&opacity=${this.backgroundOpacity ?? 92}&imageOpacity=${this.backgroundImageOpacity ?? 20}` : ''}`, {
        method: remove ? 'DELETE' : file ? 'POST' : 'PUT',
        ...(!remove ? file ? { headers: { 'Content-Type': file.type }, body: file }
          : { body: JSON.stringify({ mode: this.backgroundMode, opacity: this.backgroundOpacity ?? 92, imageOpacity: this.backgroundImageOpacity ?? 20 }) } : {}),
      })
      if (version !== this.backgroundVersion) return
      if ((background.photo && !isBackgroundPhoto(background.photo)) || !Object.hasOwn(backgroundModes, background.mode) ||
        !backgroundOpacity(background.opacity ?? 92) || !backgroundImageOpacity(background.imageOpacity ?? 20)) {
        throw new Error('La configuración de fondo recibida no es válida.')
      }
      this.clearBackgroundDraft()
      this.background = { photo: background.photo, mode: background.mode, opacity: background.opacity ?? 92,
        imageOpacity: background.imageOpacity ?? 20 }
      this.backgroundMode = background.mode
      this.backgroundOpacity = background.opacity ?? 92
      this.backgroundImageOpacity = background.imageOpacity ?? 20
      this.backgroundPreview = background.photo || ''
      this.backgroundNotice = background.warning || (remove ? 'Se restauró el fondo de color.' : 'Fondo guardado.')
    } catch (error) {
      if (version === this.backgroundVersion) this.backgroundError = error.message
    } finally {
      this.backgroundBusy = false
    }
  }

  renderBackgroundControls() {
    const editable = Boolean(Number(this.user?.emailVerified))
    const mode = backgroundModes[this.backgroundMode] || backgroundModes.stretched
    const changed = Boolean(this.backgroundFile || this.backgroundMode !== this.background?.mode ||
      (this.backgroundOpacity ?? 92) !== (this.background?.opacity ?? 92) ||
      (this.backgroundImageOpacity ?? 20) !== (this.background?.imageOpacity ?? 20))
    const disabled = this.backgroundBusy || this.backgroundLoading || this.savingTheme || !editable
    return html`<section class="background-settings" aria-labelledby="background-title">
      <h3 id="background-title">Foto de fondo · ${backgroundSections[this.backgroundSection || 'menu']}</h3>
      <p>Esta imagen y su presentación se guardan solo para este apartado, en tu carpeta de perfil.
        Los demás apartados conservan sus propias fotos. El color elegido se mantiene detrás de la foto.</p>
      ${!editable ? html`<p>Verifica tu correo en Mi perfil para cargar una imagen de fondo.</p>` : ''}
      ${this.backgroundLoading ? html`<p role="status">Cargando configuración de fondo…</p>` : ''}
      <label>Seleccionar imagen (JPG, PNG o WebP, máximo 5 MB)
        <input type="file" accept="image/jpeg,image/png,image/webp" ?disabled=${disabled} @change=${this.selectBackground} />
      </label>
      <label>Presentación<select .value=${this.backgroundMode || 'stretched'} ?disabled=${disabled || !this.backgroundPreview}
        @change=${(event) => { this.backgroundMode = event.currentTarget.value; this.backgroundNotice = '' }}>
        ${Object.entries(backgroundModes).map(([id, option]) => html`<option value=${id}>${option.label}</option>`)}
      </select></label>
      <label>Opacidad de la imagen de fondo · ${this.backgroundImageOpacity ?? 20}%
        <input type="range" min="0" max="100" step="1" aria-label="Opacidad de la imagen de fondo"
          .value=${String(this.backgroundImageOpacity ?? 20)} ?disabled=${disabled || !this.backgroundPreview}
          @input=${(event) => { this.backgroundImageOpacity = Number(event.currentTarget.value); this.backgroundNotice = '' }} />
      </label>
      <p>0% oculta la foto; 100% muestra sus colores completos. Este ajuste no cambia las tarjetas.</p>
      <label>Opacidad de las tarjetas · ${this.backgroundOpacity ?? 92}%
        <input type="range" min="60" max="100" step="1" aria-label="Opacidad de las tarjetas"
          .value=${String(this.backgroundOpacity ?? 92)} ?disabled=${disabled || !this.backgroundPreview}
          @input=${(event) => { this.backgroundOpacity = Number(event.currentTarget.value); this.backgroundNotice = '' }} />
      </label>
      <p>60% deja ver más la foto; 100% usa tarjetas sólidas. Las letras mantienen su opacidad.</p>
      <p>${this.backgroundMode === 'mosaic' ? 'La imagen se repite en mosaico.'
        : this.backgroundMode === 'centered' ? 'La imagen conserva su tamaño y queda centrada, sin repetirse.'
          : 'La imagen se adapta automáticamente a la pantalla vertical u horizontal, sin deformarse. Puede recortar los bordes para cubrir todo el fondo.'}</p>
      ${this.backgroundPreview ? html`<div class="background-preview" role="img" aria-label=${`Vista previa del fondo: ${mode.label}`}
        style=${styleMap({ backgroundImage: `linear-gradient(color-mix(in srgb, var(--page) ${100 - (this.backgroundImageOpacity ?? 20)}%, transparent), color-mix(in srgb, var(--page) ${100 - (this.backgroundImageOpacity ?? 20)}%, transparent)), url("${this.backgroundPreview}")`, backgroundSize: mode.size,
          backgroundRepeat: mode.repeat, backgroundPosition: mode.position })}>
        <span class="background-preview-panel" style=${styleMap({
          background: `color-mix(in srgb, var(--surface) ${this.backgroundOpacity ?? 92}%, transparent)`,
        })}>Vista previa de tus paneles</span>
        <img class="background-probe" src=${this.backgroundPreview} alt="" @error=${() => {
          this.backgroundError = 'No se pudo cargar la imagen. Selecciona otra foto o quita el fondo guardado.'
          if (!this.backgroundFile) {
            this.style.removeProperty('--user-background-image')
            this.removeAttribute('data-photo-background')
          }
        }} />
      </div>` : ''}
      ${this.backgroundError ? html`<p class="error-message" role="alert">${this.backgroundError}</p>
        <button class="quiet-button" type="button" ?disabled=${this.backgroundBusy}
          @click=${this.loadBackground}>Consultar configuración nuevamente</button>` : ''}
      ${this.backgroundNotice ? html`<p class="success-message" role="status">${this.backgroundNotice}</p>` : ''}
      <div class="background-actions">
        <button class="primary-button" type="button" ?disabled=${disabled || !this.backgroundPreview || !changed}
          @click=${() => this.saveBackground()}>${this.backgroundBusy ? 'Guardando…' : 'Guardar fondo'}</button>
        <button class="quiet-button" type="button" ?disabled=${disabled || !this.background?.photo}
          @click=${() => this.saveBackground(true)}>Quitar foto y usar color</button>
      </div>
    </section>`
  }

  get sectionNotifications() {
    if (this.activeSection === 'finance' && this.activeTab !== 'profile') {
      const state = this.financeNotificationsState
      return state && state.userId === this.user?.id && !state.loading && !state.error ? state.items : []
    }
    if ((this.activeSection === 'menu' || (this.activeSection === 'finance' && this.activeTab === 'profile')) &&
      this.user?.email && !Number(this.user.emailVerified)) {
      return [{ id: 'verify-email', kind: 'profile', title: 'Verifica tu correo',
        message: 'Verifica tu correo para recuperar el acceso y usar imágenes personales.' }]
    }
    return []
  }

  handleFinanceNotifications(event) {
    if (this.activeSection !== 'finance' || this.activeTab === 'profile' ||
      event.composedPath()[0] !== this.renderRoot.querySelector('salud-financiera')) return
    this.financeNotificationsState = { ...event.detail, userId: this.user.id }
  }

  renderNotificationsToggle() {
    const count = this.sectionNotifications.length
    return html`<button class="quiet-button appearance-toggle notifications-toggle" type="button"
      aria-label=${`Notificaciones del apartado: ${count}`} title="Notificaciones del apartado"
      aria-haspopup="dialog" @click=${() => { this.notificationError = ''; this.showNotifications = true }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4M12 2V1" /></svg>
      ${count ? html`<span class="notification-count" aria-hidden="true">${count}</span>` : ''}
    </button>`
  }

  async navigateFromNotification(notification) {
    this.notificationError = ''
    this.showNotifications = false
    if (notification.kind === 'profile') {
      this.openFinancialSection('profile')
      return
    }
    try {
      await this.updateComplete
      const finance = this.renderRoot.querySelector('salud-financiera')
      if (!finance) throw new Error('Entra a Salud Financiera para consultar esta notificación.')
      await finance.navigateFromNotification(notification)
    } catch (error) {
      this.notificationError = error.message
      this.showNotifications = true
    }
  }

  renderNotificationsDialog() {
    const financial = this.activeSection === 'finance' && this.activeTab !== 'profile'
    const state = financial && this.financeNotificationsState?.userId === this.user?.id ? this.financeNotificationsState : null
    const notifications = this.sectionNotifications
    const names = { account: 'Tarjetas', loan: 'Deudores', plan: 'Planes futuros', subscription: 'Suscripciones', profile: 'Mi perfil' }
    return html`<dialog id="notifications-dialog" class="notifications-dialog" aria-labelledby="notifications-title"
      @cancel=${() => { this.showNotifications = false }} @close=${() => { this.showNotifications = false }}>
      <div class="section-heading"><h2 id="notifications-title">Notificaciones · ${financial ? 'Salud Financiera' : 'Este apartado'}</h2>
        <button class="quiet-button" type="button" @click=${() => { this.showNotifications = false }}>Cerrar</button></div>
      ${financial ? html`<p class="notification-scope">${state?.familyView ? 'Vista familiar · Solo consulta.' : 'Mis datos.'}
        Solo vencimientos pendientes, compromisos de hoy y próximos dos días.</p>` : ''}
      ${this.notificationError ? html`<p class="error-message" role="alert">${this.notificationError}</p>` : ''}
      ${financial && (!state || state.loading) ? html`<p role="status">Cargando notificaciones de Salud Financiera…</p>`
        : state?.error ? html`<p class="error-message" role="alert">No se pudo actualizar la información: ${state.error}</p>
          <button class="quiet-button" type="button" @click=${() => this.renderRoot.querySelector('salud-financiera')?.loadDashboard()}>Actualizar información</button>`
        : notifications.length ? html`<ul class="notification-list">${notifications.map((item) => html`
          <li class=${item.days < 0 ? 'overdue' : ''}>
            <strong>${item.title}</strong><p>${item.message}</p>
            <div class="notification-links">
              <button class="text-button" type="button" @click=${() => this.navigateFromNotification(item)}>Ir a ${names[item.kind]} →</button>
              ${item.whatsAppUrl ? html`<a class="notification-whatsapp" href=${item.whatsAppUrl} target="_blank" rel="noopener noreferrer">
                Enviar mensaje por WhatsApp ↗</a>` : ''}
            </div>
          </li>`)}</ul>`
          : html`<p class="empty-state">${financial ? 'No tienes notificaciones importantes en Salud Financiera.'
            : 'No hay notificaciones disponibles para este apartado.'}</p>`}
      ${notifications.some((item) => item.whatsAppUrl) ? html`<p class="notification-scope">WhatsApp abre el mensaje preparado; revísalo y pulsa Enviar. No se envía automáticamente.</p>` : ''}
    </dialog>`
  }

  renderMenu() {
    return html`
      ${this.renderHeader()}
      <main class="dashboard">
        <div class="dashboard-heading">
          <div>
            <p class="eyebrow">TU ESPACIO</p>
            <h1>Menú principal</h1>
            <p>Selecciona la sección que quieres consultar.</p>
          </div>
        </div>
        ${this.error ? html`<div class="error-message dashboard-error" role="alert">${this.error}</div>` : ''}
        ${this.notice ? html`<p class="success-message" role="status">${this.notice}</p>` : ''}
        <div class=${`menu-layout${this.user.role === 'admin' ? ' with-admin' : ''}`}>
        <nav class="section-menu" aria-label="Menú principal">
          <h2 class="menu-group-heading">Activos y en mantenimiento</h2>
          <article class="section-menu-card">
            <span class="section-menu-icon">${sectionIcon('finance')}</span>
            <span class="section-status active">Activo</span>
            <strong>Salud financiera</strong>
            <span>Consulta tu panorama, tarjetas, cuentas y movimientos.</span>
            <div class="section-menu-actions">
              <button class="section-menu-link section-menu-enter" type="button" aria-label="Entrar a Salud financiera"
                @click=${() => this.openFinancialSection()}>Entrar →</button>
              ${this.user.role === 'admin' ? html`<button class="section-menu-admin-button" type="button"
                @click=${() => { this.activeSection = 'card-catalog' }}>Agregar info de tarjetas nuevas</button>` : ''}
            </div>
          </article>
          ${upcomingSections.map((section, index) => html`
            ${!section.available && !section.maintenance &&
              (index === 0 || upcomingSections[index - 1].available || upcomingSections[index - 1].maintenance)
              ? html`<h2 class="menu-group-heading menu-group-pending">Próximamente</h2>` : ''}
            <article class=${`section-menu-card${!section.available && !section.maintenance ? ' upcoming-section' : ''}`}>
            <span class="section-menu-icon">${sectionIcon(section.icon)}</span>
            <span class=${`section-status ${section.maintenance ? 'maintenance' : section.available ? 'active' : 'pending'}`}>${section.maintenance ? 'En mantenimiento' : section.available ? 'Activo' : 'En proceso'}</span>
            <strong>${section.name}</strong>
            <span>${section.description}</span>
            <button class="section-menu-link section-menu-enter" type="button" ?disabled=${section.maintenance && this.user.role !== 'admin'}
              aria-label=${section.maintenance ? `${section.name}: ${this.user.role === 'admin' ? 'acceso de administrador durante mantenimiento' : 'temporalmente deshabilitado'}` : `${section.available ? 'Entrar a' : 'Ver vista previa de'} ${section.name}`}
              @click=${() => { if (!section.maintenance || this.user.role === 'admin') this.activeSection = section.id }}>
              ${section.maintenance ? this.user.role === 'admin' ? 'Entrar · Solo Admin →' : 'Temporalmente deshabilitado' : section.available ? 'Entrar →' : 'Ver vista previa →'}</button>
          </article>`)}
        </nav>
          ${this.user.role === 'admin' ? html`<aside class="admin-menu" aria-label="Administración">
            <h2>Administración</h2>
            <article class="section-menu-card">
            <span class="section-menu-icon">${sectionIcon('admin')}</span>
            <span class="section-status active">Activo · Solo Admin</span>
            <strong>Gestión de cuentas</strong>
            <span>Consulta usuarios y asigna los roles Admin, Free o VIP.</span>
            <button class="section-menu-link" type="button" @click=${() => { this.activeSection = 'user-management' }}>Gestionar cuentas →</button>
          </article>
          <article class="section-menu-card">
            <span class="section-status active">Solo Admin</span>
            <strong>Grupos de Rutinas</strong>
            <span>Crea grupos con fotos circulares y actividades para la tienda.</span>
            <button class="section-menu-link" type="button" @click=${() => { this.activeSection = 'momentum-store-admin' }}>Gestionar grupos →</button>
          </article></aside>` : ''}
        </div>
        <p class="menu-version">Versión ${packageInfo.version}</p>
      </main>
      <ajo-chat .sessionId=${Number(this.user?.id)} .analysisEnabled=${this.activeSection === 'finance' && this.activeTab !== 'profile'}></ajo-chat>
    `
  }

  renderAuth() {
    const registering = this.authMode === 'register'
    const recovering = this.authMode === 'recover'

    return html`
      <main class="auth-page">
        <section class="auth-intro">
          <a class="brand" href="/" aria-label="Salud Financiera">
            <span class="brand-icon" aria-hidden="true">$</span>
            Salud <span>Financiera</span>
          </a>
          <div class="intro-copy">
            <p class="eyebrow">BIENESTAR FINANCIERO, A TU RITMO</p>
            <h1>Más claridad para decidir. <span>Más calma para avanzar.</span></h1>
            <p>Registra tus cuentas y consulta tu información financiera en un solo lugar.</p>
            <div class="privacy-note"><span aria-hidden="true">✓</span> Tus datos se consultan únicamente desde tu usuario.</div>
          </div>
          <p class="auth-footer">Salud Financiera · Tus finanzas, bajo tu control.</p>
        </section>

        <section class="auth-card" aria-labelledby="auth-title">
          <div class="auth-appearance">${this.renderAppearanceToggle()}</div>
          <div class="auth-card-heading">
            <p class="eyebrow">${registering ? 'EMPIEZA AQUÍ' : 'QUÉ BUENO VERTE'}</p>
            <h2 id="auth-title">${registering ? 'Crea tu usuario' : recovering ? 'Recupera tu acceso' : 'Inicia sesión'}</h2>
            <p>${registering
              ? 'Registra tu usuario, correo y palabra clave. La foto de perfil es opcional.'
              : recovering ? 'Recupera tu acceso con tu correo verificado.'
                : 'Entra con tu usuario o correo verificado en Salud Financiera.'}</p>
          </div>

          ${this.error ? html`<div class="error-message" role="alert">${this.error}</div>` : ''}
          ${this.notice ? html`<p class="success-message" role="status">${this.notice}</p>` : ''}

          ${recovering ? html`<access-recovery></access-recovery>` : html`<form class="auth-form" @submit=${this.handleAuthSubmit}>
            <label>
              ${registering || recovering ? 'Nombre de usuario' : 'Usuario o correo electrónico'}
              <input name="name" type="text" maxlength=${registering || recovering ? '100' : '254'} autocomplete="username" required />
            </label>
            ${registering ? html`<label>Correo electrónico
              <input name="email" type="email" maxlength="254" autocomplete="email" required />
            </label>
            <p class="privacy-note" role="note">Si no verificas tu correo, no podrás recuperar tu acceso. Podrás verificarlo después desde Mi perfil.</p>` : ''}
            <label>
              ${recovering ? 'Nueva contraseña' : 'Contraseña'}
              <input
                name="password"
                type="password"
                autocomplete=${registering || recovering ? 'new-password' : 'current-password'}
                minlength=${registering || recovering ? '10' : '1'}
                required
              />
              ${registering || recovering ? html`<small>Al menos 10 caracteres, máximo 72 bytes.</small>` : ''}
            </label>
            ${registering ? this.renderPhotoFields() : ''}
            ${registering || recovering ? html`
              <label>
                Palabra clave de recuperación
                <input name="recoveryKey" type="password" minlength="4" maxlength="72" autocomplete="off" required />
                <small>Usa una palabra difícil de adivinar. No distingue mayúsculas; no podemos mostrártela después.</small>
              </label>
            ` : ''}
            <button class="primary-button submit-button" type="submit"
              ?disabled=${this.submitting}>
              ${this.submitting ? 'Un momento…' : registering ? 'Crear usuario' : recovering ? 'Restablecer contraseña' : 'Entrar'}
              <span aria-hidden="true">→</span>
            </button>
          </form>`}

          <p class="auth-switch">
            ${registering || recovering ? '¿Ya tienes usuario?' : '¿Primera vez aquí?'}
            <button
              type="button"
              ?disabled=${this.submitting}
              @click=${() => this.setAuthMode(registering || recovering ? 'login' : 'register')}
            >${registering || recovering ? 'Inicia sesión' : 'Crea tu usuario'}</button>
          </p>
          ${!registering && !recovering ? html`
            <p class="auth-switch"><button type="button" ?disabled=${this.submitting}
              @click=${() => this.setAuthMode('recover')}>Olvidé mi contraseña</button></p>
          ` : ''}
        </section>
      </main>
    `
  }

  renderDashboard() {
    return html`
      ${this.renderHeader()}
      ${this.activeTab === 'profile' ? html`
        <main class="dashboard">
          <button class="quiet-button back-to-menu" type="button" @click=${() => { this.activeSection = 'menu' }}>← Menú principal</button>
          ${this.error ? html`<div class="error-message dashboard-error" role="alert">${this.error}</div>` : ''}
          ${this.notice ? html`<p class="success-message" role="status">${this.notice}</p>` : ''}
          ${this.renderProfile()}
          <email-settings .user=${this.user} @email-updated=${(event) => { this.user = event.detail }}></email-settings>
          <family-settings></family-settings>
        </main>
      ` : html`
        ${this.error ? html`<div class="error-message" role="alert">${this.error}</div>` : ''}
        <salud-financiera @back-to-menu=${() => { this.activeSection = 'menu' }}
          @finance-notifications-changed=${this.handleFinanceNotifications}></salud-financiera>
      `}
      <ajo-chat .sessionId=${Number(this.user?.id)} .analysisEnabled=${this.activeSection === 'finance' && this.activeTab !== 'profile'}></ajo-chat>
    `
  }

  renderProfile() {
    return html`
      <section class="data-card profile-settings">
        <div class="section-heading"><h2>Mi perfil</h2></div>
        <form class="auth-form" @submit=${this.handleProfileSubmit}>
          ${this.renderPhotoFields()}
          <label>Nombre de usuario
            <input name="name" type="text" autocomplete="username" maxlength="100" required
              .value=${this.user?.name || ''} ?disabled=${this.submitting} />
          </label>
          <small>Usa el nuevo usuario para iniciar sesión. Tu correo verificado no cambia.</small>
          <button class="primary-button" type="submit"
            ?disabled=${this.submitting || this.savingTheme}>
            ${this.submitting ? 'Guardando…' : 'Guardar perfil'}
          </button>
        </form>
      </section>
      <section class="data-card profile-settings">
        <div class="section-heading"><h2>WhatsApp y notificaciones</h2></div>
        <p>Configura tu número, país y mensajes de notificación. Los cambios se comparten con el calendario de Salud financiera.</p>
        <calendar-whatsapp .profile=${true}></calendar-whatsapp>
      </section>
      <account-removal .userId=${this.user?.id} .userName=${this.user?.name}
        @account-removed=${this.handleAccountRemoved}></account-removal>
    `
  }

  handleAccountRemoved(event) {
    const { id, deleted, warning } = event.detail
    if (Number(id) !== Number(this.user?.id)) return
    this.notice = deleted ? 'Tu cuenta se eliminó definitivamente.' : 'Tu información financiera se borró y te desvinculaste de la familia.'
    this.error = warning || ''
    this.activeSection = 'menu'
    this.activeTab = 'overview'
    if (this.photoPreview) URL.revokeObjectURL(this.photoPreview)
    this.photoPreview = ''
    this.photoFile = null
    this.renderRoot.querySelector('ajo-chat')?.clearConversation()
    if (deleted) this.user = null
  }
}

customElements.define('inicio-app', Inicio)
