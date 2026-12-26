import { LitElement, html, css } from 'lit'
import { apiRequest } from '../../src/api.js'

const mascot = '/Ajolote financiero mexicano sonriente.png'
const actions = [
  ['expense', '🧾', 'Registrar gasto'],
  ['explain', '📊', 'Explicar mi quincena'],
  ['search', '🔎', 'Buscar movimientos'],
  ['afford', '💰', '¿Me alcanza?'],
  ['receipt', '📷', 'Leer un ticket'],
  ['goal', '🎯', 'Planear una meta'],
  ['subscriptions', '🔁', 'Revisar suscripciones'],
]

function today() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function money(value) {
  return value == null || value === '' ? 'Dato pendiente'
    : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(value))
}

function formattedDate(value) {
  if (!value) return 'Fecha pendiente'
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' }).format(new Date(`${value}T12:00:00`))
}

export class AjoChat extends LitElement {
  static properties = {
    sessionId: { type: Number },
    analysisEnabled: { type: Boolean },
    opened: { state: true },
    messages: { state: true },
    busy: { state: true },
    showOptions: { state: true },
    useGemini: { state: true },
    launcherAdvice: { state: true },
    adviceIndex: { state: true },
    adviceLoading: { state: true },
    adviceError: { state: true },
    receiptFile: { state: true },
    context: { state: true },
    suggestion: { state: true },
    suggestionError: { state: true },
  }

  static styles = css`
    :host {
      --ajo-panel: var(--surface, #fff);
      --ajo-ink: var(--ink, #17231d);
      --ajo-muted: var(--muted, #64746b);
      --ajo-line: var(--line, #dce5df);
      --ajo-accent: var(--green, #247848);
      --ajo-soft: var(--soft, #f1f7f3);
      --ajo-danger: var(--negative, #b42318);
      color: var(--ajo-ink);
      font: 14px/1.45 system-ui, sans-serif;
    }
    * { box-sizing: border-box; }
    button, input, textarea, select { font: inherit; }
    button { cursor: pointer; }
    button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible {
      outline: 2px solid var(--ajo-accent); outline-offset: 2px;
    }
    .launcher {
      position: fixed; z-index: 20; right: max(20px, env(safe-area-inset-right));
      bottom: max(20px, env(safe-area-inset-bottom)); display: flex; align-items: center;
      gap: 10px; min-height: 66px; padding: 8px 17px 8px 8px; border: 1px solid var(--ajo-line);
      border-radius: 999px; background: var(--ajo-panel); color: var(--ajo-ink);
      box-shadow: 0 8px 30px #0002; font-weight: 750;
    }
    .launcher:hover { border-color: var(--ajo-accent); transform: translateY(-2px); }
    .launcher img { width: 49px; height: 49px; border-radius: 50%; object-fit: cover; }
    .launcher:focus-visible { outline-offset: 4px; }
    .launcher span { max-width: min(250px, calc(100vw - 110px)); white-space: normal; text-align: left; }
    .launcher small { display: block; font-size: 10px; font-weight: 400; }
    .panel {
      position: fixed; z-index: 30; right: max(20px, env(safe-area-inset-right));
      bottom: calc(max(20px, env(safe-area-inset-bottom)) + 78px); display: grid;
      grid-template-rows: auto auto minmax(0, 1fr) auto; width: min(420px, calc(100vw - 32px));
      height: min(690px, calc(100dvh - 122px)); overflow: hidden;
      border: 1px solid var(--ajo-line); border-radius: 18px; background: var(--ajo-panel);
      color: var(--ajo-ink); box-shadow: 0 18px 60px #0003;
    }
    .heading { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 13px 15px; border-bottom: 1px solid var(--ajo-line); }
    .sprite { flex: 0 0 49px; width: 49px; height: 61px; background-image: url("/Tres%20expresiones%20del%20ajolote%20rosa%20Ajo.png");
      background-repeat: no-repeat; background-size: 300% 100%; }
    .sprite.greet { background-position: 100% center; }
    .sprite.thinking { background-position: 0 center; }
    .sprite.celebrate { background-position: 50% center; }
    .sprite.retry { background-position: 0 center; animation: retry 450ms ease-in-out 2; }
    @keyframes retry { 25% { transform: translateX(-3px) rotate(-5deg); } 75% { transform: translateX(3px) rotate(5deg); } }
    .title { flex: 1; min-width: 0; }
    .title strong { display: block; font-size: 14px; }
    .title small { color: var(--ajo-muted); font-size: 11px; }
    .icon-button { display: grid; place-items: center; width: 36px; height: 36px; border: 1px solid var(--ajo-line);
      border-radius: 9px; background: var(--ajo-panel); color: var(--ajo-ink); }
    .icon-button svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
    .conversation { overflow: auto; padding: 14px; overscroll-behavior: contain; }
    .message { display: grid; grid-template-columns: 30px minmax(0, 1fr); gap: 8px; margin: 0 0 13px; }
    .message.user { grid-template-columns: minmax(0, 1fr); }
    .message > .sprite { width: 27px; height: 35px; min-height: 35px; background-size: 300% 100%; }
    .bubble { min-width: 0; padding: 10px 12px; border-radius: 12px; background: var(--ajo-soft); overflow-wrap: anywhere; }
    .message.user .bubble { justify-self: end; max-width: 88%; background: var(--ajo-accent); color: var(--on-accent, #fff); }
    .bubble p { margin: 0; white-space: pre-wrap; }
    .message.error .bubble { color: var(--ajo-danger); }
    .privacy { margin: 0 0 12px; padding: 9px 10px; border: 1px solid var(--ajo-line); border-radius: 9px;
      color: var(--ajo-muted); font-size: 10px; line-height: 1.5; }
    .ai-toggle { display: flex; align-items: flex-start; gap: 7px; margin: 0 0 12px; color: var(--ajo-muted); font-size: 10px; }
    .ai-toggle input { margin: 2px 0 0; accent-color: var(--ajo-accent); }
    .heading .ai-toggle { margin: 0; align-items: center; white-space: nowrap; font-size: 11px; }
    .ai-control { display: flex; align-items: center; gap: 5px; }
    .ai-info { position: relative; }
    .ai-info button { width: 26px; height: 26px; border: 1px solid var(--ajo-line); border-radius: 50%; background: var(--ajo-panel); color: var(--ajo-ink); }
    .ai-tooltip { position: absolute; top: calc(100% + 8px); right: 0; z-index: 3; width: min(270px, 70vw); padding: 10px; border: 1px solid var(--ajo-line); border-radius: 9px; background: var(--ajo-panel); color: var(--ajo-ink); font-size: 11px; visibility: hidden; pointer-events: none; box-shadow: 0 4px 12px #0002; }
    .ai-info:hover .ai-tooltip, .ai-info:focus-within .ai-tooltip { visibility: visible; }
    .options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin: 12px 0; }
    .options button, .show-options { min-width: 0; padding: 9px 8px; border: 1px solid var(--ajo-line);
      border-radius: 9px; background: var(--ajo-panel); color: var(--ajo-ink); font-size: 11px; text-align: left; }
    .options button:hover, .show-options:hover { border-color: var(--ajo-accent); background: var(--ajo-soft); }
    .options button span { margin-right: 5px; }
    .show-options { display: block; margin: 0 0 10px auto; font-size: 10px; }
    .data-card { display: grid; gap: 9px; margin-top: 10px; padding: 11px; border: 1px solid var(--ajo-line);
      border-radius: 10px; background: var(--ajo-panel); }
    .data-card h3 { margin: 0; font-size: 12px; }
    .data-card p, .data-card small { margin: 0; color: var(--ajo-muted); font-size: 11px; }
    .draft-row { display: grid; gap: 7px; padding-top: 9px; border-top: 1px solid var(--ajo-line); }
    .data-card label { display: grid; gap: 3px; color: var(--ajo-muted); font-size: 10px; }
    .data-card input, .data-card select { width: 100%; min-width: 0; min-height: 35px; padding: 6px 8px;
      border: 1px solid var(--ajo-line); border-radius: 7px; background: var(--ajo-panel); color: var(--ajo-ink); }
    .primary { justify-self: start; padding: 8px 11px; border: 0; border-radius: 8px;
      background: var(--ajo-accent); color: var(--on-accent, #fff); font-weight: 700; font-size: 11px; }
    .primary:disabled { cursor: wait; opacity: .6; }
    .secondary { justify-self: start; padding: 6px 0; border: 0; background: none; color: var(--ajo-accent); font-size: 10px; font-weight: 700; }
    .summary-list { display: grid; gap: 5px; margin: 0; padding: 0; list-style: none; }
    .summary-list li { display: flex; justify-content: space-between; gap: 10px; color: var(--ajo-muted); font-size: 11px; }
    .summary-list strong { color: var(--ajo-ink); text-align: right; }
    .composer { padding: 10px; border-top: 1px solid var(--ajo-line); background: var(--ajo-panel); }
    .composer form { display: flex; align-items: flex-end; gap: 8px; }
    .composer textarea { flex: 1; min-width: 0; max-height: 100px; min-height: 42px; resize: vertical;
      padding: 10px 11px; border: 1px solid var(--ajo-line); border-radius: 10px; background: var(--ajo-panel);
      color: var(--ajo-ink); font-size: 12px; }
    .send { display: grid; place-items: center; width: 42px; height: 42px; flex: 0 0 42px; border: 0;
      border-radius: 10px; background: var(--ajo-accent); color: var(--on-accent, #fff); }
    .send:disabled { opacity: .55; cursor: wait; }
    .send svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .hidden-file { display: none; }
    .suggestion { padding: 8px 14px; border-bottom: 1px solid var(--ajo-line); background: var(--ajo-soft); font-size: 11px; }
    .suggestion summary { cursor: pointer; font-weight: 750; }
    .suggestion summary span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
      overflow: hidden; font-weight: 400; margin-top: 3px; }
    .suggestion .advice { max-height: 120px; overflow: auto; }
    .suggestion p { margin: 6px 0; }
    .suggestion small { display: block; color: var(--ajo-muted); }
    .suggestion select { max-width: 100%; padding: 3px; border: 1px solid var(--ajo-line);
      border-radius: 6px; background: var(--ajo-panel); color: var(--ajo-ink); font-size: 10px; }
    .advice-actions, .chat-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .chat-actions { margin-top: 8px; }
    .dismiss { margin-left: auto; }
    @media (max-width: 650px) {
      .launcher { right: 12px; min-height: 58px; padding: 6px 14px 6px 6px; font-size: 12px; }
      .launcher img { width: 44px; height: 44px; }
      .launcher { bottom: max(68px, calc(56px + env(safe-area-inset-bottom))); }
      .panel { right: 8px; bottom: calc(max(68px, calc(56px + env(safe-area-inset-bottom))) + 68px);
        width: calc(100vw - 16px); height: min(72dvh, calc(100dvh - 150px), 640px); border-radius: 15px;
        grid-template-rows: auto minmax(32px, auto) minmax(0, 1fr) auto; }
      .suggestion { min-height: 0; max-height: min(170px, 25dvh); overflow: auto; }
      .conversation { padding: 11px; }
      .options { gap: 6px; }
      .options button { padding: 8px 6px; font-size: 10px; }
    }
    @media (max-height: 550px) {
      .heading { padding: 5px 10px; }
      .heading > .sprite { flex-basis: 30px; width: 30px; height: 38px; }
      .suggestion summary span { -webkit-line-clamp: 1; }
    }
    @media (prefers-reduced-motion: reduce) { .launcher { transition: none; } }
  `

  constructor() {
    super()
    this.sessionId = null
    this.analysisEnabled = false
    this.opened = false
    this.messages = []
    this.busy = false
    this.showOptions = true
    this.useGemini = false
    this.receiptFile = null
    this.context = {}
    this.suggestion = null
    this.suggestionError = ''
    this.launcherAdvice = []
    this.adviceIndex = 0
    this.adviceLoading = false
    this.adviceError = ''
    this.onKeydown = (event) => {
      if (event.key === 'Escape' && this.opened) {
        event.stopPropagation()
        this.opened = false
      }
    }
  }

  updated(changed) {
    if (changed.has('analysisEnabled') && !this.analysisEnabled) {
      this.stopAdvice()
      this.launcherAdvice = []
      this.opened = false
    } else if (changed.has('analysisEnabled') && !changed.has('sessionId')) this.scheduleAdvice()
    if (changed.has('sessionId') && this.sessionId) {
      this.stopAdvice()
      this.launcherAdvice = []
      this.useGemini = true
      this.restoreConversation()
      try {
        this.useGemini = sessionStorage.getItem(`ajo-ai-consent:${this.sessionId}`) !== 'false'
      } catch (error) {
        console.error('[Ajo] No se pudo recuperar el permiso de IA:', error.message)
      }
      this.scheduleAdvice()
    }
    if (changed.has('messages')) {
      this.persistConversation()
      const log = this.renderRoot.querySelector('.conversation')
      if (log) log.scrollTop = log.scrollHeight
    }
    if (changed.has('opened')) {
      if (this.opened) {
        window.addEventListener('keydown', this.onKeydown)
        this.renderRoot.querySelector('#ajo-message')?.focus()
      } else window.removeEventListener('keydown', this.onKeydown)
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.conversationVersion = (this.conversationVersion || 0) + 1
    this.suggestionVersion = (this.suggestionVersion || 0) + 1
    this.stopAdvice()
    window.removeEventListener('keydown', this.onKeydown)
  }

  storageKey() { return `ajo-conversation:${this.sessionId}` }

  stopAdvice() {
    this.adviceVersion = (this.adviceVersion || 0) + 1
    clearTimeout(this.adviceDebounce)
    clearInterval(this.adviceTimer)
    clearTimeout(this.adviceRefreshTimer)
    this.adviceLoading = false
  }

  setAiMode(event) {
    this.useGemini = event.currentTarget.checked
    try {
      sessionStorage.setItem(`ajo-ai-consent:${this.sessionId}`, String(this.useGemini))
    } catch (error) {
      console.error('[Ajo] No se pudo conservar el permiso de IA:', error.message)
    }
    this.stopAdvice()
    this.launcherAdvice = []
    this.adviceError = ''
    this.scheduleAdvice()
  }

  scheduleAdvice() {
    if (!this.analysisEnabled || !this.sessionId || !this.useGemini) return
    this.stopAdvice()
    this.adviceDebounce = setTimeout(() => this.refreshLauncherAdvice(), 600)
  }

  async refreshLauncherAdvice() {
    if (!this.analysisEnabled || !this.sessionId || !this.useGemini) return
    const version = this.adviceVersion = (this.adviceVersion || 0) + 1
    this.adviceLoading = true
    this.adviceError = ''
    try {
      const result = await apiRequest('/api/ajo/advice', {
        method: 'POST', body: JSON.stringify({ useGemini: true }),
      })
      if (version !== this.adviceVersion) return
      clearTimeout(this.adviceRefreshTimer)
      this.adviceRefreshTimer = setTimeout(() => this.refreshLauncherAdvice(),
        Math.max(1000, (result.expiresAt || Date.now() + 1800000) - Date.now()))
      if (result.status !== 'ready' || !result.messages?.length) {
        throw new Error(result.message || 'No se pudieron generar consejos de IA.')
      }
      this.launcherAdvice = result.messages
      this.adviceIndex = 0
      clearInterval(this.adviceTimer)
      this.adviceTimer = setInterval(() => {
        this.adviceIndex = (this.adviceIndex + 1) % this.launcherAdvice.length
      }, 20000)
    } catch (error) {
      if (version === this.adviceVersion) this.adviceError = error.message
    } finally {
      if (version === this.adviceVersion) this.adviceLoading = false
    }
  }

  restoreConversation() {
    this.conversationVersion = (this.conversationVersion || 0) + 1
    this.suggestionVersion = (this.suggestionVersion || 0) + 1
    this.suggestion = null
    this.suggestionError = ''
    this.dismissedSuggestion = null
    this.busy = false
    this.messages = []
    this.context = {}
    try {
      const saved = sessionStorage.getItem(this.storageKey())
      const parsed = saved ? JSON.parse(saved) : null
      if (Array.isArray(parsed?.messages)) {
        this.messages = parsed.messages.filter((message) => !message.pending && !message.transientAi
          && !(message.role === 'assistant' && !message.data
            && /Ajo conservó la respuesta local/.test(message.text))).slice(-80)
        this.showOptions = parsed.showOptions !== false
        this.context = parsed.context || {}
      }
    } catch (error) {
      console.error('[Ajo] No se pudo restaurar la conversación:', error.message)
      sessionStorage.removeItem(this.storageKey())
    }
    if (!this.messages.length) {
      this.messages = [{ id: 'welcome', role: 'assistant', text: '¡Hola! ¿Qué hacemos con tu dinero hoy?', gesture: 'greet' }]
      this.showOptions = true
    }
  }

  persistConversation() {
    if (!this.sessionId || !this.messages.length) return
    if (this.suppressNextPersist) {
      this.suppressNextPersist = false
      return
    }
    try {
      sessionStorage.setItem(this.storageKey(), JSON.stringify({
        messages: this.messages.filter((message) => !message.transientAi).slice(-80),
        showOptions: this.showOptions,
        context: this.context,
      }))
    } catch (error) {
      console.error('[Ajo] No se pudo conservar la conversación en esta sesión:', error.message)
    }
  }

  clearConversation() {
    this.stopAdvice()
    this.launcherAdvice = []
    this.adviceError = ''
    this.conversationVersion = (this.conversationVersion || 0) + 1
    this.busy = false
    if (this.sessionId) globalThis.sessionStorage?.removeItem(this.storageKey())
    this.messages = [{ id: 'welcome', role: 'assistant', text: '¡Hola! ¿Qué hacemos con tu dinero hoy?', gesture: 'greet' }]
    this.suppressNextPersist = true
    this.showOptions = true
    this.receiptFile = null
    this.context = {}
    this.suggestion = null
    this.suggestionError = ''
    this.suggestionVersion = (this.suggestionVersion || 0) + 1
    this.receiptFlowPending = false
    this.pendingReceiptMessageId = null
    this.opened = false
  }

  resetChat() {
    if (this.busy || !globalThis.confirm('¿Borrar la conversación con Ajo? No se eliminarán tus movimientos ni otros datos financieros.')) return
    this.clearConversation()
    this.open()
    const input = this.renderRoot.querySelector('textarea')
    if (input) input.value = ''
    const receipt = this.renderRoot.querySelector('#ajo-receipt')
    if (receipt) receipt.value = ''
  }

  open() {
    if (!this.analysisEnabled) {
      this.dispatchEvent(new CustomEvent('ajo-open-finance', { bubbles: true, composed: true }))
      return
    }
    this.opened = true
    if (!this.messages.length) this.restoreConversation()
    this.refreshSuggestion()
    this.refreshFinancialCards()
  }

  async refreshSuggestion() {
    const version = this.suggestionVersion = (this.suggestionVersion || 0) + 1
    const sessionId = this.sessionId
    this.suggestionError = ''
    try {
      const { suggestion } = await apiRequest('/api/ajo/suggestion')
      if (version !== this.suggestionVersion || sessionId !== this.sessionId) return
      this.suggestion = suggestion
      if (this.dismissedSuggestion !== suggestion.id) this.dismissedSuggestion = null
      this.requestUpdate()
    } catch (error) {
      if (version === this.suggestionVersion && sessionId === this.sessionId) {
        this.suggestion = null
        this.suggestionError = `No pude consultar la sugerencia: ${error.message}`
      }
    }
  }

  suggestionDismissed() {
    try {
      return localStorage.getItem(`ajo-dismissed:${this.sessionId}`) === this.suggestion?.id
    } catch (error) {
      console.error('[Ajo] No se pudo leer el consejo descartado:', error.message)
      return this.dismissedSuggestion === this.suggestion?.id
    }
  }

  dismissSuggestion() {
    this.dismissedSuggestion = this.suggestion?.id
    try {
      localStorage.setItem(`ajo-dismissed:${this.sessionId}`, this.dismissedSuggestion)
    } catch (error) {
      this.suggestionError = 'El consejo se ocultó, pero el navegador no permitió recordar esta preferencia.'
      console.error('[Ajo] No se pudo recordar el consejo descartado:', error.message)
    }
    this.requestUpdate()
  }

  async runAction(action) {
    if (this.busy) return
    if (action.type === 'navigate') {
      this.dispatchEvent(new CustomEvent('ajo-navigate', { detail: action, bubbles: true, composed: true }))
      this.opened = false
      return
    }
    const extra = { movementId: action.movementId, accountId: action.accountId, view: action.view }
    if (action.resetContext || (action.view && action.view !== this.context.view)) extra.context = { view: action.view || 'individual' }
    await this.sendMessage('', action.type === 'query' ? action.action : action.type, action.label, extra)
  }

  async refreshFinancialCards() {
    const version = this.conversationVersion
    const sessionId = this.sessionId
    const queries = this.messages.filter((message) => message.data?.refreshRequest).slice(-10)
    for (const message of queries) {
      try {
        const data = await apiRequest('/api/ajo', {
          method: 'POST', body: JSON.stringify({ ...message.data.refreshRequest, useGemini: false }),
        })
        if (version !== this.conversationVersion || sessionId !== this.sessionId) return
        this.updateData(message.id, { ...data, refreshRequest: message.data.refreshRequest })
      } catch (error) {
        if (version !== this.conversationVersion || sessionId !== this.sessionId) return
        this.addMessage({ role: 'assistant', text: `No pude actualizar una consulta anterior: ${error.message}`, gesture: 'retry', error: true })
      }
    }
  }

  async financialDataChanged() {
    this.dispatchEvent(new CustomEvent('finance-data-changed', { bubbles: true, composed: true }))
    await Promise.all([this.refreshSuggestion(), this.refreshFinancialCards()])
  }

  addMessage(message) {
    this.messages = [...this.messages, { id: crypto.randomUUID(), ...message }].slice(-80)
  }

  async chooseAction(action) {
    const label = actions.find(([id]) => id === action)?.[2] || 'Continuar'
    if (action === 'receipt') {
      this.receiptFile = null
      this.receiptFlowPending = true
      this.pendingReceiptMessageId = null
      this.renderRoot.querySelector('#ajo-receipt')?.click()
    }
    await this.sendMessage('', action, label)
  }

  async sendText(event) {
    event?.preventDefault()
    const field = this.renderRoot.querySelector('#ajo-message')
    const message = field?.value.trim()
    if (!message || this.busy) return
    field.value = ''
    await this.sendMessage(message)
  }

  async sendMessage(message, action = '', label = '', extra = {}) {
    if (this.busy) return
    const version = this.conversationVersion
    const sessionId = this.sessionId
    this.messages = this.messages.filter((item) => !item.transientAi)
    if (message) this.addMessage({ role: 'user', text: message })
    else if (label) this.addMessage({ role: 'user', text: label })
    this.showOptions = false
    this.busy = true
    this.addMessage({ role: 'assistant', text: 'Ajo está pensando…', gesture: 'thinking', pending: true })
    const pendingId = this.messages.at(-1).id
    try {
      const request = { message, action, context: this.context, useGemini: this.useGemini, ...extra }
      const result = await apiRequest('/api/ajo', {
        method: 'POST',
        body: JSON.stringify(request),
      })
      if (version !== this.conversationVersion || sessionId !== this.sessionId) return
      this.messages = this.messages.filter((item) => item.id !== pendingId)
      if (result.context) this.context = result.context
      if (['balance', 'search', 'spending', 'largest', 'explain', 'afford', 'payments', 'goals', 'debts'].includes(result.intent)) {
        result.refreshRequest = request
      }
      if (['expense', 'payment'].includes(result.intent) && result.drafts?.length) {
        result.drafts = result.drafts.map((draft) => ({ ...draft, requestId: crypto.randomUUID(), status: 'draft' }))
      }
      if (result.intent === 'receipt' && this.receiptFile) this.prepareReceiptDraft(result)
      if (result.intent === 'goal' && result.goal) result.editable = true
      this.addMessage({
        role: 'assistant', text: result.message, gesture: 'greet', data: result,
      })
      if (result.intent === 'receipt' && this.receiptFile) {
        const receiptMessageId = this.messages.at(-1).id
        this.pendingReceiptMessageId = null
        this.receiptFlowPending = false
        await this.recognizeReceipt(receiptMessageId, this.receiptFile)
      }
      if (result.gemini?.status === 'ready') {
        this.addMessage({ role: 'assistant', text: result.gemini.message, gesture: 'greet' })
      } else if (result.gemini?.message) {
        this.addMessage({ role: 'assistant', text: result.gemini.message, gesture: 'retry', transientAi: true })
      }
    } catch (error) {
      if (version !== this.conversationVersion || sessionId !== this.sessionId) return
      this.messages = this.messages.filter((item) => item.id !== pendingId)
      this.addMessage({ role: 'assistant', text: `${error.message} Puedes reintentar o escribir otra pregunta.`, gesture: 'retry', error: true })
    } finally {
      if (version === this.conversationVersion && sessionId === this.sessionId) {
        this.busy = false
        this.renderRoot.querySelector('#ajo-message')?.focus()
      }
    }
  }

  updateDraft(messageId, index, field, event) {
    const value = event.currentTarget.value
    this.messages = this.messages.map((message) => {
      if (message.id !== messageId || !message.data?.drafts) return message
      const drafts = message.data.drafts.map((draft, draftIndex) =>
        draftIndex === index ? { ...draft, [field]: value } : draft)
      return { ...message, data: { ...message.data, drafts } }
    })
  }

  updateData(messageId, data) {
    this.messages = this.messages.map((message) => message.id === messageId ? { ...message, data } : message)
  }

  async confirmExpense(message, index) {
    const draft = message.data.drafts[index]
    if (draft.status !== 'draft' || this.busy) return
    this.busy = true
    try {
      const result = await apiRequest('/api/ajo/confirm-movement', {
        method: 'POST',
        body: JSON.stringify({
          requestId: draft.requestId, amount: draft.amount, date: draft.date,
          originAccountId: draft.originAccountId, categoryId: draft.categoryId,
          description: draft.description, operation: draft.operation,
          destinationAccountId: draft.destinationAccountId,
        }),
      })
      this.updateDraft(message.id, index, 'status', { currentTarget: { value: 'saved' } })
      this.addMessage({
        role: 'assistant',
        text: result.duplicate ? `Este borrador ya estaba guardado (movimiento ${result.id}); no creé otro.` : 'Movimiento guardado. ¡Gracias por llevar tus cuentas al día!',
        gesture: 'celebrate',
      })
      if (message.data.intent === 'receipt' && this.receiptFile) await this.attachReceipt(result.id, this.receiptFile)
      await this.financialDataChanged()
    } catch (error) {
      this.addMessage({ role: 'assistant', text: `No pude guardar el movimiento: ${error.message}`, gesture: 'retry', error: true })
    } finally {
      this.busy = false
    }
  }

  async confirmClassification(message) {
    const data = message.data
    if (this.busy || data.saved || !data.categoryId) return
    this.busy = true
    try {
      await apiRequest('/api/ajo/classify', {
        method: 'POST', body: JSON.stringify({ movementId: data.movement.id, categoryId: data.categoryId, confirm: true }),
      })
      this.updateData(message.id, { ...data, saved: true })
      this.addMessage({ role: 'assistant', text: 'Gasto clasificado. Actualicé la sugerencia y las consultas del chat.', gesture: 'celebrate' })
      await this.financialDataChanged()
    } catch (error) {
      this.addMessage({ role: 'assistant', text: `No pude clasificar el gasto: ${error.message}`, gesture: 'retry', error: true })
    } finally {
      this.busy = false
    }
  }

  async attachReceipt(movementId, file) {
    try {
      await apiRequest(`/api/movements/${movementId}/evidence`, {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) },
      })
      this.receiptFile = null
      this.addMessage({ role: 'assistant', text: 'El ticket quedó asociado como evidencia al movimiento.', gesture: 'celebrate' })
    } catch (error) {
      this.addMessage({ role: 'assistant', text: `El movimiento sí se guardó, pero la evidencia no se adjuntó: ${error.message}. Vuelve a seleccionar el archivo para reintentar.`, gesture: 'retry', error: true })
    }
  }

  async selectReceipt(event) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      this.addMessage({ role: 'assistant', text: 'Selecciona un ticket JPG, PNG o WebP de hasta 5 MB.', gesture: 'thinking', error: true })
      return
    }
    this.receiptFile = file
    if (this.receiptFlowPending) return
    const latest = this.pendingReceiptMessageId
      ? this.messages.find((message) => message.id === this.pendingReceiptMessageId)
      : [...this.messages].reverse().find((message) => message.data?.intent === 'receipt')
    if (!latest) return
    this.pendingReceiptMessageId = null
    await this.recognizeReceipt(latest.id, file)
  }

  prepareReceiptDraft(data, messageId = null) {
    data.drafts = [{
      operation: 'expense', amount: '', description: '', date: today(),
      originAccountId: data.accounts?.length === 1 ? data.accounts[0].id : '',
      categoryId: '', requestId: crypto.randomUUID(), status: 'draft',
    }]
    data.missingFields = []
    data.fileName = this.receiptFile.name
    data.receiptNotice = 'La imagen se procesa únicamente en tu servidor con OCR local; nunca se envía a Gemini.'
    if (messageId) this.updateData(messageId, { ...data })
  }

  async recognizeReceipt(messageId, file) {
    let message = this.messages.find((item) => item.id === messageId)
    if (!message?.data) return
    if (!message.data.drafts?.length) {
      this.prepareReceiptDraft(message.data, messageId)
      message = this.messages.find((item) => item.id === messageId)
    }
    try {
      const result = await apiRequest('/api/ajo/receipt-ocr', {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': file.type },
      })
      const latest = this.messages.find((item) => item.id === messageId)
      if (!latest?.data) return
      const draft = latest.data.drafts[0]
      this.updateData(messageId, {
        ...latest.data,
        receiptNotice: result.message || (result.available
          ? 'Extracción local lista; revisa los campos antes de guardar.'
          : 'OCR local no disponible; completa los campos manualmente.'),
        drafts: [{
          ...draft,
          amount: result.fields?.amount || draft.amount,
          date: result.fields?.date || draft.date,
          description: result.fields?.description || draft.description,
        }],
      })
    } catch (error) {
      const latest = this.messages.find((item) => item.id === messageId)
      if (!latest?.data) return
      this.updateData(messageId, {
        ...latest.data,
        receiptNotice: `No se pudo leer el ticket localmente: ${error.message}. Completa los campos manualmente.`,
      })
    }
  }

  async recalculateGoal(message) {
    const data = message.data
    const text = `Quiero juntar $${data.goal} para ${data.targetDate} y ya tengo $${data.saved || 0}`
    await this.replaceDataFromQuestion(message.id, text, 'goal')
  }

  async replaceDataFromQuestion(messageId, text, action) {
    if (this.busy) return
    this.busy = true
    this.addMessage({ role: 'user', text })
    try {
      const result = await apiRequest('/api/ajo', {
        method: 'POST', body: JSON.stringify({ message: text, action, useGemini: this.useGemini }),
      })
      if (result.goal) {
        result.name = this.messages.find((message) => message.id === messageId)?.data?.name || 'Mi meta'
        result.editable = true
        result.goalDirty = false
      }
      this.updateData(messageId, result)
      this.addMessage({ role: 'assistant', text: result.message, gesture: 'greet' })
    } catch (error) {
      this.addMessage({ role: 'assistant', text: error.message, gesture: 'retry', error: true })
    } finally { this.busy = false }
  }

  async saveGoal(message) {
    const data = message.data
    if (!data.goal || !data.targetDate || this.busy) return
    const perFortnight = Number(data.contributionPerFortnight || data.remaining / data.fortnights)
    const monthlyContribution = (perFortnight * 2).toFixed(2)
    this.busy = true
    try {
      await apiRequest('/api/plans', {
        method: 'POST',
        body: JSON.stringify({
          name: data.name || 'Meta de ahorro de Ajo',
          goal: data.goal,
          startDate: today(),
          unitPeriod: 'mes',
          contribution: monthlyContribution,
          contributionDay: Math.min(Number(data.targetDate.slice(-2)), 31),
          visible: true,
        }),
      })
      this.updateData(message.id, { ...data, isSaved: true })
      this.addMessage({ role: 'assistant', text: `¡Meta guardada! La aportación sugerida es ${money(perFortnight)} por quincena (equivalente mensual ${money(monthlyContribution)}).`, gesture: 'celebrate' })
      await this.financialDataChanged()
    } catch (error) {
      this.addMessage({ role: 'assistant', text: `No pude guardar la meta: ${error.message}`, gesture: 'retry', error: true })
    } finally { this.busy = false }
  }

  async confirmSubscription(message, index) {
    const candidate = message.data.candidates[index]
    if (!candidate || this.busy) return
    this.busy = true
    try {
      await apiRequest('/api/subscriptions', {
        method: 'POST',
        body: JSON.stringify({
          name: candidate.merchant, cost: candidate.amount,
          frequency: candidate.periodicity, type: 'suscripcion', startDate: today(),
          status: 'activa',
        }),
      })
      const candidates = message.data.candidates.map((item, candidateIndex) =>
        candidateIndex === index ? { ...item, saved: true } : item)
      this.updateData(message.id, { ...message.data, candidates })
      this.addMessage({ role: 'assistant', text: `Registré ${candidate.merchant} como suscripción.`, gesture: 'celebrate' })
      await this.financialDataChanged()
    } catch (error) {
      this.addMessage({ role: 'assistant', text: `No pude registrar la suscripción: ${error.message}`, gesture: 'retry', error: true })
    } finally { this.busy = false }
  }

  renderExpense(message) {
    const data = message.data
    if (!data.drafts?.length) {
      return html`<p>${data.missingFields?.includes('account')
        ? 'No tienes cuentas de débito o efectivo disponibles para registrar un gasto.'
        : 'Cuéntame el importe del gasto para preparar el borrador.'}</p>`
    }
    return html`<section class="data-card" aria-label="Borradores de gasto">
      <h3>${data.intent === 'payment' ? `Pago a ${data.accountName}` : `Borradores · ${data.drafts.length}`}</h3>
      ${data.drafts.map((draft, index) => html`<div class="draft-row">
        <strong>${data.intent === 'payment' ? 'Abono a tarjeta' : `Gasto ${index + 1}`}${draft.status === 'saved' ? ' · Guardado' : ''}</strong>
        <label>Comercio o descripción
          <input .value=${draft.description || ''} maxlength="150" ?disabled=${draft.status !== 'draft'}
            @input=${(event) => this.updateDraft(message.id, index, 'description', event)} />
        </label>
        <label>Importe (MXN)
          <input type="number" min="0.01" step="0.01" .value=${draft.amount || ''} ?disabled=${draft.status !== 'draft'}
            @input=${(event) => this.updateDraft(message.id, index, 'amount', event)} />
        </label>
        <label>Fecha
          <input type="date" .value=${draft.date || today()} ?disabled=${draft.status !== 'draft'}
            @input=${(event) => this.updateDraft(message.id, index, 'date', event)} />
        </label>
        ${data.receiptNotice ? html`<small>${data.receiptNotice}</small>` : ''}
        ${data.fileName && !this.receiptFile ? html`<small>La imagen no se conserva al cambiar de pantalla; selecciónala otra vez para adjuntarla al guardar.</small>
          <button class="secondary" type="button" @click=${() => this.renderRoot.querySelector('#ajo-receipt')?.click()}>Volver a seleccionar ticket</button>` : ''}
        <label>Cuenta de pago
          <select .value=${String(draft.originAccountId || '')} ?disabled=${draft.status !== 'draft'}
            @change=${(event) => this.updateDraft(message.id, index, 'originAccountId', event)}>
            <option value="">Elige una cuenta</option>
            ${(data.accounts || []).map((account) => html`<option value=${account.id}>${account.name} · disponible ${money(account.available)}</option>`)}
          </select>
        </label>
        ${data.intent !== 'payment' ? html`<label>Categoría (opcional)
          <select .value=${String(draft.categoryId || '')} ?disabled=${draft.status !== 'draft'}
            @change=${(event) => this.updateDraft(message.id, index, 'categoryId', event)}>
            <option value="">Sin categoría</option>
            ${(data.categories || []).map((category) => html`<option value=${category.id}>${category.name}</option>`)}
          </select>
        </label>` : html`<small>Cambio propuesto: −${money(draft.amount)} en la cuenta de pago; +${money(draft.amount)} de crédito disponible en ${data.accountName}.</small>`}
        ${data.intent === 'receipt' && this.receiptFile ? html`<small>Evidencia pendiente: ${this.receiptFile.name}</small>` : ''}
        <button class="primary" type="button" ?disabled=${this.busy || draft.status === 'saved'
          || !draft.originAccountId || !Number(draft.amount) || !draft.date}
          @click=${() => this.confirmExpense(message, index)}>${draft.status === 'saved' ? 'Guardado' : 'Confirmar y guardar'}</button>
      </div>`)}
    </section>`
  }

  renderData(message) {
    const data = message.data
    if (!data) return ''
    if (['expense', 'receipt', 'payment'].includes(data.intent)) return this.renderExpense(message)
    if (data.intent === 'account-choice') return html`<section class="data-card">
      ${data.accountOptions.map((account) => html`<button class="secondary" type="button" ?disabled=${this.busy}
        @click=${() => this.sendMessage(data.resume.message, data.resume.action, '', { accountId: account.id })}>${account.name}</button>`)}
    </section>`
    if (data.intent === 'classify') return html`<section class="data-card">
      <h3>Clasificar gasto · ${money(data.movement.amount)}</h3>
      <p>${data.movement.accountName} · ${formattedDate(data.movement.date)}</p>
      <label>Categoría propuesta
        <select aria-label="Categoría propuesta" .value=${String(data.categoryId || '')} ?disabled=${data.saved || this.busy}
          @change=${(event) => this.updateData(message.id, { ...data, categoryId: event.currentTarget.value })}>
          <option value="">Elige una categoría</option>
          ${data.categories.map((row) => html`<option value=${row.id}>${row.name}</option>`)}
        </select>
      </label>
      <p>Sin categoría → ${data.categories.find((row) => Number(row.id) === Number(data.categoryId))?.name || 'Pendiente de elegir'}. No se modificará el saldo.</p>
      ${!data.categories.length ? html`<p>No hay categorías de gasto. Agrega una desde Movimiento.</p>` : ''}
      <button class="primary" type="button" ?disabled=${!data.categoryId || this.busy || data.saved}
        @click=${() => this.confirmClassification(message)}>${data.saved ? 'Clasificado' : 'Confirmar clasificación'}</button>
    </section>`
    if (data.intent === 'balance') return html`<section class="data-card">
      <h3>Desglose por cuenta</h3>
      <ul class="summary-list">${data.accounts.map((account) => html`<li><span>${account.name} · ${account.type}</span>
        <strong>${money(account.creditAvailable ?? account.available)}
          ${account.creditAvailable != null ? ' de crédito (no efectivo)' : ''}</strong></li>`)}</ul>
      <p>Disponible en efectivo y débito: ${money(data.available)}${data.available == null ? ` · saldo conocido: ${money(data.knownAvailable)}` : ''}.</p>
      <p>Ahorro apartado en metas (todas): ${money(data.savings)}.</p>
      <p>Deuda de tarjetas: ${money(data.debt)} · Crédito disponible (no efectivo): ${money(data.creditAvailable)}.</p>
      ${data.accounts.map((account) => html`<button class="secondary" type="button"
        @click=${() => this.runAction({ type: 'navigate', target: 'account', label: 'Ver cuenta', accountId: account.id, view: data.view })}>Ver cuenta · ${account.name}</button>`)}
    </section>`
    if (data.intent === 'explain') return html`<section class="data-card">
      <h3>Comparación de quincenas</h3>
      ${data.commentary ? html`<p>${data.commentary}</p>` : ''}
      <ul class="summary-list">
        <li><span>Actual · ${formattedDate(data.periods.current.start)}–${formattedDate(data.periods.current.end)}</span><strong>${money(data.currentTotal)}</strong></li>
        <li><span>Anterior · ${formattedDate(data.periods.previous.start)}–${formattedDate(data.periods.previous.end)}</span><strong>${money(data.previousTotal)}</strong></li>
        ${data.categories.map((category) => html`<li><span>${category.name}</span><strong>${money(category.change)} cambio</strong></li>`)}
      </ul>
      <button class="secondary" type="button" @click=${() => this.updateData(message.id, { ...data, showMovements: !data.showMovements })}>
        ${data.showMovements ? 'Ocultar movimientos' : 'Ver movimientos incluidos'}
      </button>
      ${data.showMovements ? html`<ul class="summary-list">${data.movements.map((item) => html`<li>
        <span>${item.description || item.category} · ${formattedDate(item.date)}</span><strong>${money(item.amount)}</strong>
      </li>`)}</ul>` : ''}
    </section>`
    if (['search', 'spending', 'largest', 'review'].includes(data.intent)) return html`<section class="data-card">
      <h3>Resultados · ${data.movements.length}</h3>
      ${data.review ? html`<h3>Resumen de tus registros</h3><p>${data.review.commentary}</p>
        <p>Ingresos: ${money(data.review.income)} · Gastos: ${money(data.review.expenses)} · Diferencia registrada: ${money(data.review.net)}.</p>` : ''}
      ${data.period ? html`<p>${formattedDate(data.period.start)}–${formattedDate(data.period.end)}</p>` : ''}
      ${data.intent === 'spending' ? html`<p>Total gastado: ${money(data.total)}</p>` : ''}
      ${data.accountOptions?.length ? html`<p>Hay varias cuentas BBVA:</p>
        ${data.accountOptions.map((account) => html`<button class="secondary" type="button"
          @click=${() => this.sendMessage(`Solo las de ${account.name}`)}>${account.name}</button>`)}` : ''}
      ${data.movements.length ? html`<ul class="summary-list">${data.movements.map((item) => html`<li>
        <span>${item.description || item.category} · ${item.originAccount || item.destinationAccount || ''} · ${formattedDate(item.date)}</span>
        <strong>${money(item.amount)}</strong>
      </li>${!item.categoryId && item.canEdit && item.originAccountId && !item.destinationAccountId && !item.planId && !item.loanId && !item.subscriptionId
        ? html`<li><button class="secondary" type="button" ?disabled=${this.busy}
          @click=${() => this.runAction({ type: 'classify', movementId: item.id, label: 'Clasificar gasto' })}>Clasificar gasto</button></li>` : ''}`)}</ul>` : html`<p>Sin resultados con esos filtros.</p>`}
    </section>`
    if (data.intent === 'afford') return !data.period ? '' : html`<section class="data-card">
      <h3>Estimación hasta ${formattedDate(data.period.end)}</h3>
      <p>Periodo: ${formattedDate(data.period.start)}–${formattedDate(data.period.end)}</p>
      ${data.pendingData?.map((pending) => html`<p>${pending}</p>`)}
      <ul class="summary-list">
        ${data.accounts.map((account) => html`<li><span>${account.name}</span><strong>${money(account.available)}</strong></li>`)}
        <li><span>Saldo disponible</span><strong>${money(data.available)}</strong></li>
        <li><span>Apartar</span><strong>−${money(data.setAside)}</strong></li>
        ${data.payments.map((payment) => html`<li><span>Pago pendiente · ${payment.name} · ${formattedDate(payment.dueDate)}</span><strong>−${money(payment.amount)}</strong></li>`)}
        <li><span>Saldo estimado</span><strong>${money(data.estimatedRemaining)}</strong></li>
      </ul>
    </section>`
    if (data.intent === 'payments') return html`<section class="data-card">
      <h3>Pagos registrados</h3>
      ${data.pendingData?.map((pending) => html`<p>${pending}</p>`)}
      ${data.payments.length ? data.payments.map((payment) => html`<div>
        <p>${payment.name} · ${formattedDate(payment.dueDate)} · ${money(payment.amount)}</p>
        ${payment.kind === 'card' && data.view !== 'family' ? html`<button class="secondary" type="button" ?disabled=${this.busy}
          @click=${() => this.runAction({ type: 'payment', accountId: payment.accountId, label: 'Registrar pago' })}>Registrar pago</button>` : ''}
      </div>`) : html`<p>No hay compromisos con fecha en el periodo consultado.</p>`}
    </section>`
    if (data.intent === 'goals') return html`<section class="data-card"><h3>Metas</h3>
      ${data.plans.length ? data.plans.map((plan) => html`<p>${plan.name}: ${money(plan.saved)} de ${money(plan.goal)}.
        ${plan.scheduleEnabled === false ? 'Aportaciones libres, sin programación por fechas.'
          : `Próxima aportación: ${formattedDate(plan.nextContributionDate)} · ${money(plan.contribution)}.`}</p>`) : html`<p>No hay metas registradas.</p>`}
    </section>`
    if (data.intent === 'debts') return html`<section class="data-card"><h3>Deudas y préstamos</h3>
      ${data.accounts.map((account) => html`<p>${account.name}: deuda ${money(account.debt)}.</p>`)}
      ${data.loans.map((loan) => html`<p>${loan.name} · ${loan.type === 'debo' ? 'Yo debo' : 'Me deben'}:
        ${money(loan.remaining)} · ${formattedDate(loan.commitmentDate)}.</p>`)}
    </section>`
    if (data.intent === 'goal' && data.goal) return html`<section class="data-card">
      <h3>Vista previa de tu meta</h3>
      <label>Nombre<input .value=${data.name || 'Mi meta'} @input=${(event) => this.updateData(message.id, { ...data, name: event.currentTarget.value })} /></label>
      <label>Meta total (MXN)<input type="number" min="1" step="0.01" .value=${data.goal}
        @input=${(event) => this.updateData(message.id, { ...data, goal: event.currentTarget.value, goalDirty: true })} /></label>
      <label>Ya tengo (MXN)<input type="number" min="0" step="0.01" .value=${data.saved || '0'}
        @input=${(event) => this.updateData(message.id, { ...data, saved: event.currentTarget.value, goalDirty: true })} /></label>
      <label>Fecha objetivo<input type="date" .value=${data.targetDate}
        @input=${(event) => this.updateData(message.id, { ...data, targetDate: event.currentTarget.value, goalDirty: true })} /></label>
      <p>Faltan ${money(Math.max(0, Number(data.goal) - Number(data.saved || 0)))} · ${data.fortnights} quincena(s) · ${money(data.contributionPerFortnight)} por quincena.</p>
      <button class="secondary" type="button" ?disabled=${this.busy} @click=${() => this.recalculateGoal(message)}>Recalcular</button>
      <small>Al guardarla, el sistema actual registra el equivalente mensual para conservar la proyección existente.</small>
      <button class="primary" type="button" ?disabled=${this.busy || data.isSaved === true || data.goalDirty === true
        || Number(data.goal) <= Number(data.saved || 0)} @click=${() => this.saveGoal(message)}>
        ${data.isSaved === true ? 'Meta guardada' : 'Confirmar y guardar meta'}
      </button>
    </section>`
    if (data.intent === 'subscriptions') return html`<section class="data-card">
      <h3>Cargos recurrentes candidatos</h3>
      ${data.candidates?.length ? data.candidates.map((candidate, index) => html`<div class="draft-row">
        <strong>${candidate.merchant} · ${money(candidate.amount)}</strong>
        <small>${candidate.periodicity} · ${candidate.occurrences} cargos observados</small>
        <button class="primary" type="button" ?disabled=${this.busy || candidate.saved}
          @click=${() => this.confirmSubscription(message, index)}>${candidate.saved ? 'Registrada' : 'Confirmar como suscripción'}</button>
      </div>`) : html`<p>No encontré suficiente historial repetido para sugerir un cargo nuevo.</p>`}
      ${data.subscriptions?.length ? html`<small>Suscripciones ya registradas: ${data.subscriptions.map((item) => item.merchant).join(', ')}.</small>` : ''}
    </section>`
    return ''
  }

  render() {
    return html`
      <button class="launcher" type="button" aria-label="Abrir chat con Ajo" @click=${() => this.open()}>
        <img src=${mascot} alt="" /><span>${this.adviceLoading ? 'Ajo está preparando tus consejos…'
          : this.launcherAdvice?.[this.adviceIndex || 0] || '¿Hacemos cuentas?'}
          ${this.launcherAdvice?.length ? html`<small>Consejo de IA · rota cada 20 s · análisis cada 30 min</small>` : ''}
          ${this.adviceError ? html`<small>Consejos de IA no disponibles · abre el chat</small>` : ''}
        </span>
      </button>
      ${this.opened ? html`<section class="panel" role="dialog" aria-modal="false" aria-labelledby="ajo-title">
        <header class="heading">
          <span class="sprite greet" aria-hidden="true"></span>
          <span class="title"><strong id="ajo-title">Ajo · Tu asistente financiero</strong><small>Tu información se consulta en tu sesión.</small></span>
          <div class="ai-control">
            <label class="ai-toggle"><input type="checkbox" aria-label="Usar IA" .checked=${this.useGemini} ?disabled=${this.busy}
              @change=${this.setAiMode} />Usar IA</label>
            <span class="ai-info"><button type="button" aria-label="Información sobre el uso de IA" aria-describedby="ajo-ai-info">i</button>
              <span id="ajo-ai-info" class="ai-tooltip" role="tooltip">Con IA: los consejos se guardan por 30 minutos y luego se actualizan en Salud Financiera. Solo se envían indicadores generales, nunca importes, identificadores, categorías, fechas, mensajes o tickets. Rotan cada 20 s sin nuevas consultas a Gemini. Sin IA: procesamiento local.</span>
            </span>
          </div>
          <button class="icon-button" type="button" aria-label="Borrar conversación" title="Borrar conversación"
            ?disabled=${this.busy} @click=${this.resetChat}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"></path></svg>
          </button>
          <button class="icon-button" type="button" aria-label="Cerrar chat" @click=${() => { this.opened = false }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"></path></svg>
          </button>
        </header>
        <aside class="suggestion" aria-label="Sugerencia de Ajo">
          ${this.adviceError ? html`<p class="privacy" role="alert">${this.adviceError}
            <button type="button" class="secondary" @click=${this.scheduleAdvice}>Reintentar consejos</button></p>` : ''}
          <label>Consultar
            <select aria-label="Vista de consulta de Ajo" .value=${this.context.view || 'individual'} ?disabled=${this.busy}
              @change=${(event) => this.sendMessage('Mis cuentas', 'balance', '', {
                view: event.currentTarget.value, context: { view: event.currentTarget.value },
              })}>
              <option value="individual">Mis datos</option><option value="family">Familiar · Solo consulta</option>
            </select>
          </label>
          ${this.suggestion && !this.suggestionDismissed() && this.dismissedSuggestion !== this.suggestion.id ? html`
            <details open><summary>Sugerencia de Ajo<span>${this.suggestion.message}</span></summary><div class="advice">
              <small>${this.suggestion.evidence}</small>
              <div class="advice-actions"><button class="secondary" type="button" ?disabled=${this.busy}
                @click=${() => this.runAction(this.suggestion.action)}>${this.suggestion.action.label}</button>
                <button class="secondary dismiss" type="button" @click=${this.dismissSuggestion}>Descartar consejo</button></div>
            </div></details>` : html`<span>Sugerencia de Ajo · ${this.suggestion ? 'Consejo descartado' : 'Consulta pendiente'}</span>`}
          ${this.suggestionError ? html`<p role="alert">${this.suggestionError}</p><button class="secondary" type="button"
            @click=${this.refreshSuggestion}>Reintentar sugerencia</button>` : ''}
        </aside>
        <div class="conversation" role="log" aria-live="polite">
          ${this.messages.map((message) => html`<article class="message ${message.role} ${message.error ? 'error' : ''}">
            ${message.role === 'assistant' ? html`<span class="sprite ${message.gesture || 'greet'}" aria-hidden="true"></span>` : ''}
            <div class="bubble">
              <p>${message.text}</p>
              ${message.data ? this.renderData(message) : ''}
              ${message.data?.actions ? html`<div class="chat-actions">${message.data.actions.map((action) => html`
                <button class="secondary" type="button" ?disabled=${this.busy} @click=${() => this.runAction(action)}>${action.label}</button>
              `)}</div>` : ''}
            </div>
          </article>`)}
          ${this.showOptions ? html`
            <p class="privacy">Privacidad: el chat y los cálculos se procesan en tu servidor. Si seleccionas un ticket, la imagen se procesa allí con OCR local. Si habilitas Gemini, solo recibe una etiqueta general de intención y campos faltantes; nunca el mensaje, importes, cuentas, movimientos, saldos ni tickets.</p>
            <p>${this.useGemini ? 'Opciones con IA · cálculos locales y orientación general de Gemini' : 'Opciones sin IA · procesamiento local'}</p>
            <div class="options" aria-label="Opciones rápidas">${actions.map(([id, icon, label]) => html`<button type="button" ?disabled=${this.busy}
              title=${this.useGemini ? `${label}: datos locales y orientación general de IA` : `${label}: sin enviar datos a Gemini`}
              @click=${() => this.chooseAction(id)}><span aria-hidden="true">${icon}</span>${label}${this.useGemini ? ' · IA' : ''}</button>`)}</div>
          ` : html`<button class="show-options" type="button" @click=${() => { this.showOptions = true }}>Ver opciones</button>`}
        </div>
        <footer class="composer">
          <form @submit=${this.sendText}>
            <textarea id="ajo-message" aria-label="Escribe un mensaje para Ajo" rows="1"
              placeholder="Pregúntame o cuéntame un gasto…"
              @keydown=${(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  event.currentTarget.form.requestSubmit()
                }
              }}></textarea>
            <button class="send" type="submit" aria-label="Enviar mensaje" ?disabled=${this.busy}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"></path></svg>
            </button>
          </form>
          <input id="ajo-receipt" class="hidden-file" type="file" accept="image/jpeg,image/png,image/webp" @change=${this.selectReceipt} />
        </footer>
      </section>` : ''}
    `
  }
}

customElements.define('ajo-chat', AjoChat)
