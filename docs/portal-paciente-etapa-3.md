# Conecta Salud · Portal del paciente

## Acceso y datos

`/acceso-paciente` abre el portal tras validar la sesión y la vinculación. Inicio resume próximas citas y solicitudes activas. Las vistas de espera y citas muestran estado hospitalario, especialidad, establecimiento e instantes autorizados. Las citas asignadas futuras se muestran primero en su propia sección. Las realizadas, pasadas y canceladas están en el historial. Las fechas se presentan en `America/Santiago`.

El perfil muestra el correo confirmado por Auth, el estado de vinculación y el cierre de sesión. La bandeja indica que los avisos aún no están disponibles. Quedan pendientes las fuentes de nombre, teléfono, fecha de ingreso a la lista, ubicación detallada, respuestas y avisos. El portal identifica las conexiones de loopback como entorno de prueba con datos sintéticos. Las rutas de demostración siguen separadas.

| Proyección | Columnas de esta etapa |
| --- | --- |
| `public.portal_citas` | `id`, `revision`, `especialidad`, `establecimiento`, `inicio_en`, `estado_hospitalario` |
| `public.portal_solicitudes_espera` | `id`, `especialidad`, `establecimiento`, `estado_hospitalario`, `actualizada_en` |
| `public.estado_vinculacion_portal()` | Cuenta y estado propio, derivados de `auth.uid()` |
| Supabase Auth | UUID de usuario, creación de cuenta, correo y marca de confirmación |

El adaptador fija el token de la sesión por lectura, lo valida con Auth y comprueba el vínculo antes y después de listar. RLS filtra filas sin recibir identificadores de cuenta o ficha en las consultas. Se usan páginas de 100 filas con orden por ID y validación Zod. Los campos sin fuente de la interfaz de acceso quedan vacíos o en sus valores estructurales y la interfaz no los presenta como datos disponibles. La consulta usa TanStack Query en memoria, con clave por cuenta y verificación del vínculo. Cancela y elimina resultados al invalidar sesión o vínculo. El SSR solo renderiza la carga pública con `Cache-Control: private, no-store`. La lectura autenticada usa `no-store` y se oculta antes de revalidar al recuperar foco o restaurar la página. El intervalo de 60 segundos aplica a pestañas visibles. La revocación en RLS rige para lecturas nuevas después del commit. Consultas iniciadas antes pueden conservar su snapshot.

## Visualizar el portal en el laboratorio

Usar PowerShell con el Docker Engine local de la Etapa 2B.2. Estos pasos requieren los volúmenes del laboratorio con las migraciones ya aplicadas. Los artefactos del laboratorio quedan fuera del repositorio.

```powershell
$lab = Join-Path ([IO.Path]::GetTempPath()) 'conecta-salud-pruebas-v2'
$web = Join-Path ([IO.Path]::GetTempPath()) 'conecta-portal-c1056b9fb9e540379701c52d76837a2d'
$project = 'conecta-salud-pruebas-v2'
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
$pipe = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$config = Get-Content -Raw (Join-Path $lab 'supabase\config.jsonc') | ConvertFrom-Json
if ($config.project_id -ne $project -or $config.api.port -ne 55421) { throw 'Proyecto inesperado' }
$puertos = @{ db = '55422'; kong = '55421'; inbucket = '55424' }
foreach ($service in @('db','kong','inbucket','auth','rest')) {
  $container = "supabase_${service}_$project"
  $estado = & $docker -H $pipe inspect --format '{{.Name}} {{.HostConfig.NetworkMode}} {{.HostConfig.PortBindings}} {{.HostConfig.PublishAllPorts}}' $container
  if ($LASTEXITCODE -ne 0 -or $estado -notmatch ('^/' + $container + ' ' + $project + '-aislado ') -or $estado -notmatch ' false$') { throw 'Contenedor inesperado' }
  if ($puertos.ContainsKey($service) -and $estado -notmatch ('\[\{127\.0\.0\.1 ' + $puertos[$service] + '\}\]')) { throw 'Puerto fuera de loopback' }
  if (!$puertos.ContainsKey($service) -and $estado -notmatch 'map\[\] false$') { throw 'Puerto inesperado' }
  & $docker -H $pipe start $container | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Error al arrancar el laboratorio' }
}
if (!(Test-Path (Join-Path $web 'node_modules')) -or (Get-ChildItem -LiteralPath $web -Force -File -Filter '.env*')) { throw 'Copia web inesperada' }
$env:VITE_SUPABASE_URL = 'http://127.0.0.1:55421'
$registroLocal = Get-Content -Raw (Join-Path $lab 'inicio-local-2.log')
$claves = @([regex]::Matches($registroLocal,'\bsb_publishable_[A-Za-z0-9_-]+\b') | ForEach-Object Value | Select-Object -Unique)
if ($claves.Count -ne 1) { throw 'Falta la clave publicable del laboratorio' }
$env:VITE_SUPABASE_PUBLISHABLE_KEY = $claves[0]
Set-Location -LiteralPath $web
node node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 5177 --strictPort
```

Abrir `http://127.0.0.1:5177/acceso-paciente`. Registrar una cuenta nueva con un correo sintético terminado en `@example.test` y una contraseña elegida para la prueba. Leer el código en `http://127.0.0.1:55424` y confirmar en el portal. Por defecto se muestra la cuenta sin ficha. Para ver datos, usar una segunda sesión de PowerShell y ejecutar este bloque como administrador del laboratorio tras verificar la publicación del puerto de PostgreSQL.

```powershell
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
$pipe = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$db = 'supabase_db_conecta-salud-pruebas-v2'
if ((& $docker -H $pipe port $db 5432/tcp) -ne '127.0.0.1:55422') { throw 'Base local no verificada' }
$correo = Read-Host 'Correo de la nueva cuenta sintética confirmada'
if ($correo -notmatch '^[a-zA-Z0-9._+-]+@example\.test$') { throw 'Use un correo sintético' }
@'
create temporary table datos_prueba as
select id as cuenta, gen_random_uuid() as ficha
from auth.users where email = :'correo' and email_confirmed_at is not null;
do $$ begin
  if (select count(*) from datos_prueba) <> 1 then raise exception 'Falta confirmar la cuenta'; end if;
end $$;
insert into conecta_portal_privado.fichas(id) select ficha from datos_prueba;
select conecta_portal_privado.cambiar_vinculo(cuenta, ficha, 'pendiente') from datos_prueba;
select conecta_portal_privado.cambiar_vinculo(cuenta, ficha, 'verificada') from datos_prueba;
insert into public.portal_citas(id, ficha_id, revision, especialidad, establecimiento, inicio_en, estado_hospitalario)
select gen_random_uuid(), ficha, 1, 'Especialidad sintética', 'Centro de prueba', now() + interval '3 days', 'asignada' from datos_prueba;
insert into public.portal_solicitudes_espera(id, ficha_id, especialidad, establecimiento, estado_hospitalario, actualizada_en)
select gen_random_uuid(), ficha, 'Especialidad sintética', 'Centro de prueba', 'en_espera', now() from datos_prueba;
'@ | & $docker -H $pipe exec -i $db psql -X -h /var/run/postgresql -U postgres -d postgres -v ON_ERROR_STOP=1 -v "correo=$correo" --single-transaction -f -
```

Volver al portal y seleccionar **Actualizar vinculación**. Puede repetirse el flujo con una segunda cuenta sintética de correo distinto.

## Regresión y alcance

La suite histórica `seguridad_etapa_2.sql` conserva su cobertura para el esquema de `0001`. Su expectativa de lectura directa de una ficha está retirada desde `0003`. La nueva suite `portal_paciente_etapa_3.sql` comprueba el acceso propio y cruzado de A y B, además del rechazo a la ficha heredada aunque permanezca vinculada. Se ejecuta después de `0003` y revierte los datos de prueba.

Las suites `portal_paciente_etapa_3.sql`, `vinculacion_etapa_2b_1.sql` y `agenda_demo_etapa_3.sql` terminaron con código 0 en el laboratorio. Auth y PostgREST pasaron 10 grupos reales, incluido el acceso por UUID cruzado y la revocación con el mismo token. En una copia sin credenciales pasaron 51 pruebas Vitest y 10 verificaciones con mocks. TypeScript y la compilación terminaron con código 0.

Edge comprobó los cinco apartados a 1440 × 900 y la navegación inferior a 390 × 844. Verificó que las cuentas sin acceso no montan el portal, que B no hereda filas de A y que, tras revocar B, volver con el historial conserva el estado revocado. Una interrupción controlada de la consulta de citas mostró un error recuperable. En la red se observaron GET de las dos proyecciones y POST de la RPC de lectura con `no-store`. El almacenamiento del navegador contenía solo la sesión de Auth. El laboratorio contiene los arneses temporales `portal-etapa3.mjs` y `portal-interfaz-etapa3.mjs` y las capturas `portal-etapa3-escritorio.png` y `portal-etapa3-movil.png`.

La confirmación de asistencia requiere una operación autorizada separada de los estados hospitalarios, con validación del vínculo y de la revisión de la cita, auditoría e idempotencia. El portal de esta etapa es de consulta y puede servir de base para desarrollar ese flujo con datos sintéticos.
