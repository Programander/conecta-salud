# Conecta Salud · Respuestas a citas

## Comportamiento

En **Mis citas**, una cita asignada con una ventana abierta ofrece **Confirmar asistencia** y **No podré asistir**. Ambas acciones requieren confirmar el envío. El estado y la hora del recibo se muestran en hora de Chile tras la aceptación del servidor. Durante el envío se bloquean repeticiones desde el diálogo. Si se pierde la conexión o el recibo, el diálogo permite reintentar la misma respuesta.

Las respuestas se registran en Conecta Salud. El estado hospitalario permanece bajo control de su fuente. La inasistencia conserva la asignación de la cita. Una respuesta se muestra como vigente únicamente cuando su revisión coincide con la proyección actual. Las respuestas anteriores permanecen en el historial de la base. La revisión posterior muestra que la fuente modificó la cita y puede aceptar una respuesta propia si su ventana está abierta. Las cancelaciones las informa la fuente hospitalaria. La política definitiva de ventanas y de modificación de respuestas queda pendiente de aprobación.

## Migración y contrato

`0004_respuestas_citas_portal.sql` agrega `public.portal_respuestas_citas` con UUID estable, cuenta, cita, revisión, respuesta y fecha de registro de PostgreSQL. La restricción única `(cuenta_id, cita_id, revision_cita)` impide duplicados. Las claves foráneas preservan la relación de la respuesta con la cuenta y la cita. La bitácora privada `conecta_portal_privado.auditoria_respuestas_citas` agrega un asiento por respuesta en la misma transacción. Referencia su UUID y fecha. Los demás datos de trazabilidad se consultan en la respuesta original.

`public.registrar_respuesta_cita_portal(_cita uuid, _revision integer, _estado text)` acepta `confirmada` o `inasistencia_informada`. Devuelve un objeto con `citaId`, `revisionCita`, `estado` y `registradaEn` en ISO 8601 UTC. PostgreSQL deriva la cuenta de `auth.uid()` y comprueba también que el `session_id` del JWT exista y siga vigente. Luego valida elegibilidad, vínculo, propiedad, revisión y estado asignado. Una escritura nueva exige una ventana explícita con apertura inclusiva y cierre exclusivo, comprobada con `clock_timestamp()` después de adquirir los bloqueos.

| Resultado | Código |
| --- | --- |
| Registro o repetición idéntica | HTTP 200 con el recibo persistido |
| Acceso no permitido | HTTP 401 o 403 según la sesión y su autorización |
| Tipo de respuesta o parámetros inválidos | HTTP 400 |
| Revisión obsoleta o respuesta incompatible | HTTP 409 |
| Cita fuera de estado asignado o ventana cerrada, futura o ausente | HTTP 422 |

Un reintento idéntico sobre la revisión vigente y asignada devuelve el recibo original incluso si la ventana cerró después de registrar. Esa repetición no crea otra fila ni otro asiento. Un reintento de una cita modificada, cancelada o ajena se vuelve a validar. La RPC no accede a tablas de agenda operativa.

| Rol | Lectura directa de respuestas | Escritura directa | RPC |
| --- | --- | --- | --- |
| Visitante y `service_role` | Sin concesión expresa | Sin concesión expresa | Sin concesión expresa |
| Paciente autenticado | Columnas de la respuesta propia, con RLS y vínculo a la cita visible | Denegada | Solo para la cuenta, sesión y cita autorizadas |
| Cuenta ajena, sin ficha, pendiente o revocada | Sin filas | Denegada | Rechazada |
| Propietario SQL del entorno | Administración del esquema | Administración del entorno | Ejecuta las validaciones si actúa como cuenta autenticada |

## Concurrencia y sesión

La RPC bloquea en orden la cuenta de Auth y la sesión con `FOR SHARE`, el vínculo con `FOR SHARE` y la cita proyectada con `FOR NO KEY UPDATE`. El orden coincide con la operación administrativa de revocación en la cuenta y el vínculo. El bloqueo de la cita serializa los envíos sobre ella y su actualización por la fuente. Solo afecta la fila de proyección durante la transacción. Si la revocación se confirma primero, el envío se rechaza. Si el envío termina primero, puede quedar su asiento histórico y el vínculo revocado bloquea las lecturas nuevas.

El navegador fija el mismo token durante una operación, valida el vínculo antes y después y comprueba el recibo con Zod. Solo incorpora el recibo confirmado a la consulta en memoria. El desmontaje, el cambio de cuenta, el cierre y la revalidación del vínculo descartan la respuesta tardía. Abortar el envío desde el navegador no prueba que PostgreSQL haya revertido una transacción que ya recibió. Conviene reintentar la misma respuesta en caso de resultado incierto. La revalidación visible de 60 segundos y las cabeceras de la Etapa 3 siguen aplicándose.

## Visualización local

Arrancar el laboratorio y la copia del portal con los [comandos de la Etapa 3](portal-paciente-etapa-3.md#visualizar-el-portal-en-el-laboratorio). Usar el esquema con `0004` y una cuenta sintética con correo confirmado y vínculo verificado. Para poblar dos citas elegibles, abrir una segunda terminal de PowerShell.

```powershell
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
$pipe = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$db = 'supabase_db_conecta-salud-pruebas-v2'
if ((& $docker -H $pipe port $db 5432/tcp) -ne '127.0.0.1:55422') { throw 'Base local no verificada' }
$correo = Read-Host 'Correo de la cuenta sintética confirmada y vinculada'
if ($correo -notmatch '^[a-zA-Z0-9._+-]+@example\.test$') { throw 'Use un correo sintético' }
@'
create temporary table ficha_prueba as
select v.ficha_id from conecta_portal_privado.vinculos v
join auth.users u on u.id = v.cuenta_id
where u.email = :'correo' and u.email_confirmed_at is not null and v.estado = 'verificada';
do $$ begin
  if (select count(*) from ficha_prueba) <> 1 then raise exception 'Falta verificar la ficha sintética'; end if;
end $$;
insert into public.portal_citas
  (id,ficha_id,revision,especialidad,establecimiento,inicio_en,estado_hospitalario,abre_en,cierra_en)
select gen_random_uuid(),ficha_id,1,etiqueta,'Centro de prueba',
  now()+interval '2 days','asignada',now()-interval '1 hour',now()+interval '1 day'
from ficha_prueba cross join (values ('Cita sintética A'),('Cita sintética B')) as etiquetas(etiqueta);
'@ | & $docker -H $pipe exec -i $db psql -X -h /var/run/postgresql -U postgres -d postgres -v ON_ERROR_STOP=1 -v "correo=$correo" --single-transaction -f -
```

En `http://127.0.0.1:5177/acceso-paciente`, abrir **Mi perfil** y seleccionar **Actualizar vinculación**, luego ir a **Mis citas**. Confirmar una cita e informar inasistencia en la otra. Recargar y volver a **Mis citas** para comprobar los recibos. Los plazos del bloque son exclusivos de estos datos sintéticos.

## Validación local

`0004` se ejecutó en el laboratorio de loopback. La RPC se actualizó allí para exigir una fila vigente en `auth.sessions`. Pasaron las suites SQL de [respuestas](../supabase/tests/respuestas_citas_portal_etapa_4.sql), [portal](../supabase/tests/portal_paciente_etapa_3.sql), [vinculación](../supabase/tests/vinculacion_etapa_2b_1.sql) y [agenda demo](../supabase/tests/agenda_demo_etapa_3.sql). La suite histórica de seguridad corresponde al esquema anterior a `0003`.

El arnés real `respuestas-etapa4.mjs` registró cinco cuentas sintéticas mediante Mailpit. Dos solicitudes idénticas concurrentes obtuvieron el mismo recibo. Dos incompatibles obtuvieron HTTP 200 y 409. Una revocación concurrente bloqueó la escritura que esperaba y las lecturas posteriores. El token de la sesión cerrada no pudo escribir sobre la cita propia. Las huellas de `portal_citas`, `portal_solicitudes_espera`, `cupos` y `pacientes` coincidieron antes y después de probar las respuestas. La muestra de las cuentas A y B dejó seis respuestas y seis asientos de auditoría.

Edge verificó el reintento tras una interrupción controlada de red, el recibo tras recargar y el cambio de cuenta con un POST detenido. La inasistencia quedó separada del estado asignado en la vista móvil. `localStorage` conservó la sesión de Auth. El seguimiento del desplazamiento del navegador quedó separado en `sessionStorage`. IndexedDB, CacheStorage y service workers quedaron vacíos. El laboratorio contiene el arnés de navegador `respuestas-interfaz-etapa4.mjs` y las capturas de escritorio y móvil.

Pasaron 58 pruebas Vitest en siete archivos y 10 verificaciones con mocks. TypeScript y la compilación terminaron con código 0. Vite señaló el tamaño de un chunk de 604,58 kB y Nitro avisó que ignoraba `inlineDynamicImports`.

## Etapa 5

El recibo de Conecta Salud puede alimentar una notificación interna. Para recordatorios externos quedan por definir los canales autorizados, la verificación de contactos, las preferencias, los reintentos y la evidencia de entrega. Antes de producción hacen falta una política de retención y un procedimiento de atención para solicitudes de cambio de respuesta.
