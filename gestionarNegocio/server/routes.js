import { pool } from '../../server/db.js'
import { normalizeRecordImage, removeRecordImage, writeRecordImage } from '../../server/record-image-files.js'
import { invalid, positiveId, requiredText } from '../../saludFinanciera/server/validation.js'
import { queueRecordImageRemoval } from '../../server/record-images.js'
import { saveMovementInTransaction } from '../../saludFinanciera/server/movements.js'
import { isMoneyAccount } from '../../saludFinanciera/account-types.js'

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

export async function getBusinessDeletionPreview(userId, id, database = pool, lock = false) {
  const [rows] = await database.execute(
    `SELECT id, nombre AS name, tipo AS type, id_cuenta_usuario AS accountId
     FROM negocio WHERE id = ? AND id_usuario = ?${lock ? ' FOR UPDATE' : ''}`, [id, userId],
  )
  if (!rows.length) throw invalid('No se encontró el negocio de tu usuario.', 404)
  const business = rows[0]
  const [accounts] = business.accountId
    ? await database.execute(
      `SELECT nombre AS name, disponible AS balance FROM cuenta
       WHERE id = ? AND id_usuario = ?${lock ? ' FOR UPDATE' : ''}`, [business.accountId, userId],
    )
    : await database.execute(
      `SELECT saldo AS balance FROM negocio_cuenta WHERE id_negocio = ?${lock ? ' FOR UPDATE' : ''}`, [id],
    )
  if (!accounts.length) throw invalid('No se encontró la cuenta del negocio. No se puede eliminar.', 409)
  return {
    ...business, accountName: accounts[0].name || null, balance: String(accounts[0].balance),
    profit: null,
    historyNote: 'Todavía no se registran ventas, inversiones ni movimientos propios del negocio; no se pueden calcular ganancias.',
  }
}

export async function deleteBusiness(userId, id, input) {
  if (!input || input.confirm !== true || !['transfer', 'discard'].includes(input.mode)) {
    throw invalid('Selecciona una opción y confirma la eliminación permanente.')
  }
  const connection = await pool.getConnection()
  let images = []
  let result
  try {
    await connection.beginTransaction()
    // Match registration/image locking order and serialize deletions for this user.
    const [users] = await connection.execute('SELECT id FROM usuario WHERE id = ? FOR UPDATE', [userId])
    if (!users.length) throw invalid('No se encontró el usuario.', 404)
    const preview = await getBusinessDeletionPreview(userId, id, connection, true)
    if (input.confirmName !== preview.name) throw invalid('Escribe el nombre exacto del negocio para confirmar.')
    if (input.expectedBalance !== preview.balance
      || input.expectedAccountId !== preview.accountId) {
      throw invalid('El saldo o la cuenta cambió. Vuelve a abrir la confirmación antes de eliminar.', 409)
    }
    let movementId = null
    if (input.mode === 'transfer' && !preview.accountId) {
      const accountId = positiveId(input.accountId, 'La cuenta personal de destino')
      const [accounts] = await connection.execute(
        'SELECT id, tipo FROM cuenta WHERE id = ? AND id_usuario = ? FOR UPDATE', [accountId, userId],
      )
      if (!accounts.length) throw invalid('Selecciona una cuenta de tu usuario.', 404)
      if (!isMoneyAccount(accounts[0].tipo)) throw invalid('El destino debe ser una cuenta de débito, nómina o efectivo.')
      if (!/^\d{1,13}(?:\.\d{1,2})?$/.test(preview.balance)) {
        throw invalid('No se puede transferir un saldo negativo o inválido. Revisa la cuenta del negocio.', 409)
      }
      if (Number(preview.balance) > 0) {
        const movement = await saveMovementInTransaction(connection, userId, {
          operation: 'income', amount: preview.balance, destinationAccountId: accountId,
          description: `Cierre de negocio: ${preview.name}`.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 150),
        })
        movementId = movement.id
      }
    }
    const [storedImages] = await connection.execute(
      'SELECT archivo FROM usuario_imagen_registro WHERE id_usuario = ? AND relacion = ? AND id_registro = ? FOR UPDATE',
      [userId, 'business', id],
    )
    images = storedImages
    await queueRecordImageRemoval(connection, userId, 'business', id)
    await connection.execute('DELETE FROM negocio WHERE id = ? AND id_usuario = ?', [id, userId])
    await connection.commit()
    result = { ok: true, movementId, personalAccountPreserved: Boolean(preview.accountId) }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
  let warning = ''
  for (const image of images) {
    try {
      if (await removeRecordImage(image.archivo)) {
        await pool.execute("DELETE FROM archivo_borrado_pendiente WHERE tipo = 'tarjeta' AND referencia = ?", [image.archivo])
      } else {
        warning = 'El negocio se eliminó, pero su imagen quedó pendiente de limpieza en el servidor.'
      }
    } catch (error) {
      console.error('[NEGOCIO] Limpieza de imagen pendiente:', error.code || error.message)
      warning = 'El negocio se eliminó, pero la limpieza de su imagen quedó pendiente. Revisa los registros del servidor.'
    }
  }
  return { ...result, warning }
}

export async function handleBusinessRoute(request, response, url, { getUserId, readJson, sendJson }) {
  const match = /^\/api\/businesses\/([1-9]\d*)(\/deletion-preview)?$/.exec(url.pathname)
  const listing = url.pathname === '/api/businesses'
  if (!(listing && ['GET', 'POST'].includes(request.method))
    && !(match && (match[2] ? request.method === 'GET' : request.method === 'DELETE'))) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  if (match) {
    const id = positiveId(match[1], 'El negocio')
    if (request.method === 'GET') sendJson(response, 200, await getBusinessDeletionPreview(userId, id))
    else sendJson(response, 200, await deleteBusiness(userId, id, await readJson(request, 4096)))
  } else if (request.method === 'GET') sendJson(response, 200, await getBusinesses(userId))
  else sendJson(response, 201, await createBusiness(userId, await readJson(request, 8 * 1024 * 1024)))
  return true
}
