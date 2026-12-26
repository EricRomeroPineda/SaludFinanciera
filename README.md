# Salud Financiera

## Gestionar tu negocio

El apartado activo empieza vacío. **Agregar negocio** registra el nombre, el tipo
(**Inversión clásica** o **Punto de venta**) y pregunta dónde controlar el dinero:
una **cuenta exclusiva del negocio**, con saldo inicial cero y separada de las
cuentas personales, o una **cuenta del usuario**, elegida explícitamente. Vincular
una cuenta no mueve dinero; en ese caso se muestra el saldo de esa cuenta, no un
saldo independiente. Todavía no se registran inversiones, ventas ni movimientos
del negocio.

Aplica una sola vez, con respaldo previo, **`server/migrations/040-business.sql`**
después de las migraciones existentes, incluida la 029. Despliega frontend y
backend juntos. Los negocios se guardan en MySQL y solo los consulta su dueño.
Una cuenta vinculada no puede eliminarse. El borrado de información del usuario
incluye sus negocios, cuentas exclusivas e imágenes.

El formulario permite personalizar el icono con el mismo **editor de imágenes**
de las tarjetas (JPG, PNG o WebP, hasta 5 MB), con correo verificado. La imagen
se normaliza con el motor existente y se guarda en
`PROFILE_PHOTO_DIR/<correo-del-usuario>/tarjetas/<uuid>.webp`, nunca en el
navegador ni en una carpeta compartida de negocios. El negocio y su imagen se
registran juntos; si falla el registro se revierte. El lápiz de la imagen
permite reemplazarla después usando las mismas rutas autenticadas.

La tarjeta completa abre una vista blanca de **Gestión de negocio**, con el nombre
destacado y el detalle del saldo y de la cuenta exclusiva o personal vinculada.
El nombre también es un botón accesible por teclado; no hay botón separado de abrir.
**← Volver a mis negocios** aparece junto a **← Menú principal**.
El bote de basura, arriba a la derecha y alineado con la imagen, abre la
confirmación de borrado sin activar la tarjeta. El icono del tipo de negocio
acompaña su texto y se mantiene aunque haya una imagen personalizada.
El borrado también está disponible dentro del negocio.
**Eliminar negocio** consulta el saldo actual y muestra una
confirmación irreversible en un modal de tonos rojos que pide escribir `aceptar`
en minúsculas. El modal bloquea la interacción con el fondo; Cancelar o Escape lo cierra,
excepto mientras se procesa el borrado. El botón de eliminación permanece deshabilitado
hasta completar correctamente todos los campos y confirmaciones de la opción elegida;
si se invalida un campo, vuelve a deshabilitarse. Hay dos opciones:
transferir todo el saldo de la cuenta exclusiva a una cuenta personal de débito,
nómina o efectivo y descargar un reporte, o eliminar sin conservar registros ni
transferir el saldo. La transferencia registra un ingreso de cierre en la cuenta
personal; con saldo cero no crea un movimiento. El reporte se descarga antes de
confirmar y aclara que todavía no existe historial de ventas/inversiones ni un
cálculo de ganancias: el saldo no se presenta como utilidad.

Si el negocio ya está vinculado a una cuenta personal, ambas opciones conservan
esa cuenta, su saldo y su historial; únicamente se elimina el vínculo, sin duplicar
dinero. El borrado elimina el negocio y su cuenta exclusiva por cascada; la imagen
se retira y se borra su archivo. Si falla la limpieza, se muestra una advertencia
y queda en la cola de limpieza existente. La transferencia,
el movimiento y el borrado se confirman en una sola transacción, con comprobación
de propietario y saldo vigente. Esta función no requiere otra migración SQL.

### Cortes mensuales del panorama

Con respaldo previo y la aplicacion detenida, aplica una sola vez
`server/migrations/042-monthly-financial-close.sql`, despues de la 041. Requiere
MySQL 8 y las tablas/columnas de las migraciones anteriores. Despliega frontend
y backend juntos. No se ejecuta automaticamente la migracion.

El mes calendario actual sigue en vivo. Al consultar un mes terminado se muestra
su corte de solo lectura, con saldos, credito, deuda, pagos, ingresos, gastos,
ahorro y detalle de cuentas, movimientos (sin limite de 250), planes,
suscripciones y prestamos. Se puede descargar el JSON completo con categorias y
distribuciones de presupuesto. No copia los archivos binarios de imagenes o
evidencias ni las conversaciones de IA.
Si ya habia movimientos capturados con fecha futura, el JSON tambien los conserva
por separado; no se incluyen en la actividad del periodo, pero los saldos siguen
reflejando el estado registrado de las cuentas y planes.

`finanza_historial` conserva las versiones financieras mediante triggers
transaccionales, incluso para escrituras directas en MySQL. Un proceso del backend
comprueba cada minuto los meses pendientes y guarda los cortes en
`finanza_corte_mensual`; tambien se materializan al consultarlos. Si el servidor
estuvo apagado, reconstruye los cierres pendientes desde esas versiones, no desde
los saldos actuales. Los meses sin cambios conservan los saldos anteriores. Los
cortes guardados nunca se sobrescriben al editar o eliminar datos posteriormente.
Las modificaciones retroactivas no reabren cortes; quedan en el estado vigente.
La vista anual de un año terminado toma el saldo al cierre de diciembre, no la
suma de saldos mensuales. La vista familiar exige pertenencia vigente y muestra
los cortes individuales de los integrantes actuales.

Los limites de mes usan la fecha/hora de MySQL (`CURRENT_DATE` y
`CURRENT_TIMESTAMP`); configura una zona horaria coherente y no la cambies durante
la operacion. Las versiones se fechan al ejecutar cada operacion dentro de su
transaccion, no con la fecha contable capturada en el movimiento. Evita mantener
transacciones manuales abiertas al atravesar un cambio de mes.

Los meses anteriores a activar la funcion o crear el usuario se indican como
**Sin corte historico**. Se consultan directamente todos los movimientos del
mes o año que aun esten registrados (sin el limite de 250 del panorama), incluso
en la vista familiar autorizada, y se calculan sus totales actuales de ingresos,
gastos, ahorro y margen de movimientos (ingresos menos gastos y aportaciones).
El panorama recalculado aparece tambien junto al corte inmutable de los meses
cerrados: registros retroactivos modifican el panorama, nunca el corte original.
El detalle de movimientos se despliega en Panorama sin depender de los ultimos
250 del tablero. Es informacion variable: ediciones, eliminaciones y registros
retroactivos cambian el resultado; los nombres relacionados pueden reflejar su
estado actual. El margen no representa el saldo y no se inventan saldos pasados.
Esta consulta no requiere SQL ni una nueva migracion.
**Ahorro acumulado del año** suma aportaciones reales a planes desde enero hasta
el cierre seleccionado (hasta el mes actual en vivo), sin incluir saldos
arrastrados de años anteriores ni porcentajes sugeridos del presupuesto salarial.
El **Ahorro total** sigue siendo el saldo acumulado de los planes.

El borrado completo de informacion del usuario elimina tambien sus cortes y
versiones financieras y reinicia el seguimiento. El historial crece con cada
escritura; incluyelo en los respaldos y en la planificacion de espacio en MySQL.

### Cache y sincronizacion de apartados

Aplica una sola vez `server/migrations/041-section-cache.sql` despues de la 040,
con respaldo previo. Requiere las tablas de las migraciones anteriores. Despliega
frontend y backend juntos y reinicia `apps`.

`cache_apartado_version` mantiene versiones para Finanzas, Familia, Negocios,
Almacenamiento, Rutinas, Catalogo, Perfil y Administracion. Los triggers incrementan
las versiones en la misma transaccion del cambio, incluso desde MySQL. Las
versiones son compartidas por apartado para cubrir transferencias y consultas
familiares: un cambio de otro usuario puede invalidar tambien ese apartado, pero
no comparte sus datos. El servidor entrega tokens por usuario autenticado, nunca
contadores de actividad de otros usuarios.

Las respuestas JSON de consulta se conservan en memoria, separadas por sesion y
ruta completa. Se comprueban versiones antes de reutilizarlas; la primera lectura
y los cambios descargan datos normalmente. Una segunda comprobacion evita guardar
respuestas si hubo cambios durante la descarga. No hay modo sin conexion ni
localStorage: los fallos se muestran y cerrar sesion limpia toda la cache.

El navegador mantiene un canal de eventos SSE autenticado. Al guardar datos por
la API, el servidor avisa solamente a otras sesiones conectadas del mismo usuario;
ellas verifican versiones y actualizan el apartado afectado, sin recargar la pagina.
No se identifica el dispositivo por huella y no se envian datos financieros por
el canal. El backend revisa periodicamente la sesion del canal y lo cierra al
perder validez. Los triggers de MySQL siguen invalidando las versiones de todos
los usuarios del apartado para cubrir accesos familiares, escrituras directas a
la base y otros procesos: se detectan al volver a la ventana o con la comprobacion
de respaldo cada cinco minutos (en un cambio externo puede tardar hasta ese
intervalo). Los tokens caducan diariamente para los calculos por fecha; ya no
provocan actualizaciones cada minuto. El panorama financiero conserva su contenido
mientras actualiza los datos en segundo plano. Los apartados abiertos respetan
los formularios en edicion; las escrituras locales invalidan la cache incluso
cuando su respuesta es incierta. El canal SSE requiere que el proxy no almacene
en cache ni interrumpa `/api/cache/events`; si no conecta, sigue funcionando
el respaldo. No se cachean autenticacion, enlaces compartidos, consultas de IA
ni temporizadores con hora del servidor.
Las imagenes de perfil, fondos, tarjetas y catalogo usan cache privada con ETag:
se comprueban sesion, permisos y referencia vigente antes de responder 304.
No se descargan otra vez sus bytes si siguen iguales. El contenido privado de
Almacenamiento conserva su politica actual y no se almacena en la cache JSON.
Los archivos estaticos compilados con hash usan cache publica inmutable; el HTML
y los archivos sin hash se revalidan con ETag para recibir las nuevas versiones.

## WhatsApp automático del calendario

En **Salud financiera → Calendario → Notificaciones por WhatsApp**, con su ícono,
o en **Perfil → WhatsApp en mi perfil**, cada usuario
guarda en MySQL la activación, el país, su número internacional, la hora diaria y la zona
horaria (por defecto `America/Mexico_City`). Activarlo autoriza enviar los detalles
financieros a ese número mediante la instancia de Evolution API del servidor;
no se envían estos avisos a los contactos de préstamos.

Con respaldo previo, aplica una sola vez **`server/migrations/035-calendar-whatsapp.sql`**
y después **`server/migrations/036-calendar-whatsapp-customization.sql`**.
Si ya aplicaste la 035, ejecuta únicamente la 036. Despliega frontend y backend juntos.
Conserva en el entorno privado de Node:
`WHATSAPP_ENABLED=true`, `WHATSAPP_API_URL`, `WHATSAPP_INSTANCE` y
`WHATSAPP_API_KEY`. No subas claves reales a Git ni las envíes al navegador.
La instancia debe estar conectada a WhatsApp. No requiere nuevas dependencias.

El número, el país y los mensajes empiezan deshabilitados para edición; usa sus
lápices y **Guardar configuración** para personalizarlos. El selector incluye
países habituales y permite un número internacional completo para otros países.
Calendario y Perfil utilizan exactamente los mismos ajustes y rutas autenticadas.
La tabla de tipos permite personalizar el texto inicial para pagos y cortes de tarjetas, deudores
que te deben, deudas que pagas, suscripciones/servicios y aportaciones. Admite
hasta 500 caracteres y las variables `{nombre}` y `{fecha}`; los detalles
financieros reales se agregan siempre, con iconos, para conservar la información.

Cada tipo incluye **Vista previa de prueba** y **Probar**: con confirmación,
envía un mensaje de datos ficticios al número guardado, usando el mensaje guardado
de ese tipo, incluso si la automatización está desactivada. Guarda primero tus
ediciones. Hay un límite persistente de una prueba por usuario por minuto.
Abrir el formulario o la vista previa nunca envía mensajes.
El **Historial de notificaciones** muestra todos los intentos, incluidas pruebas,
en páginas de 50 registros, con fecha, evento, texto y estado. Los mensajes de
intentos anteriores a la migración 036 no se pueden reconstruir.

El backend revisa cada minuto mientras está funcionando, sin depender del
navegador. A partir de la hora elegida envía **un mensaje por evento de hoy**:
tarjeta (pago: nombre, fecha, importe y pendiente descontando abonos/confirmaciones;
corte: aviso independiente para revisar el estado de cuenta),
deuda por pagar o cobrar (persona, compromiso, principal, abonos, saldo, cuenta
y notas), servicio/suscripción (nombre, costo, frecuencia y forma de pago) y
plan (aportación, meta, ahorro y pendiente). Incluye datos de depósito cuando
corresponden. Reutiliza las recurrencias del calendario y omite pagos de tarjetas ya cubiertos,
préstamos liquidados, suscripciones inactivas, referencias sin fecha de inicio
y planes terminados o no programados. No registra ni efectúa pagos.

El **corte de tarjeta** se avisa en la fecha exacta guardada en la tarjeta,
incluso si el pago anterior está cubierto, sin confundirlo con un cobro.
La campana lo muestra desde dos días antes hasta el día del corte y permite
abrir Tarjetas; WhatsApp lo envía ese día a la hora y zona configuradas, con
su propio mensaje editable y botón **Probar**. Usa la configuración existente:
no requiere SQL adicional. No se inventan cortes mensuales ni se recuperan
avisos de días pasados; actualiza la fecha registrada para el siguiente ciclo.

Los mensajes empiezan con **LIFEKIT** en negritas y un encabezado de tipo;
WhatsApp no permite cambiar el tamaño de fuente. Los datos de depósito se envían
en líneas separadas, sin alterar su contenido, para copiar y pegar. Las
suscripciones identifican **Automático (domiciliado)**, **Manual (no domiciliado)**
o la ausencia de una forma de pago configurada.

En **Deudores**, el ícono de WhatsApp abre un modal con **Mensaje personal desde
mi cuenta** (conserva el chat y mensaje personalizado anteriores) y **Aviso de
cobro desde Notificaciones**. La segunda opción es solo para préstamos **Me
deben** pendientes con comunicación habilitada y teléfono del deudor válido;
requiere que la persona acepte esos avisos. Carga una vista previa actualizada
y no envía nada hasta pulsar **Confirmar y enviar al deudor**.

El aviso del servidor incluye nombre del deudor, fecha de compromiso real,
saldo, nombre del usuario que solicita el pago, su WhatsApp guardado en
Perfil/Calendario y su enlace de contacto; agrega los datos de depósito de la
cuenta propia vinculada, si existen. Dice explícitamente que es únicamente una
notificación y dirige las aclaraciones al usuario, no a la cuenta del servidor.
Solo indica “hoy” si la fecha coincide con el día de su zona horaria; distingue
compromisos futuros y vencidos. Incluye la URL pública `APP_BASE_URL` (por defecto
`https://lifekit.work`) y la atribución a Eric Romero Pineda.

Los datos se recalculan al confirmar: si cambian el destinatario, saldo, fecha,
contacto o contenido, hay que abrir de nuevo la vista previa. Solo hay **un
intento por préstamo, número y día**, registrado en el mismo historial del calendario,
sin reintentos automáticos ante respuestas inciertas. No registra cobros ni
modifica movimientos.

**Aviso automático al deudor:** aplica una sola vez, con respaldo previo,
`server/migrations/037-loan-whatsapp-automatic.sql`, después de las migraciones
035 y 036. En el modal, abre **Aviso de cobro desde Notificaciones**, revisa la
vista previa, marca el check, selecciona una **hora personalizada para ese
préstamo** y pulsa **Guardar aviso automático**. El check empieza desactivado y
el consentimiento y horario se guardan en `prestamo`.

El backend revisa cada minuto y envía únicamente el día de compromiso, a partir
de la hora elegida y con la zona horaria del calendario del usuario. La hora es
independiente de sus recordatorios personales; tampoco requiere activar esos
recordatorios. Usa el WhatsApp guardado del deudor y el contacto del usuario,
consulta el saldo actual y no envía a préstamos liquidados o con comunicación
desactivada. No recupera días anteriores ni repite al día siguiente. Si se
guarda después del horario en el día de compromiso, se enviará en la próxima
revisión. No se permite activar una fecha de compromiso ya pasada.

Manual y automático comparten la misma reserva diaria para evitar duplicados,
incluso tras reinicios. Desmarcar y guardar evita nuevos intentos; no cancela
envíos ya aceptados. Desactivar la comunicación del préstamo también desactiva
su programación. Debe mantenerse el backend encendido y desplegarse junto con
el frontend actualizado.

**Indicador e historial de lectura:** aplica una sola vez, con respaldo previo,
`server/migrations/038-whatsapp-delivery-status.sql`, después de la 037.
Cada tarjeta de **Me deben** muestra el estado del último aviso de su compromiso
actual. Pulsarlo abre el texto exacto, destinatario, fecha, estado y mensajes de
compromisos anteriores. La pantalla consulta cambios cada 30 segundos mientras
está abierta; también permite actualizar el historial manualmente.
Cambiar la fecha no borra mensajes ni genera avisos inmediatos: el indicador
pasa al nuevo compromiso y la automatización usa su nueva fecha.

**Cambio de número y eliminación de mensajes:** aplica una sola vez, con respaldo
previo, `server/migrations/039-loan-whatsapp-recipient.sql`, después de la 038.
El indicador y la reserva diaria consideran el número actual del deudor. Cambiar
el número conserva los mensajes anteriores, marcados **Este mensaje no es del
número actual**, pero no bloquea el envío al nuevo número. Cada mensaje tiene
**Eliminar mensaje** con confirmación: borra únicamente el registro de la app,
no el mensaje en WhatsApp, y deja de contar como enviado. Esto permite un nuevo
intento, incluso automático si sigue activado y corresponde enviarlo hoy.
Los avisos en proceso no se pueden eliminar. Los registros antiguos sin
destinatario se identifican como no verificables y no cuentan para el número actual.

✓ significa aceptación/envío; ✓✓ entrega; ✓✓ azules lectura confirmada.
Sin recibo de lectura no se afirma que el deudor no lo haya leído (puede haber
desactivado sus confirmaciones). Los mensajes personales enviados desde la
cuenta del usuario no se pueden rastrear desde la app.

Para recibir confirmaciones configura el webhook **MESSAGES_UPDATE** de la
instancia Evolution hacia `https://<tu-dominio>/api/whatsapp/webhook`, sin añadir
el nombre del evento a la URL. Define en el entorno privado del backend
`WHATSAPP_WEBHOOK_SECRET` con un secreto aleatorio de al menos 32 caracteres
y configura el mismo valor en la cabecera personalizada
`x-whatsapp-webhook-secret` del webhook de Evolution. Reinicia el backend.
No uses la API key como secreto del webhook ni compartas ninguno.
Solo se aceptan eventos de `WHATSAPP_INSTANCE`; los recibos tardíos y repetidos
no disminuyen el estado. La tabla de recibos permite procesarlos incluso si
llegan antes de guardar el ID del mensaje enviado. Requiere una versión de
Evolution que envíe `messages.update`/`MESSAGES_UPDATE` con `key.id`/`keyId` y
`status` (SERVER_ACK, DELIVERY_ACK, READ o sus códigos numéricos).
Si no configuras el webhook o WhatsApp no confirma lectura, seguirá mostrando
“Enviado · Lectura no confirmada”, nunca palomitas azules inventadas.

Una clave única usuario/fecha/evento/destinatario reserva cada intento **antes** de llamar a
Evolution API y evita duplicados entre procesos o reinicios. Los fallos se
registran y aparecen en **Historial de notificaciones**; no se reintentan automáticamente,
porque una respuesta perdida puede corresponder a un mensaje ya aceptado.
“Enviado” indica aceptación del proveedor, no entrega o lectura. Si el servidor
reinicia después del horario, procesa lo pendiente de ese mismo día; no
recupera días anteriores. Desactivarlo evita nuevos intentos, pero no cancela
mensajes que el proveedor ya recibió. Debe mantenerse el backend encendido.
Borrar los datos financieros desactiva esta opción y elimina el número, país, mensajes y los
intentos guardados; borrar la cuenta elimina también todo el historial.

Validación sin enviar mensajes reales:
`node --test saludFinanciera/server/calendar-whatsapp.test.js server/whatsapp.test.js saludFinanciera/frontend/calendar-whatsapp.test.js`.
Para los avisos de cobro: `node --test saludFinanciera/server/loan-whatsapp-notification.test.js saludFinanciera/frontend/loan-whatsapp.test.js`.

## Almacenamiento privado web

La sección Almacenamiento se integra en el menú, el backend y las sesiones existentes.
**Acceso temporalmente en mantenimiento:** el menú principal coloca primero los apartados activos; Almacenamiento muestra **En mantenimiento**. Solo Admin puede entrar y usar sus propias funciones; para los demás el botón está deshabilitado y, si ya estaba seleccionado, se muestra el aviso en lugar del visor. El backend comprueba el rol actual en MySQL y bloquea también las API y enlaces compartidos para usuarios no administradores durante el mantenimiento. Los archivos se conservan. Para reabrir el apartado, cambia `maintenance` a `false` y `available` a `true` en `almacenamiento/frontend/section.js`.
Las tarjetas aparecen en orden: **activas primero**, luego **en mantenimiento**, ambas bajo **Activos y en mantenimiento**. Rutinas está activa y comparte el diseño y alineación de Salud financiera. Las demás empiezan en una fila separada bajo **Próximamente**, tanto en escritorio como en móvil. Mantenimiento permite acceso solo a Admin y usa una etiqueta amarilla, no una etiqueta de activo.
La carpeta autorizada es `<PROFILE_PHOTO_DIR>/<carpeta-del-usuario>/almacenamiento`.
Requiere aplicar manualmente `server/migrations/026-private-storage.sql`, después
`server/migrations/027-storage-account-removal.sql` e instalar
las dependencias declaradas antes de usarla. No se ejecutaron pruebas, instalaciones,
compilaciones ni SQL de esta entrega. Alcance, límites, comandos para el propietario,
endpoints y guía manual en [almacenamiento/README.md](almacenamiento/README.md).
Es una implementación web; no incluye Capacitor ni respaldo móvil nativo.

## Rutinas y tienda de grupos

El apartado antes llamado Ajo Momentum ahora se muestra como **Rutinas**, conservando sus datos y rutas. Panorama incluye tarjetas para iniciar los grupos propios o agregados desde la tienda y las tareas libres pendientes. Iniciar una rutina selecciona hoy, abre Iniciar, desglosa su tarjeta y comienza la primera actividad pendiente no archivada. Las tareas libres usan su temporizador existente. Iniciar y Agregar y editar muestran grupos y actividades como tarjetas; se conservan edición, confirmaciones y reordenamiento.

El calendario distingue **verde: todas las actividades evaluadas completadas; amarillo: algunas; rojo: ninguna**. Los días futuros y los días sin actividades quedan sin color. El tiempo de enfoque por sí solo no cuenta como una actividad completada. Se respetan los snapshots de logros; sin snapshot, se compara con las actividades actuales sin inventar obligaciones históricas. Las tareas libres no tienen historial diario y no alteran esos colores. Hoy se destaca y **Ir a hoy** cambia al mes actual y desplaza al registro de esa fecha.

Las tarjetas de Rutinas son **rectangulares verticales y compactas**, con anchos acotados de 220–250 px para grupos y tienda, y 180–220 px para tareas y actividades. Se colocan lado a lado sin ensanchar una tarjeta solitaria para llenar toda la pantalla; en pantallas estrechas se ajustan al espacio disponible. Los nombres y controles se apilan y el contenido desglosado puede crecer sin recortarse. El reordenamiento de actividades conserva su columna vertical.

Cada grupo muestra **Tiempo estimado** en Panorama, Iniciar, Agregar y editar y Tienda: suma las duraciones configuradas de sus actividades vigentes y lo expresa en minutos o en horas y minutos. Es el tiempo de la rutina completa, no el tiempo real medido ni el tiempo restante; no incluye pausas, descansos o actividades archivadas. Se recalcula al cambiar las actividades y no requiere SQL.

**Play y avance del contador:** iniciar o reanudar una actividad lleva el scroll al contador al principio de Iniciar. Confirmar **Terminada · Guardar y confirmar** desde ese contador guarda el tiempo real y comienza automáticamente la siguiente actividad pendiente, en el orden del mismo grupo, omitiendo completadas y archivadas. El panel muestra cuál sigue y su duración. Al terminar la última no inicia otro grupo. Marcar el **checkbox**, completar todo el grupo, finalizar solo el temporizador o llegar a cero no arranca otra actividad. El guardado y el inicio siguiente son una sola operación transaccional e idempotente; no requiere SQL.

**Programación de rutinas:** al crear o editar un grupo, elige **Diaria**, **Semanal** (uno o varios días), **Mensual** (día 1–31), **Anual** (mes y día elegidos en calendario, ideal para cumpleaños) o **Fecha única**. La fecha de inicio limita desde cuándo aplica. El 31 en meses cortos se ajusta al último día; el 29 de febrero cae el 28 en años no bisiestos y recupera el 29 cuando corresponde. Una fecha única no se repite.

Panorama e Iniciar muestran los grupos previstos para hoy; Agregar y editar mantiene todos. El calendario incorpora los grupos solo en sus fechas programadas, sin marcar incumplimientos en días libres; puedes seleccionar una fecha futura para ver sus actividades. El servidor impide iniciar o completar grupos fuera de su día, y no permite cambiar su programación con su temporizador activo. Las rutinas anteriores siguen diarias; los grupos recién agregados desde la tienda son diarios desde su importación y pueden personalizarse. Los logros ya registrados conservan sus snapshots; sin snapshot, la evaluación usa la programación actual y no reconstruye configuraciones antiguas. Las tareas libres siguen independientes. La programación se guarda en `momentum_habitos.documento`: **no requiere SQL adicional**, pero deben desplegarse frontend, backend y `shared/routine-schedule.js` juntos.

**Eliminar un grupo es definitivo:** con confirmación, borra sus actividades y todos sus registros, sesiones, completitudes y logros de cualquier fecha, quitándolos del calendario, Panorama y comparaciones. Los demás grupos y las tareas libres no cambian; primero debe finalizarse su temporizador activo o pausado. Los grupos que versiones anteriores habían archivado al eliminarlos se limpian del JSON al volver a consultar Rutinas, en la transacción del usuario. No requiere SQL adicional: se reutiliza `momentum_habitos.documento`. El borrado individual de una actividad sigue archivándola y conservando su evidencia.

Antes de desplegar, respalda MySQL y aplica una sola vez `server/migrations/025-momentum-store.sql`, con las migraciones 023 y 024 ya instaladas. Recompila el frontend y reinicia el backend (`npm run serve`).

En **Menú principal → Administración → Gestionar grupos**, solo Admin puede crear y editar grupos con descripción, meta de días, entre 1 y 50 actividades y foto opcional JPG/PNG/WebP de hasta 5 MB. La imagen se recorta al centro, se convierte a WebP de 512 × 512 y se muestra circular. El catálogo y las fotos se guardan en MySQL; inclúyelos en los respaldos.

Activa **Publicar en la tienda** para mostrar el grupo en **Rutinas → Tienda**. Free, VIP y Admin pueden agregarlo gratis a sus hábitos: se copian nombre, meta y actividades sin sesiones ni logros. La copia se personaliza en **Agregar y editar** sin modificar el catálogo. No se duplica un grupo ya agregado; tras eliminarlo puede agregarse de nuevo. Los reintentos del mismo comando son idempotentes. Despublicar no elimina copias existentes. Las fotos se comparten por referencia: sustituir una foto del catálogo actualiza también sus copias; las fotos de borradores solo son accesibles para Admin o usuarios que ya agregaron ese grupo.

## Asistente Ajo

### Consejos guardados durante 30 minutos

Cada consejo incluye contexto calculado localmente del mes (gastos, diferencia registrada o cantidad de movimientos). Los importes no se envían a Gemini: recibe señales generales de margen y gasto para proponer acciones distintas, incluso sin historial comparativo. Se eliminan líneas duplicadas y las versiones anteriores de consejos se renuevan una vez al actualizar este formato.

Con movimientos disponibles, el prompt exige analizar lo registrado sin pedir información adicional ni condicionar el análisis a completar registros. Solo permite sugerir un primer registro cuando no hay movimientos en ninguno de los dos meses consultados. La tarjeta superior de calificación usa el mismo ancho del contenido financiero, sin el límite de 1180 px.

Aplica una sola vez `server/migrations/022-ajo-advice-cache.sql` para guardar las respuestas de consejos por usuario en MySQL. Durante 30 minutos se reutiliza la respuesta, incluso tras recargar o registrar movimientos; al vencer se genera el nuevo análisis con los datos actuales dentro de Salud Financiera. Los mensajes siguen rotando cada 20 segundos sin llamar a Gemini. También se conserva temporalmente el aviso de fallo para evitar reintentos costosos. El bloqueo transaccional evita generaciones simultáneas para el mismo usuario; borrar información financiera elimina esta caché. Los consejos analizan lo disponible sin exigir clasificar o completar datos como condición para opinar, y reconocen los límites sin inventar cifras.

### Calificación mensual

El indicador se muestra en un bloque propio debajo del encabezado, con la imagen de Ajo y los ingresos y gastos guardados que sustentan la puntuación del mes, para evitar que quede recortado entre los controles de apariencia. Conserva la evaluación original, no los totales modificados después de evaluarla.

Aplica una sola vez **`server/migrations/021-ajo-monthly-rating.sql`**, con respaldo previo. Crea `ajo_evaluacion_mensual`, con clave única usuario/mes, puntuación opcional, ingresos, gastos y fecha de evaluación. En Salud Financiera, junto a Noche, se consulta la evaluación del mes el último día, o del mes anterior en una visita posterior. Si ya existe, no se consultan movimientos ni se recalcula. Se guarda incluso «Datos insuficientes» si no hay ingresos positivos; completar registros después no cambia esa evaluación.

La regla acordada es `max(0, min(100, redondear(100 × (ingresos − gastos) / ingresos)))`. Verde desde 20, naranja desde 10 y rojo por debajo. Excluye transferencias, pagos de tarjetas, aportaciones y préstamos; incluye compras con crédito. Solo usa datos propios, no familiares ni Gemini. La fecha y los días hasta el siguiente fin de mes se calculan con el calendario del servidor. Es una instantánea de registros, no un diagnóstico integral; si se genera el último día, los movimientos posteriores de ese día no la cambian. Borrar la información financiera elimina también estas evaluaciones.

El análisis automático solo se activa dentro de **Salud Financiera**, no en el menú, perfil ni otros módulos. Pulsar la mascota desde el menú abre Salud Financiera antes de consultar. Los consejos usan los registros del mes actual; solo si no existe ninguno se consulta el mes anterior y cada consejo lo aclara explícitamente. No tener ingresos registrados no equivale a no tener movimientos ni a tener ingresos pendientes de cobro.

Con **Usar IA** activado, Ajo genera consejos junto a la mascota al cargar la página y al actualizar los datos financieros (incluido guardar un movimiento). El permiso se conserva por usuario en la sesión de la pestaña; inicialmente está desactivado. Solo envía señales generales de registros disponibles, gasto frente a ingresos, tendencia quincenal y clasificación pendiente, nunca importes ni identificadores. Los consejos se identifican como IA y rotan cada **20 segundos** sin nuevas llamadas al proveedor. Cambios seguidos se agrupan brevemente para evitar llamadas duplicadas; las respuestas anteriores se descartan al cerrar sesión o cambiar datos. Si Gemini falla, el botón sigue abriendo el chat y muestra el error con reintento dentro del panel. La rotación no implica análisis continuo ni garantiza salud financiera.

Preguntas como **«cómo ves mis registros de este mes»** abren un resumen local del periodo con ingresos, gastos, diferencia registrada, gasto mayor y pendientes de clasificar. Las transferencias y los pagos a tarjetas no duplican el gasto. Funciona sin Gemini; la orientación opcional no recibe cifras personales. Si la intención es ambigua o faltan datos, Ajo pide aclaración sin llamar a Gemini para evitar respuestas genéricas desconectadas de la consulta.

El check **Usar IA** permanece junto a la papelera en el encabezado. Su icono de información explica ambos modos al pasar el mouse o enfocarlo. Las opciones locales siguen disponibles en ambos modos: activarlo las identifica como **con IA** y agrega orientación general de Gemini; desactivarlo muestra **sin IA** y no llama al proveedor. **Explicar mi quincena** incluye siempre un comentario calculado en el servidor con las fechas exactas, el gasto registrado y la diferencia frente al periodo anterior comparable, distinguiendo registros en cero de registros ausentes. Con IA se agrega un consejo general, sin enviar los resultados financieros ni sus fechas a Gemini.

El icono de papelera **Borrar conversación** del encabezado pide confirmación y limpia el historial de Ajo en esta pestaña, el contexto y los borradores, sin eliminar movimientos ni otros registros financieros. El chat queda abierto con el saludo inicial. Durante una operación en curso el botón permanece deshabilitado. Un HTTP 400 de Gemini indica una solicitud rechazada: Ajo identifica las razones estructuradas de clave inválida o vencida y, en los demás casos, pide revisar modelo, configuración y condiciones del proyecto, sin exponer el cuerpo privado del proveedor. El aviso por sí solo no corrige la configuración externa.

El modelo de Gemini se configura en el entorno privado de Node con `GEMINI_MODEL` (por defecto `gemini-3.5-flash-lite`; admite el nombre con o sin `models/`). Google indicó que `gemini-2.5-flash` ya no está disponible para usuarios nuevos, aunque figure en `/models`, y recomendó `gemini-3.5-flash-lite`. Comprueba siempre `generateContent` con la clave vigente: un HTTP 404 puede indicar que el modelo no existe o no está disponible para la clave. Si `GEMINI_MODEL` sigue establecido con el modelo antiguo en `.env` o systemd, el valor explícito prevalece sobre el nuevo valor predeterminado; actualízalo y reinicia el backend. Cambiar el mensaje de error no restablece el acceso al proveedor. Los HTTP 401/403 requieren revisar autenticación/permisos y el 429 indica cuota o límite de solicitudes; Ajo conserva la respuesta local en esos casos. No compartas la clave ni la guardes en archivos de ejemplo o en Git.

#### Diagnostico de Gemini con systemd

El backend carga el `.env` de la raiz del proyecto mediante una ruta absoluta
relativa a `server/environment.js`, antes de crear la conexion a MySQL o usar
Gemini. Conserva la precedencia habitual: una variable ya definida por el proceso
(incluidos `Environment=`, `EnvironmentFile=` o `node --env-file`) prevalece sobre
el archivo. No sobrescribe claves ni cambia credenciales automaticamente.
`GOOGLE_API_KEY` no se usa como sustituto y nunca reemplaza `GEMINI_API_KEY`.
No se exige un prefijo de clave: se aceptan tambien claves que empiezan por `AQ`.

La integracion usa REST nativo, no Vertex AI ni un SDK con seleccion automatica
de credenciales: `POST https://generativelanguage.googleapis.com/v1beta/models/<modelo>:generateContent`,
con `x-goog-api-key` y `trim()`, sin clave en la URL ni `Authorization: Bearer`.
El exito de `GET /models` no demuestra el acceso a `generateContent`.

Despues de actualizar los archivos, ejecuta en Ubuntu:

```sh
cd ~/Documentos/Apps
node --test server/environment.test.js server/gemini.test.js server/ajo-advice-cache.test.js server/ajo.test.js saludFinanciera/frontend/ajo-chat.test.js
npm run build
node server/check-gemini.js
sudo systemctl show apps -p User -p WorkingDirectory -p EnvironmentFiles -p FragmentPath -p DropInPaths -p MainPID
sudo systemctl restart apps
sudo systemctl status apps --no-pager
sudo journalctl -u apps --since "5 minutes ago" --no-pager | grep -F '[GEMINI]'
```

`check-gemini.js` envia unicamente una instruccion sintetica para responder OK,
usa el modelo y el cliente de produccion, no necesita MySQL y no imprime el texto
generado. Consume una solicitud del proveedor. La prueba desde la terminal usa
el entorno de esa terminal, NO el de `apps`; comprueba tambien una consulta nueva
en Ajo y revisa sus logs. Una respuesta local correcta no demuestra exito de IA:
busca `result: "ready"` / `"httpStatus":200` en `[GEMINI] generateContent`.

Al arrancar, `[GEMINI] configuration` informa de la ruta del `.env`, si se cargo,
el directorio de trabajo, el modelo, la fuente de la clave y banderas booleanas.
`inheritedKeyOverridesFile: true` confirma que una clave heredada difiere de la
del archivo. `googleApiKeyPresent` informa de una variable adicional, pero
`googleApiKeyUsed` siempre es falso. No se imprimen claves, fragmentos, hashes,
longitudes, prompts, respuestas ni datos financieros.

Si hay un conflicto de fuentes, revisa **localmente y sin compartir su contenido**
la unidad/drop-ins y sus `EnvironmentFile` indicados por `systemctl show`.
Si quieres que la unica fuente de la clave sea el `.env` del proyecto (y este
contiene tu clave vigente), puedes agregar con `sudo systemctl edit apps`:

```ini
[Service]
UnsetEnvironment=GEMINI_API_KEY
```

Esto retira del proceso la variable definida por systemd para que la cargue el
archivo; no modifica el archivo ni su clave. Si `ExecStart` inyecta otra clave con
`env` o `node --env-file`, corrige esa fuente tambien. Si el directorio de trabajo
es incorrecto, configura `WorkingDirectory` con la ruta absoluta real del proyecto.
Tras editar una unidad: `sudo systemctl daemon-reload` y
`sudo systemctl restart apps`. No publiques `systemctl cat`, `Environment`,
`/proc/.../environ` ni el `.env`: pueden contener secretos.

Cada generacion registra referencia local, modelo, estado HTTP y los codigos
estructurados reconocidos de Google (`UNAUTHENTICATED`, `API_KEY_INVALID`,
`CREDENTIALS_MISSING`, restricciones o cuota). El mensaje libre y los metadatos
de Google no se imprimen porque pueden repetir credenciales o informacion de la
solicitud. Errores de red, tiempo agotado, JSON invalido y respuesta vacia se
distinguen del HTTP 401; no se convierten artificialmente en autenticacion fallida.

Los consejos exitosos conservan su cache de 30 minutos, invalidada al reiniciar
el backend. Los fallos no se guardan ni se reutilizan; el frontend reintenta los
consejos a los 30 segundos. Se ignoran registros anteriores de la cache sin
requerir borrar tablas ni aplicar SQL. Los avisos temporales de IA no se restauran
como estado actual desde `sessionStorage`; las respuestas financieras locales se
mantienen. Recarga el navegador despues de desplegar el frontend actualizado.

Ajo aparece en las pantallas con sesión iniciada; su botón abre un chat que conserva el hilo en `sessionStorage` durante la pestaña y lo borra al cerrar sesión. Acepta texto libre u opciones rápidas. El backend usa siempre la sesión actual, solo permite operaciones de la cuenta del usuario y guarda gastos únicamente después de una confirmación. Las confirmaciones de gasto usan una clave persistida para no duplicar movimientos al pulsar dos veces; las evidencias se asocian mediante las rutas existentes, que vuelven a verificar permisos.

Ajo reutiliza los servicios de Panorama/Cuentas, Calendario, Metas y Deudores. “¿Cuánto dinero tengo?” separa efectivo y débito, ahorro apartado, deuda de tarjetas y crédito disponible; un saldo desconocido aparece como dato pendiente, no como cero. Conserva la cuenta, los filtros y el periodo durante la conversación: prueba “¿Cuánto tengo en BBVA?”, elige una cuenta por su nombre si hay varias, continúa con “¿Y cuánto gasté de esa cuenta esta quincena?” y “Muéstrame el gasto más grande”. Puedes cambiar entre Mis datos y Familiar (solo consulta); cada petición familiar vuelve a comprobar la membresía, y no permite clasificar ni pagar movimientos ajenos.

La sección fija y plegable **Sugerencia de Ajo** prioriza compromisos próximos que el saldo quizá no cubra, aumentos de gasto en quincenas comparables, gastos sin categoría y metas pendientes. Muestra el dato que la motiva y una acción. Descartar guarda únicamente su identificador por usuario en el navegador; se vuelve a mostrar un consejo cuando cambia la situación. Clasificar abre una vista previa con cuenta, importe y categorías existentes; confirmar modifica solo la categoría y es idempotente. Registrar pago abre un borrador de transferencia desde una cuenta propia hacia la tarjeta, descontando abonos y confirmaciones manuales de su importe sugerido; solo confirmar guarda el movimiento, usando la misma clave idempotente que los gastos. Los cambios actualizan sugerencias, consultas anteriores del chat y las pantallas financieras abiertas. Ver movimientos abre el registro con los filtros de cuenta/periodo y permite quitarlos. Crear meta abre el formulario existente.

“¿Me alcanza?” detalla las cuentas incluidas, el periodo y los compromisos de tarjetas, suscripciones, aportaciones y deudas registrados. Usa las reglas compartidas de abonos y fechas programadas; no pronostica gastos desconocidos. Si faltan saldos, importes o fechas, muestra los datos considerados sin presentar un estimado completo. Una quincena anterior sin registros se distingue de una con importe cero; ninguna genera porcentajes. Todas estas consultas y acciones funcionan sin Gemini o cuando está sin cuota. Las pruebas de Ajo usan dos usuarios ficticios y comprueban continuidad, permisos familiares, intentos de acceder a recursos ajenos, clasificación confirmada, idempotencia y fallos del proveedor. Ejecútalas con `node --test saludFinanciera/ajo.test.js saludFinanciera/server/ajo-service.test.js saludFinanciera/server/ajo-finance.test.js saludFinanciera/frontend/ajo-chat.test.js server/ajo.test.js`.

Antes de desplegar Ajo, respalda la base MySQL y aplica una sola vez `server/migrations/020-ajo-assistant.sql` en la base indicada por `.env`; añade la descripción opcional de movimientos y la clave de idempotencia. No elimina ni cambia saldos existentes. Reinicia con `npm run serve` para compilar y arrancar frontend/backend. Para orientar con Gemini, configura `GEMINI_API_KEY` únicamente en el entorno privado de Node; es opcional. El chat explica antes de permitirlo que Gemini solo recibe la etiqueta genérica de intención y campos faltantes: el texto original, importes, cuentas, resultados, tickets y saldos nunca se envían al modelo. Si falta la clave, Ajo responde localmente y lo indica.

Los importes, filtros, fechas, saldos y comparaciones se calculan con servicios Node y consultas parametrizadas; el modelo no genera ni ejecuta SQL. Prueba la interfaz desde el menú y dentro de Salud financiera, tanto en escritorio como en móvil: abrir Ajo → tocar una opción → escribir otro mensaje; y abrir Ajo → enviar “Gasté 200 en gasolina”. Los análisis de ejemplo usan fixtures ficticios en las pruebas `node --test saludFinanciera/ajo.test.js saludFinanciera/server/ajo-service.test.js server/ajo.test.js`.

Para leer tickets, instala Tesseract OCR en el servidor con los idiomas `spa` y `eng` disponibles en PATH; opcionalmente configura `TESSERACT_CMD` con la ruta al ejecutable. La imagen se envía al backend de la app para OCR local y nunca a Gemini. Si Tesseract o los datos de idioma faltan, Ajo lo indica y deja completar fecha, comercio e importe manualmente. El ticket se adjunta como evidencia solo cuando confirmas el gasto. Esta instalación requiere aplicar la migración antes de usar Ajo.

## Ejecutar en Windows junto a MySQL

1. Instala Node.js y asegúrate de que MySQL esté iniciado y que exista la base `salud_financiera` con el esquema actual.
2. Conserva tu `.env` existente. Solo si no existe, en PowerShell, desde la raíz del proyecto, ejecuta `Copy-Item .env.example .env`.
3. En `.env`, configura `DB_PASSWORD` con la contraseña local de MySQL. Para generar `SESSION_SECRET`, ejecuta `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` y copia el resultado. No compartas ni subas `.env`.
4. Ejecuta `npm ci`.
5. Si necesitas normalizar los temas existentes, ejecuta `server/migrations/001-user-profile.sql` desde MySQL Workbench u otro cliente MySQL. No agrega columnas ni modifica `foto_perfil VARCHAR(500)`. Haz un respaldo antes de aplicar la migración.
6. Ejecuta `npm run serve` y abre `http://127.0.0.1:3001` (o el puerto configurado en `.env`). Primero compila; solo si el build termina correctamente inicia Node sin modo watch. El mismo servidor entrega `dist/index.html`, sus archivos compilados y `/api`, sin necesidad de Vite en ejecución.

Para desarrollo se conservan los dos comandos en terminales separadas: `npm run server` y `npm run dev`. Vite reenvía `/api` al backend local. El navegador usa rutas relativas del mismo origen en ambos modos. Los cambios al frontend requieren volver a ejecutar `npm run serve` para recompilar; no sobrescribas `.env` ni cambies la configuración de MySQL o `SESSION_SECRET` para usar este comando.

El backend verifica la conexión al arrancar. También puedes comprobarla en `http://127.0.0.1:3001/api/health/db`. El endpoint no devuelve las credenciales de conexión.

## Correo verificado y palabra clave de recuperación

En **Olvidé mi contraseña** primero se valida que el correo esté registrado y verificado. Si existe, se bloquea el campo y aparecen debajo tres acciones compactas con iconos: recuperar contraseña por correo, recuperarla con palabra clave y cambiar la palabra clave por correo. Seleccionar un icono cambia la explicación y resalta la opción, pero no envía correos: para las opciones por correo aparece un botón de envío específico. El lápiz permite editar el correo, descarta la autorización y oculta las opciones hasta volver a validarlo. El campo de palabra clave solo se crea al elegir esa opción, empieza vacío y solicita al navegador no reutilizar credenciales guardadas (`autocomplete="new-password"`); los gestores de contraseñas externos pueden ignorar esta indicación.

Solo después de que el servidor valide **correo y palabra clave** aparece **Nueva contraseña**; la autorización es de un solo uso y caduca en 10 minutos. También se puede solicitar, sin iniciar sesión ni conocer la palabra clave, un enlace al correo verificado para **recuperar contraseña** o **cambiar la palabra clave**. Estos enlaces caducan en 30 minutos, reemplazan los anteriores del mismo tipo y solo sirven una vez. El chequeo inicial confirma la existencia de un correo verificado por decisión de producto, con límites por IP y correo para reducir enumeración; no demuestra propiedad ni autoriza cambios. El envío conserva respuesta genérica y nunca se envía nada a correos inexistentes o sin verificar. Los fallos de SMTP se muestran explícitamente.

Antes de usar estos flujos ejecuta una sola vez `server/migrations/012-email-password-recovery.sql`. Se añade el propósito `reset-password` a la tabla de enlaces existente; los enlaces ya emitidos se conservan. Se aplican límites de intentos por correo/IP y la espera de 30 segundos entre envíos. Al guardar una contraseña nueva se invalidan las sesiones anteriores por su versión de contraseña. El endpoint antiguo de recuperación por usuario y palabra clave se mantiene por compatibilidad, pero también exige correo verificado. La opción con palabra clave aparece primero y queda seleccionada al validar el correo.

Ejecuta `server/migrations/010-user-email.sql` una sola vez. En **Mi perfil → Correo electrónico y recuperación**, registra un correo único y confirma tu contraseña actual. Se enviará un enlace para verificar la dirección; si ya está registrada en otra cuenta se mostrará el error. Hasta verificarla no se puede solicitar el enlace para cambiar la palabra clave. Una vez verificado, el correo no se puede cambiar desde la aplicación (se bloquea tanto en pantalla como en la API). Puedes iniciar sesión con tu usuario o tu correo verificado y tu contraseña; los correos sin verificar no permiten acceso por correo.

Después de enviar un correo se muestra una confirmación y una cuenta regresiva de 30 segundos para reenviar. El servidor aplica también esta espera, incluso al recargar la página. El ojo solo muestra la contraseña que escribes, nunca recupera una contraseña guardada.

Configura en el `.env` privado `APP_BASE_URL=https://lifekit.work`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_PASSWORD` (contraseña de aplicación de Gmail con verificación en dos pasos) y `SMTP_FROM` (misma cuenta o alias autorizado). No compartas estas credenciales. Gmail y sus límites de envío aplican; revisa también spam. Cloudflare debe dirigir el dominio a esta aplicación y no almacenar en caché `/api/*`. No se requiere abrir MySQL a Internet.

Los enlaces usan tokens aleatorios guardados solo como hash, caducan a los 30 minutos y se consumen una sola vez al confirmar la acción; reenviar invalida el enlace anterior del mismo tipo. La URL se construye con `APP_BASE_URL`, no con la cabecera Host. El token viaja en el fragmento del enlace y se retira de la barra de direcciones al abrir la pantalla. No se envían correos al arrancar: únicamente por una acción explícita. Los envíos y canjes están limitados a cinco intentos por 15 minutos (usuario o dirección de conexión, respectivamente; detrás del túnel algunas conexiones pueden compartir límite).

**Generar y enviarme una palabra clave** crea una clave aleatoria de 24 caracteres, reemplaza la anterior y la envía al correo verificado. Solo se almacena su hash bcrypt, nunca el texto; no se muestra en pantalla ni se devuelve en la API. Invalida los enlaces de cambio anteriores y comparte la espera de 30 segundos con los demás envíos. No cambia la contraseña de acceso. Si SMTP falla, se revierte la sustitución.

**Enviar enlace para cambiar mi palabra clave** permite elegir tu propia clave desde un enlace temporal, sin iniciar sesión; después podrás usarla en «Olvidé mi contraseña» junto con tu correo verificado. Su edición directa ya no está disponible en el perfil ni en su API. La contraseña y palabra clave existentes no se pueden consultar porque se guardan como hashes; el ojo solo revela los valores nuevos que escribes. El servidor debe disponer de acceso saliente a Gmail SMTP.

## Color y modo día/noche

Aplica `server/migrations/009-user-appearance.sql` antes de iniciar esta versión. El icono de paleta del encabezado abre un cuadro con el control **Día/Noche dentro de la paleta**, y permite seleccionar Verde, Azul, Violeta, Turquesa, Rosa, Naranja, Rojo, Dorado, Cian, Lima, Coral, Índigo, Café u Oscuro. El selector ya no aparece en el formulario del perfil. El color tiñe el fondo, paneles, bordes y controles; el modo nocturno conserva la misma paleta en tonos más oscuros. Los colores de ingresos, gastos y transferencias mantienen su significado. Los nuevos colores usan la columna `tema VARCHAR(20)` existente; no requieren una migración adicional.

Ambas preferencias se guardan por usuario en MySQL (`tema` y `apariencia`) y se recuperan al iniciar sesión o recargar. Cambiar color no cambia el modo día/noche y viceversa. Si falla el guardado se muestra el error y se conserva la apariencia anterior. En la pantalla de acceso, sin usuario, Día/Noche solo cambia esa vista temporalmente. La migración conserva el modo nocturno de los usuarios que ya tenían el tema Oscuro. Los botones de editar usan un lápiz con descripción y nombre accesible.

## Vistas y orden de los registros

Las categorías de ingreso y gasto que registres son privadas de tu cuenta; no aparecen en las opciones de otros usuarios y el servidor impide usarlas desde otra cuenta. Se conservan las categorías existentes para mantener los registros anteriores. Al crear una, queda seleccionada y al principio de la lista; las listas se ordenan de más reciente a más antigua. Aplica una sola vez `server/migrations/018-user-categories.sql` antes de iniciar esta versión. Al borrar la información financiera de un usuario también se eliminan sus categorías personales.

El icono superior del área financiera alterna entre **Individual** (una persona) y **Familiar** (grupo de personas). Solo aparece después de confirmar que el usuario pertenece a una familia; si falla esa consulta se informa el error y se permite reintentar sin bloquear los datos individuales. Familiar permite consultar y, desde las tarjetas de otros integrantes, **Registrar movimiento especial** para pagar o transferir desde cuentas propias. Para otros registros o editar hay que regresar a Individual. El botón indica la vista actual y la acción disponible al pasar el cursor o usar un lector de pantalla.

En **Suscripciones, Planes futuros, Deudores y Tarjetas**, el botón con icono de **lista / cuadrícula** cambia la presentación sin modificar los datos ni la selección del historial; su descripción indica «Ver lista» o «Ver tarjetas» al pasar el cursor y para lectores de pantalla. El área financiera y su encabezado usan `calc(100% - 150px)` en PC, con márgenes laterales de 75 px; en móvil conservan sus márgenes reducidos. Los botones para agregar muestran un icono junto al texto. La lista usa filas compactas con información y acciones en columnas en pantallas amplias, y se adapta a móvil sin ocultar datos. Las dos vistas mantienen la información, acciones y consulta de movimientos, también en la vista familiar de solo lectura.

El orden es por menor tiempo para el próximo pago, aportación o compromiso; los vencidos aparecen primero. Los planes usan su próxima aportación calculada y las suscripciones su próximo cobro programado. Los registros liquidados, cancelados o sin fecha calculable quedan al final; los empates se ordenan por nombre. Deudores se divide en **Me deben** y **Yo debo**, ordenados por fecha compromiso dentro de cada grupo. Tarjetas conserva sus grupos **Nómina / Débito / Efectivo** y **Crédito**, ordenando el crédito por fecha límite pendiente dentro de su grupo. Débito y efectivo, sin vencimiento, se ordenan por nombre. Cada sección mantiene su modo de vista mientras permanece abierta; Tarjetas y Planes tienen controles independientes.

## Panorama: actividad y pagos de tarjetas

### Distribución sugerida del sueldo (50/30/20)

Aplica una sola vez `server/migrations/019-salary-budget.sql` antes de iniciar esta versión. Al registrar o editar un ingreso normal cuya categoría contenga Nómina, Sueldo, Salario o Pago de trabajo (sin distinguir mayúsculas ni acentos), el formulario pregunta si quieres calcular su distribución. **Sí, calcular** propone 50 % para necesidades, 30 % para gustos y 20 % para ahorro; puedes cambiar los porcentajes, que deben sumar 100 %, y ver la vista previa antes de guardar. **No, solo registrar** guarda el ingreso sin sugerencia. Crea una categoría personal de tipo Ingreso si todavía no tienes la correspondiente.

Al final de Panorama se muestran como máximo los tres ingresos pasados más recientes con cálculo aceptado, ordenados por fecha e ID e independientes del filtro de mes/año. La consulta no depende de los 250 movimientos del historial; en vista Familiar se muestran solo los cálculos del usuario conectado. Al editar el movimiento se conservan los porcentajes para ajustarlos y se recalculan los importes según el monto actual. Rechazar el cálculo o cambiar a una operación/categoría que no aplique elimina su sugerencia; borrar el movimiento elimina el cálculo asociado. Los ingresos anteriores no se distribuyen sin consentimiento: edítalos para activarlo. Los importes se reparten por centavos sin perder ni exceder el total. La recomendación no transfiere dinero, no crea gastos ni cuenta como ahorro realmente aportado a planes.

Los iconos de calendario de Panorama abren un selector de meses o años, sin desplegables de texto. Usa las flechas para navegar y elige un mes para consultar ese mes o un año para consultar el año completo. Escape cierra el selector y «Mes actual» restablece la consulta. En el tema Oscuro, el modo día usa fondo y paneles blancos; el modo noche conserva sus tonos oscuros.

Aplica `server/migrations/008-card-payment-confirmation.sql` antes de iniciar esta versión. Los ingresos y gastos del mes/año se suman desde todos los movimientos del periodo, sin el límite de 250 registros recientes. Se excluyen transferencias entre cuentas y operaciones de préstamos, igual que en Movimiento. La vista familiar suma la actividad de sus integrantes.

Los pagos con vencimiento del día **1 al 14** se presupuestan en el mes anterior; los del 15 en adelante en su propio mes. El importe pendiente se arrastra al mes actual hasta cubrirlo. Por ejemplo, el pago del 10 de enero se muestra en diciembre y, si queda pendiente, pasa a enero. Dos días antes y el día límite se marca como urgente; después del vencimiento aparece una advertencia para revisar con el banco el nuevo importe para no generar intereses. La aplicación no calcula intereses ni cambia por sí sola el importe o la fecha del banco.

Se suman las transferencias registradas hacia la tarjeta desde el día siguiente a su fecha límite anterior (la fecha límite capturada menos un mes) hasta hoy. Así se admiten abonos parciales y anticipados al corte, sin contar pagos del ciclo anterior, préstamos ni movimientos futuros. El saldo pendiente es el importe requerido menos estos abonos, nunca negativo. Editar o eliminar un movimiento recalcula el resultado. Registra como transferencia los pagos hechos desde efectivo u otra cuenta; una compra o un ingreso no se considera abono de tarjeta.

Al registrar un movimiento, los checks excluyentes permiten elegir **Registro normal** (predeterminado, con operación Gasto/Ingreso/Transferencia editable), **Abono a préstamo**, **Suscripción relacionada**, **Aportación a plan · Ahorro** o, si perteneces a una familia, **Movimiento familiar**. Los modos relacionados fijan la operación: las suscripciones son gastos; las aportaciones a planes salen de la cuenta y se clasifican automáticamente como **Ahorro**, sin elegir categoría; abonos «Yo debo» son salidas y «Me deben» son entradas; el movimiento familiar es una transferencia a otro integrante. Cada modo muestra únicamente su relación obligatoria y no combina plan, suscripción o categoría manual. Panorama muestra **Ahorro del periodo** y **Ahorro total**, acumulado de todos los planes, incluidos los ocultos y completados, independiente del mes/año consultado. El ahorro no se suma a gastos, tampoco en los totales diarios del calendario. La clasificación incluye las aportaciones anteriores y funciona en vista individual y familiar.

Desde una suscripción, **Registrar movimiento** abre un gasto con la suscripción, su costo por cobro y la fecha actual precargados; el monto se puede ajustar antes de guardar. Desde una tarjeta de crédito, **Registrar pago** abre una transferencia hacia la tarjeta y propone como monto el pago para no generar intereses si está capturado. En la vista familiar estas acciones de registro no están disponibles.

**Confirmar pago manualmente**, en Panorama o Tarjetas, cubre el importe del vencimiento capturado sin crear movimientos ni modificar saldos; requiere confirmación y puede deshacerse. Se guarda para esa fecha e importe: al cambiar cualquiera de ellos se deja de considerar confirmado. Una confirmación manual tampoco modifica los eventos ya exportados a Google. La vista familiar es de solo consulta. Se conserva únicamente el último corte de cada tarjeta, no un historial de estados de cuenta; actualiza sus datos al recibir el siguiente corte.

## Recordatorios en Google Calendar

En **Movimiento**, junto a los marcadores del calendario, **Sincronizar con Google Calendar** abre una vista previa del **mes seleccionado**. Consulta nuevamente los datos de tu usuario antes de mostrar pagos de tarjetas, suscripciones, aportaciones y compromisos de deudas. No exporta los movimientos realizados, archivos de evidencia, contraseñas ni datos bancarios de conexión. Está disponible únicamente en vista Individual; cada usuario autoriza la cuenta Google de su elección.

En el modal pulsa **Conectar mi Google Calendar**, selecciona tu propia cuenta de Google y autoriza el acceso. Selecciona los marcadores, revisa los nombres, fechas, montos y datos de depósito opcionales, marca el consentimiento y pulsa **Enviar**. Por cada compromiso se crean **tres eventos privados** de 15 minutos en el **calendario principal**, todos el **día límite**, a las **09:00, 14:00 y 21:00**. Cada evento tiene un aviso un día antes a su misma hora y otro al comenzar (seis avisos en total). Se utiliza la zona horaria del navegador al sincronizar, no una hora editable. Activa los permisos y notificaciones de Google Calendar en el móvil/navegador; la aplicación no garantiza la entrega si Google o el dispositivo los bloquean. Los avisos ya vencidos no se envían retroactivamente. Los marcadores de días anteriores aparecen desmarcados; las referencias de suscripciones sin fecha exacta de inicio no se pueden enviar.

### Datos de depósito opcionales

El icono **Copiar datos de depósito** copia el texto completo, conservando ceros iniciales, desde tarjetas, planes, suscripciones, deudas y la vista previa de Google Calendar. También está en los formularios y copia lo escrito en ese momento. Muestra confirmación o un error explícito si el navegador no permite acceder al portapapeles; requiere HTTPS o localhost.

Antes de ejecutar esta versión, respalda la base y aplica una sola vez `server/migrations/007-deposit-details.sql` en la base configurada en `.env`. Agrega `datos_deposito VARCHAR(500) NULL` a `cuenta`, `plan_futuro`, `suscripciones` y `prestamo`; no modifica registros ni saldos existentes.

Al crear una tarjeta o cuenta, primero eliges Crédito, Débito o Efectivo; después aparecen el nombre, el número de cuenta o CLABE opcional y los campos correspondientes al tipo. Al editar se conserva el tipo y se muestran sus datos. En tarjetas y cuentas, planes, suscripciones y deudas **Yo debo**, puedes capturar datos de depósito opcionales: banco, titular, cuenta, CLABE o referencia, en un texto de hasta 500 caracteres. Se guarda como texto para conservar ceros iniciales. No ingreses NIP, CVV ni contraseñas. En **Me deben** no se captura ni se incluye ese dato en los eventos. Cada registro conserva su propio destino de depósito, separado de la cuenta de origen/sugerida para movimientos: no se deduce automáticamente de dónde sale tu dinero.

El dato aparece en la tarjeta de detalle y en la vista previa; al consentir el envío se incluye en la descripción de **los tres eventos de Google** junto con el concepto, tipo, fecha límite y monto previsto. Si no existe se omite, sin impedir guardar o sincronizar. También puede verlo tu familia autorizada en la consulta conjunta, como los demás datos del registro. Los eventos son privados, pero revisa los permisos de tu calendario y los avisos en dispositivos compartidos antes de enviar información de depósito.

### Configuración inicial gratuita para uso personal

1. En [Google Cloud Console](https://console.cloud.google.com/), crea o elige un proyecto y habilita **Google Calendar API** en **APIs y servicios → Biblioteca**. Este uso de Calendar API no requiere un proveedor de mensajería ni tiene un costo adicional por evento, pero está sujeto a las cuotas y políticas de Google.
2. En **Google Auth Platform**, configura nombre de la aplicación, correo de soporte y audiencia. Para uso personal con cuentas Gmail, usa **Externo**, estado **Prueba**, y agrega los correos Google que usarás en **Usuarios de prueba**. Si Google muestra “access_denied”, comprueba primero esa lista. Publicarla para más usuarios puede requerir verificación de Google.
3. En **Acceso a los datos**, agrega el alcance `https://www.googleapis.com/auth/calendar.events.owned`. Google permite con ese permiso administrar eventos de los calendarios que posees; esta implementación solo accede a los identificadores de eventos de Salud Financiera en tu calendario principal y verifica su marca antes de modificarlos. No lee tu agenda completa ni toca eventos ajenos a la integración.
4. En **Clientes**, crea un cliente OAuth de tipo **Aplicación web**. En **Orígenes autorizados de JavaScript**, agrega `http://localhost` y `http://localhost:3001`. Para desarrollo agrega también `http://localhost:5173`, o el puerto real de Vite. El origen debe coincidir exactamente con el navegador (esquema, host y puerto), sin rutas. No hace falta configurar una URI de redirección: se usa una ventana emergente de Google Identity Services.
5. Copia únicamente el **ID del cliente**, terminado en `.apps.googleusercontent.com`, y agrega a tu `.env` existente:

   ```dotenv
   GOOGLE_CALENDAR_CLIENT_ID=TU_ID.apps.googleusercontent.com
   ```

   El ID es público y se entrega al navegador. **No agregues el secreto del cliente**: no se utiliza en este flujo. No cambies MySQL, `SESSION_SECRET` ni `API_HOST`.
6. Detén el servidor anterior y ejecuta `npm run serve`. Para esta integración abre **`http://localhost:3001`** (o el puerto configurado), aunque Node siga escuchando en `127.0.0.1`. Si antes usabas `127.0.0.1` en el navegador, inicia sesión de nuevo en `localhost`: las cookies no se comparten entre esos hosts. En desarrollo usa `http://localhost:5173` y el proxy existente. Permite ventanas emergentes y acceso a `accounts.google.com` y `www.googleapis.com`.

La conexión a Google no requiere otra tabla, una API pública de MySQL, un servicio programado ni una PC encendida después del envío: Google conserva los eventos y maneja los avisos. Solo los nuevos campos opcionales de depósito requieren la migración indicada arriba. La sincronización es manual y requiere internet y la aplicación abierta al enviar. Se usa el `GOOGLE_CALENDAR_CLIENT_ID` del servidor, nunca una cuenta Google compartida. Si falta, el modal muestra «Google Calendar aún no está disponible».

El permiso temporal se mantiene solo en memoria mientras el calendario siga montado; no se guarda en MySQL, archivos, cookies ni almacenamiento del navegador. Puedes cerrar y reabrir el modal o cambiar de mes sin volver a autorizar mientras siga vigente. **Desconectar**, salir de la pantalla del calendario, recargar, cambiar de usuario o cerrar sesión descarta el permiso y cancela las solicitudes pendientes. El cierre de sesión también notifica a las demás pestañas abiertas mediante BroadcastChannel cuando el navegador lo admite. Antes de cada recordatorio se comprueba que la sesión de Salud Financiera siga correspondiendo al usuario que conectó Google. Un permiso vencido o revocado requiere conectar de nuevo. Cada conexión abre el selector de cuenta de Google; no cierra tu sesión general de Google ni elimina los eventos ya enviados. Para revocar además el consentimiento permanente, usa [las conexiones de tu cuenta Google](https://myaccount.google.com/connections).

### Actualizaciones, reintentos y límites

Los identificadores son deterministas por usuario, origen y periodo: reenviar el mismo marcador a la misma cuenta Google actualiza fecha, hora y monto, en lugar de duplicarlo. Los compromisos de deudas conservan su identidad si cambian de mes; las aportaciones, suscripciones y tarjetas se identifican por mes y ocurrencia. Cambiar el número de ocurrencias de una programación puede reasignar los recordatorios de ese mes. No cambies `SESSION_SECRET` para configurar Google: además de invalidar sesiones, cambia la identidad de sincronización de los usuarios y los eventos anteriores dejarían de reconocerse.

Cada compromiso muestra su resultado solo cuando se guardaron sus tres eventos. Ante un fallo parcial, se indican los horarios guardados y desde cuál falta completar; se permite reintentar sin duplicarlos. Si una respuesta se pierde tras crear un evento, repetir usa el mismo identificador. **Vuelve a sincronizar los meses ya enviados para aplicar el formato de tres eventos**: el evento original conserva su ID a las 21:00; el antiguo evento del día anterior se mueve a las 09:00 del día límite conservando su ID; solo se añade el de las 14:00. No es necesario borrar previamente los eventos ni ejecutar SQL para este cambio de horarios.

Un evento borrado en Google debe restaurarse de la papelera antes de reenviarlo. Los eventos desmarcados no se actualizan ni borran. **No hay eliminación automática**: al liquidar una deuda, cancelar una suscripción o reducir aportaciones, revisa y borra manualmente los tres eventos anteriores en Google. Tampoco se registran pagos ni se modifican saldos al sincronizar. Los cambios manuales de título, fecha, monto u hora en los eventos de la integración se sobrescriben al reenviarlos.

## Evidencia opcional en movimientos

Antes de usar esta versión, respalda la base y ejecuta una sola vez `server/migrations/006-movement-evidence.sql` en la base configurada en `.env`; crea `movimiento_evidencia`, relacionada con `movimiento.id`. Ejecuta `npm ci` para instalar las dependencias actualizadas y reinicia el servidor (`npm run serve` recompila también el frontend). No hay cambios en las credenciales ni en la configuración de MySQL.

Al crear o editar un movimiento puedes adjuntar hasta **5 imágenes JPG, PNG o WebP**, de **5 MB como máximo cada una**, sin animación. Las imágenes de más de **20 megapíxeles se reducen automáticamente**, conservando su proporción; se rechazan las que superen 100 megapíxeles para limitar el uso de memoria. Ninguna imagen es obligatoria. Se validan decodificándolas y se convierten a WebP de calidad 90, corrigiendo orientación y eliminando metadatos (incluida ubicación); no son una copia idéntica del archivo original.

Ejecuta una sola vez `server/migrations/011-evidence-user-storage.sql` antes de actualizar el backend; amplía `movimiento_evidencia.archivo` para guardar referencias relativas. Las nuevas imágenes se guardan en `<PROFILE_PHOTO_DIR>/<correo-verificado>/movimientos/<uuid>.webp`, al lado de `perfil/`. Sin correo verificado se usa `usuario-<id>/movimientos/`; al verificarlo se trasladan las imágenes a su carpeta de correo y se actualizan las referencias en la misma transacción de verificación. Si falla, se conservan los originales. Las imágenes antiguas en `storage/evidence/` siguen disponibles sin moverlas manualmente; conserva y respalda también esa carpeta. Sin `PROFILE_PHOTO_DIR`, la raíz compartida es `storage/profile-photos/`.

Al guardar la primera imagen se crea una sola carpeta del usuario con las dos subcarpetas `perfil/` y `movimientos/`, aunque una todavía esté vacía. El usuario que ejecuta Node debe poder escribir en ellas. **Respalda las carpetas junto con MySQL**; copiar solo la base no conserva las imágenes. El acceso es mediante `/api/movements/:id/evidence`, con sesión y comprobación de propiedad o membresía familiar actual en cada lectura. No son enlaces públicos ni se permiten modificaciones de las imágenes de otros usuarios.

El icono de ojo abre un modal de evidencia en el registro general, el detalle diario del calendario y los historiales de tarjetas, planes, suscripciones y préstamos; aparece verde cuando el movimiento tiene imágenes adjuntas. Al pulsar una miniatura se ve la imagen completa dentro del modal y se puede volver a la galería o abrirla en otra pestaña. Permite actualizar la lista y, en vista individual, agregar o eliminar las imágenes propias, incluso de desembolsos cuyo monto es fijo. La familia solo puede consultarlas. Al registrar un movimiento, la carga opcional sigue disponible en el formulario. Adjuntar/quitar evidencia no altera montos ni saldos; eliminar el movimiento elimina sus referencias y después sus archivos. Un error de limpieza en disco se registra explícitamente en la consola como `[EVIDENCIA]`.

En el registro general, el modal de evidencia no ensancha las columnas ni desplaza los botones Editar y Eliminar.

El movimiento se guarda antes de subir sus imágenes. Si falla una subida, el formulario avisa que el movimiento ya está guardado, conserva las imágenes pendientes y permite reintentar sin crear otro movimiento ni volver a subir las imágenes que sí finalizaron. No cierres el formulario mientras haya archivos pendientes; si lo cierras, puedes adjuntarlos después desde el registro ya guardado. Las imágenes seleccionadas solo en el navegador aún no son un respaldo.

## Perfil, temas y recuperación

La barra de secciones no muestra Calendario ni Mi perfil para ahorrar espacio. El perfil sigue disponible al pulsar el nombre o la foto del usuario en la barra superior.

Al iniciar sesión o restaurar una sesión se muestra un **Menú principal** con la opción **Salud financiera**, que abre el panel existente (Panorama, Tarjetas y las demás pestañas). Desde el panel se puede volver al menú. La barra superior agrupa la foto y el nombre del usuario autenticado junto a **Cerrar sesión** en ambas pantallas; al pulsar el perfil se abre **Mi perfil**. Si falta la URL o no carga, se muestra una imagen de perfil genérica, no una inicial.

Al registrarse se solicitan usuario, **correo obligatorio y único**, contraseña y palabra clave de recuperación. El correo se guarda sin verificar y no se envía verificación durante el registro. Se avisa que sin verificarlo no se podrá recuperar el acceso; tras crear la cuenta se abre **Mi perfil** para verificarlo cuando el usuario lo decida. La foto es **opcional** y usa el mismo lápiz/editor del perfil, sin URL. Si se seleccionó, se sube después de crear la cuenta, usando la sesión recién emitida, a `usuario-<id>/perfil/`. Si falla la subida, la cuenta permanece creada y se muestra el error para reintentar desde el perfil. Sin foto se guarda `NULL` y se muestra el avatar predeterminado.

En **Mi perfil** se puede cambiar el nombre de usuario (obligatorio, hasta 100 caracteres). Se rechazan nombres ocupados o que coincidan con el correo verificado de otra cuenta. El cambio conserva el ID, los datos financieros, la sesión, la contraseña y el correo; para los próximos accesos y la recuperación se usa el nuevo usuario.

El lápiz sobre la foto abre un editor con vista circular, selección de archivo JPG, PNG o WebP (hasta 5 MB), zoom de 1× a 4×, giro de 90°, inversión horizontal/vertical y ajustes de posición. Las imágenes mayores de 20 megapíxeles se reducen automáticamente antes de editarlas, con un límite de seguridad de 100 megapíxeles. **Restablecer** deshace los ajustes del editor y **Cancelar** conserva la foto anterior. **Aplicar foto** prepara un recorte cuadrado de 600 × 600, mostrado como círculo; solo se sube al pulsar **Guardar perfil** o al crear la cuenta. El servidor vuelve a validar el contenido, elimina metadatos y optimiza a WebP de hasta 800 × 800; no guarda el nombre original. Las fotos anteriores por URL siguen funcionando; para editarlas, el servidor externo debe permitir CORS. Si no, selecciona el archivo del equipo.

Configura en el `.env` del **equipo que ejecuta Node**:

```dotenv
PROFILE_PHOTO_DIR=/run/media/lenovoserver/discoDuro/Servidor
```

Los archivos se guardan en `<PROFILE_PHOTO_DIR>/<correo-verificado>/perfil/<uuid>.webp`. Sin correo verificado se usa `usuario-<id>/perfil/`; al verificarlo, la foto actual se traslada a la carpeta del correo. Los caracteres especiales del correo se codifican para evitar rutas inseguras. La carpeta se crea automáticamente si el usuario del proceso tiene permisos; sin la variable se utiliza `storage/profile-photos` dentro del proyecto. No se debe publicar esta carpeta mediante un servidor de archivos: la API exige sesión y solo sirve la foto actual de su propietario. No se comparte con la vista familiar.

La carpeta es independiente de `dist`; respáldala junto con la base de datos y conserva permisos de lectura/escritura para el servicio Node. Al reemplazar una foto, se elimina la anterior después de guardar la nueva referencia. Un error de permisos se muestra explícitamente. Reinicia el backend tras configurar la variable. El perfil reutiliza `foto_perfil VARCHAR(500)`; la organización de imágenes de movimientos requiere la migración 011 descrita arriba.

El color se selecciona desde el icono de paleta del encabezado; cada cambio se guarda automáticamente en `usuario.tema` y se recupera al volver a entrar, incluido el calendario. Los usuarios existentes pueden solicitar una nueva palabra clave por correo verificado o un enlace para elegirla.

El botón con sol/luna dentro de la paleta alterna la **vista Día/Noche** sin cambiar `usuario.tema`; con sesión iniciada se guarda automáticamente en `usuario.apariencia`, independiente del color, y se recupera al volver a entrar. Cada tema tiene una paleta clara y otra nocturna; Oscuro usa negro casi puro de noche y blanco de día. Se aplica a menús, formularios, paneles, mensajes y calendario mediante variables CSS compartidas que también pueden utilizar las nuevas secciones. En la pantalla de acceso, el control Día/Noche solo cambia la vista temporalmente.

### Notificaciones del apartado

La **campana junto a la paleta** abre un modal compacto con contador y acceso al apartado correspondiente. En **Salud Financiera** muestra pagos de tarjetas y compromisos de préstamos pendientes vencidos, de hoy o de los próximos **dos días**, así como cobros próximos de suscripciones activas y aportaciones programadas de planes no completados. También avisa de la fecha de corte registrada de tarjetas desde dos días antes hasta el día del corte, aunque el pago anterior esté cubierto. Respeta abonos y confirmaciones de pago de tarjeta, la fecha de inicio y la recurrencia de suscripciones/planes. No muestra aportaciones de planes libres ni compromisos liquidados. Los avisos se actualizan al cargar o modificar datos y con el reloj de la pantalla; no son notificaciones del sistema ni mensajes automáticos.

Al elegir **Ir a Tarjetas / Deudores / Suscripciones / Planes futuros**, se abre la pestaña y se selecciona el registro para consultar sus movimientos. Los compromisos de hoy distinguen **«Hoy es la fecha de compromiso de tu deudor»** de **«Hoy es tu día de pago»**. Si ese préstamo tiene comunicación por WhatsApp, el aviso ofrece el mismo enlace y mensaje personalizado del icono de su tarjeta, con el saldo actual; el usuario debe pulsar **Enviar** en WhatsApp. En la vista familiar solo hay consulta, sin enlaces de WhatsApp.

Los avisos financieros no se mezclan con el menú, el perfil ni otros módulos. El menú/perfil puede mostrar el aviso de correo sin verificar; los apartados sin una fuente de notificaciones muestran que no hay avisos disponibles. Un error de consulta se muestra explícitamente con opción de actualizar, no como una lista vacía. No se agrega una tabla ni una migración MySQL: las notificaciones se calculan desde los registros existentes; se requiere la migración 030 previa para los contactos de WhatsApp.

### Foto personal de fondo

En la **paleta de colores → Foto de fondo**, los usuarios con **correo verificado** pueden seleccionar una imagen JPG, PNG o WebP de hasta **5 MB**, previsualizarla y elegir **Mosaico** (repite la imagen a 320 px de ancho), **Centrado** (tamaño original, sin repetición) o **Extendido** (cubre la pantalla conservando la proporción, con posible recorte centrado de los bordes). El fondo usa una capa fija del tamaño visible de la pantalla, no la altura del contenido: se adapta automáticamente a pantallas verticales u horizontales, al girar el dispositivo y al redimensionar la ventana, sin deformar la foto. **Guardar fondo** guarda la imagen y su modo, recuperados al iniciar sesión; cambiar el color o Día/Noche no elimina la foto. **Quitar foto y usar color** restaura el fondo de la paleta. Cerrar sin guardar descarta la selección local, sin cambiar el fondo guardado.

La imagen se optimiza como WebP, sin recorte y conservando su proporción, hasta 2560 × 2560 px; se guarda en **`<PROFILE_PHOTO_DIR>/<correo-verificado>/perfil/<uuid>.webp`**, junto a los archivos de perfil pero independiente del avatar. La API privada `/api/auth/background` guarda/consulta la configuración y `/api/background-photo/...` sirve únicamente el archivo actual a su propietario autenticado. Los archivos anteriores se eliminan tras guardar; los fallos de limpieza se registran y quedan en la cola persistente de perfil. Borrar información financiera conserva el fondo; eliminar la cuenta elimina su configuración y encola el archivo.

Con foto de fondo se aplica un velo del color del tema y tarjetas ligeramente translúcidas con desenfoque, sin reducir la opacidad de letras, iconos o imágenes. Encabezados y navegación llevan un fondo de apoyo; formularios y modales conservan fondos sólidos para facilitar la lectura. Los ajustes se aplican en Día/Noche y en lista/cuadrícula, y se retiran al quitar la foto. Si el dispositivo solicita reducir transparencias, se usan fondos sólidos.

**Fondos independientes por apartado:** la paleta indica el espacio actual y guarda su imagen y presentación únicamente para ese espacio: Menú principal, Salud Financiera, Mi perfil, Almacenamiento, Rutinas y los demás apartados, incluidos los administrativos. Las pestañas internas de Salud Financiera comparten su fondo; Mi perfil tiene uno independiente. Al cambiar de apartado se descarta el borrador sin guardar y se carga únicamente su fondo, sin usar la foto de otro apartado como respaldo. La imagen anterior a esta mejora queda solo en **Menú principal**; los demás empiezan con el color del tema. Los archivos siguen en la carpeta `perfil` del usuario, con referencias distintas.

**Opacidad por apartado:** la paleta incluye una barra entre **60% y 100%**, con vista previa en el panel y en las tarjetas de la imagen ya guardada. Menos opacidad deja ver más la foto; 100% da fondos sólidos. Guardar fondo conserva el valor en MySQL sin volver a subir la imagen. Cerrar sin guardar restaura la opacidad anterior; las letras y controles permanecen legibles y se respeta la preferencia de reducir transparencias.

Con las migraciones 031 y 032 ya aplicadas, ejecuta una sola vez **`server/migrations/033-background-opacity.sql`** en Workbench, con tu base seleccionada, antes de desplegar el backend. SQL completo:

```sql
ALTER TABLE usuario_fondo
  ADD COLUMN opacidad TINYINT UNSIGNED NOT NULL DEFAULT 92;
```

El valor inicial conserva la presentación anterior. No repitas el SQL si la columna ya existe.

**Opacidad de la imagen:** una segunda barra independiente permite ajustar la foto de fondo entre **0%** (solo color del tema) y **100%** (colores completos de la foto), con vista previa. Guardar fondo conserva ambas opacidades por usuario y apartado sin volver a cargar el archivo; cerrar sin guardar restaura los ajustes guardados. El valor inicial de la imagen es 20%, equivalente al velo anterior del 80%. La preferencia del dispositivo de reducir transparencias sigue prevaleciendo.

Con las migraciones 031, 032 y 033 ya aplicadas, ejecuta una sola vez **`server/migrations/034-background-image-opacity.sql`** en Workbench, con tu base seleccionada, antes de desplegar el backend:

```sql
ALTER TABLE usuario_fondo
  ADD COLUMN opacidad_imagen TINYINT UNSIGNED NOT NULL DEFAULT 20;
```

No repitas el SQL si `opacidad_imagen` ya existe.

Con la migración 031 ya aplicada, ejecuta una sola vez **`server/migrations/032-section-backgrounds.sql`** en Workbench, con tu base seleccionada. Conserva las imágenes existentes como `menu`:

```sql
ALTER TABLE usuario_fondo
  ADD COLUMN apartado VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'menu',
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (id_usuario, apartado);
```

Aplica una sola vez **`server/migrations/031-user-background.sql`** antes de desplegar, con las migraciones anteriores aplicadas y tu base seleccionada en Workbench. SQL completo:

```sql
CREATE TABLE usuario_fondo (
  id_usuario INT UNSIGNED NOT NULL,
  foto VARCHAR(500) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  modo ENUM('mosaic', 'centered', 'stretched') NOT NULL DEFAULT 'stretched',
  PRIMARY KEY (id_usuario),
  CONSTRAINT fk_usuario_fondo_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuario(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4;
```

La tabla `usuario` utiliza los campos existentes `id`, `nombre`, `password_hash`, `recuperacion_token_hash`, `recuperacion_expira`, `foto_perfil` y `tema`. Las solicitudes JSON tienen un límite de 16 KB; el login solo envía usuario y contraseña, sin reenviar la foto.

La subida por archivo guarda una referencia privada en `usuario.foto_perfil`. La edición llama a `PUT /api/users/:id/profile` con el ID del usuario conectado; el backend comprueba que coincida con la sesión y ejecuta el `UPDATE usuario ... WHERE id = ?`. Después consulta ese mismo registro para devolver la foto guardada. La ruta anterior `PUT /api/auth/profile` sigue disponible. `npm run server` recarga el backend cuando cambia su código. Si aparece «Ruta no encontrada» en una operación de perfil, detén el proceso anterior y vuelve a ejecutar `npm run server` desde este proyecto.

**Olvidé mi contraseña** valida correo verificado y palabra clave antes de mostrar la nueva contraseña, o permite solicitar enlaces por correo para recuperar contraseña/palabra clave. La palabra clave no distingue mayúsculas y se guarda con bcrypt en `recuperacion_token_hash`, nunca en texto claro; `recuperacion_expira` queda en `NULL` al configurarla porque es una clave permanente, no un enlace temporal. Los valores con expiración vencida o hashes de tokens antiguos no sirven como palabra clave. Usa una frase difícil de adivinar y distinta de tu contraseña. Las sesiones están vinculadas mediante HMAC al hash de contraseña, por lo que un restablecimiento invalida las sesiones anteriores sin requerir otra columna. Los límites de intentos por cuenta e IP viven en el proceso del backend y requieren un almacén compartido si se despliega más de una instancia.

## Carpetas principales

- `saludFinanciera/`: módulo financiero completo, separado del login y del orquestador.
- `saludFinanciera/frontend/`: componente `salud-financiera`, flujo financiero, estilos propios y calendario integrado en Movimiento.
- `saludFinanciera/server/`: rutas y consultas de panorama/cuentas, movimientos, suscripciones, planes y calendario. Conserva las URL `/api/dashboard`, `/api/accounts`, `/api/movements`, `/api/subscriptions`, `/api/plans` y `/api/calendar`.
- `saludFinanciera/suscripciones/`: formulario y tarjetas de suscripciones, estilos, rutas y servicio MySQL de este flujo.
- `src/inicio/inicio.js`: orquestador de menú, login/registro, perfil y barra de usuario; monta el módulo financiero.
- `src/inicio/appearance.css`: paletas compartidas y vista Día/Noche; sus variables se heredan en los módulos.
- `src/api.js`: cliente HTTP del frontend.
- `server/index.js`: orquestador HTTP; autentica y delega las rutas financieras al módulo.
- `server/auth.js`: registro, autenticación y sesiones.
- `server/db.js`: pool MySQL configurado con variables de entorno.

La barra financiera muestra **Panorama, Movimiento, Tarjetas, Planes futuros, Suscripciones y Deudores**. Cuentas ya no ocupa una pestaña; su gestión se conserva desde **Panorama → Cuentas → Ver todas** y desde la creación de tarjetas.

### Deudores: préstamos y abonos

**Comunicación opcional por WhatsApp:** selecciona «Sí» en el formulario para guardar el celular internacional (código de país y 8–15 dígitos) y un mensaje editable. Hay plantillas de cobro para **Me deben** y de coordinación de pago para **Yo debo**. Las variables `{persona}`, `{saldo}` y `{fecha}` se reemplazan con los datos actuales al abrir el chat. El icono abre `wa.me` en otra pestaña; el usuario revisa y pulsa **Enviar** en WhatsApp. No registra abonos ni confirma entregas. En la fecha compromiso o después se muestra un aviso en la tarjeta mientras tenga saldo pendiente, al consultar Deudores; no es una notificación del servidor ni requiere mantener WhatsApp abierto. La vista familiar no muestra las acciones ni recibe el teléfono o el mensaje guardado. Desactivar comunicación elimina los datos de contacto del registro al guardar. Usa esta función con autorización del contacto.

El modo **Automático** aparece deshabilitado: no se programa ni se envía ningún mensaje automáticamente. Habilitarlo requiere una integración futura con WhatsApp Business Platform de Meta, sus credenciales de servidor, consentimiento y las plantillas aprobadas que correspondan.

Antes de desplegar esta función ejecuta una sola vez `server/migrations/030-loan-whatsapp.sql` en Workbench, con tu base seleccionada. SQL completo:

```sql
ALTER TABLE prestamo
  ADD COLUMN comunicacion_whatsapp TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN telefono_whatsapp VARCHAR(15) CHARACTER SET ascii NULL,
  ADD COLUMN mensaje_whatsapp VARCHAR(1000) NULL;
```

Antes de ejecutar esta versión, respalda la base y aplica una sola vez `server/migrations/005-loans.sql` en la base configurada en el servidor. Crea `prestamo`, relacionado con usuario y cuenta, y añade `movimiento.id_prestamo` y `movimiento.clase_prestamo` (`desembolso` / `abono`). Reinicia el backend. La relación es de un préstamo a muchos movimientos: cada desembolso o abono conserva su propio `movimiento.id`, visible en el historial, sin duplicar transacciones.

Deudores permite registrar persona, **Me deben / Yo debo**, monto, fecha de inicio, fecha compromiso, tarjeta/efectivo y notas. En un préstamo **Nuevo**, Me deben descuenta el monto de la cuenta y lo registra como dinero por cobrar; Yo debo agrega el monto a la cuenta elegida y registra la obligación. Ambas operaciones crean automáticamente el desembolso y el préstamo en una misma transacción; si falla el saldo o la cuenta no pertenece al usuario, se revierte todo. En un préstamo **Anterior** no hay movimiento inicial ni cambios de saldo: se captura lo pendiente al comenzar el seguimiento, sin recrear abonos históricos.

Las tarjetas muestran el monto registrado, abonado, pendiente, fechas y cuenta sugerida. Registrar abono abre el modal de movimientos: Me deben recibe dinero en una cuenta propia; Yo debo lo descuenta de una cuenta propia. También se puede elegir un préstamo al registrar o editar un ingreso/salida desde Movimiento. Los abonos se suman desde todos los movimientos del préstamo y usuario, excluyendo el desembolso; no se permite exceder el pendiente ni usar una fecha anterior al inicio. Las cuentas se actualizan transaccionalmente y editar, reasignar o eliminar un abono revierte su efecto anterior antes de aplicar el nuevo; eliminarlo reabre el pendiente correspondiente.

Los préstamos y abonos son traslados entre una cuenta y el saldo por cobrar/pagar, no ingresos o gastos ordinarios: se identifican por nombre y clase en el registro, el detalle diario y los historiales, cuentan como actividad pero no inflan los totales ordinarios de ingresos/gastos del calendario. No pueden compartir movimiento con categoría, plan o suscripción. El desembolso inicial, tipo y fecha de inicio son fijos; se pueden editar persona, monto registrado, compromiso, cuenta sugerida y notas. Corregir el monto solo modifica la deuda y recalcula el pendiente, sin mover dinero ni alterar el desembolso o los abonos existentes. El monto debe ser positivo y no puede ser menor a lo ya abonado. Esta corrección no requiere SQL adicional. La papelera solo elimina préstamos sin movimientos, para conservar el historial; una cuenta sugerida en un préstamo debe desvincularse antes de eliminarla. El resumen de deuda de Panorama conserva su definición de crédito utilizado; los préstamos por pagar/cobrar se consultan en Deudores.

El calendario incluye un marcador naranja **Deudas · Fecha compromiso** para cada préstamo pendiente en su fecha compromiso exacta, tanto Me deben como Yo debo, con su saldo por cobrar/pagar. No se repite en otros meses ni incrementa el contador de movimientos reales; desaparece al liquidarse. En el detalle del día, Registrar abre un abono con fecha, préstamo y cuenta sugerida preseleccionados. La vista familiar conserva estos marcadores como solo consulta.

Al pulsar una tarjeta de préstamo o usar Enter/Espacio aparece su tabla completa de movimientos. La vista familiar combina los préstamos de los integrantes identificando al propietario y conserva la restricción de solo consulta. Registrar, abonar, editar y eliminar sigue requiriendo la vista individual y la propiedad en el servidor.

### Familia y consulta conjunta

Antes de usar Mi perfil → **Mi familia**, respalda la base y ejecuta una sola vez `server/migrations/004-families.sql` en la misma base que usa el servidor, y reinicia el backend. Crea tres tablas relacionadas con `usuario.id` (INT UNSIGNED): `familia` (nombre y creador), `familia_integrante` (una familia por usuario) y `familia_invitacion` (solo hash del código y vencimiento). No modifica ni mezcla los propietarios de los registros financieros existentes.

Un usuario crea y nombra la familia desde su perfil, genera un código y lo comparte de forma privada con su pareja. El otro usuario abre su propio perfil, introduce el código y acepta explícitamente compartir la consulta de sus finanzas. Cada código vence en 24 horas, es de un solo uso y se invalida al generar otro. La tarjeta del perfil muestra el nombre y los integrantes; el creador puede renombrar, retirar integrantes o disolver la familia, y los otros integrantes pueden salir. Estas acciones no borran cuentas, movimientos, planes ni suscripciones.

En Salud financiera, **Vista → Individual / Familiar** alterna entre los datos propios (opción inicial, no persistida) y la consulta combinada de los integrantes actuales. La familiar incluye Panorama y sus totales, tarjetas/efectivo, cuentas, planes, suscripciones, calendario y registro de movimientos; identifica al propietario en los nombres. Es de consulta, con la excepción de **Registrar movimiento especial** desde las tarjetas de otros integrantes para enviar desde cuentas propias; los demás registros, ediciones y eliminaciones requieren la vista individual. Las consultas conjuntas vuelven a comprobar la membresía en el servidor; los usuarios retirados ya no pueden hacer nuevas consultas familiares. Las cuentas familiares y el selector de transferencias usan el color y apariencia de su propietario, sin cambiar tu tema. Solo se comparten estas preferencias visuales y el nombre; no contraseñas ni palabras de recuperación. Las categorías siguen siendo el catálogo compartido existente.

### Movimientos: notas, gastos y transferencias

El registro general y los historiales al seleccionar una tarjeta, plan, suscripción o préstamo distinguen las filas por fondo y leyenda: **ingresos verdes**, **gastos rojos** y **transferencias azules**, incluidos los pagos a tarjetas. Las compras con crédito son gastos rojos; pagar la tarjeta no duplica el gasto. Ahorro y movimientos de préstamos usan el azul de traslados, conservando su nombre de operación. Los colores se adaptan al modo claro y oscuro.

Las tarjetas de crédito muestran días hasta la **fecha de corte registrada**. Si el pago está cubierto por abonos, confirmación manual o importe cero y el corte ya llegó o pasó, muestran la siguiente fecha de corte futura y sus días faltantes; conservan el día registrado, ajustándolo al último día en meses más cortos. Esto no modifica fechas guardadas ni saldos. Si el pago sigue pendiente, al llegar o pasar el corte aparece un recordatorio para revisar el estado de cuenta. **Actualizar pago para no generar intereses** abre un modal que modifica únicamente ese importe (admite 0), sin cambiar saldo, fechas ni movimientos; también puede editarse antes del corte. La vista familiar es de solo consulta. El importe principal del pago muestra lo pendiente tras abonos o confirmación manual (0 si está cubierto), conservando el importe original como referencia. No requiere migraciones adicionales.

Todos los tipos de movimiento permiten una **Descripción o nota (opcional)** de hasta 150 caracteres, independiente de la categoría, al registrar o editar. Se muestra en el registro general, el detalle diario y los historiales relacionados. Utiliza la columna `movimiento.descripcion` de la migración `server/migrations/020-ajo-assistant.sql`; si ya aplicaste esa migración, no hay SQL adicional que ejecutar.

Junto al selector **Categoría**, el botón con icono `+` muestra **Registrar nuevas categorías** al pasar el mouse o enfocarlo con el teclado. Abre un modal sobre el movimiento sin borrar el borrador; al guardar una categoría del mismo tipo, se selecciona automáticamente y se cierra el modal superior. Cerrar o pulsar Escape vuelve al movimiento sin guardarla.

Los selectores de origen y destino de movimientos individuales y familiares usan tarjetas seleccionables, también para suscripciones, aportaciones y abonos a préstamos. Como origen aparecen cuentas propias de **débito, nómina, efectivo o crédito con disponible**. Una compra con tarjeta de crédito se registra como **Gasto**, con categoría y nota opcionales: reduce el crédito disponible y aumenta la deuda calculada, y aparece como gasto en Movimiento y en el historial de la tarjeta. El botón **Registrar gasto** de cada tarjeta abre ese formulario; **Registrar pago** conserva la transferencia hacia la tarjeta, que no duplica el gasto.

En **Transferencia**, primero se selecciona la cuenta de origen; solo entonces aparecen los destinos, incluidas las tarjetas de crédito y las cuentas sin saldo. El origen se excluye de los destinos y no se habilita el guardado sin dos cuentas distintas. En modo familiar el origen sigue siendo propio y el destino debe pertenecer a otro integrante actual; el servidor vuelve a verificar propietarios, membresía y ambas cuentas obligatorias.

Al capturar un monto o cambiar la cuenta, se comprueba que no exceda su disponible (también el crédito disponible). Si se supera, se vacía el monto, el campo queda rojo y aparece un mensaje de fondos insuficientes; hay que ingresar un monto válido para continuar. Los ingresos no tienen este límite de salida. Al editar se considera la reversión del movimiento original para no descontarlo dos veces. El servidor vuelve a validar el saldo al guardar para evitar sobregiros si cambió desde que se abrió el formulario.

#### Pagos y transferencias familiares

Si MySQL devuelve `ER_NO_REFERENCED_ROW_2` al guardar un movimiento familiar y la tabla conserva `movimiento_ibfk_6 FOREIGN KEY (id_usuario, id_cuenta_destino)`, aplica una sola vez `server/migrations/014-family-destination-owner.sql`, después de la 013 y con respaldo previo. Esta migración sustituye únicamente esa relación por una clave compuesta que usa el destinatario familiar (o el usuario original en movimientos normales). Conserva la validación del propietario de ambas cuentas y los movimientos existentes; no cambia saldos ni elimina registros. La columna de propietario de destino se calcula automáticamente.

En el registro especial, las tarjetas de crédito muestran **Saldo utilizado** y **Pago para no generar intereses**. El monto sugerido usa este último si es mayor que cero; si está en cero o sin configurar, usa la deuda actual (`límite − disponible`, sin valores negativos). También se actualiza al seleccionar otra cuenta de destino; para débito o efectivo queda libre. El monto siempre es editable.

Antes de desplegar esta versión, respalda la base y aplica una sola vez `server/migrations/013-family-transfers.sql` y después `server/migrations/014-family-destination-owner.sql`. La primera añade el destinatario opcional y la segunda ajusta la relación de su cuenta; no modifican registros ni saldos existentes. Si ya aplicaste la 013, ejecuta solo la 014. Reinicia el backend y recompila el frontend.

Desde **Familiar → Tarjetas → Registrar movimiento especial**, en la tarjeta de otro integrante, puedes registrar un pago o transferencia sin salir de la vista familiar. Se precarga esa cuenta como destino y, para crédito, el pago para no generar intereses como monto editable. Solo se habilita el modo familiar; las acciones de edición y eliminación de cuentas siguen bloqueadas. También está disponible desde **Individual → Movimiento → Movimiento familiar** o eligiendo ese tipo dentro de **Nuevo movimiento**. Selecciona una cuenta propia como origen y una de otro integrante actual como destino; ambas muestran el propietario y su color. Captura la fecha real (también admite pagos ya realizados) y el monto. Esto registra lo ocurrido: no ordena pagos ni transferencias bancarias. El servidor comprueba nuevamente la membresía y los propietarios, y actualiza ambos saldos en una sola transacción; no permite retirar desde cuentas ajenas ni mezclar categoría, préstamo, plan o suscripción.

Se conserva un único movimiento visible en ambos historiales y una sola vez en la consulta familiar. Es una transferencia: no duplica ingresos ni gastos y, si el destino es crédito, cuenta como abono del ciclo correspondiente para el pago para no generar intereses. Solo quien envió puede editar o eliminar; el destinatario consulta el movimiento y su evidencia. Editar o eliminar revierte ambos lados y se rechaza sin cambios parciales si el destinatario ya no tiene saldo suficiente para revertir. Para editar una transferencia familiar se requiere seguir en la misma familia; eliminarla y consultar su registro sigue siendo posible al separarse, sin dar acceso a otros datos de la expareja.

Panorama separa **Saldo disponible** (débito + efectivo), **Disponible con crédito** (ese saldo + crédito sin utilizar), **Deuda total** (suma del límite menos disponible de cada crédito, sin deudas negativas) y **Pago para no generar intereses**. El selector Mes/Año completo inicia en el mes y año locales actuales y filtra únicamente el último total por la fecha límite registrada en cada crédito. Los saldos y deuda siguen siendo actuales; no hay instantáneas históricas ni historial de estados de cuenta. Cambiar los datos de una tarjeta reemplaza los anteriores. Los créditos sin límite o sin fecha/importe de pago se señalan como incompletos y no se incluyen en el cálculo que requiere esos datos.

Al seleccionar una tarjeta bancaria o una suscripción, aparece debajo una tabla con fecha, operación, origen, destino, categoría, suscripción y monto. En tarjetas bancarias se pulsa la tarjeta (o se usa Enter/Espacio al enfocarla), sin botón «Ver movimientos»; las suscripciones conservan ese botón adicional. Las tarjetas bancarias incluyen movimientos donde su cuenta es origen o destino; las suscripciones incluyen los vinculados por `id_suscripcion`. Se consulta todo el historial relacionado del usuario autenticado, sin el límite de 250 del panorama. Si no existen registros se muestra **No hay movimientos**; los errores de consulta se muestran con opción de reintentar.

Las contraseñas de usuarios nuevos se guardan con bcrypt. Cada consulta financiera usa el `id` del usuario autenticado. Los datos se cargan al entrar al módulo, no al iniciar sesión ni al abrir el perfil. Las tarjetas usan cuentas cuyo tipo contiene “tarjeta”, “crédito” o “débito” (también sin acentos). Las cuentas se pueden editar; solo se pueden eliminar si no tienen movimientos asociados. El saldo disponible se puede corregir directamente al editar tanto crédito como débito; esta corrección actualiza `cuenta.disponible` sin crear ni modificar movimientos. Los movimientos posteriores siguen ajustando el saldo.

El formulario de tarjetas ofrece **Crédito**, **Débito** y **Efectivo**. En crédito se capturan nombre, límite máximo (`total`), crédito libre (`disponible`), fecha de corte, fecha límite de pago y pago para no generar intereses de este mes. La deuda se calcula como **Saldo utilizado = total − disponible**, sin una columna adicional, y el disponible no puede superar el límite al registrar o editar. Débito y Efectivo solo requieren nombre, tipo y saldo disponible; límite y datos de pago de crédito se guardan como `NULL`. Los tres tipos destacan el **Saldo disponible** como dato principal; solo crédito muestra límite, saldo utilizado, fechas y pago del mes, y permite iniciar el pago como transferencia.

El campo Tipo siempre es un selector con Crédito, Débito y Efectivo, tanto desde Tarjetas como desde Cuentas, al crear o editar. El backend rechaza otros tipos al guardar; los registros antiguos se conservan y requieren elegir una de estas opciones al editarlos. Efectivo aparece junto a Nómina / Débito y conserva las mismas acciones e historial. Se guarda como `cuenta.tipo = 'Efectivo'`; si esa columna usa un ENUM en tu instalación, debe admitir ese valor conservando sus opciones anteriores.

Al registrar crédito se capturan explícitamente **Crédito total (límite máximo)** y **Crédito disponible (sin utilizar)**. Ambos valores se guardan tal como se capturan en `total` y `disponible`, respectivamente; un disponible vacío se rechaza, no se sustituye por cero. Por ejemplo, total 10 000 y disponible 7 000 producen una deuda calculada de 3 000, sin cambiar los valores guardados.

El visor bancario usa el mismo formato visual de Suscripciones: cuadrícula adaptable de tarjetas compactas, fondo del tema, sombra, bordes redondeados y acciones al pie. La altura crece con el contenido y se mantiene el detalle de movimientos debajo de la cuadrícula al seleccionar una tarjeta.

Las tarjetas se separan en dos mitades: **Nómina / Débito** a la izquierda y **Crédito** a la derecha; en móvil se apilan. La papelera solicita confirmación y mantiene la restricción de no eliminar cuentas con movimientos. Solo crédito muestra una barra de **disponible / límite máximo**: verde por encima de 50 %, azul entre más de 20 % y 50 %, y alerta hasta 20 %. Si el límite no permite calcular un porcentaje se solicita configurarlo. El aviso de pago usa la fecha límite registrada y la fecha local actual, se actualiza cada minuto y distingue días restantes, vencimiento hoy y fecha vencida; no adelanta automáticamente la fecha al mes siguiente ni determina si ya se cubrió el pago.

Al desplegar esta reorganización, copia también `saludFinanciera/` junto a `server/` y `src/`, y reinicia el backend: las consultas financieras ya no están en los archivos antiguos de `server/`.

## Catálogo de imágenes de tarjetas

### Imágenes personales por registro

Los propietarios con **correo verificado** pueden usar el lápiz sobre la imagen en **Tarjetas, Planes futuros, Suscripciones y Deudores**. Si aún no hay imagen, aparece un recuadro «Sin imagen» con el lápiz. Cada registro tiene su imagen independiente: cambiar un préstamo no cambia su cuenta sugerida, y dos tarjetas con el mismo nombre pueden usar fotos distintas. Sin imagen personal se conserva la regla del catálogo del administrador; en préstamos se conserva como referencia la imagen de su cuenta sugerida.

El visor reutiliza el ajustador del perfil y permite elegir **Cuadrado (1:1)** o **Rectángulo horizontal (3:2)**, con zoom, desplazamiento horizontal/vertical, giro e inversión. La imagen se abre completa, sin recorte automático; el lienzo mantiene la proporción elegida y se centra usando su ancho y alto reales. La vista previa reproduce el tamaño de la tarjeta: **80 × 80 px** para cuadrados y **120 × 80 px** para rectángulos. Las imágenes personales no llevan relleno interno que cambie el encuadre. **Guardar imagen** sube el área exacta de 600 × 600 o 900 × 600 px; el servidor conserva su proporción en lugar de recortarla de nuevo. El formato se reconoce desde las dimensiones del archivo al volver a abrir el editor, sin migración MySQL adicional. **Usar imagen del administrador** elimina la personalización y conserva la presentación original del catálogo. Los errores de carga o guardado se muestran explícitamente; un guardado fallido conserva el ajuste para reintentar. Las fotos de perfil siguen usando su ajuste circular y su guardado habitual.

Los archivos se guardan como WebP en **`<PROFILE_PHOTO_DIR>/<correo-verificado>/tarjetas/<uuid>.webp`**, dentro de la raíz ya configurada del usuario, sin usar `CARD_IMAGE_DIR` ni modificar el catálogo compartido. No se necesita una variable nueva. Sin `PROFILE_PHOTO_DIR` se usa la raíz existente `storage/profile-photos`. Se admiten JPG, PNG y WebP de hasta 5 MB, sin animación, con los límites de píxeles del editor de perfil. La API verifica la propiedad y el correo antes de leer/decodificar la carga y vuelve a verificarlos en la transacción de guardado.

La proporción horizontal 3:2 se fija también en los estilos del ajustador, la vista previa y todas las tarjetas, sin permitir que el contenedor comprima la imagen. Los resúmenes de planes reservan el ancho real del formato seleccionado, en lugar de una columna cuadrada fija.

Las imágenes no son públicas: la API `/api/record-images/:relacion/:id` exige sesión. Sus lecturas permiten al propietario y a los integrantes de su familia actual consultar la imagen; las modificaciones son exclusivas del propietario verificado. La vista familiar y los selectores de cuenta del formulario no muestran el lápiz. Al reemplazar o restaurar una imagen se elimina el archivo anterior después de confirmar la referencia; al borrar un registro o limpiar/eliminar la cuenta se retiran sus referencias y se encolan los archivos para la limpieza persistente existente. Los archivos pendientes se limpian al iniciar el servidor o al limpiar una cuenta. Respalda esta carpeta junto con MySQL y conserva permisos de escritura para el usuario de Node.

**Antes de desplegar**, con las migraciones previas aplicadas (incluida la 017), respalda la base y ejecuta una sola vez **`server/migrations/029-user-record-images.sql`** en Workbench, con `salud_financiera` seleccionada. SQL completo:

```sql
CREATE TABLE usuario_imagen_registro (
  id_usuario INT UNSIGNED NOT NULL,
  relacion ENUM('account', 'plan', 'subscription', 'loan') NOT NULL,
  id_registro INT UNSIGNED NOT NULL,
  archivo VARCHAR(500) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (id_usuario, relacion, id_registro),
  CONSTRAINT fk_imagen_registro_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4;

ALTER TABLE archivo_borrado_pendiente
  MODIFY COLUMN tipo ENUM('evidencia', 'perfil', 'tarjeta') NOT NULL;
```

La migración solo guarda referencias personales y amplía la cola de limpieza; no altera las reglas del administrador ni los saldos. No repitas el `CREATE TABLE` si ya existe. Despliega frontend y backend juntos y reinicia el servidor después de aplicar el SQL.

### Roles y gestión de cuentas

El menú muestra a **Free, VIP y Admin** Salud financiera, **Rutinas** y **Gestionar tu negocio** con indicador **Activo**. **Almacenamiento** está **En mantenimiento** y permite el acceso de Admin; **Caja del tiempo** (árbol genealógico), **Spoty de Temu** (música propia) y **Botánica** muestran **En proceso** y abren vistas previas sin guardar datos. Cada tarjeta tiene un icono y su indicador arriba a la derecha. Solo Admin ve el panel **Administración → Gestión de cuentas**, a la derecha en escritorio y debajo de las secciones en pantallas pequeñas; el catálogo de imágenes continúa siendo exclusivo de Admin.

Los módulos nuevos están organizados en `cajaDelTiempo/frontend/`, `almacenamiento/frontend/`, `spotyDeTemu/frontend/`, `botanica/frontend/`, `gestionarNegocio/frontend/` y `venceLaProcrastinacion/frontend/`, siguiendo la separación por módulo de `saludFinanciera/`. Cada `section.js` define su identidad y contenido inicial. `src/sections/sections.js` mantiene sus referencias para el menú y la navegación; `src/sections/icons.js` y `src/sections/section-preview.js` comparten los iconos y presentación sin duplicarlos. Las vistas previas no necesitan migraciones MySQL; los módulos con registro de datos sí requieren las migraciones indicadas en su documentación.

Después de completar la migración 015, respalda la base y ejecuta **una sola vez** `server/migrations/016-user-account-roles.sql` completo en MySQL Workbench (incluye `DELIMITER` para crear el trigger), o con `mysql -u USUARIO_MYSQL -p salud_financiera < server/migrations/016-user-account-roles.sql`. Reinicia `apps` tras compilar el frontend con `npm run build`.

La 016 convierte los roles anteriores `usuario` a **Free**, conserva administradores y establece **Admin** para el usuario ID **2**. Los registros nuevos son siempre Free; no aceptan un rol enviado por el cliente. Cada usuario tiene un único rol **Admin / Free / VIP**, visible en la cabecera incluso en móvil. Free y VIP conservan las funciones financieras existentes; este cambio no introduce límites ni cobros.

### Borrar información o eliminar usuarios

**Antes de desplegar esta función**, con las migraciones anteriores aplicadas, respalda la base y los archivos y ejecuta **una sola vez** el archivo completo `server/migrations/017-account-removal.sql` en MySQL Workbench, o:

```sh
mysql -u USUARIO_MYSQL -p salud_financiera < server/migrations/017-account-removal.sql
npm run build
sudo systemctl restart apps
```

La 017 añade un indicador opcional a `movimiento`, la cola de limpieza de archivos `archivo_borrado_pendiente` y un trigger que impide eliminar al usuario ID **2**, incluso con SQL directo. No borra registros existentes ni altera saldos. Se necesita permiso `TRIGGER` al aplicarla; ejecuta el archivo completo, no solo el `ALTER TABLE`.

En **Mi perfil → Borrar información y cuenta** hay dos acciones:

| Acción | Confirmación y consecuencias |
|---|---|
| **Borrar información** | Un emergente y contraseña actual. Borra cuentas financieras, movimientos propios, evidencias, préstamos, servicios, suscripciones y planes. Desvincula de la familia; si el usuario la creó, disuelve esa familia y sus invitaciones, sin borrar datos financieros ajenos. Conserva usuario, contraseña, correo, foto, tema y rol para empezar de nuevo. Invalida los enlaces de correo pendientes. |
| **Eliminar cuenta definitivamente** | Dos emergentes consecutivos y contraseña actual en el segundo. Hace lo anterior y además elimina perfil, foto administrada, correo, rol y acceso. Las sesiones dejan de funcionar al desaparecer el usuario. No está permitido para el ID 2. |

En **Gestión de cuentas**, solo un administrador puede usar **Eliminar usuario**, con las mismas dos confirmaciones y **su propia contraseña de administrador**, no la del usuario que elimina. La API vuelve a comprobar permisos y contraseña dentro de la transacción. No basta con esconder botones ni con enviar un ID distinto.

Los pagos/transferencias familiares ya realizados **no se revierten**: el otro participante conserva monto, fecha y su lado del movimiento como **Transferencia familiar · Historial conservado**, de solo lectura y sin identificar la cuenta desvinculada. No se modifica su saldo, no se transforma la transferencia en ingreso/gasto y los pagos a crédito siguen contando para el pago del ciclo. Se eliminan las evidencias del usuario que borra su información; las del otro participante permanecen en su historial. Este historial compartido es la excepción explícita al borrado total, para no destruir los registros del otro usuario.

El borrado relacional es transaccional: ante un fallo se revierte sin borrar archivos. Después del commit se eliminan únicamente los archivos administrados referenciados, nunca carpetas completas ni imágenes del catálogo compartido. Si el disco falta o no hay permisos, se informa que los archivos siguen pendientes; la cola persistente permite reintentar al arrancar `apps` o en otra operación de borrado. Revisa `sudo journalctl -u apps --no-pager` y corrige montaje/permisos. Fotos externas no se eliminan del proveedor; los respaldos previos del servidor no se alteran. Ninguna acción cancela pagos ni suscripciones reales con bancos/proveedores.

Solo Admin ve **Gestión de cuentas** en el menú principal. Allí puede buscar usuarios por nombre o ID y cambiar su rol. La API verifica el rol actual del administrador en MySQL antes de listar o modificar usuarios; nunca entrega hashes, datos bancarios o saldos. Si un administrador cambia su propio rol a Free/VIP pierde inmediatamente la gestión en esa pantalla. El usuario ID **2** no se puede degradar: está bloqueado en la interfaz, la API y un trigger de MySQL que también impide quitarle Admin mediante un `UPDATE` directo. El trigger requiere permiso `TRIGGER` al aplicar la migración. No se modifican movimientos ni saldos.

El menú principal muestra **Agregar info de tarjetas nuevas**, junto a **Entrar**, únicamente a administradores. La pantalla permite buscar nombres registrados, agruparlos por tipo, distinguir imágenes asignadas y pendientes, cargar o reutilizar imágenes, previsualizar coincidencias y crear, editar o eliminar reglas. El inventario compartido contiene exclusivamente nombres y tipos de cuentas, suscripciones, servicios y planes: nunca saldos, números de cuenta, usuarios ni titulares. Los nombres de personas de Deudores no se incorporan al catálogo; sus tarjetas pueden mostrar la imagen de la cuenta sugerida, si existe.

Las imágenes opcionales de 80 × 80 px se muestran después del nombre y antes del importe en tarjetas bancarias, nómina, débito, efectivo, servicios, suscripciones, planes, selectores de cuenta y resúmenes de Panorama, también en Familiar. Conservan proporción y esquinas redondeadas. Sin coincidencia, durante la carga o si el archivo falta, el elemento no ocupa espacio y el resto de la tarjeta funciona normalmente.

Las imágenes tienen un marco fino y espaciado interior acorde al tema. En **Panorama → Planes futuros**, la imagen se alinea a la izquierda, con nombre e importes a su derecha y el progreso debajo, sin separar el nombre del monto ni dejar huecos cuando no hay imagen.

### Reglas, alias y permisos

Toda la superficie de la tarjeta **Salud financiera** del menú abre el módulo, también mediante teclado con su botón Entrar. **Agregar info de tarjetas nuevas** es un botón independiente, visible solo para Admin, y abre exclusivamente el catálogo sin activar la entrada a finanzas.

En **Nombres registrados**, los pendientes de imagen aparecen desplegados por tipo. Los nombres que ya tienen imagen se retiran de pendientes y quedan en **Con imagen registrada**, plegado inicialmente, desde donde puedes modificar su regla. **Reglas del catálogo** también se puede desplegar para editar o eliminar reglas guardadas. La búsqueda filtra ambos grupos; eliminar una regla devuelve a pendientes los nombres que ya no coincidan con ninguna otra.

Se comparan palabras/frases completas, sin distinguir acentos, mayúsculas, espacios repetidos ni separadores (`BBVA-Nómina` equivale a `bbva nómina`). Una regla **Banco** con palabra **BBVA** cubre sus cuentas de nómina, débito y crédito. Para imágenes diferentes de crédito, crea **Crédito → Producto específico** con **BBVA Vive** y **BBVA Azul**. La regla de producto gana a la general; sin producto coincidente, se usa la imagen del banco. Entre reglas de la misma prioridad gana la frase más larga.

Antes de guardar se revisan coincidencias y reglas parecidas. Las variantes como **Bbbv** o **BBVA Vivee** no se vinculan automáticamente: el administrador puede elegir **Asociar como alias** o confirmar un alias sugerido a partir de nombres reales, revisar de nuevo y guardar. Un alias pertenece a una única regla en su ámbito; puede repetirse en otro ámbito. La palabra principal también se registra como alias dentro de una transacción. Los índices únicos de MySQL bloquean duplicados, incluso si dos administradores guardan al mismo tiempo.

Todos los usuarios autenticados pueden resolver y ver imágenes del catálogo. La lista global de nombres, reglas, archivos, vistas previas y todas las escrituras exigen el rol **admin**, consultado en MySQL usando el usuario de la sesión en cada operación; ser creador de una familia no otorga ese permiso. El registro público siempre crea usuarios normales. El catálogo no cambia cuentas, movimientos ni saldos.

### Aplicar en Ubuntu con `apps`

Requiere el esquema previo de la aplicación y **MySQL 8.0.16 o posterior**, para que se apliquen también las restricciones `CHECK`. Estos comandos son ejemplos desde la carpeta del proyecto; sustituye `USUARIO_MYSQL`, `ID_ELEGIDO` y `USUARIO_SERVICIO` por los reales. No publiques contraseñas ni uses `chmod 777`.

1. Detén `apps`, respalda la base y aplica **una sola vez** la migración 015. Usa el nombre de base configurado en tu `.env` si no es `salud_financiera`. No vuelvas a ejecutar migraciones anteriores ya aplicadas.

   ```sh
   sudo systemctl stop apps
   mysqldump -u USUARIO_MYSQL -p --single-transaction salud_financiera > respaldo-antes-catalogo.sql
   mysql -u USUARIO_MYSQL -p salud_financiera < server/migrations/015-card-image-catalog.sql
   ```

   La migración solo añade `usuario.rol` (todos quedan como `usuario`) y las tablas `catalogo_tarjeta_imagen` y `catalogo_tarjeta_alias`. En tu cliente MySQL, consulta el usuario correcto y promueve **solo su ID**:

   ```sql
   SELECT id, nombre, rol FROM usuario ORDER BY id;
   UPDATE usuario SET rol = 'admin' WHERE id = ID_ELEGIDO;
   ```

   Con la migración 016 aplicada, para revocar a un administrador distinto del ID 2: `UPDATE usuario SET rol = 'free' WHERE id = ID_ELEGIDO;`. El ID 2 está protegido y no admite revocación. Recarga la aplicación para actualizar el menú; el backend aplica la revocación en la siguiente petición.

2. Comprueba que el disco esté realmente montado **antes** de crear carpetas o dar permisos. Averigua el usuario real del proceso; `apps` es el nombre del servicio, no necesariamente su usuario.

   ```sh
   findmnt --mountpoint /run/media/lenovoserver/discoDuro
   systemctl show apps -p User -p Group -p WorkingDirectory
   systemctl cat apps
   ```

   Si `findmnt` no muestra el montaje, detente y monta el disco. Después, solo si hace falta, crea la carpeta exacta:

   ```sh
   sudo mkdir -p "/run/media/lenovoserver/discoDuro/Servidor/Admin/seguro de vida"
   ```

   Con ACL disponibles, concede acceso **solo a esta carpeta** al usuario de servicio real:

   ```sh
   sudo setfacl -m u:USUARIO_SERVICIO:rwx,d:u:USUARIO_SERVICIO:rwx "/run/media/lenovoserver/discoDuro/Servidor/Admin/seguro de vida"
   sudo -u USUARIO_SERVICIO test -r "/run/media/lenovoserver/discoDuro/Servidor/Admin/seguro de vida"
   sudo -u USUARIO_SERVICIO test -w "/run/media/lenovoserver/discoDuro/Servidor/Admin/seguro de vida"
   namei -l "/run/media/lenovoserver/discoDuro/Servidor/Admin/seguro de vida"
   ```

   Los directorios padre también necesitan permiso de paso (`x`); concédelo únicamente en los padres que lo requieran. Los archivos existentes deben ser legibles por el usuario del servicio. Si el disco usa un sistema sin ACL/permisos POSIX, configura su montaje para el usuario/grupo correspondiente; no cambies el propietario de todo el disco. Comprueba también restricciones como `ReadWritePaths` del servicio.

3. Añade al `.env` privado del proyecto, conservando el resto de variables:

   ```dotenv
   CARD_IMAGE_DIR=/run/media/lenovoserver/discoDuro/Servidor/Admin/seguro de vida
   ```

   El servidor carga `.env` desde la raíz del proyecto, independientemente del directorio de trabajo, sin sobrescribir variables heredadas. Si defines la variable en una unidad de systemd en lugar de `.env`, usa `Environment="CARD_IMAGE_DIR=/run/media/lenovoserver/discoDuro/Servidor/Admin/seguro de vida"`. Los espacios pertenecen al nombre de carpeta; no los escapes dentro de `.env`. La aplicación no crea automáticamente esta carpeta ni usa una ubicación alternativa: un montaje ausente o permisos insuficientes se notifican al administrador. En Linux se comprueba además el montaje del disco de la ruta predeterminada.

   Para impedir también que `apps` arranque sin ese disco, puedes añadir mediante `sudo systemctl edit apps`:

   ```ini
   [Unit]
   RequiresMountsFor=/run/media/lenovoserver/discoDuro
   ConditionPathIsMountPoint=/run/media/lenovoserver/discoDuro
   ```

4. Despliega los archivos de esta versión, compila y arranca el servicio:

   ```sh
   npm ci
   npm run build
   # Necesario si modificaste la unidad/drop-in de systemd:
   sudo systemctl daemon-reload
   sudo systemctl restart apps
   sudo systemctl status apps --no-pager
   sudo journalctl -u apps -n 50 --no-pager
   ```

   Recarga el navegador e inicia sesión con el administrador. Crea **BBVA / Banco** y **BBVA Vive / Crédito / Producto específico** con imágenes diferentes; revisa que **BBVA Nómina** tome la primera y **BBVA Vive** la segunda. Con un usuario normal confirma que se ven las imágenes, no aparece la configuración y `/api/admin/card-catalog` responde 403; sin sesión responde 401. Revisa una tarjeta sin coincidencia y otra cuyo archivo se haya retirado: deben conservar sus importes y acciones sin hueco de imagen.

Las cargas y selecciones de archivos existentes admiten JPEG, PNG y WebP de hasta 5 MB, rechazan animaciones, contenido inválido y enlaces simbólicos, se reorientan/reducen a un máximo de 512 px y se guardan como WebP con UUID seguro. Seleccionar un archivo existente crea una copia administrada; nunca sobrescribe el original. MySQL guarda solo su referencia relativa, reglas y alias. Las imágenes se sirven con sesión desde `/api/card-images/:id/:version.webp`, únicamente si están asociadas a una regla vigente; la carpeta no se publica como contenido estático. Eliminar una regla conserva sus archivos para reutilizarlos. Las cargas previas a un guardado fallido también quedan disponibles en el selector. Respalda esta carpeta junto con MySQL; fotos de perfil y evidencias mantienen sus rutas independientes.

Archivos de esta función: `server/migrations/015-card-image-catalog.sql`, `server/card-catalog.js`, `server/card-catalog-files.js`, `shared/card-catalog.js`, `saludFinanciera/frontend/card-catalog-admin.js`, `saludFinanciera/frontend/card-catalog-image.js`; integración en `server/auth.js`, `server/index.js`, `src/inicio/inicio.js`, `src/inicio/styles.css`, `saludFinanciera/frontend/salud-financiera.js`, `saludFinanciera/frontend/prestamos.js`, `saludFinanciera/frontend/styles.css`, `saludFinanciera/suscripciones/suscripciones.js`, `saludFinanciera/server/family-view.js` y `.env.example`. Pruebas en `shared/card-catalog.test.js`, `server/card-catalog.test.js`, `saludFinanciera/frontend/card-catalog.test.js`, `server/auth.test.js` y `saludFinanciera/frontend/family.test.js`.

## Movimiento y calendario

Movimiento está junto a Panorama. El calendario navega por mes y permite seleccionar un día para consultar cuántos movimientos se registraron, sus ingresos/gastos y su detalle. **Registrar movimiento en este día** abre un modal con esa fecha; **Nuevo movimiento** usa hoy. El modal permite gasto, ingreso y transferencia, con sus cuentas, categoría y relaciones existentes. Los accesos desde tarjetas y planes también abren este modal. Guardar o eliminar actualiza el calendario, el resumen diario y el registro mensual sin perder el mes seleccionado.

La leyenda distingue **azul: pago de tarjeta**, **verde: aportación a plan**, **violeta: suscripción/servicio**. Los puntos son fechas previstas, no pagos realizados; el número del día cuenta únicamente movimientos reales. Al seleccionar un día, sus compromisos previstos tienen un botón Registrar que precarga la fecha y la relación correspondiente: plan o suscripción como gasto, pago de tarjeta como transferencia hacia la tarjeta. El usuario confirma cuenta de origen e importe antes de guardar. No se crean movimientos automáticamente.

Las tarjetas de crédito usan su fecha límite exacta registrada, sin repetirla artificialmente cada mes ni inferir que esté pagada. Los planes pendientes y configurados muestran el día semanal/mensual desde su fecha de inicio, independientemente de Mostrar en Panorama; las suscripciones activas muestran su día de cobro desde su inicio. Los días 29–31 se ajustan al último día del mes cuando es necesario. Las frecuencias trimestrales, semestrales y anuales usan el mes de inicio como ancla, avanzando 3, 6 o 12 meses. Si el día de cobro de ese primer mes es anterior al inicio, el primer marcador pasa al siguiente periodo. Solo los registros antiguos sin fecha de inicio conservan la referencia mensual con aviso. Los marcadores se generan con la configuración actual, no son un historial de cuotas.

Debajo aparece **Registro general**, por defecto con todos los movimientos del usuario conectado, sin filtro de categoría ni límite de 250. El selector permite consultar opcionalmente el **año seleccionado** o el **mes seleccionado**; el calendario incorpora un campo para cambiar directamente de año y un botón Actualizar registros. La tabla incluye fecha guardada en `movimiento.fecha`, operación, origen, destino, categoría, plan, suscripción, monto y acciones de editar/eliminar. Pulsar la fecha de una fila abre ese día en el calendario, incluso si pertenece a otro mes o año. El backend conserva siempre el filtro del usuario autenticado; los contadores diarios y categorías del calendario corresponden al mes visible. La fecha usada es la capturada en el formulario, no una fecha de creación adicional. Los errores muestran opción de reintentar, no se presentan como registros vacíos.

Los detalles de movimientos al seleccionar **Tarjetas, Planes futuros, Suscripciones y Deudores** también incluyen **Editar** y **Eliminar**. Editar abre el mismo modal, sin salir del visor, con fecha, monto, descripción, cuentas, categoría y relación actuales; los ingresos de nómina conservan su distribución de presupuesto. Eliminar solicita confirmación y revierte los saldos mediante la operación existente. Al guardar o eliminar se actualizan el historial y los resúmenes relacionados, conservando la selección. La vista familiar y los movimientos recibidos o archivados siguen siendo de solo consulta; el desembolso inicial de préstamos permanece fijo, pero sus abonos se pueden editar o eliminar. Esta mejora no requiere migraciones ni SQL adicional en MySQL.

Las acciones de movimientos usan botones alineados de 36 × 36 px: lápiz para editar y bote de basura para eliminar, con etiquetas accesibles y descripción al pasar el cursor. El registro general y los detalles de cada visor comparten el mismo estilo.

**Registrar categoría**, tanto en Movimiento como dentro del modal, solicita nombre y tipo ingreso/gasto. Usa `POST /api/categories` autenticado y las columnas existentes `id`, `id_ahorros`, `nombre`, `tipo`, insertando `id_ahorros = NULL`. Las categorías son **compartidas**, como el catálogo existente; no se presume una columna de usuario que la tabla no tiene. Se rechazan nombres vacíos, tipos inválidos y duplicados con el mismo nombre/tipo en el catálogo sin ahorro. Las nuevas categorías se incorporan al selector del formulario (filtrado por operación); no requieren migración.

## Planes futuros

### Programación opcional, anual y personalizada

El formulario conserva **Fecha de inicio**, precargada con hoy para nuevos planes, como dato del inicio del registro. **¿Registrar por fechas?** permite elegir **No** para aportar libremente: se ocultan unidad de periodo, aportación esperada y día/intervalo; no se generan recordatorios ni proyecciones. El plan conserva su meta, progreso, fecha de inicio, datos de depósito y movimientos. Los planes existentes mantienen la programación anterior.

Al elegir **Sí**, las unidades disponibles son **Semana**, **Mes**, **Año** y **Personalizada**. Semana usa lunes–domingo; mes usa un día del 1 al 31. Personalizada solicita un número entero entre **1 y 36500 días**, con 30 como sugerencia: la primera fecha es el inicio y las siguientes se calculan cada N días exactos, no cada mes ni a partir del último abono. Año abre un calendario nativo para elegir una fecha; se repiten su mes y día cada año, ignorando el año seleccionado y respetando la fecha de inicio. El 29 de febrero se ajusta al 28 en años no bisiestos y vuelve al 29 cuando corresponde. El calendario, las tarjetas y las estimaciones usan la misma programación. No se crean movimientos automáticamente.

**Guardar plan** solo se habilita cuando todos los campos visibles obligatorios son válidos. Al editar, el botón dice **Actualizar** y exige además un cambio respecto a los valores iniciales; si se revierte el cambio vuelve a deshabilitarse. Los campos de programación ocultos se guardan como NULL, sin conservar una programación activa accidentalmente. Los abonos y ahorros existentes no se modifican al desactivar la programación.

Antes de desplegar el backend, respalda la base y ejecuta **una sola vez** `server/migrations/028-flexible-plan-schedule.sql` en Workbench, con la base `salud_financiera` seleccionada. Requiere las migraciones anteriores de planes ya aplicadas. SQL completo:

```sql
ALTER TABLE plan_futuro
  MODIFY COLUMN unidad_periodo VARCHAR(20) NULL,
  ADD COLUMN programado TINYINT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN intervalo_dias INT UNSIGNED NULL,
  ADD COLUMN fecha_aportacion_anual DATE NULL;
```

`programado = 1` conserva el comportamiento de los registros existentes. La unidad pasa a texto para admitir `personalizado` además de `semana`, `mes` y `anio`; las nuevas columnas no afectan la meta ni el ahorro. No repitas el SQL si ya existen las tres columnas. Despliega también `saludFinanciera/plan-calculations.js`, `saludFinanciera/server/modules.js`, `saludFinanciera/server/calendar-events.js` y los archivos frontend modificados.

### Fecha de inicio de planes y suscripciones

Antes de ejecutar esta versión, respalda la base y aplica una sola vez `server/migrations/003-schedule-start-date.sql`: agrega `fecha_inicio DATE NULL` a `plan_futuro` y `suscripciones`. No repitas el SQL si ya agregaste las columnas. La fecha es obligatoria al crear o editar ambos formularios y se muestra en sus tarjetas. Los registros anteriores quedan en NULL para no inventar una fecha histórica: conservan su comportamiento previo y un aviso para configurar el inicio real al editarlos.

El calendario no genera marcadores anteriores al inicio configurado. Por ejemplo, un plan semanal de lunes que inicia el miércoles 18 de noviembre de 2026 aparece por primera vez el lunes 23, no los lunes anteriores. La proyección y los días faltantes tampoco comienzan antes del inicio. Los planes siguen teniendo marcadores en los periodos siguientes hasta completar realmente la meta; no se limitan a un número fijo de lunes desde el inicio. La fecha estimada se recalcula con el pendiente y las próximas aportaciones. Los movimientos ya guardados siguen apareciendo por su propia `movimiento.fecha` y siguen contando en el monetizado, incluso si son anteriores al inicio; no se borra ni oculta historial.

Al pulsar Editar en planes o suscripciones, la pantalla se desplaza al formulario y enfoca **Fecha de inicio**, situado al principio. Esto también permite completar registros antiguos cuya fecha aún está vacía.

El visor usa tarjetas con **meta fija, ahorrado, faltante y barra de progreso**. La meta solo cambia si se modifica explícitamente al editar, nunca por aportaciones ni atrasos. El progreso es ahorrado / meta, limitado visualmente a 100 %; el faltante conserva la resta meta − ahorrado, incluso si hay un excedente. Mostrar en el panorama controla qué tarjetas aparecen también en Panorama; todos los planes siguen disponibles en Planes futuros.

Ahorrado es exclusivamente la suma de todos los `movimiento.monto` vinculados por `id_plan_futuro` y por el mismo usuario, sin el límite de 250 del historial. No admite captura manual. Al crear, editar, reasignar o eliminar movimientos se sincroniza `plan_futuro.monetizado` en la misma transacción; las lecturas también calculan la suma para incluir registros anteriores. Las aportaciones se registran desde una cuenta en Movimiento, seleccionando el plan. Su categoría fija **Ahorro** se deriva de esa relación al consultar, también para registros antiguos; no se crea una categoría manual duplicada ni se cambia el esquema MySQL. Se conserva el identificador interno `investment` por compatibilidad, aunque en pantalla se muestra Ahorro.

Al crear o editar se capturan nombre, monto objetivo y fecha de inicio; si se activa la programación se solicita además frecuencia, **aportación por periodo** y **día, fecha anual o intervalo de aportación**. Semanal muestra lunes–domingo y guarda 1–7 en `dia_aportacion`; mensual solicita un número del 1 al 31. El importe positivo se guarda en `aportacion_periodo DECIMAL(15,2)`. En planes programados, los periodos faltantes se calculan como `ceil(max(meta − monetizado, 0) / aportacion_periodo)`, sin captura manual ni uso del valor antiguo de `periodos_faltantes`. La columna anterior queda sin uso; el dato actualizado se calcula al consultar, no se guarda allí.

La fecha estimada distribuye el pendiente en las próximas fechas del día elegido. Hoy cuenta si todavía no se registró una aportación hoy; si ya se aportó, se proyecta la siguiente cuota después del último movimiento vinculado. Si pasa un día programado y aún falta dinero, la estimación se recorre al siguiente periodo. Una aportación insuficiente puede requerir otro periodo; una mayor reduce los periodos necesarios. Se pueden registrar varios abonos para completar una cuota. No se crean cargos automáticos ni se guarda un historial de cuotas incumplidas. Los meses cortos usan su último día y recuperan el día configurado en los meses siguientes. Ejemplo: $950 pendientes / $200 mensuales = cinco aportaciones, con la última de $150. La proyección se actualiza al consultar y cada minuto en pantalla. Al completar la meta muestra cero periodos y omite futuras fechas.

Panorama muestra solo un resumen compacto de hasta cuatro planes visibles: nombre, ahorrado / meta y barra con porcentaje. El indicador **Ahorro total** suma todos los planes, no solo estos cuatro. El nombre abre el plan seleccionado en Planes futuros; **Ver todos** lleva a esa sección. Las fechas, avisos, acciones e historial quedan en Planes futuros para no duplicar la pantalla completa.

Las tarjetas de Planes futuros muestran los días hasta la próxima aportación, con el mismo aviso azul de Suscripciones y alerta cuando faltan dos días o menos; hoy muestra **¡Hoy es día de aportar!**. El botón **Registrar movimiento** abre Movimiento como gasto con el plan preseleccionado. Al pulsar una tarjeta (o Enter/Espacio con foco) aparece debajo la tabla de todos sus movimientos, sin límite de 250, filtrados por `id_plan_futuro` y usuario. La tabla se actualiza al recargar los datos después de guardar movimientos. La papelera abre un modal de confirmación; los planes con movimientos no se pueden eliminar y el error se muestra sin borrar el historial.

**Requiere `dia_aportacion` y `aportacion_periodo`.** Si aún no existen, respalda la base y aplica una sola vez `server/migrations/002-future-plan-schedule.sql`. No lo repitas si ya agregaste ambas columnas manualmente. Esa migración no requiere fecha inicial ni modifica la columna generada `faltante`. Los planes anteriores sin programación completa se muestran con aviso para configurarla al editar o elegir aportaciones libres. Para las opciones nuevas aplica también la migración 028 indicada arriba. Reinicia el backend y despliega también `saludFinanciera/plan-calculations.js`.

## Suscripciones

En **Suscripciones → Agregar suscripción** se captura nombre, tipo (`servicio` o `suscripcion`), costo por cobro, frecuencia, día de cobro, tipo de pago y estado. La frecuencia semanal permite elegir lunes–domingo (se guarda 1–7 en `dia_cobro`); las demás usan día del mes (1–31). El costo mensual se calcula automáticamente tanto en la vista previa como en el backend y no admite captura manual. El anual estimado es costo por cobro multiplicado por 52 para semanal, 12 para mensual, 4 para trimestral, 2 para semestral o 1 para anual; para frecuencias no semanales, el mensual es ese anual dividido entre 12, redondeado a centavos. La estimación semanal usa 52 cobros, no fechas exactas de calendario. El anual se calcula directamente, no multiplicando el mensual redondeado.

Las tarjetas muestran costo por cobro y estatus arriba, estimación de un año, costo mensual, monetizado hasta el momento y día de cobro. Su altura se adapta al contenido para evitar desbordamientos. `tipo_pago` guarda `manual` o `automatico` (mostrado como **Automático (domiciliado)**); ya no se capturan ni muestran imágenes. Los valores anteriores se muestran como «Sin definir» hasta elegir una opción al editar. No se modifica la tabla. Los costos se recalculan también al leer registros anteriores; `costo_mensual` se guarda calculado al crear o editar.

El indicador calcula los días desde la fecha local actual hasta el siguiente cobro a partir de la fecha de inicio: semanal busca la siguiente aparición del día elegido, y las otras frecuencias usan el día del mes (ajustado al último día si es más corto) y su intervalo de meses. Si coincide con hoy muestra **¡Hoy es día de pagar!**; las suscripciones inactivas no muestran avisos de pago. Se actualiza cada minuto mientras la sección está abierta. Solo para registros antiguos sin inicio se mantiene la referencia al próximo día configurado, aclarando que no se conoce el mes inicial.

**Monetizado** no se captura manualmente: es la suma de `movimiento.monto` donde `movimiento.id_suscripcion = suscripciones.id` y ambos registros pertenecen al mismo usuario. Se incluyen todos los movimientos relacionados, sin limitarse a los 250 del historial. Las lecturas calculan el total incluso para movimientos anteriores; al crear, editar, reasignar o eliminar un movimiento se sincroniza también `suscripciones.monetizado` en la misma transacción, actualizando tanto la suscripción anterior como la nueva si cambia la relación. Una suscripción nueva inicia en cero. Usa **Movimiento** para vincular un movimiento a una suscripción.

Las tarjetas de frecuencia mensual omiten el detalle «Costo mensual», ya que repite el costo por cobro. El aviso de días faltantes tiene un contenedor y texto destacados en azul, o en color de alerta cuando faltan dos días o menos, adaptados al modo día/noche.

Para frecuencia semanal, el costo mensual usa **costo por cobro × 4 semanas**, mientras la estimación anual conserva **costo por cobro × 52 semanas**. Por eso el anual semanal no equivale al mensual multiplicado por 12.

Las tarjetas permiten editar y muestran un botón de papelera que abre un modal de confirmación antes de eliminar; si existen movimientos asociados se cancela la suscripción en lugar de eliminar su historial. Al desplegar, aplica la migración de fecha de inicio indicada arriba, actualiza `saludFinanciera/schedule.js`, `saludFinanciera/suscripciones/` y los archivos del módulo financiero que la integran y reinicia el backend.
