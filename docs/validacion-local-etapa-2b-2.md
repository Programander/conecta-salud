# Conecta Salud · Validación local de la Etapa 2B.2

## Entorno y destino verificado

La validación usó Docker Engine 29.9.3, Supabase CLI 3.4.0, PostgreSQL 17.12, Auth, PostgREST y Mailpit en el proyecto temporal `conecta-salud-pruebas-v2`. El proyecto se creó fuera del repositorio. Las publicaciones verificadas fueron `127.0.0.1:55421` para la API, `127.0.0.1:55422` para PostgreSQL, `127.0.0.1:55424` para Mailpit y `127.0.0.1:5177` para la copia de la web.

La CLI intentó escribir telemetría fuera del área de trabajo y no encontraba Docker en el PATH. Se deshabilitó la telemetría y se añadió la ubicación de Docker solo al proceso de prueba. En este entorno, la CLI publicó los puertos en todas las interfaces pese a la configuración predeterminada de la red. Los tres contenedores con puertos publicados se recrearon con una dirección de loopback explícita. Kong requirió restaurar su configuración generada dentro del contenedor. Se verificaron los enlaces con `docker port` antes de cargar datos. Los contenedores originales de este laboratorio se conservaron detenidos. [CLI local de Supabase](https://supabase.com/docs/guides/local-development/cli/getting-started) · [Publicación de puertos de Docker](https://docs.docker.com/engine/network/drivers/bridge/#default-host-binding-address)

## Migraciones y pruebas SQL

Las migraciones se aplicaron una a una por el socket Unix del PostgreSQL del contenedor verificado, con `psql -X -v ON_ERROR_STOP=1 --single-transaction -f -`. El control previo confirmó la base `postgres`, el rol propietario, conexión por socket y ausencia de la tabla inicial de la demo. Los archivos `0000`, `0001`, `0002` y `0003` terminaron con código 0.

| Suite | Corte de esquema | Resultado |
| --- | --- | --- |
| `seguridad_etapa_2.sql` | Después de `0001` | Código 0 |
| `agenda_demo_etapa_3.sql` | Después de `0002` | Código 0 |
| `vinculacion_etapa_2b_1.sql` | Después de `0003` | Código 0 |
| `agenda_demo_etapa_3.sql` | Después de `0003` | Código 0 |
| `seguridad_etapa_2.sql` | Después de `0003` | Código 3, línea 115. La expectativa histórica «A solo lee su ficha» pide acceso directo a una ficha de la demo, que `0003` retira a pacientes. |

El catálogo confirmó el trigger de alta habilitado, RLS en citas, espera y vínculos, y el índice único parcial para vínculos pendientes y verificados. `estado_vinculacion_portal` y el trigger de alta son `SECURITY DEFINER`; `cambiar_vinculo` es `SECURITY INVOKER`. Las tres funciones tienen `search_path` vacío. El rol `authenticated` puede seleccionar el ID público de cita y ejecutar su RPC de vínculo. La columna `ficha_id`, los esquemas privados y las vistas públicas quedaron sin acceso para ese rol. `anon` y `service_role` carecen de concesión directa para ejecutar la RPC de vínculo. El proyecto no necesitó correcciones en las migraciones.

## Matriz esperada y observada con Auth y PostgREST

Las solicitudes de paciente usaron la clave publicable local y tokens de sesiones emitidas por Auth. Las operaciones de preparación y revocación usaron una conexión SQL administrativa separada. Se registraron cinco cuentas sintéticas y se confirmaron con el código de Mailpit. El ingreso previo a confirmar se rechazó con HTTP 400. La confirmación y el ingreso posteriores funcionaron. El registro dejó todas las cuentas sin ficha y sin roles operativos.

| Caso | Esperado | Observado |
| --- | --- | --- |
| Visitante | Proyecciones y RPC denegadas | Denegadas |
| Pacientes A y B, verificados | Cita y solicitud propias | HTTP 200, una fila propia de cada tipo por cuenta |
| UUID conocido de la otra cuenta | Cero filas | HTTP 200, listas vacías en ambas direcciones |
| Cuenta sin ficha, pendiente o revocada | Estado propio, sin ID de ficha ni filas | HTTP 200, estado correcto y listas vacías |
| Columna `ficha_id` y cambios de citas, espera o roles | Denegados | Denegados |
| Esquema privado y operación de cambio de vínculo | Fuera del API público | HTTP 406 y 404, respectivamente |
| Tablas y RPC heredadas | Tablas sin filas privadas y RPC restringidas | Tablas con listas vacías y RPC denegadas |
| A se revoca desde otra conexión SQL | El mismo token sigue siendo de A pero pierde acceso a la ficha | Auth HTTP 200, vínculo revocado, nuevas consultas sin filas. B conserva su acceso |
| Cierre de sesión | Se revoca la renovación de esa sesión | HTTP 204 al salir y HTTP 400 al intentar renovar |

## Interfaz y permanencia de los datos

Edge en modo headless, con perfil temporal y acceso restringido al laboratorio, comprobó `/acceso-paciente` contra Auth y PostgREST reales. El SSR presentó carga pública y `Cache-Control: no-store`. Los formularios mostraron los estados sin ficha, pendiente, revocada y verificada. Se interrumpió localmente la red para comprobar por separado el error de la RPC y el error de conexión a Auth, y luego se restauró el acceso. El cierre eliminó del navegador la sesión de Auth.

La comprobación del perfil encontró claves de sesión de Supabase en `localStorage` durante el ingreso. `sessionStorage`, IndexedDB, CacheStorage y los registros de service workers estaban vacíos. La pantalla solo consume el estado de vinculación. Los datos de citas y espera se probaron por API y no se cargaron en el navegador.

Una pestaña visible con vínculo verificado revalida cada **60 segundos** y al recuperar la visibilidad. Siguen vigentes las revalidaciones por foco, actualización manual y eventos de sesión. La interfaz elimina la caché privada antes de releer. Las pestañas ocultas no realizan el sondeo. En Edge, una pestaña que permaneció abierta mostró el vínculo revocado en **60 segundos** tras confirmarse la transacción SQL, con la sesión aún activa. El resultado de una petición iniciada antes de revocar puede pertenecer a un snapshot anterior, mientras que RLS bloquea las nuevas lecturas después de confirmar la transacción.

## Repetición local y alcance

Para repetir desde cero, usar un directorio de Supabase desechable con un identificador propio, Mailpit y plantillas de confirmación con `{{ .Token }}`. Usar solo los contenedores de ese proyecto, comprobar las publicaciones efectivas de loopback y arrancar con una base local vacía. Aplicar y probar cada corte en el orden de la tabla. Después, crear cuentas sintéticas por Auth y contrastar una lectura por el mismo token antes y después de una revocación SQL confirmada. La web debe recibir URL y clave publicable locales únicamente en la copia de prueba. [Plantillas de correo de Supabase](https://supabase.com/docs/guides/auth/auth-email-templates)

En la copia aislada sin credenciales, Vitest pasó **41 de 41** y los verificadores separados con mocks pasaron **10 de 10**. `tsc --noEmit` y `vite build` terminaron con código 0. Las advertencias de compilación existentes incluyen un chunk de 604,18 kB, el aviso de resolución de aliases de Vite y `inlineDynamicImports` ignorado por Nitro.

Puede comenzar la Etapa 3 con datos sintéticos. Antes de incorporar datos reales, quedan por definir y aprobar el origen de las proyecciones, el procedimiento humano de verificación de identidad y los controles de retención y acceso a la bitácora. Debe mantenerse el acceso por sesión y RLS, seleccionar columnas explícitas y evitar la persistencia de citas o solicitudes en el navegador.
