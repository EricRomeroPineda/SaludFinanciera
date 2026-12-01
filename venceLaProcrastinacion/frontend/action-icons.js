import { css, html, svg } from 'lit'

const paths = {
  edit: svg`<path d="m15 4 5 5M4 20l5-1L20 8a3.5 3.5 0 0 0-5-5L4 14z" />`,
  trash: svg`<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />`,
  play: svg`<path d="m8 4 13 8-13 8z" />`,
  pause: svg`<path d="M7 4h3v16H7zm7 0h3v16h-3z" />`,
  stop: svg`<path d="M5 5h14v14H5z" />`,
  save: svg`<path d="M4 3h13l4 4v14H3V3zm3 0v6h9V3M7 21v-8h10v8" />`,
  check: svg`<path d="m4 12 5 5L20 6" />`,
  x: svg`<path d="m6 6 12 12M6 18 18 6" />`,
  plus: svg`<path d="M12 4v16M4 12h16" />`,
  eye: svg`<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />`,
  flag: svg`<path d="M5 22V3h15l-3 5 3 5H5" />`,
  shop: svg`<path d="M3 9 5 3h14l2 6M3 9v3a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V9zM5 15v6h14v-6M10 21v-5h4v5" />`,
  retry: svg`<path d="M20 5v6h-6M20 11a8 8 0 1 0-2 7" />`,
  calendar: svg`<path d="M4 5h16v16H4zM8 3v4m8-4v4M4 11h16" />`,
  left: svg`<path d="m10 5-7 7 7 7M3 12h18" />`,
  right: svg`<path d="m14 5 7 7-7 7M3 12h18" />`,
  up: svg`<path d="m5 10 7-7 7 7M12 3v18" />`,
  down: svg`<path d="m5 14 7 7 7-7M12 3v18" />`,
  collapse: svg`<path d="m6 15 6-6 6 6" />`,
  expand: svg`<path d="m6 9 6 6 6-6" />`,
  help: svg`<circle cx="12" cy="12" r="9" /><path d="M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3h.01" />`,
}

export function actionIcon(name) {
  return html`<svg class="action-icon" data-icon=${name} viewBox="0 0 24 24"
    aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`
}

export function actionButtonContent(name, label) {
  return html`${actionIcon(name)}<span class="action-label">${label}</span>`
}

export function actionHelpRegion() {
  return html`<div id="action-help" class="action-help" role="status" aria-live="polite" popover="manual" hidden></div>`
}

// Delegation also covers slotted controls without changing their click/drag handlers.
export class ActionHelpController {
  constructor(host) {
    this.host = host
    this.focused = null
    this.hovered = null
    host.addController(this)
    for (const type of ['focusin', 'focusout', 'pointerover', 'pointerout', 'click', 'keydown']) {
      host.addEventListener(type, (event) => this.handle(event))
    }
    this.dismiss = () => this.hide()
  }

  hostConnected() {
    globalThis.addEventListener?.('resize', this.dismiss)
    globalThis.addEventListener?.('scroll', this.dismiss, true)
  }

  hostDisconnected() {
    globalThis.removeEventListener?.('resize', this.dismiss)
    globalThis.removeEventListener?.('scroll', this.dismiss, true)
    this.focused = this.hovered = null
    this.hide()
  }

  hostUpdated() {
    if (!this.current) return
    if (!this.current.isConnected || this.current.disabled) {
      // Keep the explanation of a touch selection readable even if its action replaces the button.
      if (this.selected) this.current = null
      else this.hide()
    } else this.show(this.current)
  }

  handle(event) {
    const button = event.composedPath().find((node) => node.matches?.('button[data-action-help]'))
    // Nested Momentum components manage their own help region.
    if (button && button.getRootNode() !== this.host.renderRoot) return
    if (event.type === 'keydown') {
      if (event.key === 'Escape') this.hide()
      return
    }
    if (!button) {
      if (event.type === 'pointerover' && event.target.id === 'action-help') clearTimeout(this.hideTimer)
      if (event.type === 'pointerout' && event.target.id === 'action-help' && !this.focused) this.hideSoon()
      if (event.type === 'focusin' || event.type === 'click') {
        this.focused = this.hovered = null
        this.hide()
      }
      return
    }
    clearTimeout(this.hideTimer)
    if (event.type === 'focusout') this.focused = null
    else if (event.type === 'pointerout') {
      if (button.contains(event.relatedTarget) || event.relatedTarget?.id === 'action-help') return
      this.hovered = null
    } else {
      if (event.type === 'focusin') this.focused = button
      if (event.type === 'pointerover') this.hovered = button
      this.selected = event.type === 'click'
      this.show(button)
      return
    }
    const remaining = this.focused || this.hovered
    if (remaining) this.show(remaining)
    else this.hideSoon()
  }

  hideSoon() {
    this.hideTimer = setTimeout(() => this.hide(), 150)
  }

  show(button) {
    const region = this.host.renderRoot?.querySelector?.('#action-help')
    if (!region || button.disabled) return
    this.current = button
    if (region.textContent !== button.title) region.textContent = button.title
    region.hidden = false
    if (region.showPopover && !region.matches(':popover-open')) region.showPopover()
    const anchor = button.getBoundingClientRect()
    const bounds = region.getBoundingClientRect()
    const gap = 8
    const width = document.documentElement.clientWidth
    const height = document.documentElement.clientHeight
    region.style.left = `${Math.max(gap, Math.min(anchor.left, width - bounds.width - gap))}px`
    region.style.top = `${Math.max(gap, Math.min(
      anchor.bottom + bounds.height + gap <= height ? anchor.bottom + gap : anchor.top - bounds.height - gap,
      height - bounds.height - gap,
    ))}px`
  }

  hide() {
    clearTimeout(this.hideTimer)
    const region = this.host.renderRoot?.querySelector?.('#action-help')
    if (region?.matches(':popover-open')) region.hidePopover()
    if (region) region.hidden = true
    this.current = null
    this.selected = false
  }
}

export const actionIconStyles = css`
  .action-icon { display: inline-block; width: 20px; height: 20px; margin-inline-end: 6px; vertical-align: middle; flex-shrink: 0; }
  button[data-action-help] { width: 44px; min-width: 44px; height: 44px; padding: 10px; }
  button[data-action-help] .action-icon { display: block; margin: 0; }
  .action-label { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
  .action-help { position: fixed; inset: auto; margin: 0; width: max-content; max-width: min(32rem, calc(100vw - 16px)); max-height: calc(100dvh - 16px); overflow: auto; overflow-wrap: anywhere; padding: 10px 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; line-height: 1.5; z-index: 1000; }
  .action-help[hidden] { display: none; }
  button svg, button svg * { pointer-events: none; }
  button.action-edit { color: var(--momentum-edit, light-dark(#705200, #ffe082)); }
  button.action-delete { color: var(--momentum-delete, light-dark(#982f2b, #ffc9c4)); }
`
