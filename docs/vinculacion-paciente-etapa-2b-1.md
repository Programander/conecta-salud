# Conecta Salud · Vinculación y autorización del paciente

## Alcance y procedencia

La Etapa 2B.1 agrega un vínculo administrado y una proyección PostgreSQL de citas asignadas y solicitudes de espera. El portal web consume únicamente el estado de su vínculo. La carga de proyecciones y la conexión a una fuente hospitalaria quedan para un flujo autorizado posterior. La demo sigue usando su propio almacén.

Las tres copias SQL de `conecta-salud-pruebas-local` coinciden byte por byte con `0000`, `0001` y `0002` del repositorio. Esa coincidencia acredita los archivos examinados. El historial de la instancia alojada queda sin comprobar. Se reutilizaron la base de roles de `0001`, el patrón de operación administrativa SQL, el bloqueo de la cuenta de Auth y las aserciones locales por rol. Los scripts de la carpeta auxiliar que se dirigen a proyectos alojados quedan fuera del procedimiento local.

## Modelo de vinculación

| Estado | Representación | Acceso hospitalario |
| --- | --- | --- |
| Sin vincular | Ausencia de vínculo elegible. La RPC devuelve `sin_vincular`. | Ninguno |
| Pendiente | Cuenta y ficha opaca reservadas para verificación administrativa. | Ninguno |
| Verificada | Revisión de identidad completada fuera del portal por un administrador autorizado. | Filas de la ficha propia |
| Revocada | El vínculo conserva su estado histórico y deja libre la ficha para otra verificación. | Ninguno |

`conecta_portal_privado.cambiar_vinculo` es una operación SQL del propietario. Usa `SECURITY INVOKER`, nombres calificados y `search_path` vacío. La cuenta objetivo se comprueba contra `auth.users` y `user_roles`. Iniciar o verificar exige correo confirmado, rol de paciente en la base y ausencia de roles operativos. Revocar sigue permitido si se perdió elegibilidad. El correo confirmado acredita control del canal. Para pasar de pendiente a verificada, el operador debe contar con una verificación de identidad autorizada e independiente.

Una cuenta tiene una sola fila y el índice único parcial reserva cada ficha a una sola cuenta mientras el vínculo está pendiente o verificado. El bloqueo de la fila de Auth serializa cambios sobre una cuenta. Un cambio de ficha exige revocación y nueva solicitud. Repetir el mismo estado sobre el mismo vínculo es idempotente. La bitácora privada guarda los UUID opacos, el estado anterior y el nuevo, la fecha y los roles SQL actual y de sesión. Para atribuir acciones a personas se necesitan identidades SQL administrativas individuales y controles de retención.

## Permisos y políticas

| Principal | RPC de vínculo | Citas y solicitudes | Vínculos, roles y estados |
| --- | --- | --- | --- |
| Visitante anónimo | Sin permiso | Sin permiso | Sin escritura |
| Paciente sin vínculo, pendiente o revocado | Estado propio | RLS devuelve cero filas | Sin escritura |
| Paciente verificado y elegible | Estado propio e ID opaco de ficha | Columnas explícitas y filas propias | Sin escritura |
| Cuenta de funcionario o administrador de la demo | Sin acceso por vínculo de paciente | Sin filas de la proyección como paciente. Los permisos operativos heredados consultan los roles SQL. | Sin acceso a la operación ni a la bitácora del portal |
| `service_role` | Sin concesión directa | Sin concesión de tabla ni columna | Sin concesión en el esquema privado |
| Propietario SQL autorizado | Administra la migración y los vínculos | Puede cargar la proyección en un futuro flujo autorizado | Ejecuta transiciones auditadas |

`public.estado_vinculacion_portal()` es la única nueva función `SECURITY DEFINER` expuesta. Es de solo lectura, carece de argumentos, usa `auth.uid()` y tiene `search_path` vacío. Devuelve `{ cuentaId, vinculacion }`. Las dos políticas de lectura derivan el ID de ficha desde esa misma función. `ficha_id` es una columna interna y queda fuera de los permisos de lectura. Las consultas de producto deben seleccionar nombres de columnas explícitos. Las tablas de proyección carecen de diagnósticos, prioridades, RUT y posiciones. Conocer un identificador ajeno no cambia la condición de RLS.

`0003` limita fichas, cupos, catálogos, telemedicina y avisos heredados a sus roles operativos SQL. Revoca las RPC de paciente de la demo `my_patient_id`, `mi_posicion_espera` y `actualizar_mis_datos`. Un vínculo antiguo por sí solo deja de habilitar esas lecturas. Las RPC operativas existentes conservan sus comprobaciones de rol. La migración no importa registros ni modifica asignaciones.

## Adaptador web y revocación

El navegador reutiliza el cliente público de Supabase con la sesión validada. El adaptador llama a la RPC sin un identificador aportado por el cliente. El servicio exige una respuesta Zod válida y verifica que el UUID devuelto coincida con `getUser()`. Una RPC ausente, inaccesible o con un contrato inválido produce un estado de comprobación fallida y bloquea el contenido protegido.

Una vez confirmada la transacción de revocación, las nuevas sentencias con la misma sesión consultan el vínculo vigente. Una consulta ya iniciada puede haber leído su snapshot anterior. El portal revalida al recuperar el foco, al solicitar una actualización y ante eventos de sesión. Antes de releer cancela y elimina el caché privado de TanStack Query y desmonta el contenido protegido. La Etapa 2B.1 solo carga el estado de vinculación. Cuando se incorporen citas y espera, evitar su persistencia en el navegador y en service workers, respetar la cancelación y definir el plazo de revalidación con la pestaña abierta. La revocación no recupera copias ya entregadas, exportadas o capturadas.

## Procedimiento propuesto para la Etapa 2B.2

1. Confirmar autorización para el entorno desechable. Usar un proyecto local independiente, credenciales locales, un buzón de captura y datos sintéticos. Verificar el destino y el esquema activo antes de cualquier aplicación. Mantener `conecta_portal_privado` y `conecta_admin` fuera de los esquemas expuestos por PostgREST.
2. En una base desechable vacía, validar la secuencia histórica `0000` a `0002`. Ejecutar las pruebas históricas de seguridad de `0001` y agenda de `0002` en sus puntos respectivos. Las expectativas de la prueba de `0001` sobre el acceso del paciente a tablas antiguas corresponden a ese corte de esquema. Revisar las concesiones y políticas efectivas si el entorno tiene un historial diferente.
3. Aplicar solo la migración adicional `0003_portal_identidad.sql` en el entorno desechable y ejecutar `supabase/tests/vinculacion_etapa_2b_1.sql` como propietario. La prueba usa una transacción con `ROLLBACK`; usar `psql -X -v ON_ERROR_STOP=1` y apuntar explícitamente a la conexión local. Tras su aplicación, comprobar el contrato publicado por PostgREST y regenerar los tipos en ese entorno.
4. Probar por Auth y Data API con dos pacientes verificados, un paciente sin ficha, uno pendiente y uno revocado. Comprobar acceso por UUID y columna, rechazos a escrituras, metadatos sin efectos operativos, vínculos duplicados concurrentes y una nueva lectura con el mismo token tras revocar desde otra sesión SQL. La prueba SQL hace una comprobación de RLS con roles PostgreSQL y claims sintéticas. Esta fase adicional cubre el gateway y las sesiones reales del entorno desechable.
5. Acordar quién puede verificar identidades, cómo se autoriza reabrir un vínculo y cuánto se conserva la bitácora. Registrar resultados con los nombres de roles y los códigos de estado, sin incluir secretos ni datos de pacientes. Cualquier integración hospitalaria requiere autorización y un contrato de intercambio independiente.
