# Rutinas · Tareas libres y grupos de actividades

Acceso: menú principal → **Rutinas**. Usa la sesión y la base MySQL existentes. El cambio de nombre es visual: se conservan `/api/momentum`, componentes y datos. Panorama permite iniciar grupos o tareas desde tarjetas; iniciar un grupo desglosa su primera actividad pendiente. El calendario usa verde para todas las actividades evaluadas completadas, amarillo para algunas y rojo para ninguna, sin colorear futuros ni grupos vacíos. Sin snapshot sigue siendo una evaluación con la configuración actual, no una obligación histórica. **Ir a hoy** cambia al mes actual y lleva al registro del día.
El resto de las tarjetas conserva su vista previa.

Los botones de acción muestran solo un icono: lápiz amarillo para **Editar** (oscuro en claro, luminoso en noche),
bote rojo para **Eliminar/archivar**, play para **Iniciar/Reanudar**, pause para **Pausar** y stop
para **Finalizar** solo el temporizador, sin completar. Check distingue **Completar/Terminada**;
guardar, cancelar, agregar, actualizar y navegar usan sus iconos correspondientes.
La bandera de completar grupo y los cuadritos de ordenar conservan su ayuda y nombres accesibles.
Son SVG locales compartidos, sin dependencias nuevas ni cambios en confirmaciones o datos.
`frontend/action-icons.js` comparte el contenido icono + nombre para lector de pantalla y la ayuda:
todos los botones de acción tienen `aria-label` y `title` explicativo. Al enfocarlos con teclado,
pasar el mouse o seleccionarlos con un toque aparece el mensaje en una región `status`, sin
interceptar la acción ni exigir un segundo toque. Escape lo descarta. La ayuda usa la capa superior
Popover cuando está disponible (posición fija como respaldo), ajustada a los bordes de la pantalla
y con texto multilínea; no queda recortada por paneles ni se mezcla con los iconos.
Las pestañas **Panorama / Iniciar / Agregar y editar**, los días del calendario y los nombres
de las microacciones SOS conservan su texto visible porque son opciones de navegación/contenido.
Los cuadritos mantienen los mismos eventos de arrastre y alternativa de orden por teclado.

## Preparar y probar

1. Con las migraciones anteriores aplicadas, ejecutar **una vez**, en la misma base que contiene `usuario`,
   el SQL completo de [`023-ajo-momentum.sql`](../../server/migrations/023-ajo-momentum.sql).
   No crea base, cuentas ni credenciales. Ambas tablas son InnoDB; `usuario.id` debe ser `INT UNSIGNED`.
   Después ejecutar **una vez** [`024-ajo-momentum-habitos.sql`](../../server/migrations/024-ajo-momentum-habitos.sql).
   Es aditiva: crea únicamente `momentum_habitos`; no altera ni elimina tareas o estados de 023.
   Ninguna migración se ejecuta automáticamente al arrancar.
2. Desde la raíz: `npm run server` y `npm run dev`, o `npm run build` y reiniciar el backend existente.
3. Iniciar sesión, entrar desde la tarjeta y crear una tarea en **Agregar y editar**. En **Iniciar**,
   SOS es opcional: propone tres textos
   deterministas editables; también puedes iniciar directamente con el título. Elegir duración e iniciar.
4. Recargar: el temporizador continúa. Pausar, recargar, reanudar y finalizar.
   Finalizar no completa la tarea: se marca desde la lista. Puedes editar, reabrir o eliminar con confirmación.
5. Abrir dos pestañas e intentar iniciar/pausar simultáneamente: un comando gana y el otro recibe conflicto
   con actualización de estado. Otra cuenta no puede ver ni modificar esas tareas.
6. En **Agregar y editar**, crear un grupo con nombre y meta, agregar actividades
   con minutos asignados. En **Iniciar**, iniciar la siguiente. Pausar/reanudar, recargar y confirmar **Terminada**.
   Probar también finalizar solo el temporizador y marcar el **check Terminada hoy** sin temporizador.
   Cancelar la confirmación no lo marca; al aceptar y recargar conserva el estado diario del servidor.
7. Pulsar la **bandera Completar grupo** y confirmar que marca **todas** sus actividades de hoy
   (no solo la siguiente). La ayuda visible y el título explican la acción. Un grupo vacío no se completa.
   Si hay un temporizador de otro grupo, primero hay que finalizarlo.
8. En **Agregar y editar**, mantener presionados los **cuadritos** y arrastrar arriba/abajo
   con mouse, dedo o lápiz (Pointer Events con captura; solo los cuadritos bloquean el desplazamiento táctil).
   Tras mover al menos 8 px aparece la vista previa y el destino; soltar dentro del mismo grupo guarda
   una sola operación. Escape, cancelar el puntero o soltar fuera del grupo descarta la vista previa sin guardar.
   No se arrastra desde la fila ni se mueven actividades archivadas o entre grupos. Durante sincronización
   o comandos pendientes no se permite reordenar. Pulsar los cuadritos sin arrastrar también muestra
   **Subir/Bajar**, utilizables con Tab y Enter/Espacio. Un error descarta la vista previa, avisa
   explícitamente y consulta el orden del servidor sin borrar borradores; si la respuesta se perdió,
   se conserva el mismo comando para reintentar sin duplicarlo. Recargar y verificar el orden y la siguiente
   actividad de **Iniciar**. Seleccionar una fecha del calendario en **Panorama**, editar nombres/orden/duración,
   eliminar una actividad con confirmación y comprobar que su histórico permanece; eliminar un grupo
   debe borrar todas sus sesiones, completitudes y logros, conservando los de otros grupos.
9. Comprobar la mascota sobre la barra de cada grupo en **Iniciar** y en las metas de **Panorama**:
   su posición corresponde a días logrados/meta, no al tiempo transcurrido. Con movimiento reducido del
   sistema no hay balanceo ni transición de posición.

Pruebas sintéticas (sin conexión a MySQL ni llamadas a servicios externos):

```sh
node --test venceLaProcrastinacion/server/{routes,habits,overview}.test.js venceLaProcrastinacion/frontend/*.test.js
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

- `GET /api/momentum/habits?timezone=America%2FMexico_City&date=2026-12-01&month=2026-12`.
  `timezone` es obligatoria y validada con `Intl`; `date` es opcional, fecha real `AAAA-MM-DD`.
  `month` es opcional, mes real `AAAA-MM` (años 0001–9999); por defecto, el mes local actual.
  Devuelve grupos/actividades activas, días logrados acumulados, temporizador, registro por actividad,
  sesiones medidas y snapshots de logros de la fecha elegida, más `overview`: todos los días del mes,
  sus grupos/actividades pertinentes, totales y comparación cuando hay evidencia suficiente.
  Una sola lectura privada del documento calcula el mes completo, sin consultas por día.
  No devuelve el historial de claves.
- `POST /api/momentum/habits`: cada comando necesita `command`, `commandId` (UUID nuevo),
  `version` (última devuelta) y `timezone`. El usuario siempre sale de la sesión existente.
  Comandos y campos adicionales:

  | Comando | Campos |
  | --- | --- |
  | `createGroup` | `title`, `goalDays`, `schedule` |
  | `editGroup` | `groupId`, `title`, `goalDays`, `schedule` |
  | `archiveGroup` | `groupId` |
  | `addActivity` | `groupId`, `title`, `durationSeconds` |
  | `editActivity` | `groupId`, `activityId`, `title`, `durationSeconds`, `position` |
  | `reorderActivity` | `groupId`, `activityId`, `position` |
  | `archiveActivity` | `groupId`, `activityId` |
  | `start`, `complete` | `groupId`, `activityId` |
  | `uncomplete` | `groupId`, `activityId`, `date` opcional (si se envía, debe ser hoy en la zona del registro) |
  | `completeGroup` | `groupId` |
  | `pause`, `resume`, `finish` | `sessionId` |

Nombres: grupo 1–120 caracteres; actividad 1–160. Meta: entero 1–3650 días (21 inicial es solo
un valor editable, no una promesa). Duración API: segundos enteros 60–14400; UI: minutos 1–240.

`schedule` se persiste dentro del JSON existente; no necesita SQL. Admite:

```json
{ "frequency": "daily", "startDate": "2026-12-07" }
{ "frequency": "weekly", "startDate": "2026-12-07", "weekdays": [1, 3, 7] }
{ "frequency": "monthly", "startDate": "2026-12-07", "day": 31 }
{ "frequency": "yearly", "startDate": "2026-12-07", "month": 2, "day": 29 }
{ "frequency": "once", "startDate": "2026-12-07", "date": "2027-03-14" }
```

Cada línea es un objeto de ejemplo independiente. Semana: lunes=1 a domingo=7, sin duplicados y con al menos un día.
Fecha única debe ser igual o posterior al inicio. Las fechas inexistentes en mensual/anual se ajustan al último
día del mes. `schedule` omitido conserva compatibilidad: grupos antiguos sin programación son diarios; una
edición que omite el campo no borra la configuración guardada. Las nuevas importaciones son diarias desde hoy.
`scheduledToday` en cada grupo de la respuesta permite distinguir los días libres. `start`, `complete` y
`completeGroup` rechazan fechas no programadas con 409 usando la zona horaria del registro. El calendario
solo evalúa actividades actuales en días programados, pero conserva sesiones y snapshots reales de otras fechas.
Editar el horario no cambia logros existentes ni permite reconstruir horarios históricos anteriores.
No se cambia la programación durante un temporizador activo/pausado; sí se puede finalizar ese temporizador.

Orden API: entero 1–100000, limitado a la última posición disponible si supera el tamaño del grupo.
`editActivity` y `reorderActivity` insertan la actividad en esa posición y desplazan las demás;
normalizan las posiciones activas a 1…N sin empates, en una sola escritura transaccional.
También se normaliza al agregar/archivar. Los empates antiguos se resuelven por identificador antes
de normalizar. Solo se puede mover dentro del grupo indicado; no se trasladan actividades entre grupos.
Reordenar no modifica títulos/duraciones, temporizadores ni snapshots y está permitido durante un
temporizador. El orden devuelto por el servidor determina la lista y la siguiente actividad pendiente.

### Qué cuenta y qué se conserva

- Cada actividad admite **una completitud por fecha local**. Un grupo vacío no suma días.
  Solo una confirmación explícita de **Terminada** o **Completar grupo** puede lograr un día, cuando ya están terminadas
  todas sus actividades vigentes. Los días son **acumulados, no consecutivos**; descansar no resta.
  Se muestra «Faltan X días para tu meta de hábito», con mínimo cero y sin garantizar formación de hábitos.
- Al lograr el día se congela fecha, título del grupo y conjunto de actividades con títulos/duraciones.
  Editar, agregar o archivar una actividad después **no recalcula ni invalida logros anteriores**, incluso ese mismo día.
  Cambiar la meta solo cambia los días faltantes. Agregar actividades afecta futuras confirmaciones sin
  deshacer un logro ya obtenido; eliminar actividades no concede por sí solo un día retroactivo.
  **Excepción explícita por corrección voluntaria de hoy:** desmarcar una actividad con `uncomplete`
  quita su completitud de la fecha local actual y, si el grupo deja de estar completo, quita únicamente
  su logro/snapshot de ese día. No cambia otros días, otros grupos ni sesiones o tiempos medidos.
  Reconfirmar todas las actividades vigentes restaura un solo logro y captura el conjunto de ese momento.
  No es un castigo ni una pérdida por descanso; editar configuración sigue sin revocar logros.
- Eliminar una actividad archiva, con confirmación; conserva su evidencia. **Eliminar un grupo**
  (`archiveGroup`, nombre conservado por compatibilidad) borra definitivamente el grupo, sus actividades,
  sesiones, completitudes y logros de todas las fechas. La confirmación advierte que no se puede deshacer.
  Las lecturas limpian también grupos archivados por versiones anteriores y guardan el JSON con versión
  nueva bajo el bloqueo del usuario. Se conservan las huellas de comandos para impedir replays.
  Una actividad con temporizador activo/en pausa no puede editarse ni archivarse; su grupo tampoco puede
  archivarse. Primero hay que finalizar el temporizador. Nombres y duración medidos quedan fotografiados
  en cada sesión, independientemente de posteriores ediciones.
- Hay **un temporizador de actividad** por usuario, independiente del temporizador previo de tareas libres.
  Nunca se mezclan referencias ni se imputan tiempos de tareas libres a grupos. Pueden coexistir ambos
  temporizadores; el panel identifica explícitamente el de actividades. Dentro de grupos se va una por una.
  Play y Reanudar llevan el scroll al contador al inicio de Iniciar. Confirmar Terminada desde ese
  contador inicia la siguiente pendiente del mismo grupo; checkbox, finish y caducidad no autoarrancan.
- `finish` guarda tiempo, pero no completa la actividad. Llegar a cero guarda la sesión como `expired`,
  también **sin completarla**. `complete` pide confirmación en UI, cierra su temporizador si lo hay,
  permite terminar antes de cero y registra la completitud. Sin temporizador no inventa tiempo: 0 ms
  nuevos. Varias sesiones legítimas de una misma actividad se suman, pero solo una completitud cuenta.
  No se añaden puntos/recompensas ni se duplican logros.
  El botón del contador envía `complete` con `startNext: true` y `sessionId`: exige que ese temporizador
  siga activo/en pausa y pertenezca a la actividad. Cierra y completa la actual, y crea una sesión desde
  cero para la siguiente actividad pendiente posterior en el orden del grupo, en una sola transacción.
  Omite archivadas y completadas; no vuelve al principio ni salta a otro grupo. Sin siguientes, termina.
  Un replay del UUID no vuelve a completar ni inicia otra sesión. Si cambió el temporizador responde 409.
  El checkbox omite esos campos y conserva su comportamiento de solo completar.
- El check **Terminada hoy** usa `completedToday` de la fecha local actual del backend, no de la
  fecha histórica seleccionada en Panorama ni de almacenamiento decorativo del navegador.
  Requiere la misma confirmación que **Terminada** y se marca solo tras sincronizar la escritura.
  Puede desmarcarse para reabrir la actividad **hoy**, previa confirmación que explica si se descontará
  el día logrado del grupo. El histórico de Panorama es de solo lectura. El comando usa UUID/versión
  y almacenamiento privado existentes; reintentos idénticos no vuelven a deshacer una recompletitud posterior.
  La UI envía la fecha de hoy; si cruza medianoche antes de procesarse, se rechaza con 409 para sincronizar.
- La bandera SVG accesible **Completar grupo**, con título y ayuda visible «Marca todas las actividades…»,
  pide confirmación explícita de completar el grupo entero. `completeGroup` confirma todas las
  actividades activas con un único comando/versión y una sola transacción; ignora las archivadas,
  rechaza grupos vacíos y conserva una sola completitud por actividad/fecha y un solo logro de grupo/fecha.
  Solo cierra el temporizador activo/en pausa si pertenece a una actividad de ese grupo; uno ajeno
  provoca conflicto sin completar nada. Guarda únicamente sus tramos efectivos existentes.
  Sin temporizador no crea sesiones ni añade tiempo a ninguna actividad. Repetir el mismo comando
  incluso otro día no vuelve a ejecutarlo; una nueva confirmación requiere UUID y versión nuevos.
- Todos los timestamps vienen del reloj MySQL. Pausar congela el acumulado; reanudar inicia otro tramo.
  El campo diario `report` conserva sesiones ya cerradas, con tiempo efectivo (no la duración asignada), sin pausas.
  `overview`, usado por Panorama, agrega también los tramos efectivos de sesiones en curso o en pausa.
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

## Pestañas, panorama y calendario

- Orden fijo: **Panorama** (inicial, ojo), **Iniciar** (bandera), **Agregar y editar** (plus),
  **Tienda** (shop, al final). Son pestañas solo-icono con nombre accesible y la ayuda descriptiva compartida.
  Tienda muestra grupos gratuitos publicados por Admin, con fotos circulares y actividades.
  Requiere `server/migrations/025-momentum-store.sql` después de 023 y 024.
  Admin gestiona borradores y publicaciones en Menú principal → Administración → Gestionar grupos.
  `GET /api/momentum/store` devuelve solo publicaciones; `GET/POST /api/admin/momentum-store`
  y `PUT /api/admin/momentum-store/:id` exigen rol Admin en el servidor.
  `importGroup` en `POST /api/momentum/habits` recibe `templateId` y las claves habituales de
  versión/idempotencia: copia actividades desde MySQL bajo el bloqueo del usuario, nunca desde
  el cliente. No copia sesiones ni logros ni duplica plantillas activas.
  Las fotos opcionales (JPG/PNG/WebP de hasta 5 MB) se envían como `imageData` en la misma
  escritura del grupo y se guardan en MySQL como WebP de 512 × 512. Las copias conservan
  una referencia a la foto del catálogo; despublicar conserva las copias y su acceso a la foto.
  No hay cobros ni monedas.
  Flechas izquierda/derecha,
  Inicio y Fin cambian y enfocan las pestañas; Tab accede al panel y sus controles.
  Los paneles de hábitos se ocultan sin desmontar los componentes: ambos temporizadores, borradores,
  reintentos, recuperación y sincronización permanecen activos al cambiar de pestaña.
  Solo el catálogo de Tienda se carga al abrir su pestaña y se vuelve a consultar al regresar.
  **Iniciar** contiene selección, SOS opcional y temporizadores; el CRUD de grupos, actividades y
  tareas libres está exclusivamente en Agregar y editar. No hay formularios de alta en Panorama.
- **Agregar y editar** comienza con los accesos solo-icono **Nuevo grupo** y **Nueva tarea libre**;
  «Mis tareas libres» aparece antes de los grupos. Altas y ediciones de grupos, actividades y
  tareas libres usan diálogos nativos (`showModal`), no formularios dentro de los listados.
  Cada diálogo tiene título, foco inicial, Guardar, Cancelar y cierre con X/Escape; al cerrar
  vuelve el foco al acceso. No se puede cerrar durante un guardado. Los errores y borradores
  permanecen al sincronizar; un fallo no cierra el diálogo. Los comandos inciertos de grupos
  se reintentan con su misma clave. El API existente de tareas libres no ofrece claves de alta:
  ante respuesta incierta se bloquea reenviar y se pide revisar la lista sincronizada antes
  de continuar explícitamente, para evitar duplicados. No se añaden tablas ni migraciones.
  El formulario operativo de enfoque/SOS sigue en **Iniciar**, junto al temporizador.
- La flecha a la derecha del título, junto a las acciones, pliega los grupos también en
  **Agregar y editar**. El estado de plegado es independiente del de **Iniciar**; conserva
  título, acciones y progreso diario compacto sin desmontar actividades, borradores ni relojes.
- Totales del mes seleccionado hasta hoy: milisegundos efectivos de sesiones de actividades
  (incluye tramos parciales de sesiones en curso/en pausa al sincronizar), completitudes únicas
  por actividad/fecha y días logrados por grupo. Dos grupos logrados el mismo día cuentan dos.
  Las pausas no suman; el límite es el tiempo asignado a cada sesión. Varias sesiones se suman;
  una actividad completada sin temporizador aporta cero tiempo. Tramos entre medianoches se
  dividen en la zona fija del registro, no en la zona actual del dispositivo.
  La gráfica diaria tiene alternativa tabular con valores exactos; un cero significa ausencia
  de tiempo registrado, no incumplimiento. El panorama se actualiza con la sincronización
  existente, no con otro temporizador ni otra ronda de peticiones.
- La comparación usa desde el primer día del mes hasta ayer (o el mes completo si es pasado)
  frente al bloque inmediatamente anterior de igual número de días. Solo aparece si la primera
  evidencia histórica alcanza el comienzo del bloque anterior y hay evidencia en ambos bloques.
  Excluye el día actual incompleto de ambos totales comparados, sin quitarlo de los totales del mes.
  Compara días locales completos, no extrapola meses parciales ni inventa porcentajes desde cero.
  Días sin evidencia aportan cero
  registros, sin afirmar que el usuario utilizó la aplicación. La evidencia son sesiones,
  completitudes o logros; no hay fecha histórica de adopción ni registro de visitas.
- Las metas muestran días logrados acumulados de cada grupo activo, respecto a su meta actual,
  independientemente del mes seleccionado. Las tareas libres muestran sus cantidades actuales,
  separadas: 023 solo conserva el último temporizador y no tiene histórico de completitudes;
  no se inventan sus minutos históricos ni se mezclan con los de grupos.
- La barra de cada grupo reutiliza `/Ajolote financiero mexicano sonriente.png`: Ajo se sitúa según
  `min(días logrados / meta, 1)`, con etiqueta explícita de días acumulados y valores nativos de progreso.
  Su pequeña carrera es únicamente decorativa, no suma tiempo ni avance y no predice logros.
  La imagen es decorativa para lectores de pantalla; `prefers-reduced-motion: reduce` elimina tanto
  su animación como la transición de posición. No se descargan imágenes nuevas.
- En Iniciar y Panorama, un helper compartido muestra además **Progreso diario · Hoy**:
  actividades completadas hoy / total vigente, pendientes y porcentaje. Solo todas las actividades
  vigentes completadas dan 100%; sin actividades muestra 0/0, 0 pendientes y 0%, nunca un día completo.
  Esta barra no depende de la fecha histórica seleccionada ni sustituye la carrera/meta acumulada.
- Mes anterior/siguiente y **Hoy** consultan un mes agregado; seleccionar otro día del mismo mes
  no hace peticiones. El día enumera grupos activos actuales y su evidencia en esa fecha.
  Los grupos eliminados ya no aparecen. Muestra estado completo/parcial/sin actividad, actividades evaluadas,
  faltantes, tiempos asignados y reales, sesiones y confirmaciones.
  **Completo** exige el snapshot de logro persistido; editar o quitar actividades nunca concede
  un logro retrospectivo. El snapshot conserva títulos, conjunto y duraciones originales;
  registros adicionales posteriores aparecen aparte sin alterar ese conjunto.
- Si no hay snapshot, la evaluación usa las actividades actuales y lo advierte explícitamente:
  no hay historial completo de altas/ediciones para reconstruir obligaciones antiguas.
  Sesiones/completitudes de actividades archivadas en grupos vigentes se conservan como evidencia adicional; las sesiones muestran
  su nombre y duración históricos. Un grupo vacío no suma días. Fechas futuras muestran solo
  configuración y ausencia de registros, no obligaciones nuevas.
- Este cambio reutiliza el JSON de 024: **no necesita SQL ni nueva migración**.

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
