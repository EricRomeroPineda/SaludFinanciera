import { css } from 'lit'

// Keep one native dialog mounted per host; polling must not reopen it or steal focus.
export class EditorDialogController {
  constructor(host) {
    this.host = host
    this.active = false
    host.addController(this)
  }

  open(event) {
    this.trigger = event?.currentTarget
    this.active = true
    this.host.actionHelp.hide()
    this.host.requestUpdate()
  }

  hostUpdated() {
    const dialog = this.host.renderRoot?.querySelector('#editor-dialog')
    if (dialog?.isConnected === false) return
    if (this.active && dialog && !dialog.open) {
      dialog.showModal()
      dialog.querySelector('input')?.focus()
    } else if (!this.active && dialog?.open) dialog.close()
  }

  hostDisconnected() {
    this.active = false
    this.trigger = null
    const dialog = this.host.renderRoot?.querySelector('#editor-dialog')
    if (dialog?.open) dialog.close()
  }

  close(event, force = false) {
    event?.preventDefault()
    if (!force && this.host.busy) return
    this.active = false
    this.host.actionHelp.hide()
    this.host.requestUpdate()
    this.host.updateComplete.then(() => {
      if (!this.active && this.trigger?.isConnected) this.trigger.focus()
    })
  }
}

export const editorDialogStyles = css`
  dialog { width: min(520px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); overflow: auto; padding: 24px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); color: var(--ink); }
  dialog::backdrop { background: rgb(0 0 0 / .5); }
  .dialog-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .dialog-heading h2 { margin: 0; }
`
