# Ajo Momentum · Tareas libres y grupos de actividades

Acceso: menú principal → **Ajo Momentum**. Usa la sesión y la base MySQL existentes.
El resto de las tarjetas conserva su vista previa.

## Preparar y probar

1. Con las migraciones anteriores aplicadas, ejecutar **una vez**, en la misma base que contiene `usuario`,
   el SQL completo de [`023-ajo-momentum.sql`](../../server/migrations/023-ajo-momentum.sql).
   No crea base, cuentas ni credenciales. Ambas tablas son InnoDB; `usuario.id` debe ser `INT UNSIGNED`.
   Después ejecutar **una vez** [`024-ajo-momentum-habitos.sql`](../../server/migrations/024-ajo-momentum-habitos.sql).
   Es aditiva: crea únicamente `momentum_habitos`; no altera ni elimina tareas o estados de 023.
   Ninguna migración se ejecuta automáticamente al arrancar.
2. Desde la raíz: `npm run server` y `npm run dev`, o `npm run build` y reiniciar el backend existente.
3. Iniciar sesión, entrar desde la tarjeta y crear una tarea. SOS es opcional: propone tres textos
   deterministas editables; también puedes iniciar directamente con el título. Elegir duración e iniciar.
4. Recargar: el temporizador continúa. Pausar, recargar, reanudar y finalizar.
   Finalizar no completa la tarea: se marca desde la lista. Puedes editar, reabrir o eliminar con confirmación.
5. Abrir dos pestañas e intentar iniciar/pausar simultáneamente: un comando gana y el otro recibe conflicto
   con actualización de estado. Otra cuenta no puede ver ni modificar esas tareas.
6. En **Ajo · Mis grupos de actividades**, crear un grupo con nombre y meta, agregar actividades
   con minutos asignados e iniciar la siguiente. Pausar/reanudar, recargar y confirmar **Terminada**.
   Probar también finalizar solo el temporizador y marcar una actividad sin temporizador.
7. Completar todas las actividades del grupo: se logra un día. Seleccionar una fecha en el registro,
   editar nombres/orden/duración, eliminar con confirmación y comprobar que el histórico permanece.

Pruebas sintéticas (sin conexión a MySQL ni llamadas a servicios externos):

```sh
node --test venceLaProcrastinacion/server/{routes,habits}.test.js venceLaProcrastinacion/frontend/{momentum,habits}.test.js
npm run build
git diff --check
```

## API privada

Todas las rutas requieren la cookie de sesión habitual, mediante `getUserId`:

- `GET /api/momentum`: tareas del usuario y temporizador con `serverNow`, `elapsedMs` y `version`.
- `POST /api/momentum/tasks`: `{ "title": "Preparar informe" }`.
- `PATCH /api/momentum/tasks/:id`: `{ "title": "Abrir documento", "completed": true }` (campos opcionales, al menos uno).
- `DELETE /api/momentum/tasks/:id`: borra solo una tarea propia.
- `POST /api/momentum/timer`: `{ "command": "start", "commandId": "<UUID nuevo>", "version": 0,
  "taskId": 1, "action": "Abrir documento", "durationSeconds": 300 }`.
  `pause`, `resume` y `finish` solo necesitan comando, UUID y versión devuelta por la última lectura.
  Las duraciones admitidas por API son de 60 a 3600 segundos enteros; la interfaz ofrece 2, 5, 10 y 25 minutos.

## Persistencia y concurrencia

- Una sola fila de estado por usuario serializa **todas** las escrituras y las lecturas que vencen el
  temporizador, con conexión dedicada, transacción y bloqueo `FOR UPDATE`. Los propietarios se filtran
  en cada consulta de tareas; no hay vista familiar ni excepciones de administrador.
- Reloj MySQL, no fechas del cliente. El tiempo acumulado se congela al pausar y se calcula al consultar.
  Al alcanzar el límite se persiste `finished` en la siguiente petición; no hace falta proceso en segundo plano.
  La interfaz deriva el contador del reloj del servidor y sincroniza cada 15 segundos, al recuperar foco y al vencer.
- Cada transición requiere la versión vigente. Un comando repetido **idéntico al último confirmado**
  devuelve el estado actual sin reaplicarse; reutilizar esa clave con otros datos da `409`.
  Reintentos antiguos, posteriores a otro comando, se rechazan por versión: no se conserva historial de claves.
  Ante pérdida de respuesta, la interfaz permite reintentar el mismo UUID y versión.
- Para editar, completar o borrar una tarea en enfoque hay que finalizar primero, incluso en pausa.
  Borrar la tarea del último enfoque limpia su microacción del estado. Las FK eliminan tareas y estado
  al eliminar la cuenta. El borrado exclusivamente financiero no borra Momentum.

## Grupos privados y API de hábitos

- `GET /api/momentum/habits?timezone=America%2FMexico_City&date=2026-12-01`.
  `timezone` es obligatoria y validada con `Intl`; `date` es opcional, fecha real `AAAA-MM-DD`.
  Devuelve grupos/actividades activas, días logrados acumulados, temporizador, registro por actividad,
  sesiones medidas y snapshots de logros de la fecha elegida. No devuelve el historial de claves.
- `POST /api/momentum/habits`: cada comando necesita `command`, `commandId` (UUID nuevo),
  `version` (última devuelta) y `timezone`. El usuario siempre sale de la sesión existente.
  Comandos y campos adicionales:

  | Comando | Campos |
  | --- | --- |
  | `createGroup` | `title`, `goalDays` |
  | `editGroup` | `groupId`, `title`, `goalDays` |
  | `archiveGroup` | `groupId` |
  | `addActivity` | `groupId`, `title`, `durationSeconds` |
  | `editActivity` | `groupId`, `activityId`, `title`, `durationSeconds`, `position` |
  | `archiveActivity` | `groupId`, `activityId` |
  | `start`, `complete` | `groupId`, `activityId` |
  | `pause`, `resume`, `finish` | `sessionId` |

Nombres: grupo 1–120 caracteres; actividad 1–160. Meta: entero 1–3650 días (21 inicial es solo
un valor editable, no una promesa). Duración API: segundos enteros 60–14400; UI: minutos 1–240.
Orden: entero 1–100000; los empates se ordenan por identificador de creación.

### Qué cuenta y qué se conserva

- Cada actividad admite **una completitud por fecha local**. Un grupo vacío no suma días.
  Solo una confirmación explícita de **Terminada** puede lograr un día, cuando ya están terminadas
  todas sus actividades vigentes. Los días son **acumulados, no consecutivos**; descansar no resta.
  Se muestra «Faltan X días para tu meta de hábito», con mínimo cero y sin garantizar formación de hábitos.
- Al lograr el día se congela fecha, título del grupo y conjunto de actividades con títulos/duraciones.
  Editar, agregar o archivar después **no recalcula ni invalida logros anteriores**, incluso ese mismo día.
  Cambiar la meta solo cambia los días faltantes. Agregar actividades afecta futuras confirmaciones sin
  deshacer un logro ya obtenido; eliminar actividades no concede por sí solo un día retroactivo.
- Eliminar archiva, con confirmación en interfaz; no borra sesiones, completitudes ni logros.
  Una actividad con temporizador activo/en pausa no puede editarse ni archivarse; su grupo tampoco puede
  archivarse. Primero hay que finalizar el temporizador. Nombres y duración medidos quedan fotografiados
  en cada sesión, independientemente de posteriores ediciones.
- Hay **un temporizador de actividad** por usuario, independiente del temporizador previo de tareas libres.
  Nunca se mezclan referencias ni se imputan tiempos de tareas libres a grupos. Pueden coexistir ambos
  temporizadores; el panel identifica explícitamente el de actividades. Dentro de grupos se va una por una.
  Al terminar se muestra la siguiente; **nunca se autoarranca**.
- `finish` guarda tiempo, pero no completa la actividad. Llegar a cero guarda la sesión como `expired`,
  también **sin completarla**. `complete` pide confirmación en UI, cierra su temporizador si lo hay,
  permite terminar antes de cero y registra la completitud. Sin temporizador no inventa tiempo: 0 ms
  nuevos. Varias sesiones legítimas de una misma actividad se suman, pero solo una completitud cuenta.
  No se añaden puntos/recompensas ni se duplican logros.
- Todos los timestamps vienen del reloj MySQL. Pausar congela el acumulado; reanudar inicia otro tramo.
  El reporte muestra sesiones ya cerradas, con tiempo efectivo (no la duración asignada), sin pausas.
  Si cruzan medianoche, sus tramos se reparten entre fechas locales, también con cambios de horario.
  La completitud y logro pertenecen a la fecha local de la confirmación, no necesariamente a la del inicio.
  Al recargar días después, el vencimiento se fecha en el instante real de fin de la cuenta regresiva.
- El navegador propone `Intl.DateTimeFormat().resolvedOptions().timeZone`; se valida y muestra la zona.
  La primera escritura **fija esa zona para el registro del usuario**, evitando reinterpretar días
  históricos al viajar o cambiar el dispositivo. Las lecturas devuelven esa zona; escrituras con otra
  zona reciben 409. No hay editor de zona en este incremento. No se usa el día UTC del cliente.

### Concurrencia y almacenamiento de grupos

`momentum_habitos.documento` es un documento JSON privado por usuario: grupos, actividades,
sesiones con tramos, completitudes, snapshots diarios, versión y huellas de comandos. Se lee/escribe
en la misma transacción y bajo el mismo bloqueo `momentum_estado FOR UPDATE` que las tareas libres.
Una petición fallida revierte todo. La FK conserva la política de borrado al eliminar la cuenta.

Cada escritura exige versión vigente; dos pestañas no pueden aplicar cambios sobre la misma versión.
Los UUID de hábitos se conservan **durante toda la vida del registro**, no solo el último comando:
repetir el mismo cuerpo no reaplica tiempos/altas/completitudes, incluso tras otros comandos;
reutilizar UUID con otro cuerpo da 409. Una clave nueva sobre versión vieja da 409 y actualiza la UI,
sin reenvío ciego. La UI bloquea doble clic y conserva el comando incierto en `sessionStorage`,
separado por usuario, para reintentarlo con idéntico UUID/versión incluso tras recargar.
Errores de red/5xx conservan esa identidad; los errores 4xx permiten corregir tras sincronizar.
Si el navegador bloquea ese almacenamiento, el reintento funciona en la instancia abierta, pero
no puede recuperarse el comando incierto después de recargar.

## Límites deliberados

Modo **local**, sin IA externa ni controles de IA ficticios. El backend guarda tareas y solo el último
enfoque **de tareas libres** (microacción, duración, estado y metadatos técnicos); los grupos sí
conservan su registro diario e historial de sesiones. No guarda conversaciones ni emociones.
No hay gamificación. No es un servicio offline: necesita backend y MySQL.
El tiempo sigue mientras cierras la pestaña, pero no hay notificaciones ni alarmas del sistema.
La edición de la microacción/duración se realiza antes de iniciar; para cambiarlas hay que finalizar.
Los grupos usan un documento transaccional orientado a uso personal: sin paginación, purga automática,
índices analíticos ni exportación masiva. El tamaño y coste de lectura/escritura crecen con el historial;
debe normalizarse/paginarse antes de uso de alto volumen. No hay proceso de fondo: vencimientos se
persisten en la siguiente petición con su timestamp de fin real.

Las pruebas usan dobles SQL transaccionales y plantillas Lit; no sustituyen una prueba de migración sobre MySQL
ni una revisión visual en navegador. La migración no se ejecutó sobre ninguna base real durante el desarrollo.
