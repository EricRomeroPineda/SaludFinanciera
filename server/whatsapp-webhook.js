import { timingSafeEqual } from 'node:crypto'
import { pool } from './db.js'

export function whatsAppReceiptStatus(status) {
  return { SERVER_ACK: 1, DELIVERY_ACK: 2, READ: 3, PLAYED: 3,
    2: 1, 3: 2, 4: 3, 5: 3 }[status] || null
}

export async function handleWhatsAppWebhook(request, response, url, { readJson, sendJson }) {
  if (url.pathname !== '/api/whatsapp/webhook' || request.method !== 'POST') return false
  const expected = process.env.WHATSAPP_WEBHOOK_SECRET
  const supplied = request.headers['x-whatsapp-webhook-secret']
  if (!expected || expected.length < 32 || typeof supplied !== 'string'
    || Buffer.byteLength(supplied) !== Buffer.byteLength(expected)
    || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    sendJson(response, 401, { error: 'Webhook no autorizado.' })
    return true
  }
  const body = await readJson(request)
  if (body.instance !== process.env.WHATSAPP_INSTANCE) {
    sendJson(response, 400, { error: 'Instancia de WhatsApp incorrecta.' })
    return true
  }
  if (!['messages.update', 'MESSAGES_UPDATE'].includes(body.event)) {
    sendJson(response, 200, { ok: true, ignored: true })
    return true
  }
  const updates = Array.isArray(body.data) ? body.data : [body.data]
  for (const update of updates) {
    const id = update?.key?.id || update?.keyId
    const status = whatsAppReceiptStatus(update?.status || update?.update?.status)
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || !status) {
      throw Object.assign(new Error('Confirmación de WhatsApp no válida.'), { statusCode: 400 })
    }
    await pool.execute(
      `INSERT INTO whatsapp_confirmacion (id_mensaje, estado) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE estado = GREATEST(estado, VALUES(estado))`, [id, status],
    )
  }
  sendJson(response, 200, { ok: true })
  return true
}
