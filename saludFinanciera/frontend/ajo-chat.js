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
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(value || 0))
}

function formattedDate(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' }).format(new Date(`${value}T12:00:00`))
}

export class AjoChat extends LitElement {
  static properties = {
    sessionId: { type: Number },
    opened: { state: true },
    messages: { state: true },
    busy: { state: true },
    showOptions: { state: true },
    useGemini: { state: true },
    receiptFile: { state: true },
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
    .panel {
      position: fixed; z-index: 30; right: max(20px, env(safe-area-inset-right));
      bottom: calc(max(20px, env(safe-area-inset-bottom)) + 78px); display: grid;
      grid-template-rows: auto minmax(0, 1fr) auto; width: min(420px, calc(100vw - 32px));
      height: min(690px, calc(100dvh - 122px)); overflow: hidden;
      border: 1px solid var(--ajo-line); border-radius: 18px; background: var(--ajo-panel);
      color: var(--ajo-ink); box-shadow: 0 18px 60px #0003;
    }
    .heading { display: flex; align-items: center; gap: 11px; padding: 13px 15px; border-bottom: 1px solid var(--ajo-line); }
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
    .draft-row label { display: grid; gap: 3px; color: var(--ajo-muted); font-size: 10px; }
    .draft-row input, .draft-row select { width: 100%; min-width: 0; min-height: 35px; padding: 6px 8px;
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
    @media (max-width: 650px) {
      .launcher { right: 12px; min-height: 58px; padding: 6px 14px 6px 6px; font-size: 12px; }
      .launcher img { width: 44px; height: 44px; }
      .launcher { bottom: max(68px, calc(56px + env(safe-area-inset-bottom))); }
      .panel { right: 8px; bottom: calc(max(68px, calc(56px + env(safe-area-inset-bottom))) + 68px);
        width: calc(100vw - 16px); height: min(72dvh, calc(100dvh - 150px), 640px); border-radius: 15px; }
      .conversation { padding: 11px; }
      .options { gap: 6px; }
      .options button { padding: 8px 6px; font-size: 10px; }
    }
    @media (prefers-reduced-motion: reduce) { .launcher { transition: none; } }
  `

  constructor() {
    super()
    this.sessionId = null
    this.opened = false
    this.messages = []
    this.busy = false
    this.showOptions = true
    this.useGemini = false
    this.receiptFile = null
    this.onKeydown = (event) => {
      if (event.key === 'Escape' && this.opened) {
        event.stopPropagation()
        this.opened = false
      }
    }
  }

  updated(changed) {
    if (changed.has('sessionId') && this.sessionId) this.restoreConversation()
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
    window.removeEventListener('keydown', this.onKeydown)
  }

  storageKey() { return `ajo-conversation:${this.sessionId}` }

  restoreConversation() {
    this.messages = []
    try {
      const saved = sessionStorage.getItem(this.storageKey())
      const parsed = saved ? JSON.parse(saved) : null
      if (Array.isArray(parsed?.messages)) {
        this.messages = parsed.messages.slice(-80)
        this.showOptions = parsed.showOptions !== false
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
        messages: this.messages.slice(-80),
        showOptions: this.showOptions,
      }))
    } catch (error) {
      console.error('[Ajo] No se pudo conservar la conversación en esta sesión:', error.message)
    }
  }

  clearConversation() {
    if (this.sessionId) globalThis.sessionStorage?.removeItem(this.storageKey())
    this.messages = [{ id: 'welcome', role: 'assistant', text: '¡Hola! ¿Qué hacemos con tu dinero hoy?', gesture: 'greet' }]
    this.suppressNextPersist = true
    this.showOptions = true
    this.receiptFile = null
    this.receiptFlowPending = false
    this.pendingReceiptMessageId = null
    this.opened = false
  }

  open() {
    this.opened = true
    if (!this.messages.length) this.restoreConversation()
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

  async sendMessage(message, action = '', label = '') {
    if (this.busy) return
    if (message) this.addMessage({ role: 'user', text: message })
    else if (label) this.addMessage({ role: 'user', text: label })
    this.showOptions = false
    this.busy = true
    this.addMessage({ role: 'assistant', text: 'Ajo está pensando…', gesture: 'thinking', pending: true })
    const pendingId = this.messages.at(-1).id
    try {
      const result = await apiRequest('/api/ajo', {
        method: 'POST',
        body: JSON.stringify({ message, action, useGemini: this.useGemini }),
      })
      this.messages = this.messages.filter((item) => item.id !== pendingId)
      if (result.intent === 'expense' && result.drafts?.length) {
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
        this.addMessage({ role: 'assistant', text: result.gemini.message, gesture: 'greet' })
      }
    } catch (error) {
      this.messages = this.messages.filter((item) => item.id !== pendingId)
      this.addMessage({ role: 'assistant', text: `${error.message} Puedes reintentar o escribir otra pregunta.`, gesture: 'retry', error: true })
    } finally {
      this.busy = false
      this.renderRoot.querySelector('#ajo-message')?.focus()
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
          description: draft.description,
        }),
      })
      this.updateDraft(message.id, index, 'status', { currentTarget: { value: 'saved' } })
      this.addMessage({
        role: 'assistant',
        text: result.duplicate ? `Este borrador ya estaba guardado (movimiento ${result.id}); no creé otro.` : 'Gasto guardado. ¡Gracias por llevar tus cuentas al día!',
        gesture: 'celebrate',
      })
      if (this.receiptFile) await this.attachReceipt(result.id, this.receiptFile)
    } catch (error) {
      this.addMessage({ role: 'assistant', text: `No pude guardar el movimiento: ${error.message}`, gesture: 'retry', error: true })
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
      <h3>Borradores · ${data.drafts.length}</h3>
      ${data.drafts.map((draft, index) => html`<div class="draft-row">
        <strong>Gasto ${index + 1}${draft.status === 'saved' ? ' · Guardado' : ''}</strong>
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
        <label>Categoría (opcional)
          <select .value=${String(draft.categoryId || '')} ?disabled=${draft.status !== 'draft'}
            @change=${(event) => this.updateDraft(message.id, index, 'categoryId', event)}>
            <option value="">Sin categoría</option>
            ${(data.categories || []).map((category) => html`<option value=${category.id}>${category.name}</option>`)}
          </select>
        </label>
        ${this.receiptFile ? html`<small>Evidencia pendiente: ${this.receiptFile.name}</small>` : ''}
        <button class="primary" type="button" ?disabled=${this.busy || draft.status === 'saved'
          || !draft.originAccountId || !Number(draft.amount) || !draft.date}
          @click=${() => this.confirmExpense(message, index)}>${draft.status === 'saved' ? 'Guardado' : 'Confirmar y guardar'}</button>
      </div>`)}
    </section>`
  }

  renderData(message) {
    const data = message.data
    if (!data) return ''
    if (data.intent === 'expense' || data.intent === 'receipt') return this.renderExpense(message)
    if (data.intent === 'explain') return html`<section class="data-card">
      <h3>Comparación de quincenas</h3>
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
    if (data.intent === 'search') return html`<section class="data-card">
      <h3>Resultados · ${data.movements.length}</h3>
      ${data.accountOptions?.length ? html`<p>Hay varias cuentas BBVA:</p>
        ${data.accountOptions.map((account) => html`<button class="secondary" type="button"
          @click=${() => this.sendMessage(`Solo las de ${account.name}`)}>${account.name}</button>`)}` : ''}
      ${data.movements.length ? html`<ul class="summary-list">${data.movements.map((item) => html`<li>
        <span>${item.description || item.category} · ${item.originAccount || item.destinationAccount || ''} · ${formattedDate(item.date)}</span>
        <strong>${money(item.amount)}</strong>
      </li>`)}</ul>` : html`<p>Sin resultados con esos filtros.</p>`}
    </section>`
    if (data.intent === 'afford') return data.estimatedRemaining == null ? '' : html`<section class="data-card">
      <h3>Estimación hasta ${formattedDate(data.period.end)}</h3>
      <ul class="summary-list">
        <li><span>Saldo disponible</span><strong>${money(data.available)}</strong></li>
        <li><span>Apartar</span><strong>−${money(data.setAside)}</strong></li>
        ${data.payments.map((payment) => html`<li><span>Pago pendiente · ${payment.name} · ${formattedDate(payment.dueDate)}</span><strong>−${money(payment.amount)}</strong></li>`)}
        <li><span>Saldo estimado</span><strong>${money(data.estimatedRemaining)}</strong></li>
      </ul>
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
        <img src=${mascot} alt="" /><span>¿Hacemos cuentas?</span>
      </button>
      ${this.opened ? html`<section class="panel" role="dialog" aria-modal="false" aria-labelledby="ajo-title">
        <header class="heading">
          <span class="sprite greet" aria-hidden="true"></span>
          <span class="title"><strong id="ajo-title">Ajo · Tu asistente financiero</strong><small>Tu información se consulta en tu sesión.</small></span>
          <button class="icon-button" type="button" aria-label="Cerrar chat" @click=${() => { this.opened = false }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"></path></svg>
          </button>
        </header>
        <div class="conversation" role="log" aria-live="polite">
          ${this.messages.map((message) => html`<article class="message ${message.role} ${message.error ? 'error' : ''}">
            ${message.role === 'assistant' ? html`<span class="sprite ${message.gesture || 'greet'}" aria-hidden="true"></span>` : ''}
            <div class="bubble">
              <p>${message.text}</p>
              ${message.data ? this.renderData(message) : ''}
            </div>
          </article>`)}
          ${this.showOptions ? html`
            <p class="privacy">Privacidad: el chat y los cálculos se procesan en tu servidor. Si seleccionas un ticket, la imagen se procesa allí con OCR local. Si habilitas Gemini, solo recibe una etiqueta general de intención y campos faltantes; nunca el mensaje, importes, cuentas, movimientos, saldos ni tickets.</p>
            <label class="ai-toggle"><input type="checkbox" .checked=${this.useGemini}
              @change=${(event) => { this.useGemini = event.currentTarget.checked }} />
              <span>Permitir orientación general de Gemini con etiquetas no personales (GEMINI_API_KEY opcional).</span></label>
            <div class="options" aria-label="Opciones rápidas">${actions.map(([id, icon, label]) => html`<button type="button" ?disabled=${this.busy}
              @click=${() => this.chooseAction(id)}><span aria-hidden="true">${icon}</span>${label}</button>`)}</div>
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
