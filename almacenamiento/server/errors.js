export function storageError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode, expose: true })
}

export function uuid(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) {
    throw storageError('Identificador de almacenamiento no válido.')
  }
  return value.toLowerCase()
}

export function name(value, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max ||
      /[\/\\\u0000-\u001f\u007f]/.test(value) || ['.', '..'].includes(value.trim())) {
    throw storageError(`Escribe un nombre válido de hasta ${max} caracteres, sin separadores de ruta.`)
  }
  return value.trim()
}

export function integer(value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw storageError(`Usa un entero entre ${min} y ${max}.`)
  return value
}

export async function transaction(pool, operation) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const result = await operation(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally { connection.release() }
}
