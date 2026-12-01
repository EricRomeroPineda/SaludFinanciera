import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EditorDialogController } from './editor-dialog.js'

test('native modal lifecycle opens once after rendering, focuses input, blocks Escape while saving and restores trigger', async () => {
  let shows = 0, closes = 0, inputFocus = 0, triggerFocus = 0, prevented = 0
  const dialog = {
    open: false,
    showModal() { this.open = true; shows++ },
    close() { this.open = false; closes++ },
    querySelector: () => ({ focus() { inputFocus++ } }),
  }
  const host = {
    addController() {}, requestUpdate() {}, actionHelp: { hide() {} },
    updateComplete: Promise.resolve(), renderRoot: { querySelector: () => dialog },
  }
  const controller = new EditorDialogController(host)
  controller.open({ currentTarget: { isConnected: true, focus() { triggerFocus++ } } })
  assert.equal(shows, 0, 'showModal waits for Lit to mount the dialog')
  controller.hostUpdated()
  controller.hostUpdated()
  assert.equal(shows, 1)
  assert.equal(inputFocus, 1, 'polling must never steal focus')
  host.busy = true
  const escape = { preventDefault() { prevented++ } }
  controller.close(escape)
  assert.equal(controller.active, true)
  host.busy = false
  controller.close(escape)
  controller.hostUpdated()
  await host.updateComplete
  assert.equal(prevented, 2)
  assert.equal(controller.active, false)
  assert.equal(closes, 1)
  assert.equal(triggerFocus, 1)
})
