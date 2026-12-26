import { pool } from '../../server/db.js'
import { normalizeRecordImage, removeRecordImage, writeRecordImage } from '../../server/record-image-files.js'
import { invalid, positiveId, requiredText } from '../../saludFinanciera/server/validation.js'

const types = ['classic-investment', 'point-of-sale']

export async function getBusinesses(userId, database = pool) {
  const [businesses] = await database.execute(
    `SELECT n.id, n.nombre AS name, n.tipo AS type, n.id_cuenta_usuario AS accountId,
      c.nombre AS accountName, COALESCE(c.disponible, nc.saldo) AS balance
     FROM negocio n
     LEFT JOIN cuenta c ON c.id = n.id_cuenta_usuario AND c.id_usuario = n.id_usuario
     LEFT JOIN negocio_cuenta nc ON nc.id_negocio = n.id
     WHERE n.id_usuario = ? ORDER BY n.creado DESC, n.id DESC`, [userId],
  )
  const [accounts] = await database.execute(
    'SELECT id, nombre AS name, tipo AS type FROM cuenta WHERE id_usuario = ? ORDER BY nombre, id', [userId],
  )
  const [users] = await database.execute('SELECT correo, correo_verificado FROM usuario WHERE id = ?', [userId])
  return { businesses, accounts,
    canCustomizeImage: Boolean(users[0]?.correo) && Number(users[0]?.correo_verificado) === 1 }
}

export async function createBusiness(userId, input) {
  const name = requiredText(input.name, 'El nombre del negocio', 100)
  if (!types.includes(input.type)) throw invalid('Selecciona un tipo de negocio válido.')
  if (!['business', 'personal'].includes(input.moneyMode)) throw invalid('Selecciona dónde controlar el dinero.')
  const accountId = input.moneyMode === 'personal' ? positiveId(input.accountId, 'La cuenta') : null
  if (input.moneyMode === 'business' && input.accountId != null && input.accountId !== '') {
    throw invalid('La cuenta exclusiva no puede vincularse a una cuenta personal.')
  }
  let image
  if (input.image != null) {
    if (typeof input.image !== 'string' || !input.image.length || input.image.length > 7 * 1024 * 1024
      || input.image.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.image)) {
      throw invalid('La imagen del negocio no es válida.')
    }
    const buffer = Buffer.from(input.image, 'base64')
    if (buffer.toString('base64') !== input.image) throw invalid('La imagen del negocio no es válida.')
    if (buffer.length > 5 * 1024 * 1024) throw invalid('La imagen admite hasta 5 MB.', 413)
    image = buffer
  }
  const connection = await pool.getConnection()
  let reference
  let committed = false
  try {
    await connection.beginTransaction()
    const [users] = await connection.execute(
      'SELECT correo, correo_verificado FROM usuario WHERE id = ? FOR UPDATE', [userId],
    )
    if (!users.length) throw invalid('No se encontró el usuario.', 404)
    if (image && (!users[0].correo || Number(users[0].correo_verificado) !== 1)) {
      throw invalid('Verifica tu correo en Mi perfil para personalizar la imagen del negocio.', 403)
    }
    if (accountId) {
      const [accounts] = await connection.execute(
        'SELECT id FROM cuenta WHERE id = ? AND id_usuario = ? FOR UPDATE', [accountId, userId],
      )
      if (!accounts.length) throw invalid('Selecciona una cuenta de tu usuario.', 404)
    }
    const [result] = await connection.execute(
      'INSERT INTO negocio (id_usuario, nombre, tipo, id_cuenta_usuario) VALUES (?, ?, ?, ?)',
      [userId, name, input.type, accountId],
    )
    if (!accountId) {
      await connection.execute('INSERT INTO negocio_cuenta (id_negocio) VALUES (?)', [result.insertId])
    }
    if (image) {
      const normalized = await normalizeRecordImage(image)
      reference = await writeRecordImage(userId, users[0].correo, normalized)
      await connection.execute(
        'INSERT INTO usuario_imagen_registro (id_usuario, relacion, id_registro, archivo) VALUES (?, ?, ?, ?)',
        [userId, 'business', result.insertId, reference],
      )
    }
    await connection.commit()
    committed = true
    return { id: result.insertId }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
    if (reference && !committed && !await removeRecordImage(reference)) {
      await pool.execute("INSERT INTO archivo_borrado_pendiente (tipo, referencia) VALUES ('tarjeta', ?)", [reference])
    }
  }
}

export async function handleBusinessRoute(request, response, url, { getUserId, readJson, sendJson }) {
  if (url.pathname !== '/api/businesses' || !['GET', 'POST'].includes(request.method)) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  if (request.method === 'GET') sendJson(response, 200, await getBusinesses(userId))
  else sendJson(response, 201, await createBusiness(userId, await readJson(request, 8 * 1024 * 1024)))
  return true
}
