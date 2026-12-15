# Conecta Salud · Notificaciones internas

En `/acceso-paciente`, **Notificaciones** muestra primero los avisos más recientes. La navegación indica cuántos quedan sin leer. La bandeja permite filtrar, marcar uno o todos y abrir el registro relacionado cuando está en la proyección autorizada. **Inicio** muestra hasta tres avisos recientes. Las fechas se presentan en `America/Santiago`.

## Datos y reglas de generación

`public.portal_notificaciones` conserva un UUID, cuenta y ficha destinatarias, evento, título, mensaje y referencia a cita con revisión o a solicitud de espera. PostgreSQL asigna `creada_en`. La operación de lectura asigna `leida_en` y la columna generada `estado` toma el valor `disponible` o `leida`. La trazabilidad privada incluye el origen, su UUID, la clave de deduplicación y el usuario SQL de conexión. Las plantillas emplean textos fijos. La tabla heredada `public.notificaciones` sigue al servicio de la agenda demo.

| Evento | Origen y condición | Clave de deduplicación dentro de cuenta y ficha |
| --- | --- | --- |
| `nueva_cita` | Publicación administrativa para una asignación vigente de revisión 1 | Evento, cita y revisión |
| `actualizacion_cita` | Publicación administrativa para una asignación vigente de revisión posterior | Evento, cita y revisión |
| `cancelacion_cita` | Publicación administrativa para una proyección cancelada en la revisión indicada | Evento, cita y revisión |
| `actualizacion_espera` | Publicación administrativa para la versión proyectada de una solicitud | Evento, solicitud y fecha de actualización |
| `recordatorio_cita` | Generación administrativa en ventana explícita para una cita asignada | Cita y revisión |
| `respuesta_confirmada` | Inserción de una respuesta de confirmación aceptada por el servidor | UUID del recibo |
| `respuesta_inasistencia` | Inserción de una respuesta de inasistencia aceptada por el servidor | UUID del recibo |

El par origen y UUID tiene también unicidad por cuenta y ficha. La publicación valida la proyección y resuelve el destinatario por vínculo verificado y cuenta elegible. Los avisos de respuesta se crean en la misma transacción que el recibo y su auditoría. Repetir la respuesta devuelta por la RPC de citas conserva el mismo recibo y el mismo aviso. Los recibos anteriores a esta migración se mantienen en el historial de respuestas.

El recordatorio exige una ventana `[desde, hasta)` explícita. `hasta` puede coincidir con el inicio de la cita. Una cita cancelada, iniciada o de otra revisión deja de producir recordatorios y su aviso previo queda fuera de las lecturas y marcas de la bandeja. Su fila se conserva para trazabilidad. Los avisos de actualización y los recibos históricos siguen enlazando al registro actual si está autorizado.

## Permisos y sesión

| Rol o estado | Leer bandeja | Crear o modificar directamente | Marcar por RPC | Publicar o generar |
| --- | --- | --- | --- | --- |
| `anon` | Denegado | Denegado | Denegado | Denegado |
| `authenticated`, sesión activa y vínculo verificado | Columnas públicas de la cuenta y ficha propias, con RLS | Denegado | Avisos propios visibles | Denegado |
| `authenticated`, vínculo ausente, pendiente o revocado | Cero filas | Denegado | HTTP 403 | Denegado |
| `service_role` | Sin privilegios sobre la tabla nueva | Denegado | Denegado | Denegado |
| Propietario SQL del laboratorio | Administración del esquema | Administración del entorno | Sujeta a las validaciones de sesión cuando actúa como paciente | Funciones del esquema privado |

RLS emplea `auth.uid()` y el vínculo comprobado por `estado_vinculacion_portal()`. Las columnas de origen y destinatario carecen de concesiones para el cliente. `marcar_avisos_portal_leidos(uuid)` es la única RPC nueva publicada. Su `SECURITY DEFINER` usa `search_path` vacío, comprueba la sesión en Auth y la vigencia del vínculo, y cambia solo la fecha de lectura. Una marca masiva utiliza un UUID nulo. Una marca repetida, un UUID ajeno y un UUID inexistente devuelven cero. Los bloqueos serializan marcas de la misma cuenta. La autorización efectiva reside en PostgreSQL.

El adaptador fija el token validado y comprueba el vínculo antes y después de cada operación. TanStack Query conserva la bandeja en memoria en el mismo ámbito de cuenta, ficha y verificación que las citas. La app cancela y elimina consultas al cerrar sesión, cambiar de cuenta o detectar la revocación. La lectura se vuelve a consultar tras una marca o un recibo de cita, al pulsar Inicio o Notificaciones en la navegación y cada 30 segundos mientras una de esas secciones está visible. La revalidación visible de identidad sigue en 60 segundos. El SSR entrega el estado público de comprobación de sesión con `Cache-Control: no-store`. El SDK puede persistir la sesión de Auth según la configuración existente.

## Visualizar en Supabase local

Arrancar el [laboratorio y la copia local del portal](portal-paciente-etapa-3.md#visualizar-el-portal-en-el-laboratorio). Usar únicamente servicios publicados en loopback y una cuenta sintética con correo confirmado y ficha verificada. Aplicar `0005` una vez sobre el esquema del laboratorio con `0004`.

```powershell
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
$pipe = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$db = 'supabase_db_conecta-salud-pruebas-v2'
if ((& $docker -H $pipe port $db 5432/tcp) -ne '127.0.0.1:55422') { throw 'Base local no verificada' }
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Get-Content -Raw -Encoding UTF8 drizzle/migrations/0005_notificaciones_portal.sql |
  & $docker -H $pipe exec -i $db psql -X -h /var/run/postgresql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction -f -
if ($LASTEXITCODE) { throw 'Falló la migración local' }
& $docker -H $pipe exec $db psql -X -h /var/run/postgresql -U postgres -d postgres -c "select pg_notify('pgrst', 'reload schema');"
```

La [suite SQL](../supabase/tests/notificaciones_portal_etapa_5a.sql) crea y revierte sus propios fixtures. Pásela por la misma tubería de `psql` con `-v ON_ERROR_STOP=1 -f -`; la suite contiene su propia transacción. Para visualizar avisos persistidos y tomar capturas, ejecute el [arnés de Auth y REST](../scripts/notificaciones-etapa5a.mjs), que invoca la [prueba Edge](../scripts/notificaciones-interfaz-etapa5a.mjs) cuando se habilita la interfaz. En la sesión del proceso, configure `LOCAL_2B2_PUBLIC` con la clave publicable del laboratorio, `LOCAL_2B2_DOCKER` con la ruta de Docker, `LOCAL_2B2_DB` con el contenedor verificado, `LOCAL_2B2_FRONTEND` con la copia aislada de la aplicación y sus dependencias instaladas, `LOCAL_2B2_ROOT` con el directorio de evidencias y `LOCAL_2B2_UI=1`. Ejecute `node scripts/notificaciones-etapa5a.mjs`. El arnés registra cuentas en Mailpit local con direcciones sintéticas y contraseñas efímeras. Verifica la interfaz en `http://127.0.0.1:5177/acceso-paciente`.

Para una revisión manual con su cuenta sintética ya vinculada, cree dos citas de prueba siguiendo la [guía de la Etapa 4](respuestas-citas-etapa-4.md#visualización-local). En SQL administrativo local puede emitir un aviso para una de esas citas mediante `conecta_portal_privado.publicar_evento_portal(gen_random_uuid(), 'nueva_cita', UUID_DE_CITA, 1)`, usando solo el UUID del fixture. En **Mis citas**, confirme la asistencia o avise una inasistencia para ver el aviso del recibo. Abra **Notificaciones** y recargue para verificar que la marca de lectura persiste.

El arnés inicia su propia instancia de Vite. Deje libre el puerto 5177 antes de ejecutarlo con Edge.

## Validación

- SQL local con PostgreSQL 17.12. Pasaron cinco suites con código 0. Cubren notificaciones, respuestas a citas, portal, vinculación y agenda demo. La suite histórica `seguridad_etapa_2.sql` corresponde a `0001` y conserva una expectativa de acceso sustituida desde `0003`.
- Auth y REST en loopback. Pasaron seis grupos de comprobaciones con tres cuentas nuevas confirmadas mediante Mailpit. A recibió siete tipos de aviso, B recibió solo el aviso propio y C tenía cero filas. El UUID ajeno devolvió cero filas en lectura y cero cambios al marcarlo. Dos marcas simultáneas devolvieron HTTP 200 con conteos 0 y 1. Una sesión con vínculo recién revocado obtuvo lectura vacía y HTTP 403 al intentar marcar. SQL también cubrió vínculos pendientes, sesiones cerradas y cancelación de recordatorios.
- Integridad por huellas. Coincidieron las huellas antes y después de publicar, registrar las respuestas, consultar y marcar. Incluyeron citas, solicitudes de espera, cupos, pacientes, ausencias, profesionales y notificaciones heredadas. La invalidación por revisión y cancelación se probó con cambios deliberados a los fixtures de proyección después de comparar las huellas.
- Edge de escritorio a 1440 × 900 y móvil a 390 × 844. Pasaron el filtro, el foco del enlace a la cita, el reintento tras un fallo de red, la persistencia al recargar y el cambio de cuenta con un GET detenido. Se comprobó el contenido de `localStorage` y `sessionStorage`, así como la ausencia de bases IndexedDB, cachés de CacheStorage y service workers. Capturas `notificaciones-etapa5a-escritorio.png` y `notificaciones-etapa5a-movil.png` en el directorio local de evidencias.
- Validación sin configuración Supabase en una copia aislada. Vitest 4.1.12 aprobó 60 pruebas en 7 archivos. Las 10 verificaciones adicionales con mocks pasaron. TypeScript y la compilación de cliente y SSR terminaron con código 0. Vite informó un chunk de 604,58 kB y sugirió migrar la configuración de resolución de rutas de `vite-tsconfig-paths`.

## Pendientes antes de usar canales externos

- Aplicar una política de retención y definir el tratamiento de avisos y recibos ante revocación y nueva verificación de una misma ficha. RLS aplica el vínculo vigente y conserva las filas históricas asociadas al mismo par cuenta y ficha.
- Autorizar la fuente y asignar una identidad administrativa técnica antes de automatizar publicaciones. La operación actual utiliza la versión proyectada de la cita o solicitud y requiere que la fuente mantenga revisiones o fechas de actualización coherentes. No hay una integración hospitalaria autorizada en esta etapa.
- Un trabajador de servidor puede calcular ventanas conforme a una política institucional aprobada, comprobar que la revisión sigue vigente y llamar al generador idempotente. Definir límites de carga, política de reintentos, métricas y reconciliación. Para bandejas grandes, evaluar paginación por cursor y caducidad de historial.
- Para correo y push, añadir una cola transaccional con una clave por aviso, canal y destinatario. Registrar intentos, errores, aceptación del proveedor y confirmaciones de entrega como estados separados de la lectura interna. Revalidar vínculo, consentimiento, contacto o suscripción y revisión antes de despachar. Usar mensajes externos genéricos que remitan al portal autenticado. Mantener credenciales y reintentos en el servidor. La suscripción push y el service worker quedan para una etapa posterior.
