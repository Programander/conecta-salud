# Conecta Salud 3.0 · Reglas de negocio

## Citación y reconciliación

**Definido.** El ingreso de una citación requiere confirmación previa en el circuito hospitalario. Conecta Salud conserva una representación informativa con revisión y fecha de constatación.

**Propuesto.** Separar el estado oficial observado (`confirmada`, `cancelada`, `realizada` o `inasistencia_constatada`) de la calidad de la proyección (`vigente`, `por_conciliar` o `reemplazada`). Los últimos dos estados administrativos no se infieren desde el reloj ni desde la solicitud del paciente. Si vence el umbral de frescura acordado, se muestra la última constatación, se suspenden las acciones que dependan de ella y se indica el canal institucional aprobado. Si cambia el horario, el estado o el ámbito, SOME crea una revisión con su procedencia. La nueva revisión recalcula el plazo, invalida invitaciones y recordatorios obsoletos y deriva a conciliación cualquier solicitud activa ligada a la versión anterior. Puede requerir una nueva decisión del paciente y una nueva confirmación hospitalaria, de acuerdo con el procedimiento que apruebe el hospital.

La carga repetida con la misma referencia y los mismos datos devuelve el registro existente. Los datos divergentes, una posible colisión de identidad o un cambio de especialidad entran a revisión manual autorizada. No se fusionan citas por nombre, fecha o teléfono. La cancelación constatada por otros canales se registra con su origen y evita enviar avisos de una cita vigente.

## Ventana de cancelación

**Definido.** El instante exacto de 72 horas de anticipación pertenece al período oportuno. La clase se asigna una sola vez por la hora del servidor asociada a la aceptación de la operación y a la revisión vigente. Se mide una duración de 72 horas sobre instantes, incluso si cambia el horario de Chile entre ambos.

| Condición al recibir una solicitud elegible | Resultado propuesto |
| --- | --- |
| El inicio está al menos 72 horas por delante | Solicitud oportuna. Incluye exactamente 72 horas. |
| Faltan menos de 72 horas y la cita aún no comienza | Solicitud especial para revisión de SOME. |
| La cita comenzó, pasó, fue cancelada o necesita conciliación | La operación ordinaria queda bloqueada y se orienta al canal autorizado. El hospital debe definir cómo tramitar una excepción posterior al inicio. |

Capturar el reloj del servidor después de los bloqueos y antes de guardar registro y auditoría en la misma transacción. Ante envío simultáneo se admite solo una solicitud activa. Si se reenvía el mismo identificador de operación, devolver el recibo original, incluso si entretanto pasó el umbral. Una revisión distinta devuelve un conflicto con instrucciones para actualizar la vista. La interfaz informa el tipo, el acuse y que la cita permanece vigente hasta su cancelación oficial.

## Estados de solicitud y recuperación

| Transición propuesta | Condición |
| --- | --- |
| `recibida → en_revision` | SOME con permiso vigente en la especialidad toma el caso. |
| `recibida/en_revision → requiere_conciliacion` | Oficial y proyección difieren o cambió la revisión. SOME verifica el caso antes de resolverlo. |
| `en_revision → cancelacion_oficial_registrada` | SOME aporta constancia del sistema oficial para la revisión identificada. Puede registrarse antes de conocer el resultado de liberación. |
| `en_revision → cerrada_sin_cancelacion` | Resultado operativo constatado, con código de motivo autorizado. La cita conserva el estado oficial que corresponda. |
| `por_constatar → liberacion_registrada` | SOME registra la liberación explícita en el sistema oficial. |
| `liberacion_registrada → reasignacion_efectiva_registrada / cierre_sin_reasignacion` | SOME constata el resultado oficial y su referencia. Un resultado corregido conserva la trazabilidad anterior. |

La recitación se deriva al procedimiento oficial. El registro de cancelación no genera una liberación por inferencia y la liberación no genera un agradecimiento. El agradecimiento interno se crea una vez al constatar la reasignación efectiva. Si se corrige el resultado antes de entregar por un canal externo, se cancela el envío pendiente. Si el aviso interno ya existe, la bandeja debe señalar que el resultado fue corregido. Si ya hubo una entrega externa, SOME registra la corrección y sigue el protocolo institucional aprobado sin revelar datos de la nueva persona.

## Calendario, recordatorios e indicadores

- El calendario personal muestra proyecciones autorizadas en hora de Santiago, diferencia historial y discrepancias y enlaza a la cita propia. El prototipo usa calendario interno. La exportación a un calendario de terceros queda pendiente de aprobación.
- Cada recordatorio se programa por revisión, regla y canal. La cola verifica vigencia, identidad vinculada, bloqueo por discrepancia y consentimiento justo antes de entregar. Una revisión cancelada o reemplazada invalida tareas pendientes. La entrega externa propuesta usa una clave estable y reintenta solo ante fallos que admitan reintento. Un resultado ambiguo se registra como tal y se reconcilia según las capacidades del canal antes de repetir. Las horas y frecuencia se parametrizan después de acordarlas.
- Jefatura ve conteos por cohorte y especialidad de solicitudes oportunas y especiales, pendientes, cancelaciones oficiales, liberaciones y reasignaciones efectivas. La tasa de recuperación utiliza reasignaciones efectivas entre liberaciones registradas de la misma cohorte. Se muestran numerador, denominador, fecha de corte y rezago. Con denominador cero se presenta «sin datos».
- Medir tiempo desde recepción a resolución y desde liberación a reasignación, con mediana y percentil 90 cuando el volumen lo permita. Medir casos sin conciliar y avisos internos generados con datos de cierre. No inferir inasistencias ni atribuir impacto causal a la aplicación a partir de estos conteos.

**Pendiente.** Confirmar plazo de respuesta operativa, atención fuera de horario, cuándo se puede reabrir o retirar una solicitud, estados permitidos, reglas de notificación y definición exacta de cohorte.
