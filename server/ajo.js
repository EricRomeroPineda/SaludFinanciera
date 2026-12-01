import { spawn } from 'node:child_process'
import { getMonthlyRating } from './ajo-rating.js'
import { cachedAdvice } from './ajo-advice-cache.js'
import { pool } from './db.js'
import { readImage } from './evidence.js'
import { saveMovementInTransaction, classifyExpense } from '../saludFinanciera/server/movements.js'
import { getAjoGeminiContext, processAjoMessage } from '../saludFinanciera/server/ajo-service.js'
import { getAjoSuggestion, answerAjoFinance, loadAjoSnapshot, compareAjoFortnights } from '../saludFinanciera/server/ajo-finance.js'

function invalid(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode })
}

function validDate(year, month, day) {
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    : ''
}

export function extractReceiptFields(text) {
  const source = String(text || '')
  const total = /\b(?:total(?:\s+a\s+pagar)?|importe(?:\s+total)?)\s*[:$]?\s*(?:mxn\s*)?\$?\s*([\d,]+(?:\.\d{1,2})?)/i.exec(source)
  const dateMatch = /\b(0?[1-9]|[12]\d|3[01])[/.-](0?[1-9]|1[0-2])[/.-]((?:20)?\d{2})\b/.exec(source)
  const date = dateMatch
    ? validDate(Number(dateMatch[3].length === 2 ? `20${dateMatch[3]}` : dateMatch[3]), Number(dateMatch[2]), Number(dateMatch[1]))
    : ''
  const description = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).find((line) =>
    !/\b(total|subtotal|iva|cambio|efectivo|tarjeta|fecha|hora|folio|rfc|ticket|caja)\b/i.test(line)
    && !/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/.test(line)
    && !/\$?\s*\d[\d,]*(?:\.\d{1,2})?/.test(line),
  ) || ''
  return {
    amount: total ? total[1].replaceAll(',', '') : '',
    date,
    description: description.slice(0, 100),
  }
}

function runLocalOcr(image) {
  return new Promise((resolve, reject) => {
    const command = process.env.TESSERACT_CMD || 'tesseract'
    const child = spawn(command, ['stdin', 'stdout', '-l', 'spa+eng'], { stdio: ['pipe', 'pipe', 'pipe'] })
    let output = ''
    let details = ''
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      callback(value)
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(reject, Object.assign(new Error('El reconocimiento local del ticket tardó demasiado.'), { statusCode: 503 }))
    }, 20000)
    child.stdout.on('data', (chunk) => {
      output += chunk.toString('utf8')
      if (output.length > 1_000_000) {
        child.kill('SIGKILL')
        finish(reject, Object.assign(new Error('El texto reconocido excede el límite permitido.'), { statusCode: 413 }))
      }
    })
    child.stderr.on('data', (chunk) => { details = `${details}${chunk}`.slice(-5000) })
    child.once('error', (error) => {
      if (error.code === 'ENOENT') {
        finish(resolve, {
          available: false,
          message: 'Tesseract no está instalado en el servidor; instala Tesseract OCR con los datos de idioma español para extraer el ticket localmente.',
        })
      } else {
        finish(reject, Object.assign(new Error('No se pudo iniciar el reconocimiento local del ticket.'), { statusCode: 503 }))
      }
    })
    child.once('close', (code) => {
      if (code === 0) {
        finish(resolve, { available: true, fields: extractReceiptFields(output) })
      } else if (/failed loading language|error opening data file/i.test(details)) {
        finish(resolve, {
          available: false,
          message: 'Tesseract está instalado, pero no encuentra el idioma español; instala los datos spa para completar la extracción local.',
        })
      } else {
        finish(resolve, {
          available: true,
          fields: extractReceiptFields(output),
          message: 'No pude reconocer todos los datos del ticket; revisa y completa el borrador.',
        })
      }
    })
    child.stdin.once('error', (error) => {
      if (!settled) finish(reject, Object.assign(new Error('No se pudo procesar la imagen del ticket localmente.'), { statusCode: 503, cause: error }))
    })
    child.stdin.end(image)
  })
}

async function geminiGuidance(context) {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) {
    return { status: 'unconfigured', message: 'GEMINI_API_KEY no está configurada; Ajo respondió con el procesamiento local.' }
  }
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim().replace(/^models\//, '')
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model)) {
    throw invalid('GEMINI_MODEL no es válido. Configura únicamente el nombre del modelo, sin URL. Ajo respondió localmente.', 502)
  }
  let prompt = context.indicators
    ? `Escribe exactamente tres consejos breves en español, uno por línea, sin numeración, máximo 90 caracteres cada uno, para un asistente financiero llamado Ajo. Basate exclusivamente en estas señales generales: ${JSON.stringify(context.indicators)}. Son registros incompletos, no la situación financiera completa. Usa tono amable y prudente; no afirmes "vas muy bien" sin evidencia ni inventes importes, categorías, fechas o datos personales. No digas "ingresos pendientes": la ausencia de ingresos registrados no significa que no haya movimientos ni que falte un cobro. Si solo hay gastos, comenta sobre esos gastos y aclara que no puedes comparar contra ingresos registrados; no pidas registrar ingresos ficticios ni concluyas que gasta demasiado. No saludes ni simules estar observando en tiempo real.`
    : `Da un único consejo educativo de máximo dos frases para la intención "${context.intent}". No saludes, no te presentes ni preguntes qué tema explicar: la consulta ya está resuelta por el servidor. Campos generales pendientes: ${context.missingFields.join(', ') || 'ninguno'}. ${['explain', 'review'].includes(context.intent) ? 'El servidor ya muestra las fechas y el resumen real: agrega un consejo general para revisar el gasto durante ese periodo, sin afirmar conocer sus resultados.' : ''} No inventes importes ni fechas, no solicites datos personales y no des asesoría financiera personalizada.`
  if (context.indicators) prompt += ' Cada línea debe aportar algo distinto: 1) opinión sobre el gasto frente a los ingresos registrados, 2) acción concreta para el resto del mes, 3) hábito preventivo para el siguiente mes. Usa savingsMargin para distinguir margen amplio, ajustado o déficit, solo cuando hay ingresos registrados. Si solo hay gastos, recomienda un límite para futuras compras sin afirmar déficit. Si no hay historial, NO centres el consejo en esa ausencia: analiza el mes disponible. Evita frases vacías como "tus gastos son visibles", "revisa tus movimientos", "conoce tus hábitos" o "falta historial". No pidas clasificar ni completar registros. No repitas ideas entre líneas.'
  if (context.indicators) prompt += context.indicators.records === 'present'
    ? ' Hay movimientos suficientes para emitir un análisis parcial AHORA. Está prohibido pedir información, hacer preguntas al usuario o solicitar registrar ingresos, gastos, categorías, fechas o historial. No condiciones el análisis a completar datos ni conviertas los faltantes en el tema del mensaje. Trabaja exclusivamente con las señales disponibles; expresa conclusiones como relativas a lo registrado, no a toda su situación real.'
    : ' No hay movimientos ni en el mes actual ni en el anterior. Solo en este caso puedes sugerir registrar el primer movimiento para obtener un análisis; no inventes una evaluación.'
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: context.indicators ? 1024 : 100, temperature: 0.3 },
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    let badRequestMessage = 'Gemini rechazó la solicitud (HTTP 400). Revisa que GEMINI_MODEL admita generateContent y esta configuración de generación; verifica también GEMINI_API_KEY y las condiciones de uso del proyecto.'
    if (response.status === 400 && response.headers.get('content-type')?.includes('application/json')) {
      const payload = await response.json()
      const reasons = Array.isArray(payload.error?.details)
        ? payload.error.details.map((detail) => detail?.reason) : []
      if (reasons.includes('API_KEY_INVALID') || reasons.includes('API_KEY_EXPIRED')) {
        badRequestMessage = 'Gemini rechazó la clave de API (HTTP 400). Reemplaza GEMINI_API_KEY por una clave vigente de Google AI Studio y reinicia el backend.'
      }
    }
    const messages = {
      400: badRequestMessage,
      401: 'Gemini rechazó la autenticación (HTTP 401). Revisa GEMINI_API_KEY en el servidor y reinicia el backend.',
      403: 'Gemini denegó el acceso (HTTP 403). Revisa los permisos, las restricciones de la clave y la disponibilidad del servicio para tu proyecto.',
      404: `El modelo «${model}» no se encontró o no está disponible para tu clave (HTTP 404). Configura GEMINI_MODEL con un modelo que tu clave permita usar con generateContent y reinicia el backend.`,
      429: 'Gemini alcanzó su cuota o límite de solicitudes (HTTP 429). Revisa la cuota del proyecto o inténtalo más tarde.',
    }
    const error = new Error(`${messages[response.status] || `Gemini no está disponible en este momento (HTTP ${response.status}).`} Ajo conservó la respuesta local; puedes seguir consultando tus finanzas.`)
    error.statusCode = 502
    throw error
  }
  const payload = await response.json()
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join(' ').trim()
  if (!text) throw Object.assign(new Error('Gemini devolvió una respuesta vacía; Ajo conservó la respuesta local.'), { statusCode: 502 })
  return { status: 'ready', message: text.slice(0, 500) }
}

export async function saveConfirmedMovement(userId, input) {
  const requestId = String(input.requestId || '')
  if (!/^[a-f0-9-]{36}$/i.test(requestId)) throw invalid('El identificador de confirmación no es válido.')
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute(
      `INSERT INTO ajo_confirmacion (id_usuario, clave)
       VALUES (?, ?) ON DUPLICATE KEY UPDATE clave = VALUES(clave)`,
      [userId, requestId],
    )
    const [existing] = await connection.execute(
      'SELECT id_movimiento AS movementId FROM ajo_confirmacion WHERE id_usuario = ? AND clave = ? FOR UPDATE',
      [userId, requestId],
    )
    if (existing[0]?.movementId) {
      await connection.commit()
      return { ok: true, id: existing[0].movementId, duplicate: true }
    }
    const result = await saveMovementInTransaction(connection, userId, {
      operation: input.operation === 'transfer' ? 'transfer' : 'expense',
      amount: input.amount,
      date: input.date,
      originAccountId: input.originAccountId,
      destinationAccountId: input.operation === 'transfer' ? input.destinationAccountId : null,
      categoryId: input.categoryId || null,
      description: input.description,
    })
    await connection.execute(
      'UPDATE ajo_confirmacion SET id_movimiento = ? WHERE id_usuario = ? AND clave = ?',
      [result.id, userId, requestId],
    )
    await connection.commit()
    return { ...result, duplicate: false }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function handleAjoRoute(request, response, url, { getUserId, readJson, sendJson }) {
  const route = `${request.method} ${url.pathname}`
  if (route === 'POST /api/ajo/monthly-rating') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 200, await getMonthlyRating(userId))
    return true
  }
  if (route === 'POST /api/ajo/advice') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const input = await readJson(request)
    if (input.useGemini !== true) throw invalid('Activa Usar IA para generar consejos con indicadores generales.')
    const responsePayload = await cachedAdvice(userId, async () => {
    const now = new Date()
    const snapshot = await loadAjoSnapshot(userId, 'individual', now)
    let result = answerAjoFinance(snapshot, { message: 'Resumen de este mes' }, 'review', now)
    const previousMonth = result.count === 0
    const referenceDate = previousMonth ? new Date(now.getFullYear(), now.getMonth(), 0, 12) : now
    if (previousMonth) result = answerAjoFinance(snapshot, { message: 'Resumen del mes pasado' }, 'review', now)
    const comparison = compareAjoFortnights(snapshot, referenceDate)
    const indicators = {
      records: result.count ? 'present' : 'missing',
      income: result.review.income > 0 ? 'recorded' : 'missing-or-zero',
      period: previousMonth ? 'previous-month-because-current-month-has-no-records' : 'current-month',
      spending: result.review.expenses > result.review.income ? 'above-recorded-income'
        : result.review.expenses === result.review.income ? 'equal-recorded-income' : 'below-recorded-income',
      trend: comparison.previousState !== 'recorded' ? 'insufficient-history'
        : comparison.currentTotal > comparison.previousTotal ? 'rising'
          : comparison.currentTotal < comparison.previousTotal ? 'falling' : 'stable',
      classification: result.review.unclassifiedCount ? 'pending' : 'complete',
      savingsMargin: result.review.income <= 0 ? 'unknown-without-recorded-income'
        : result.review.net < 0 ? 'deficit'
          : result.review.net / result.review.income >= 0.2 ? 'at-least-one-fifth'
            : result.review.net / result.review.income >= 0.1 ? 'between-one-tenth-and-one-fifth' : 'under-one-tenth',
    }
    let advice
    try {
      advice = await geminiGuidance({ indicators })
    } catch (error) {
      return { status: 'error', messages: [], message: error.message }
    }
    const money = (value) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(value)
    const facts = result.count ? [
      `Llevas ${money(result.review.expenses)} en gastos registrados.`,
      result.review.income > 0
        ? `Ingresos menos gastos registrados: ${money(result.review.net)}; no es tu saldo disponible.`
        : 'No comparo gastos contra ingresos porque no hay ingresos registrados.',
      `Este resumen considera ${result.count} movimiento(s) del mes de referencia.`,
    ] : []
    const seen = new Set()
    const messages = advice.status === 'ready' ? advice.message.split(/\n+/)
      .map((text) => text.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter((text) => {
        const key = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
      }).slice(0, 3) : []
    return {
      status: advice.status, message: advice.status !== 'ready' ? advice.message : undefined,
      messages: messages.map((text, index) => {
        const period = previousMonth
          ? `Aún no hay registros este mes. ${result.count ? 'Sobre el mes pasado' : 'Tampoco hay registros del mes pasado'}:`
          : 'Este mes:'
        return `${period} ${facts[index] ? `${facts[index]} ` : ''}${text}`
      }),
    }
    })
    sendJson(response, 200, responsePayload)
    return true
  }
  if (route === 'GET /api/ajo/suggestion') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 200, { suggestion: await getAjoSuggestion(userId) })
    return true
  }
  if (route === 'POST /api/ajo/classify') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const input = await readJson(request)
    if (input.confirm !== true) throw invalid('Revisa la categoría y confirma el cambio.')
    sendJson(response, 200, await classifyExpense(userId, input.movementId, input.categoryId))
    return true
  }
  if (route === 'POST /api/ajo') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const input = await readJson(request)
    const result = await processAjoMessage(userId, input)
    if (input.useGemini === true && result.intent && !result.missingFields?.length && result.intent !== 'account-choice') {
      try {
        result.gemini = await geminiGuidance(getAjoGeminiContext(result))
      } catch (error) {
        result.gemini = { status: 'error', message: error.message }
      }
    }
    sendJson(response, 200, result)
    return true
  }
  if (route === 'POST /api/ajo/confirm-movement') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    sendJson(response, 201, await saveConfirmedMovement(userId, await readJson(request)))
    return true
  }
  if (route === 'POST /api/ajo/receipt-ocr') {
    const userId = await getUserId(request, response)
    if (!userId) return true
    const image = await readImage(request)
    sendJson(response, 200, await runLocalOcr(image))
    return true
  }
  return false
}
