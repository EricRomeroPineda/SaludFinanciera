import { createHash } from 'node:crypto'
import { pool } from '../../server/db.js'
import { expireTimer, invalid, positiveId, text, timerSnapshot, transitionTimer, validateCommand } from './timer.js'
import { applyHabitCommand, expireHabitSession, habitsSnapshot, initialHabits, purgeArchivedGroups, reportDate, timezone } from './habits.js'
import { habitsOverview, reportMonth } from './overview.js'
import { getStoreGroup, handleMomentumStoreRoute } from './store.js'

const stateSql = `SELECT id_tarea AS taskId, estado AS status, microaccion AS action,
  duracion_segundos AS durationSeconds, transcurrido_ms AS elapsedMs, inicio_ms AS startedAtMs,
  version, ultimo_comando AS lastCommand, huella_comando AS fingerprint
  FROM momentum_estado WHERE id_usuario = ? FOR UPDATE`

async function saveTimer(connection, userId, row) {
  await connection.execute(`UPDATE momentum_estado SET id_tarea = ?, estado = ?, microaccion = ?,
    duracion_segundos = ?, transcurrido_ms = ?, inicio_ms = ?, version = ?,
    ultimo_comando = ?, huella_comando = ? WHERE id_usuario = ?`,
  [row.taskId, row.status, row.action, row.durationSeconds, row.elapsedMs, row.startedAtMs,
    row.version, row.lastCommand, row.fingerprint, userId])
}

// All module writes share this per-user lock, including task deletion and timer reads that expire.
async function withState(userId, operation) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute(`INSERT INTO momentum_estado (id_usuario) VALUES (?)
      ON DUPLICATE KEY UPDATE id_usuario = id_usuario`, [userId])
    const [[row]] = await connection.execute(stateSql, [userId])
    const [[clock]] = await connection.execute('SELECT FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3)) * 1000) AS nowMs')
    const now = Number(clock.nowMs)
    if (expireTimer(row, now)) await saveTimer(connection, userId, row)
    const result = await operation(connection, row, now)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function handleMomentumRoute(request, response, url, { getUserId, readJson, sendJson }) {
  if (await handleMomentumStoreRoute(request, response, url, { getUserId, readJson, sendJson })) return true
  if (url.pathname !== '/api/momentum' && !url.pathname.startsWith('/api/momentum/')) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  const method = request.method
  const path = url.pathname
  if (path === '/api/momentum/habits' && ['GET', 'POST'].includes(method)) {
    const body = method === 'POST' ? await readJson(request) : null
    const zone = timezone(body?.timezone ?? url.searchParams.get('timezone'))
    const date = url.searchParams.get('date')
    if (date) reportDate(date)
    const month = url.searchParams.get('month')
    if (month !== null) reportMonth(month)
    const data = await withState(userId, async (connection, _row, now) => {
      const [[record]] = await connection.execute('SELECT documento FROM momentum_habitos WHERE id_usuario = ? FOR UPDATE', [userId])
      const state = record ? (typeof record.documento === 'string' ? JSON.parse(record.documento) : record.documento) : initialHabits()
      const expired = expireHabitSession(state, now)
      const purged = purgeArchivedGroups(state)
      if (purged) state.version++
      if (body) {
        const template = body.command === 'importGroup' ? await getStoreGroup(connection, body.templateId) : null
        applyHabitCommand(state, body, now, template)
      }
      if (body || expired || purged) await connection.execute(`INSERT INTO momentum_habitos (id_usuario, documento) VALUES (?, ?)
        ON DUPLICATE KEY UPDATE documento = VALUES(documento)`, [userId, JSON.stringify(state)])
      return { ...habitsSnapshot(state, now, zone, date), storageKey: `momentum-habits:${userId}`,
        overview: habitsOverview(state, now, zone, month) }
    })
    sendJson(response, 200, data)
    return true
  }
  if (path === '/api/momentum' && method === 'GET') {
    const data = await withState(userId, async (connection, row, now) => {
      const [tasks] = await connection.execute(`SELECT id, titulo AS title, completada AS completed,
        creada_en AS createdAt FROM momentum_tarea WHERE id_usuario = ? ORDER BY completada, id DESC`, [userId])
      return { tasks: tasks.map((task) => ({ ...task, completed: Boolean(task.completed) })), timer: timerSnapshot(row, now) }
    })
    sendJson(response, 200, data)
    return true
  }
  if (path === '/api/momentum/tasks' && method === 'POST') {
    const title = text((await readJson(request)).title, 200, 'Tarea')
    const task = await withState(userId, async (connection) => {
      const [result] = await connection.execute('INSERT INTO momentum_tarea (id_usuario, titulo) VALUES (?, ?)', [userId, title])
      return { id: result.insertId, title, completed: false }
    })
    sendJson(response, 201, { task })
    return true
  }
  const taskMatch = /^\/api\/momentum\/tasks\/([1-9]\d*)$/.exec(path)
  if (taskMatch && ['PATCH', 'DELETE'].includes(method)) {
    const taskId = positiveId(Number(taskMatch[1]))
    const body = method === 'PATCH' ? await readJson(request) : null
    if (body && typeof body.completed !== 'boolean' && typeof body.title !== 'string') throw invalid('Indica un título o el estado de la tarea.')
    if (body && 'completed' in body && typeof body.completed !== 'boolean') throw invalid('Estado de tarea no válido.')
    const title = body && 'title' in body ? text(body.title, 200, 'Tarea') : null
    await withState(userId, async (connection, row) => {
      const [[task]] = await connection.execute('SELECT id FROM momentum_tarea WHERE id = ? AND id_usuario = ?', [taskId, userId])
      if (!task) throw invalid('Tarea no encontrada.', 404)
      if (Number(row.taskId) === taskId && ['running', 'paused'].includes(row.status)) {
        throw invalid('Finaliza el enfoque antes de modificar o eliminar esta tarea.', 409)
      }
      if (method === 'DELETE') {
        // Clear the completed session's reference and text instead of retaining a deleted task's microaction.
        if (Number(row.taskId) === taskId) {
          Object.assign(row, { taskId: null, action: '', status: 'idle', elapsedMs: 0, startedAtMs: null,
            version: Number(row.version) + 1, lastCommand: null, fingerprint: null })
          await saveTimer(connection, userId, row)
        }
        await connection.execute('DELETE FROM momentum_tarea WHERE id = ? AND id_usuario = ?', [taskId, userId])
      } else {
        if (title !== null) await connection.execute('UPDATE momentum_tarea SET titulo = ? WHERE id = ? AND id_usuario = ?', [title, taskId, userId])
        if ('completed' in body) await connection.execute('UPDATE momentum_tarea SET completada = ? WHERE id = ? AND id_usuario = ?', [body.completed ? 1 : 0, taskId, userId])
      }
    })
    sendJson(response, 200, { ok: true })
    return true
  }
  if (path === '/api/momentum/timer' && method === 'POST') {
    const command = validateCommand(await readJson(request))
    const fingerprint = createHash('sha256').update(JSON.stringify(command)).digest('hex')
    const timer = await withState(userId, async (connection, row, now) => {
      if (row.lastCommand === command.commandId) {
        if (row.fingerprint !== fingerprint) throw invalid('La clave de comando ya se utilizó con otros datos.', 409)
        return timerSnapshot(row, now)
      }
      if (command.command === 'start') {
        const [[task]] = await connection.execute('SELECT id, completada FROM momentum_tarea WHERE id = ? AND id_usuario = ?', [command.taskId, userId])
        if (!task) throw invalid('Tarea no encontrada.', 404)
        if (task.completada) throw invalid('Elige una tarea pendiente.', 409)
      }
      transitionTimer(row, command, now)
      row.lastCommand = command.commandId
      row.fingerprint = fingerprint
      await saveTimer(connection, userId, row)
      return timerSnapshot(row, now)
    })
    sendJson(response, 200, { timer })
    return true
  }
  throw invalid('Ruta de Momentum no encontrada.', 404)
}
