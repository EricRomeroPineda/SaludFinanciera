import { pool } from '../../server/db.js'
import { invalid, positiveId, requiredText } from './validation.js'

export async function createCategory(userId, input) {
  const name = requiredText(input.name, 'El nombre de la categoría', 100)
  const type = input.type
  if (!['ingreso', 'gasto'].includes(type)) throw invalid('Selecciona una categoría de ingreso o gasto.')
  const [existing] = await pool.execute(
    `SELECT id FROM categorias
     WHERE id_ahorros IS NULL AND (id_usuario = ? OR id_usuario IS NULL)
       AND nombre = ? AND tipo = ? LIMIT 1`,
    [userId, name, type],
  )
  if (existing.length) throw invalid('Ya existe una categoría con ese nombre y tipo.', 409)
  const [result] = await pool.execute(
    'INSERT INTO categorias (id_ahorros, id_usuario, nombre, tipo) VALUES (NULL, ?, ?, ?)',
    [userId, name, type],
  )
  return { category: { id: result.insertId, name, type, isPersonal: true, createdAt: new Date().toISOString() } }
}

export async function updateCategory(userId, idValue, input) {
  const id = positiveId(idValue, 'La categoría')
  const name = requiredText(input.name, 'El nombre de la categoría', 100)
  const [categories] = await pool.execute(
    'SELECT id, tipo AS type FROM categorias WHERE id = ? AND id_usuario = ? AND id_ahorros IS NULL',
    [id, userId],
  )
  if (!categories.length) throw invalid('No se encontró una categoría de tu usuario.', 404)
  const { type } = categories[0]
  const [existing] = await pool.execute(
    `SELECT id FROM categorias
     WHERE id_ahorros IS NULL AND (id_usuario = ? OR id_usuario IS NULL)
       AND nombre = ? AND tipo = ? AND id <> ? LIMIT 1`,
    [userId, name, type, id],
  )
  if (existing.length) throw invalid('Ya existe una categoría con ese nombre y tipo.', 409)
  await pool.execute(
    'UPDATE categorias SET nombre = ? WHERE id = ? AND id_usuario = ? AND id_ahorros IS NULL',
    [name, id, userId],
  )
  return { category: { id, name, type, isPersonal: true } }
}

export async function deleteCategory(userId, idValue) {
  const id = positiveId(idValue, 'La categoría')
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [categories] = await connection.execute(
      'SELECT id FROM categorias WHERE id = ? AND id_usuario = ? AND id_ahorros IS NULL FOR UPDATE',
      [id, userId],
    )
    if (!categories.length) throw invalid('No se encontró una categoría de tu usuario.', 404)
    await connection.execute(
      'UPDATE movimiento SET id_categoria = NULL WHERE id_categoria = ? AND id_usuario = ?',
      [id, userId],
    )
    await connection.execute(
      'DELETE FROM categorias WHERE id = ? AND id_usuario = ? AND id_ahorros IS NULL',
      [id, userId],
    )
    await connection.commit()
    return { ok: true, id }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
