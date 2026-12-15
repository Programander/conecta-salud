# Conecta Salud 3.0 · Proceso actual y propuesto

## Proceso actual informado

El Hospital San Pablo de Coquimbo contacta por SMS a los pacientes citados. A quienes no responden se les llama por teléfono. La confirmación se obtiene en ese circuito. La citación, la cancelación y la reasignación se tramitan en el sistema oficial. La propuesta supone que SOME puede constatar el estado oficial durante su trabajo habitual. El procedimiento específico de recitación sigue pendiente de definición hospitalaria para esta iniciativa.

## Flujo propuesto

| Paso | Responsable | Acción |
| --- | --- | --- |
| Confirmación | Hospital | Aplica su procedimiento habitual. La falta de confirmación queda en el circuito hospitalario. |
| Registro mínimo | SOME de la especialidad | Verifica la citación confirmada y registra su referencia autorizada, fecha, lugar y procedencia en Conecta Salud. |
| Incorporación | SOME y paciente | SOME emite la invitación por un medio autorizado. El paciente se registra o ingresa, confirma su correo y cumple la verificación institucional. Con sesión e identidad verificadas, acepta la invitación. |
| Acompañamiento | Plataforma | Muestra la próxima cita en el calendario y emite recordatorios para una revisión vigente. |
| Solicitud | Paciente | Envía una solicitud oportuna o especial. Recibe un comprobante con fecha y estado. La cita sigue vigente hasta el registro de cancelación oficial. |
| Tramitación | SOME de la especialidad | Revisa la solicitud y constata el estado actual. Si corresponde, cancela en el sistema oficial y registra el resultado en Conecta Salud. |
| Recuperación | Hospital y SOME | El hospital aplica su procedimiento oficial de liberación y reasignación. SOME registra los resultados constatados y sus referencias mínimas. |
| Cierre | Plataforma y hospital | Conecta Salud emite el agradecimiento una vez por reasignación efectiva confirmada. El hospital gestiona cualquier recitación. |

```mermaid
flowchart TD
    A["SMS o llamada del hospital"] --> B{"¿Asistencia confirmada?"}
    B -->|Sí| C["SOME registra citación en Conecta Salud"]
    B -->|Pendiente| D["Continúa el procedimiento del hospital"]
    C --> E["Invitación, ingreso y verificación institucional"]
    E --> F["Calendario, bandeja y recordatorios"]
    F --> G["Paciente solicita cancelación"]
    G --> H["SOME contrasta y tramita en el sistema oficial"]
    H --> I{"¿Se constató la liberación?"}
    I -->|Sí| J["Hospital tramita la reasignación"]
    I -->|Pendiente o sin liberación| K["Se registra el resultado observado"]
    J --> L{"¿Reasignación efectiva confirmada?"}
    L -->|Sí| M["Registro SOME y agradecimiento"]
    L -->|No o pendiente| K
```

**Propuesto.** Durante una indisponibilidad, la aplicación no ofrece una acción offline para solicitar cancelación. La interfaz guía hacia un canal institucional que el hospital haya aprobado. El funcionario reconcilia diferencias de fecha, especialidad o resultado con el sistema oficial. Si falta constancia oficial, registra la discrepancia y se suspende el envío de avisos asociados a esa revisión.

**Pendiente.** Acordar responsables operativos, horario de revisión, reglas de escalamiento, excepciones por cambio de especialidad y procedimiento de recitación. El efecto exacto de la cancelación y las comunicaciones al paciente deben aprobarse con SOME y jefatura CAE.
