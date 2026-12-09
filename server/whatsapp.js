export function whatsAppConfigured() {
  return process.env.WHATSAPP_ENABLED === 'true'
    && Boolean(process.env.WHATSAPP_API_URL && process.env.WHATSAPP_INSTANCE && process.env.WHATSAPP_API_KEY)
}

export async function sendWhatsAppText(number, text) {
  if (!whatsAppConfigured()) throw new Error('WhatsApp no está habilitado en el servidor.')
  const url = new URL(process.env.WHATSAPP_API_URL)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('La dirección de Evolution API no es válida.')
  }
  url.pathname = `${url.pathname.replace(/\/$/, '')}/message/sendText/${encodeURIComponent(process.env.WHATSAPP_INSTANCE)}`
  url.search = ''
  url.hash = ''
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: process.env.WHATSAPP_API_KEY },
      body: JSON.stringify({ number, text }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
  } catch {
    throw new Error('No se pudo confirmar el envío de WhatsApp. Revisa la conexión de Evolution API.')
  }
  if (!response.ok) throw new Error(`Evolution API rechazó el mensaje (HTTP ${response.status}).`)
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('Evolution API no devolvió una confirmación válida del mensaje.')
  }
  if (typeof payload?.key?.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(payload.key.id)) {
    throw new Error('Evolution API no confirmó la aceptación del mensaje.')
  }
  return { messageId: payload.key.id }
}
