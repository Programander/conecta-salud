# Conecta Salud 3.0 · Modelo de datos propuesto

Modelo lógico para revisión. Los nombres describen contratos de dominio y podrán cambiar antes de la implementación. PostgreSQL almacena instantes como `timestamptz`, con interoperabilidad ISO 8601 y presentación en `America/Santiago`. Los identificadores de la aplicación son UUID opacos.

**Trazabilidad de la Etapa 2.** El [modelo implementado](09-etapa-2-datos-y-seguridad.md#modelo-implementado) conserva esta propuesta como referencia. La versión local separa liberación, reasignación y atención constatada en tablas distintas. El modelo de entrega y dispositivos continúa en diseño.

```mermaid
erDiagram
    CUENTA ||--o{ VINCULO : tiene
    IDENTIDAD_REF ||--o{ VINCULO : acredita
    CUENTA ||--o{ ASIGNACION_ROL : recibe
    ESPECIALIDAD o|--o{ ASIGNACION_ROL : delimita
    ESPECIALIDAD ||--o{ CITACION_REVISION : clasifica
    IDENTIDAD_REF ||--o{ CITACION_REVISION : identifica
    CITACION ||--|{ CITACION_REVISION : conserva
    CITACION_REVISION ||--o{ INVITACION : habilita
    CITACION_REVISION ||--o{ SOLICITUD_CANCELACION : recibe
    CITACION_REVISION ||--o| RECUPERACION : documenta
    RECUPERACION ||--o{ RESULTADO_OFICIAL : registra
    CUENTA ||--o| PREFERENCIAS : administra
    CUENTA ||--o{ SUSCRIPCION_PUSH : registra
    CUENTA ||--o{ NOTIFICACION : recibe
    CITACION_REVISION ||--o{ EVENTO : origina
    EVENTO ||--o{ NOTIFICACION : genera
    EVENTO ||--o{ TAREA_ENTREGA : programa
    CUENTA o|--o{ AUDITORIA : actor
```

| Entidad | Datos mínimos y restricciones propuestas |
| --- | --- |
| Cuenta e identidad | `cuenta` referencia a Auth. El correo y su verificación pertenecen a Auth. `identidad_ref` conserva una referencia institucional opaca en esquema privado. `vinculo` une cuenta e identidad, con estado, vigencia, método y referencia opaca a la verificación, actor y fechas. Un vínculo verificado activo por cuenta e identidad para el primer prototipo. |
| Especialidad y autorización | `especialidad` contiene código estable, nombre y vigencia. `asignacion_rol` almacena cuenta, rol, CAE o especialidad según alcance, vigencia, asignador y revocación. El rol SOME exige especialidad. Las asignaciones se otorgan por un canal institucional separado. |
| Citación y revisión | `citacion` conserva UUID, fuente oficial, ámbito emisor y referencia oficial opaca, únicas en conjunto. `citacion_revision` guarda número creciente, identidad y especialidad de la revisión, inicio, establecimiento, ubicación operativa mínima si se aprueba, estado observado, confirmación original, instante de constatación, registro y actor. La revisión actual apunta a una versión existente. Cambios de identidad o alcance requieren conciliación antes de hacerse visibles. |
| Invitación | ID, digest del token, identificador de clave si corresponde, citación y revisión, estado, expiración, emisión, revocación, consumo y actor. Pertenece a un solo destinatario a través de la citación. El destinatario y el código nunca aparecen en una consulta pública. |
| Solicitud de cancelación | Cuenta derivada de la sesión, revisión objetivo, clase calculada, estado, ID de idempotencia, instante de recepción, decisión operativa y referencia al resultado. Para el prototipo se evita el texto libre. Identidad, citas y motivos clínicos quedan fuera del comprobante externo. |
| Recuperación y resultados | `recuperacion` agrupa la revisión original. `resultado_oficial` guarda tipo, estado observado, referencia oficial opaca, instante efectivo, instante de registro, actor y eventual resultado al que corrige. Registra la liberación constatada y una reasignación verificada por separado. La identidad de la persona que recibe el cupo queda en el sistema oficial. |
| Preferencias y push | Preferencias por canal, fecha y procedencia del consentimiento, revocación y versión. Suscripción por dispositivo y cuenta, con endpoint y material de suscripción protegido, vigencia y revocación. El navegador puede retirar el permiso en cualquier momento. |
| Eventos, bandeja y entrega | Evento de dominio inmutable con tipo, revisión, origen y clave única. Notificación interna por evento y destinatario, con lectura. Tarea de entrega con canal, instante programado, estado, intentos y clave única de deduplicación en PostgreSQL. Plantillas externas genéricas. |
| Auditoría | Actor o proceso, ámbito, acción, entidad opaca, correlación, resultado, cambios permitidos y fecha asignada por la base. Registro append-only para usuarios de aplicación. El acceso a auditoría también se audita. |

## Invariantes y proyecciones

- El paciente ve solo sus citas vigentes o históricas autorizadas y su propia bandeja. Las proyecciones excluyen referencias oficiales, trazas, datos de terceros y material de invitaciones.
- Las operaciones que generan efectos verifican sesión, rol o vínculo y revisión bajo bloqueo. Un índice parcial limita a una solicitud activa por cita. La clave de idempotencia se vincula a la cuenta y al contenido aceptado. Las correcciones registran nuevas revisiones o eventos compensatorios.
- Una recuperación puede existir sin una reasignación. Solo una constancia de reasignación efectiva y válida habilita el evento de agradecimiento. La base evita dos agradecimientos por la misma recuperación.
- Si aún no existe una referencia oficial estable y autorizada, el caso queda en conciliación. La coincidencia de horario o identidad declarada sirve solo como señal de posible duplicado para SOME.
- Jefatura recibe agregados con filtros de especialidad, período y estado. Los datos identificables y las claves internas se excluyen de esa interfaz.

**Pendiente.** Validar el identificador oficial y su ámbito de unicidad, cardinalidad de vínculos, manejo de tutores, procedencia de cada campo, política de retención y si la ubicación detallada aporta valor suficiente.
