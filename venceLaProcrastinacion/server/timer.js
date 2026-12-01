const invalid = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
export { invalid }

export function text(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw invalid(`${label}: escribe entre 1 y ${max} caracteres.`)
  }
  return value.trim()
}

export function positiveId(value) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 4294967295) throw invalid('Identificador no válido.')
  return value
}

export function timerSnapshot(row, now) {
  const durationMs = Number(row.durationSeconds) * 1000
  const elapsedMs = Math.min(durationMs, Number(row.elapsedMs) +
    (row.status === 'running' ? Math.max(0, now - Number(row.startedAtMs)) : 0))
  return {
    taskId: row.taskId, status: row.status, action: row.action,
    durationSeconds: Number(row.durationSeconds), elapsedMs,
    startedAtMs: row.startedAtMs == null ? null : Number(row.startedAtMs),
    version: Number(row.version), serverNow: now,
  }
}

export function expireTimer(row, now) {
  const timer = timerSnapshot(row, now)
  if (row.status !== 'running' || timer.elapsedMs < timer.durationSeconds * 1000) return false
  Object.assign(row, { status: 'finished', elapsedMs: timer.elapsedMs, startedAtMs: null, version: Number(row.version) + 1 })
  return true
}

export function validateCommand(body) {
  if (!body || !['start', 'pause', 'resume', 'finish'].includes(body.command)) throw invalid('Acción de temporizador no válida.')
  if (!Number.isSafeInteger(body.version) || body.version < 0 || body.version >= 4294967295) throw invalid('Versión no válida.')
  if (typeof body.commandId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.commandId)) {
    throw invalid('Falta una clave de comando válida.')
  }
  const command = { command: body.command, version: body.version, commandId: body.commandId.toLowerCase() }
  if (body.command === 'start') {
    command.taskId = positiveId(body.taskId)
    command.action = text(body.action, 240, 'Microacción')
    if (!Number.isInteger(body.durationSeconds) || body.durationSeconds < 60 || body.durationSeconds > 3600) {
      throw invalid('La duración debe ser de 1 a 60 minutos, en segundos enteros.')
    }
    command.durationSeconds = body.durationSeconds
  }
  return command
}

export function transitionTimer(row, command, now) {
  if (Number(row.version) !== command.version) throw invalid('El temporizador cambió en otra pestaña. Se ha actualizado; vuelve a intentarlo.', 409)
  const active = ['running', 'paused'].includes(row.status)
  if (command.command === 'start') {
    if (active) throw invalid('Finaliza el enfoque actual antes de iniciar otro.', 409)
    Object.assign(row, { taskId: command.taskId, status: 'running', action: command.action,
      durationSeconds: command.durationSeconds, elapsedMs: 0, startedAtMs: now })
  } else {
    if ((command.command === 'pause' && row.status !== 'running') ||
      (command.command === 'resume' && row.status !== 'paused') ||
      (command.command === 'finish' && !active)) throw invalid('Esa transición ya no está disponible.', 409)
    const elapsedMs = timerSnapshot(row, now).elapsedMs
    Object.assign(row, { status: command.command === 'pause' ? 'paused' : command.command === 'resume' ? 'running' : 'finished',
      elapsedMs, startedAtMs: command.command === 'resume' ? now : null })
  }
  row.version = Number(row.version) + 1
  return row
}
