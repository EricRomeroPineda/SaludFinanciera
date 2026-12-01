# Ajo Momentum · Primer incremento

Acceso: menú principal → **Ajo Momentum**. Usa la sesión y la base MySQL existentes.
El resto de las tarjetas conserva su vista previa.

## Preparar y probar

1. Con las migraciones anteriores aplicadas, ejecutar **una vez**, en la misma base que contiene `usuario`,
   el SQL completo de [`023-ajo-momentum.sql`](../../server/migrations/023-ajo-momentum.sql).
   No crea base, cuentas ni credenciales. Ambas tablas son InnoDB; `usuario.id` debe ser `INT UNSIGNED`.
   No se ejecuta automáticamente al arrancar.
2. Desde la raíz: `npm run server` y `npm run dev`, o `npm run build` y reiniciar el backend existente.
3. Iniciar sesión, entrar desde la tarjeta y crear una tarea. SOS es opcional: propone tres textos
   deterministas editables; también puedes iniciar directamente con el título. Elegir duración e iniciar.
4. Recargar: el temporizador continúa. Pausar, recargar, reanudar y finalizar.
   Finalizar no completa la tarea: se marca desde la lista. Puedes editar, reabrir o eliminar con confirmación.
5. Abrir dos pestañas e intentar iniciar/pausar simultáneamente: un comando gana y el otro recibe conflicto
   con actualización de estado. Otra cuenta no puede ver ni modificar esas tareas.

Pruebas sintéticas (sin conexión a MySQL ni llamadas a servicios externos):

```sh
node --test venceLaProcrastinacion/server/routes.test.js venceLaProcrastinacion/frontend/momentum.test.js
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

## Límites deliberados

Modo **local**, sin IA externa ni controles de IA ficticios. El backend guarda tareas y solo el último
enfoque (microacción, duración, estado y metadatos técnicos), no conversaciones, emociones, diario,
historial de sesiones ni gamificación. No es un servicio offline: necesita backend y MySQL.
El tiempo sigue mientras cierras la pestaña, pero no hay notificaciones ni alarmas del sistema.
La edición de la microacción/duración se realiza antes de iniciar; para cambiarlas hay que finalizar e iniciar otro enfoque.

Las pruebas usan dobles SQL transaccionales y plantillas Lit; no sustituyen una prueba de migración sobre MySQL
ni una revisión visual en navegador. La migración no se ejecutó sobre ninguna base real durante el desarrollo.
