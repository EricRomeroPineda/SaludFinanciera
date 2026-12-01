import sharp from 'sharp'
import { pool } from '../../server/db.js'
import { requireAdministrator } from '../../server/user-roles.js'
import { normalizeEvidence } from '../../server/evidence-files.js'
import { invalid, positiveId, text } from './timer.js'

export function storeInput(body) {
  if (!body || typeof body !== 'object') throw invalid('Grupo no válido.')
  const title = text(body.title, 120, 'Grupo')
  if (typeof body.description !== 'string' || body.description.trim().length > 600) throw invalid('La descripción admite hasta 600 caracteres.')
  if (!Number.isInteger(body.goalDays) || body.goalDays < 1 || body.goalDays > 3650) throw invalid('La meta debe ser de 1 a 3650 días.')
  if (typeof body.published !== 'boolean') throw invalid('Estado de publicación no válido.')
  if (!Array.isArray(body.activities) || !body.activities.length || body.activities.length > 50) throw invalid('Agrega entre 1 y 50 actividades.')
  const activities = body.activities.map((activity) => {
    if (!activity || !Number.isInteger(activity.durationSeconds) || activity.durationSeconds < 60 || activity.durationSeconds > 14400) {
      throw invalid('Cada actividad debe durar de 1 a 240 minutos.')
    }
    return { title: text(activity.title, 160, 'Actividad'), durationSeconds: activity.durationSeconds }
  })
  return { title, description: body.description.trim(), goalDays: body.goalDays, published: body.published, activities }
}

const fields = `id, titulo AS title, descripcion AS description, meta_dias AS goalDays,
  actividades AS activities, publicada AS published, (foto IS NOT NULL) AS hasPhoto`
function serialize(row) {
  return { ...row, published: Boolean(row.published), hasPhoto: Boolean(row.hasPhoto),
    activities: typeof row.activities === 'string' ? JSON.parse(row.activities) : row.activities,
    imageUrl: row.hasPhoto ? `/api/momentum/store/${row.id}/photo` : null }
}

export async function getStoreGroup(connection, id) {
  const [[row]] = await connection.execute(`SELECT ${fields} FROM momentum_catalogo WHERE id = ?`, [positiveId(id)])
  return row ? serialize(row) : null
}

export async function handleMomentumStoreRoute(request, response, url, { getUserId, readJson, sendJson }) {
  const root = '/api/momentum/store'
  const adminRoot = '/api/admin/momentum-store'
  const admin = url.pathname === adminRoot || url.pathname.startsWith(`${adminRoot}/`)
  if (!admin && url.pathname !== root && !url.pathname.startsWith(`${root}/`)) return false
  const userId = await getUserId(request, response)
  if (!userId) return true
  if (admin) await requireAdministrator(userId)
  const photo = /^\/api\/momentum\/store\/([1-9]\d*)\/photo$/.exec(url.pathname)
  const edit = /^\/api\/admin\/momentum-store\/([1-9]\d*)$/.exec(url.pathname)
  if (photo && ['GET', 'HEAD'].includes(request.method)) {
    const [[row]] = await pool.execute('SELECT foto, publicada AS published FROM momentum_catalogo WHERE id = ?', [positiveId(Number(photo[1]))])
    if (!row?.foto) throw invalid('Foto no encontrada.', 404)
    if (!row.published) {
      const [[record]] = await pool.execute('SELECT documento FROM momentum_habitos WHERE id_usuario = ?', [userId])
      const state = typeof record?.documento === 'string' ? JSON.parse(record.documento) : record?.documento
      // Retain photos for existing copies without exposing draft images to other users.
      if (!state?.groups.some((group) => group.templateId === Number(photo[1]))) await requireAdministrator(userId)
    }
    response.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': row.foto.length,
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin' })
    response.end(request.method === 'HEAD' ? undefined : row.foto)
  } else if ([root, adminRoot].includes(url.pathname) && request.method === 'GET') {
    const [rows] = await pool.execute(`SELECT ${fields} FROM momentum_catalogo ${admin ? '' : 'WHERE publicada = 1'} ORDER BY id DESC`)
    sendJson(response, 200, { groups: rows.map(serialize) })
  } else if (admin && ((url.pathname === adminRoot && request.method === 'POST') || (edit && request.method === 'PUT'))) {
    const body = await readJson(request, 8 * 1024 * 1024)
    const group = storeInput(body)
    let image = null
    if (body.imageData !== undefined) {
      if (typeof body.imageData !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.imageData)) {
        throw invalid('Selecciona una foto JPG, PNG o WebP válida.')
      }
      const buffer = Buffer.from(body.imageData.slice(body.imageData.indexOf(',') + 1), 'base64')
      image = await sharp(await normalizeEvidence(buffer)).resize(512, 512, { fit: 'cover' }).webp({ quality: 85 }).toBuffer()
    }
    const values = [group.title, group.description, group.goalDays, JSON.stringify(group.activities), group.published ? 1 : 0]
    let id
    if (edit) {
      id = positiveId(Number(edit[1]))
      const [result] = await pool.execute(`UPDATE momentum_catalogo SET titulo = ?, descripcion = ?, meta_dias = ?,
        actividades = ?, publicada = ?${image ? ', foto = ?' : ''} WHERE id = ?`, [...values, ...(image ? [image] : []), id])
      if (!result.affectedRows) throw invalid('Grupo no encontrado.', 404)
    } else {
      const [result] = await pool.execute(`INSERT INTO momentum_catalogo (titulo, descripcion, meta_dias, actividades, publicada, foto)
        VALUES (?, ?, ?, ?, ?, ?)`, [...values, image])
      id = result.insertId
    }
    sendJson(response, edit ? 200 : 201, { id })
  } else throw invalid('Ruta de tienda no encontrada.', 404)
  return true
}
