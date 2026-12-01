# Almacenamiento privado — versión web

## Alcance y estado de esta entrega

Código integrado en la web existente, no aplicación nativa. No se ejecutaron instalaciones,
SQL, servicios, compilaciones, lint, comprobaciones de conexión ni pruebas de esta entrega.
La funcionalidad **no está confirmada como operativa**: depende de la instalación y de las
comprobaciones que realizará el propietario del servidor.

Se reutilizan:

- Lit/LitElement y las variables visuales de los otros módulos.
- `src/inicio/inicio.js`, navegación por `activeSection`, sesión actual y `src/api.js`.
- Backend HTTP Node en `server/index.js`; no se agrega Express ni otro servidor.
- `server/db.js`, pool MySQL y `usuario.id`, `correo`, `correo_verificado`.
- `PROFILE_PHOTO_DIR` y `userFolder` de `server/user-storage.js`.
- El mismo origen `/api/` y el túnel actual. No se cambia su configuración.

La instrucción posterior del propietario limita este repositorio a **web**.
Capacitor, permisos nativos, MediaStore/PhotoKit, ejecución móvil en segundo plano
y eliminación de la galería del teléfono corresponden al otro repositorio.

## Ruta autorizada

```text
<PROFILE_PHOTO_DIR>/<userFolder(id, correo-verificado)>/almacenamiento/
  originales/    SHA-256 sin extensión; originales intactos
  miniaturas/    SHA-256.webp, independientes del original
  temporales/    UUID de transferencia
  modelos/       reservado; no hay modelos descargados
  indices/       reservado; no hay índice vectorial instalado
  registros/     reservado; auditoría actual en MySQL
```

La organización fotos/videos/documentos y las carpetas del explorador son lógicas en MySQL.
No se mueve físicamente un original al agregarlo a un álbum o cambiarlo de carpeta.
La papelera también es lógica, para no romper referencias compartidas.

No hay raíz alternativa ni ruta absoluta de Lenovo escrita en el código nuevo.
El `.env` local inspeccionado no contiene `PROFILE_PHOTO_DIR`; sí aparece documentada en
`.env.example`. Se debe usar **el valor real del entorno de Lenovo**, no copiar el archivo
de ejemplo completo. No se modificó `.env`.

En Linux se rechaza una raíz que tenga el mismo dispositivo de filesystem que `/`.
Es una protección conservadora contra el disco de datos desmontado y su punto de montaje vacío.
Si el despliegue usa bind mounts, contenedores o un volumen que comparte dispositivo con `/`,
el administrador debe revisar esa política antes de habilitar subidas; no la elimines para
ocultar un problema de montaje.

Se rechazan componentes simbólicos, archivos con múltiples enlaces y aperturas que sigan
symlinks. Solo la cuenta del servicio y administradores de confianza deben poder escribir
en esta estructura; estas comprobaciones no sustituyen permisos del sistema operativo
frente a procesos hostiles capaces de cambiar directorios concurrentemente.

### Correo y cuentas existentes

Se respeta la convención actual: correo verificado, o `usuario-<id>` si no está verificado.
`alm_espacio.carpeta` guarda la referencia inicial. Si se verifica el correo después de
crear la nube, el módulo se bloquea con explicación en lugar de abandonar o duplicar archivos.
El flujo existente de verificación mueve perfil/evidencias, pero **no mueve esta nube**.

En ese caso: detener escrituras, respaldar, trasladar exclusivamente `almacenamiento/`
a la carpeta de usuario resultante de `userFolder`, y actualizar `alm_espacio.carpeta`
mediante una operación administrativa revisada. No fusionar carpetas ni sobrescribir
destinos existentes. No se automatizó ese traslado.

Todo se guarda en la misma base MySQL existente: no hay `CREATE DATABASE`.
Al eliminar definitivamente una cuenta desde la aplicación (propietario o Admin),
se eliminan sus metadatos de nube dentro de la misma transacción y se registra
la eliminación de su subcarpeta `almacenamiento` en una cola duradera.
Requiere aplicar manualmente **026 y después 027-storage-account-removal.sql**.
No se cambia a CASCADE indiscriminadamente: se mantienen restricciones y se borran
las relaciones en orden. Un `DELETE FROM usuario` manual no elimina archivos del disco.

Después del commit se procesa la carpeta autorizada, renombrándola dentro de la carpeta
del usuario a `almacenamiento-baja-<uuid>` antes de borrarla. No se toca la carpeta
padre, perfiles, movimientos ni carpetas de otros módulos. Si falla montaje/permisos,
se devuelve una advertencia, se conserva la cola y se reintenta al arrancar el servicio
o tras otra operación de limpieza de cuentas. Se bloquea reutilizar una carpeta con
baja pendiente. Esta limpieza ya fue autorizada por la confirmación de eliminar cuenta;
no es una purga automática de la papelera por antigüedad.
Limpiar solo datos financieros conserva la nube.

## Plan por fases y entregables

| Fase | Código preparado | Pendientes / límites |
|---|---|---|
| 1 — Infraestructura | Raíz por usuario, aislamiento, disponibilidad/capacidad real del volumen, SQL manual, autenticación e integración de menú | Confirmación manual de versión MySQL, montaje y permisos |
| 2 — Archivos | Carpetas lógicas/subcarpetas, subir/reanudar, streaming/rangos, favoritos, renombrar/mover/copiar archivos, deduplicación, papelera/restauración, purga con cola y auditoría | No hay selección de cuotas por usuario, antivirus ni eliminación de carpetas |
| 3 — Fotos/álbumes | Galería paginada, miniaturas, agrupación por fecha, modal multimedia, zoom/gestos, EXIF, relaciones múltiples, portada, subidas directas, ZIP y enlaces revocables | No hay virtualizador de lista infinito, códecs de video adicionales ni miniaturas de video; orden manual limitado |
| 4 — Respaldo web | Identificación de navegador, lotes manuales, historial, progreso, pausa/reintentos/reselección | Sin respaldo automático, sincronización de carpetas, acceso a WhatsApp, condiciones Wi-Fi/carga ni eliminación local |
| 5 — Análisis local | SHA-256, Laplaciano/exposición/resolución, dHash, comparación visual, recomendaciones descartables | No hay OpenCV, pHash, CLIP/SigLIP, OCR, embeddings/FAISS, publicidad, memes, personas ni búsqueda semántica |
| 6 — Documentación | Este documento, instalación y guía de comprobaciones para el propietario | Rendimiento real y compatibilidad aún no comprobados |

No se presentan las fases 3–5 como implementación completa de toda la especificación inicial.
La búsqueda preparada es textual por nombre/metadatos; no se interpreta lenguaje natural.
El reconocimiento facial no está habilitado y no se generan datos biométricos.

### Archivos creados

- `almacenamiento/frontend/models.ts`: contratos del frontend.
- `almacenamiento/frontend/service.ts`: comunicación reutilizando `apiRequest` y formatos.
- `almacenamiento/frontend/upload.ts`: transferencia web y recuperación de identificadores.
- `almacenamiento/frontend/storage.ts`: componente Lit `<private-storage>`, navegación y vistas.
- `almacenamiento/server/errors.js`: errores explícitos y validadores.
- `almacenamiento/server/filesystem.js`: raíz autorizada, aperturas seguras, capacidad y SHA-256.
- `almacenamiento/server/repository.js`: aislamiento, relaciones y bloqueo transaccional por usuario.
- `almacenamiento/server/transfers.js`: fragmentos, reintentos, verificación, deduplicación y miniaturas.
- `almacenamiento/server/media.js`: streaming y rangos.
- `almacenamiento/server/archive.js`: ZIP por streaming.
- `almacenamiento/server/trash.js`: eliminación lógica y cola explícita de purga.
- `almacenamiento/server/analysis.js`: análisis local acotado y estados persistentes.
- `almacenamiento/server/routes.js`: endpoints.
- `almacenamiento/server/account-removal.js`: baja transaccional y limpieza física duradera.
- `server/migrations/026-private-storage.sql`: esquema completo para ejecución manual.
- `server/migrations/027-storage-account-removal.sql`: cola de baja sin FK a usuario.
- `almacenamiento/README.md`: entregables, límites e instrucciones.

### Archivos modificados

- `server/index.js`: despacha el namespace de almacenamiento dentro del servidor actual.
- `src/inicio/inicio.js`: importa la sección web y la monta por sesión.
- `almacenamiento/frontend/section.js`: acceso al módulo desde el menú.
- `tsconfig.json`: incluye los componentes TypeScript del módulo.
- `package.json`: declara `exifr` y `archiver`; no se instalaron dependencias.
- `README.md`: referencia a esta documentación.
- `server/account-removal.js`: integra la baja de nube y reintentos de limpieza.
- `src/inicio/account-removal.js`: advierte que eliminar cuenta elimina también la nube.

No se añaden nuevas variables de entorno. `PROFILE_PHOTO_DIR` es obligatoria para este módulo;
`APP_BASE_URL`, si está configurada, se reutiliza para comprobar el origen de las mutaciones.
Las credenciales de DB y sesión siguen gestionadas por los servicios existentes.

## SQL — ejecución exclusivamente manual

**Script:** `server/migrations/026-private-storage.sql`.

**Objetivo:** metadatos/relaciones, no almacenar originales en MySQL.
Contiene el SQL completo, comentarios, claves primarias/foráneas, restricciones e índices.

**Dependencias:** `usuario.id INT UNSIGNED`, columnas `correo`/`correo_verificado`
usadas por el código actual. No depende del catálogo de grupos de la migración 025.
Necesita MySQL **8.0.16 o posterior**, InnoDB, JSON, CHECK y CTE recursivas.
La versión real instalada no se consultó.

Antes de aplicarlo, ejecutar personalmente en el cliente MySQL de la base de la aplicación:

```sql
SELECT VERSION() AS version_mysql, DATABASE() AS base_actual;
SHOW CREATE TABLE usuario;
```

Resultado esperado: versión compatible y `usuario.id` del tipo indicado. Si no coincide,
no ejecutar el script hasta adaptar las relaciones. No compartir filas de usuarios ni credenciales.

**Orden:** respaldo previo → confirmar versión/esquema → ejecutar archivo 026 completo y luego 027 completo
en la misma base de `DB_NAME` → instalar dependencias y desplegar bajo control del propietario.

Tablas:
`alm_espacio`, `alm_carpeta`, `alm_blob`, `alm_dispositivo`, `alm_respaldo`,
`alm_archivo`, `alm_album`, `alm_album_archivo`, `alm_transferencia`,
`alm_enlace`, `alm_actividad`, `alm_purga`.

El script usa `CREATE TABLE IF NOT EXISTS`: repetible si no hay tablas parciales
incompatibles. No reconcilia cambios de estructura de tablas ya creadas.
No contiene operaciones destructivas sobre tablas existentes.
Las relaciones de propietario son compuestas para impedir referencias entre usuarios.

**Impacto:** nuevas tablas/índices, espacio para metadatos e historial. Eliminar una
cuenta desde la aplicación elimina también su nube y programa su limpieza física.
El planificador de MySQL no recibe eventos ni se crean purgas automáticas.

**Reversión no destructiva:** retirar del despliegue la integración del módulo, conservar
tablas y la subcarpeta de datos. No ejecutar DROP, DELETE o borrados físicos como reversión.
Para eliminarlos se necesitan respaldo y autorización expresa.

## Comandos que ejecuta exclusivamente el propietario

No se han ejecutado estos comandos.
Directorio de trabajo de cada comando Node/npm: **raíz de este repositorio en Lenovo**
(la carpeta que contiene `package.json`; no se conoce ni se inventa una ruta de checkout).

| Comando exacto | Objetivo / requisitos | Resultado esperado / problemas posibles |
|---|---|---|
| `node --version` | Conocer la versión; se recomienda Node 22 LTS para fs/promises, statfs y streaming usados | Mostrar versión. Si es antigua, revisar actualización antes del despliegue |
| `npm install` | Instalar dependencias declaradas y actualizar `package-lock.json`; Node/npm y acceso a registro necesarios | Instalar `exifr`/`archiver` y las dependencias del proyecto. Si falla por red o permisos, resolver antes de continuar |
| `npm run build` | Compilar frontend y comprobar TypeScript; solo cuando el propietario decida validarlo | Generar `dist/`; si TypeScript o Vite reportan errores, no desplegar |
| `npm run start` | Arrancar el backend existente después de SQL, dependencias, configuración y compilación | Servir aplicación con la infraestructura actual; evitar duplicar una instancia ya administrada por el servicio existente |

La instalación no fue ejecutada: el lockfile queda pendiente de regeneración por el propietario.
No usar `npm ci` con el manifiesto actualizado hasta actualizar y conservar el lockfile.
Si el repositorio se gestiona con pnpm, usar el gestor/lockfile habitual en lugar de mezclar gestores.
No se cambió el túnel ni se añadieron comandos Cloudflare.

SQL: abrir 026 y después 027 en el cliente MySQL existente, seleccionar explícitamente la
base configurada en Lenovo y ejecutarlos personalmente. No se da un comando con usuario,
contraseña o nombre de base inventados.

Configuración manual:

1. Verificar que `PROFILE_PHOTO_DIR` del servicio apunta a la raíz persistente real usada
   por perfiles y que el disco de datos está montado antes de iniciar Node.
2. No sobrescribir `.env` con `.env.example`. No pasar claves al frontend.
3. La cuenta de Node necesita atravesar/leer la raíz y crear carpetas de usuario cuando
   corresponda. Cada subcarpeta de nube se crea con modo `0700`. Restringir acceso de otros
   procesos y no usar symlinks.
4. Mantener HTTPS y no almacenar en caché `/api/storage/*` en el túnel/proxy.
   No publicar el directorio físico como carpeta estática.
5. Si existe un supervisor de servicios, usar su procedimiento actual de reinicio en vez
   de lanzar otra instancia con `npm run start`.
6. Abrir la web → Almacenamiento → Preparar almacenamiento privado con una cuenta de prueba propia.
   Hasta esa acción el backend no crea carpetas del módulo.

Para seleccionar futuros modelos, el propietario puede obtener recursos **en Lenovo**:

```sh
lscpu
free -h
```

Solo si Lenovo tiene NVIDIA y sus herramientas ya instaladas:

```sh
nvidia-smi
```

Estos comandos son informativos, no descargan modelos. Un comando inexistente no confirma
ausencia de GPU. Compartir únicamente CPU, RAM, GPU/VRAM y versión de sistema sin secretos.
La selección de CLIP/SigLIP/OCR/índice vectorial queda pendiente de esos datos.

## Endpoints web

Todos bajo `/api/storage`, autenticados con la sesión actual salvo los enlaces con token.
Las mutaciones requieren mismo origen; el cliente actual envía cookies same-origin.

| Método | Ruta | Operación |
|---|---|---|
| GET | `/dashboard` | Preparación, capacidad, distribución, historial y estado de análisis |
| POST | `/prepare` | Crear solo el espacio autorizado del usuario |
| GET | `/files` | Consultas por página de 60: `gallery`, `trash`, `favorite`, `folder`, `album`, `type`, `q`, `sort`, `from`, `to` |
| PATCH | `/files/:id` | Nombre/favorito/carpeta/recomendación, `action: trash` con confirmación o `restore` |
| DELETE | `/files/:id` | Purga lógica definitiva desde papelera con `confirmPermanent: true`; crea cola física si no hay referencias |
| POST | `/files/:id/copy` | Copia lógica compartiendo original |
| POST | `/files/:id/verify` | Releer SHA-256/tamaño; **no** autoriza eliminación local |
| GET/HEAD | `/files/:id/content` | Original con streaming/rangos; `download=true` fuerza descarga |
| GET/HEAD | `/files/:id/thumbnail` | Miniatura privada |
| GET/POST | `/folders` | Listar / crear |
| PATCH | `/folders/:id` | Renombrar/mover; validación de ciclos |
| GET/POST | `/transfers` | Estado / iniciar con UUID del cliente |
| PUT | `/transfers/:id/chunk?offset=...` | Hasta 1 MiB binario |
| POST | `/transfers/:id/finish` | Verificar hash, guardar metadatos y confirmar |
| DELETE | `/transfers/:id` | Cancelar con confirmación |
| POST | `/transfers/cleanup` | Solo temporales completados/cancelados, con confirmación |
| GET/POST | `/albums` | Listar / crear |
| PUT/DELETE | `/albums/:id` | Editar / eliminar solo álbum |
| POST | `/albums/:id/files` | Agregar o quitar hasta 60 relaciones |
| PUT | `/albums/:id/order` | Guardar orden manual hasta 60 elementos |
| GET | `/archive?album=...` o `/archive?folder=...` | ZIP64 por streaming; sin parámetros exporta archivos activos del usuario |
| GET/POST | `/devices` | Listar / identificar navegador web |
| GET/POST | `/backups` | Historial / abrir selección manual |
| POST | `/backups/:id/finish` | Cerrar selección solo si no hay transferencias pendientes |
| GET/PUT | `/settings` | Configuración validada |
| POST | `/analysis` | Iniciar lote local de hasta 100 originales pendientes |
| POST | `/analysis/retry` | Reencolar errores |
| GET | `/cleanup` | Recomendaciones de hasta 300 referencias recientes |
| POST | `/trash/cleanup` | Procesar hasta 100 purgas físicas previamente autorizadas |
| GET/POST | `/links` | Listar estados sin token / emitir enlace |
| DELETE | `/links/:id` | Revocar |
| GET/HEAD | `/shared/:token` | Descargar archivo compartido o consultar contenido del álbum |
| GET/HEAD | `/shared/:token/:fileId` | Descargar un miembro activo del álbum compartido |

Un enlace es una capacidad de lectura para quien lo tenga; no es una URL pública enumerable.
Se genera un token aleatorio de 256 bits y solo se conserva su SHA-256 en MySQL.
Vence en 1–30 días (interfaz: 7). Revocar impide nuevas solicitudes, pero no recupera descargas
ya hechas ni corta streams que ya se autorizaron. No enviar enlaces por canales no confiables.
El enlace de álbum devuelve un índice JSON con descargas, limitado a 1000 miembros; falta
la página pública de álbum para destinatarios sin sesión.

## Comportamiento de transferencias y recuperación

- Hasta 16 GiB por archivo; fotografías procesables hasta 64 MiB/100 megapíxeles.
- Concurrencia web: un archivo/fragmento a la vez. Hasta 100 transferencias pendientes por usuario.
- Reserva de seguridad de 256 MiB en el volumen y comprobación de espacio antes de escribir.
  No es cuota ni reserva global contra escrituras de otros servicios.
- Se verifica el tamaño y se relee SHA-256 antes de confirmar el original.
- El nombre/MIME del cliente no determina cómo se sirve: se identifica una lista acotada de
  cabeceras reales; formatos desconocidos se conservan como `application/octet-stream` y adjunto.
- JPEG/PNG/WebP/GIF: original intacto + miniatura WebP 480px. Animaciones se conservan
  originales; solo se procesa un fotograma para miniatura/análisis.
- HEIC/AVIF y otros formatos no reconocidos por esta entrega se conservan como archivo
  descargable, no se presentan falsamente como fotografía con miniatura.
- La deduplicación es por usuario y SHA-256; no se comunica la existencia de archivos de otros usuarios.
- Distintos archivos lógicos pueden compartir un original, incluso tras volver a seleccionar
  un archivo ya subido. El respaldo es manual y la deduplicación física **no equivale a**
  un detector incremental de todos los archivos locales.
- `sessionStorage` guarda el identificador de transferencia, no el archivo local.
  Reanudar exige volver a seleccionar el mismo archivo en el mismo contexto/destino.
  El prefijo ya recibido se compara byte a byte; puede volver a circular por el túnel.
- Cerrar pestaña/sesión o agotar almacenamiento del navegador puede perder el identificador
  local. La lista del servidor sigue disponible, pero no permite recuperar permisos de lectura
  de un archivo local. Revisar/cancelar pendientes antes de iniciar otra subida.
- Fallo en la confirmación: el temporal y el UUID permiten reintentar sin declarar éxito.
- Los temporales completados se conservan para tolerar fallos de commit y se borran
  **solo** con el botón confirmado de limpieza. Pueden duplicar temporalmente espacio ocupado.
- Error entre escritura física y registro MySQL puede dejar un original sin metadatos.
  No hay recolector automático de huérfanos en esta entrega: conservarlo hasta revisión
  administrativa, nunca borrar por antigüedad sin comprobar referencias/transferencias.

## Análisis local: precisión y recursos

No hay modelos descargados ni llamadas a Gemini/proveedores externos.
Se usa `sharp`, ya presente, para medir brillo, proporción de extremos, resolución,
varianza del Laplaciano de una vista reducida y hash diferencial dHash.
**dHash no es pHash** y una heurística de calidad no es un clasificador entrenado.

Resultados describen motivos sin inventar porcentajes de confianza.
La recomendación de conservación compara resolución × detalle; no conoce el valor
emocional ni puede determinar que una foto es prescindible.

Una imagen a la vez, hasta 100 por lote, 200 ms de separación; sin paralelismo entre
usuarios dentro de una instancia Node. La configuración permite pausar entre imágenes
y cambiar umbrales. El tamaño/píxeles están acotados, pero no hay garantía de cuota
estricta de RAM/CPU del proceso; ese aislamiento necesita recursos del servidor y una
decisión de despliegue. No ejecutar varios workers de Node para estos lotes sin
introducir un coordinador global.

Se conserva el estado en MySQL. Un análisis interrumpido en `procesando` se reencola
al iniciar un lote cuando su lease tiene más de 30 minutos.
No se repiten análisis exitosos automáticamente. Cambiar umbrales afecta nuevas
evaluaciones, no reescribe resultados históricos ni inicia un reanálisis masivo.
Análisis automático de nuevas subidas queda pendiente; esta entrega usa lotes explícitos.

La similitud considera hasta 300 referencias recientes, máximo 100 pares, y puede omitir
resultados de bibliotecas mayores. No es un índice global de todas las fotos.
Los duplicados exactos ya deduplicados no se cuentan como espacio físicamente recuperable.
Las imágenes con varios motivos no suman varias veces bytes; no se inventa una cantidad
de ahorro para similares sin que el usuario decida qué originales conservar.

## Papelera y acciones destructivas

- **Quitar de álbum:** elimina solo la relación.
- **Papelera de la nube:** cambia el estado de la referencia lógica, no toca el móvil.
- **Restaurar:** revierte el estado de la referencia lógica.
- **Eliminar definitivamente:** requiere confirmación explícita desde papelera; elimina
  la referencia, sus relaciones/enlaces y quita portadas que la usen. Si queda otra
  referencia (activa o en papelera), conserva el original físico.
- **Limpiar purgas pendientes:** otra confirmación procesa una cola duradera. Cada hash
  se vuelve a revisar contra metadatos vigentes antes de borrar solo original/miniatura
  dentro de la raíz del usuario.
- **Eliminar del dispositivo:** no existe en la versión web. Verificar SHA-256 en Lenovo
  no demuestra una segunda copia independiente ni concede permisos del sistema móvil.

No hay cron, temporizador ni retención que borre archivos por su cuenta.

## Guía de comprobaciones manuales para el propietario

Esta tabla es un procedimiento propuesto, **no resultados observados**.
Usar archivos propios prescindibles y dos cuentas de prueba; no probar purgas con
recuerdos únicos ni asumir que Lenovo es por sí solo un respaldo redundante.

| Comprobación manual | Resultado esperado |
|---|---|
| Abrir sin aplicar SQL | Mensaje explícito del esquema pendiente, no datos ficticios |
| Preparar sin `PROFILE_PHOTO_DIR`, disco desmontado o sin permisos | Fallo explícito, sin raíz alternativa |
| Preparar con configuración válida | Solo crea la subcarpeta del módulo bajo el usuario actual |
| Consultar Inicio | Capacidad del volumen y uso propio diferenciados; métricas procedentes de MySQL/disco |
| Subir JPEG propio con EXIF | Original descargado idéntico, miniatura separada; captura/cámara/GPS si existen y se pueden interpretar |
| Subir PDF, archivo arbitrario y video compatible | Archivos desconocidos como adjuntos; PDF descargable; video con controles si el navegador soporta su códec |
| Pausar/reseleccionar original | Fragmentos previos verificados y continuación; sin declarar completado antes de finalizar |
| Interrumpir conexión al confirmar | Reintento con mismo UUID sin duplicar la confirmación |
| Reseleccionar otro archivo con nombre/tamaño/mtime iguales | Si difiere el prefijo, rechazo, no mezcla silenciosa |
| Subir dos veces bytes idénticos | Pueden existir dos referencias; un solo original físico por usuario |
| Crear álbumes A/B y agregar una foto a ambos | Un solo original; quitarla de A conserva B/galería |
| Cambiar portada, descripción y orden visible | Cambios confirmados por backend; orden visible guardable en álbumes de hasta 60 elementos |
| ZIP de álbum/carpeta | Descarga ZIP64 con originales, nombres desambiguados; jerarquía física aplanada deliberadamente |
| Abrir archivo sin sesión o con ID de la otra cuenta | 401/404; no acceso al archivo ajeno |
| Crear/revocar/vencer enlace | Funciona hasta revocación/vencimiento; nuevas solicitudes posteriores rechazadas |
| Papelera/restaurar | No altera archivos locales; la referencia vuelve a la galería |
| Eliminar referencia con otra referencia vigente | Original conservado |
| Confirmar purga y luego procesar cola | Solo borra hashes sin referencias y deja registro de auditoría |
| Análisis local activado y lote solicitado | Progreso/estados reales; motivos heurísticos, sin borrado automático |
| Análisis desactivado durante lote | Pausa tras terminar imagen actual |
| Buscar una frase natural sin coincidencia textual | No inventa resultados semánticos |
| Abrir Liberar espacio | Eliminación local explícitamente no disponible |
| Pantalla móvil, teclado, Escape y gestos en visor | Interacción accesible; comprobar compatibilidad concreta del navegador |
| Verificar correo después de preparar nube sin verificar | Bloqueo con instrucciones de traslado; nunca cambia de raíz silenciosamente |
| Borrar cuenta con nube existente, tras respaldar datos prescindibles | Confirmaciones advierten eliminación de nube; metadatos desaparecen y se borra solo su subcarpeta almacenamiento |
| Borrar cuenta con disco inaccesible | Advertencia y cola duradera; al recuperar el disco y reintentar limpieza desaparece la subcarpeta sin tocar otros módulos |

## Riesgos y pendientes antes de producción

1. Ninguna comprobación fue ejecutada; se necesita revisión y aceptación del propietario.
2. Instalar dependencias y regenerar lockfile; confirmar MySQL 8 y Node.
3. Respaldar conjuntamente MySQL y el árbol físico. Una copia temporal en el mismo disco
   no es una segunda copia independiente.
4. No hay antivirus ni cuotas por usuario; usuarios autenticados pueden consumir su
   parte del volumen compartido. Mantener alta solo a usuarios confiables hasta decidir cuotas.
5. Los ZIP son streaming: un corte o purga concurrente puede interrumpir una descarga;
   el navegador debe descartarla y solicitarla de nuevo.
6. Galería limitada a 60 elementos por página con lazy loading y `content-visibility`.
   Eso no es un virtualizador infinito. Carpetas limitadas a 1000 en selector.
7. El orden de agrupación visual usa fecha de captura cuando existe, pero el orden
   de consulta predeterminado es fecha de respaldo. Falta índice de captura para
   cronología global de bibliotecas grandes.
8. No hay previsualizador Office/PDF aislado; descarga por seguridad. No hay miniaturas,
   EXIF o resolución de video ni conversión de códecs.
9. Falta página pública de álbum compartido, paginación de destinatarios y acceso
   secundario con contraseña. Un enlace es un token de capacidad revocable.
10. Falta interfaz de reordenamiento manual arbitrario; el endpoint existe, y la web
    permite conservar el orden visible por nombre/fecha/tamaño en álbumes pequeños.
11. Falta respaldo web incremental entre diferentes selecciones, enlaces de carpetas
    locales, notificaciones del sistema y programación automática.
12. Falta trasladar la nube automáticamente cuando se verifica el correo.
    La baja definitiva elimina la nube sin retención: exportar antes de confirmar.
13. OCR, publicidad/memes, etiquetas semánticas, embeddings, CLIP/SigLIP/FAISS y caras
    no están implementados. No se ofrecen como botones de IA simulada.
14. Separar workers y garantizar presupuestos estrictos de CPU/RAM requiere conocer
    Lenovo y autorización de configuración. No se alteró infraestructura para aparentarlo.
