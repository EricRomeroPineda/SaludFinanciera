import { pool } from './db.js'
import { randomUUID } from 'node:crypto'

const runtimeId = randomUUID()

export async function cachedAdvice(userId, generate) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.execute(
      'INSERT INTO ajo_consejo_cache (id_usuario) VALUES (?) ON DUPLICATE KEY UPDATE id_usuario = id_usuario',
      [userId],
    )
    const [rows] = await connection.execute(
      'SELECT respuesta AS payload, vence_ms AS expiresAt FROM ajo_consejo_cache WHERE id_usuario = ? FOR UPDATE', [userId],
    )
    const cached = rows[0]
    const saved = typeof cached.payload === 'string' ? JSON.parse(cached.payload) : cached.payload
    if (saved?.version === 4 && saved.runtimeId === runtimeId && saved.status === 'ready'
      && Number(cached.expiresAt) > Date.now()) {
      await connection.commit()
      return { ...saved, expiresAt: Number(cached.expiresAt), cached: true }
    }
    const payload = { ...await generate(), version: 4, runtimeId }
    if (payload.status !== 'ready') {
      await connection.execute(
        'UPDATE ajo_consejo_cache SET respuesta = ?, vence_ms = ? WHERE id_usuario = ?',
        [null, 0, userId],
      )
      await connection.commit()
      return { ...payload, expiresAt: Date.now() + 30000, cached: false }
    }
    const expiresAt = Date.now() + 30 * 60 * 1000
    await connection.execute(
      'UPDATE ajo_consejo_cache SET respuesta = ?, vence_ms = ? WHERE id_usuario = ?',
      [JSON.stringify(payload), expiresAt, userId],
    )
    await connection.commit()
    return { ...payload, expiresAt, cached: false }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
