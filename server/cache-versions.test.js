import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { EventEmitter } from 'node:events'
import { pool } from './db.js'
import { cacheSections, getCacheVersions, handleCacheVersionRoute, publishCacheChange, changedSections } from './cache-versions.js'
import { sendPrivateImage } from './private-image-response.js'

test('versions are opaque, user-scoped, expire by day and reflect section changes', async (t) => {
  const secret = process.env.SESSION_SECRET
  process.env.SESSION_SECRET = 'cache-test-secret'
  t.after(() => {
    if (secret === undefined) delete process.env.SESSION_SECRET
    else process.env.SESSION_SECRET = secret
  })
  const rows = cacheSections.map((apartado) => ({ apartado, version: '1' }))
  t.mock.method(pool, 'execute', async (sql) => {
    assert.match(sql, /FROM cache_apartado_version/)
    return [rows]
  })
  const first = await getCacheVersions(7, 60000)
  assert.deepEqual(Object.keys(first.versions), cacheSections)
  assert.match(first.versions.finance, /^[a-f0-9]{64}$/)
  assert.deepEqual(await getCacheVersions(7, 61000), first)
  assert.notEqual((await getCacheVersions(8, 60000)).versions.finance, first.versions.finance)
  assert.notEqual((await getCacheVersions(7, 86400000)).versions.finance, first.versions.finance)
  rows.find((row) => row.apartado === 'finance').version = '2'
  const next = await getCacheVersions(7, 60000)
  assert.notEqual(next.versions.finance, first.versions.finance)
  assert.equal(next.versions.business, first.versions.business)
})

test('cache version endpoint authenticates before reading the table and fails for incomplete installation', async (t) => {
  const url = new URL('http://localhost/api/cache/versions')
  t.mock.method(pool, 'execute', () => assert.fail('Must authenticate first'))
  assert.equal(await handleCacheVersionRoute({ method: 'GET' }, {}, url, {
    getUserId: async () => null, sendJson() {},
  }), true)
  t.mock.method(pool, 'execute', async () => [[]])
  await assert.rejects(getCacheVersions(7), /migración 041/)
})

test('event stream notifies only active sessions of the same user and closes on disconnect', async () => {
  const connect = async (id) => {
    const response = new EventEmitter()
    response.chunks = []
    response.writeHead = (status, headers) => {
      assert.equal(status, 200)
      assert.equal(headers['Content-Type'], 'text/event-stream; charset=utf-8')
      assert.equal(headers['Cache-Control'], 'no-store')
    }
    response.write = (chunk) => response.chunks.push(chunk)
    const request = { method: 'GET' }
    assert.equal(await handleCacheVersionRoute(request, response, new URL('http://localhost/api/cache/events'), {
      getUserId: async () => id, validateSession: async () => id, sendJson: () => assert.fail('JSON not expected'),
    }), true)
    return response
  }
  const first = await connect(7)
  const other = await connect(8)
  publishCacheChange(7, '/api/movements')
  assert.match(first.chunks.join(''), /event: change.*\n?data: .*finance/s)
  assert.doesNotMatch(other.chunks.join(''), /event: change/)
  first.emit('close')
  publishCacheChange(7, '/api/businesses')
  assert.equal(first.chunks.filter((chunk) => chunk.includes('event: change')).length, 1)
  other.emit('close')
  assert.deepEqual(changedSections('/api/storage/files'), ['storage'])
})

test('private images revalidate with ETag and avoid retransmission of unchanged bytes', () => {
  const image = Buffer.from('test-image')
  let headers
  sendPrivateImage({ method: 'GET' }, {
    writeHead(status, values) { assert.equal(status, 200); headers = values },
    end(buffer) { assert.equal(buffer, image) },
  }, image)
  assert.equal(headers['Cache-Control'], 'private, no-cache')
  assert.equal(headers.Vary, 'Cookie')
  sendPrivateImage({ method: 'GET', headers: { 'if-none-match': headers.ETag } }, {
    writeHead(status) { assert.equal(status, 304) }, end(buffer) { assert.equal(buffer, undefined) },
  }, image)
  sendPrivateImage({ method: 'GET', headers: { 'if-none-match': headers.ETag } }, {
    writeHead(status) { assert.equal(status, 200) }, end(buffer) { assert.equal(buffer.toString(), 'changed') },
  }, Buffer.from('changed'))
})

test('migration tracks inserts, updates and deletes for each relevant data table', async () => {
  const sql = await readFile(new URL('./migrations/041-section-cache.sql', import.meta.url), 'utf8')
  for (const table of ['usuario', 'cuenta', 'movimiento', 'categorias', 'plan_futuro', 'suscripciones',
    'prestamo', 'movimiento_presupuesto', 'movimiento_evidencia', 'calendario_whatsapp_envio',
    'familia', 'familia_integrante', 'negocio', 'negocio_cuenta', 'usuario_imagen_registro',
    'catalogo_tarjeta_imagen', 'catalogo_tarjeta_alias', 'usuario_fondo',
    'momentum_tarea', 'momentum_estado', 'momentum_habitos', 'momentum_catalogo',
    'alm_espacio', 'alm_carpeta', 'alm_blob', 'alm_archivo', 'alm_album', 'alm_album_archivo',
    'alm_enlace', 'alm_dispositivo', 'alm_respaldo', 'alm_transferencia']) {
    for (const operation of ['INSERT', 'UPDATE', 'DELETE']) {
      assert.match(sql, new RegExp(`AFTER ${operation} ON ${table} FOR EACH ROW CALL actualizar_cache_apartado`))
    }
  }
  assert.doesNotMatch(sql, /COMMIT|DELETE FROM|UPDATE (cuenta|movimiento) SET/)
})
