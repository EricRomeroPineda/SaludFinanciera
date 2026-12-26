import { randomUUID } from 'node:crypto'
import { geminiEnvironmentDiagnostics } from './environment.js'

const endpoint = 'https://generativelanguage.googleapis.com/v1beta'
const fallback = 'Ajo conservó la respuesta local; puedes seguir consultando tus finanzas.'
const knownStatuses = new Set([
  'INVALID_ARGUMENT', 'UNAUTHENTICATED', 'PERMISSION_DENIED', 'NOT_FOUND',
  'RESOURCE_EXHAUSTED', 'FAILED_PRECONDITION', 'UNAVAILABLE', 'INTERNAL', 'DEADLINE_EXCEEDED',
])
const knownReasons = new Set([
  'API_KEY_INVALID', 'API_KEY_EXPIRED', 'API_KEY_NOT_FOUND', 'API_KEY_SERVICE_BLOCKED',
  'API_KEY_HTTP_REFERRER_BLOCKED', 'API_KEY_IP_ADDRESS_BLOCKED', 'API_KEY_ANDROID_APP_BLOCKED',
  'API_KEY_IOS_APP_BLOCKED', 'SERVICE_DISABLED', 'BILLING_DISABLED', 'CONSUMER_INVALID',
  'CREDENTIALS_MISSING', 'ACCESS_TOKEN_EXPIRED', 'ACCESS_TOKEN_TYPE_UNSUPPORTED',
  'ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'IAM_PERMISSION_DENIED', 'RATE_LIMIT_EXCEEDED',
  'QUOTA_EXCEEDED', 'API_KEY_RESTRICTION_VIOLATION',
])

export function geminiConfiguration() {
  const key = process.env.GEMINI_API_KEY?.trim() || ''
  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim().replace(/^models\//, '')
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model)) {
    throw Object.assign(new Error(`GEMINI_MODEL no es válido. Configura únicamente el nombre del modelo, sin URL. ${fallback}`), { statusCode: 502 })
  }
  return { key, model }
}

export function logGeminiConfiguration() {
  let model = 'invalid'
  try { model = geminiConfiguration().model } catch { /* Report configuration without its invalid value. */ }
  console.info('[GEMINI] configuration', JSON.stringify({
    ...geminiEnvironmentDiagnostics(), model, api: 'Developer API v1beta',
    authentication: 'x-goog-api-key',
  }))
}

// Provider messages can echo credentials or prompts. Only recognized structured codes leave this module.
export function safeGeminiError(payload) {
  const error = payload?.error
  const reasons = Array.isArray(error?.details)
    ? [...new Set(error.details.map((detail) => detail?.reason).filter((reason) => knownReasons.has(reason)))] : []
  return {
    status: knownStatuses.has(error?.status) ? error.status : 'UNSPECIFIED',
    reasons,
    unrecognizedReasonPresent: Array.isArray(error?.details)
      && error.details.some((detail) => typeof detail?.reason === 'string' && !knownReasons.has(detail.reason)),
    providerMessagePresent: typeof error?.message === 'string' && Boolean(error.message),
  }
}

export async function generateGeminiContent(prompt, generationConfig, { fetchImpl = globalThis.fetch } = {}) {
  const { key, model } = geminiConfiguration()
  if (!key) return null
  const requestId = randomUUID()
  const started = Date.now()
  let response
  try {
    response = await fetchImpl(`${endpoint}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
  } catch (error) {
    const failure = ['TimeoutError', 'AbortError'].includes(error?.name) ? 'TIMEOUT' : 'NETWORK_ERROR'
    console.error('[GEMINI] generateContent', JSON.stringify({ requestId, model, failure, durationMs: Date.now() - started }))
    throw Object.assign(new Error(`No se pudo conectar con Gemini (${failure}). Referencia: ${requestId}. ${fallback}`), { statusCode: 502 })
  }
  let payload
  try {
    payload = await response.json()
  } catch (error) {
    const failure = ['TimeoutError', 'AbortError'].includes(error?.name) ? 'TIMEOUT' : 'NON_JSON_RESPONSE'
    console.error('[GEMINI] generateContent', JSON.stringify({
      requestId, model, httpStatus: response.status, failure,
    }))
    const message = failure === 'TIMEOUT' ? 'Gemini agotó el tiempo de espera al leer la respuesta'
      : 'Gemini devolvió una respuesta no válida'
    throw Object.assign(new Error(`${message} (HTTP ${response.status}). Referencia: ${requestId}. ${fallback}`), { statusCode: 502 })
  }
  if (!response.ok) {
    const diagnostic = safeGeminiError(payload)
    console.error('[GEMINI] generateContent', JSON.stringify({
      requestId, model, httpStatus: response.status, ...diagnostic, durationMs: Date.now() - started,
    }))
    const invalidKey = diagnostic.reasons.some((reason) => ['API_KEY_INVALID', 'API_KEY_EXPIRED'].includes(reason))
    const messages = {
      400: invalidKey
        ? 'Gemini rechazó la clave de API (HTTP 400). Revisa GEMINI_API_KEY y su vigencia en Google AI Studio.'
        : 'Gemini rechazó la solicitud (HTTP 400). Revisa GEMINI_MODEL, la configuración de generación y las condiciones del proyecto.',
      401: 'Gemini rechazó la autenticación de generateContent (HTTP 401). Revisa la fuente de GEMINI_API_KEY del servicio apps; listar modelos no confirma el acceso a generación.',
      403: 'Gemini denegó el acceso (HTTP 403). Revisa los permisos, las restricciones de la clave y la disponibilidad del servicio para tu proyecto.',
      404: `El modelo «${model}» no se encontró o no está disponible para tu clave (HTTP 404). Revisa GEMINI_MODEL y su compatibilidad con generateContent.`,
      429: 'Gemini alcanzó su cuota o límite de solicitudes (HTTP 429). Revisa la cuota del proyecto o inténtalo más tarde.',
    }
    throw Object.assign(new Error(`${messages[response.status] || `Gemini no está disponible (HTTP ${response.status}).`} Referencia: ${requestId}. ${fallback}`), { statusCode: 502 })
  }
  const parts = payload?.candidates?.[0]?.content?.parts
  const text = Array.isArray(parts) ? parts.filter((part) => typeof part?.text === 'string' && !part.thought)
    .map((part) => part.text).join(' ').trim() : ''
  if (!text) {
    console.error('[GEMINI] generateContent', JSON.stringify({
      requestId, model, httpStatus: response.status, failure: 'EMPTY_GENERATION',
      blocked: Boolean(payload?.promptFeedback?.blockReason),
    }))
    throw Object.assign(new Error(`Gemini devolvió una respuesta vacía. Referencia: ${requestId}. ${fallback}`), { statusCode: 502 })
  }
  console.info('[GEMINI] generateContent', JSON.stringify({
    requestId, model, httpStatus: response.status, result: 'ready', durationMs: Date.now() - started,
  }))
  return text
}
