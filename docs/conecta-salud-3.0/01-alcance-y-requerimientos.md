# Conecta Salud 3.0 · Alcance y requerimientos

Etapa 1 · Diseño para revisión · 27 de noviembre de 2026

| Marca | Significado |
| --- | --- |
| **Definido** | Requerimiento del usuario o descripción del proceso que entregó. |
| **Propuesto** | Decisión técnica revisable para el prototipo sintético. |
| **Pendiente** | Requiere validación o autorización institucional antes de su uso operativo. |

## Requerimientos definidos

- **Definido.** Acompañar a pacientes de todas las especialidades del CAE y facilitar la recuperación oportuna de horas médicas. El hospital confirma primero por SMS y llama a quienes no responden. Conecta Salud interviene después de esa confirmación.
- **Definido.** Ofrecer portada informativa, PWA, acceso a plataformas oficiales, afiches y QR. Los enlaces públicos orientan al paciente. El registro usa correo y contraseña. La vinculación requiere un mecanismo institucional autorizado.
- **Definido.** SOME registra los datos mínimos de la citación confirmada y se envía al paciente una invitación de incorporación. El portal ofrece calendario personal, recordatorios automáticos, push y bandeja interna.
- **Definido.** El paciente puede solicitar cancelación oportuna hasta 72 horas antes, incluido el instante exacto, o presentar una solicitud especial después de ese límite. SOME registra en Conecta Salud el resultado de las actuaciones que realiza en el sistema oficial. El agradecimiento se origina solo tras una reasignación efectiva y registrada.
- **Definido.** SOME dispone de un panel con permisos delimitados. Jefatura CAE consulta indicadores y estadísticas. El hospital determina el procedimiento de recitación.

## Límites y criterios de aceptación

El sistema hospitalario es la fuente oficial de la citación, su cancelación, la liberación del cupo y la reasignación. La plataforma registra aportes del paciente y los resultados constatados por funcionarios. Carece de acceso directo a la base hospitalaria y de facultades para liberar, reasignar o recitar automáticamente.

**Propuesto.** Afiches y QR fijos apuntarán a una página pública de orientación bajo un origen aprobado, con URL escrita como alternativa accesible. Los enlaces individuales de invitación seguirán un circuito separado. El prototipo conserva una PWA y trabaja exclusivamente con PostgreSQL y Supabase local, con datos sintéticos y transporte de mensajes simulado.

**Pendiente.** El hospital debe aprobar el mecanismo de identidad, la entrega de invitaciones, los enlaces y materiales institucionales, los protocolos operativos y los canales de comunicación. El acceso autenticado mostrará únicamente información autorizada. Una solicitud recibida se distinguirá en pantalla de una cancelación registrada en el sistema oficial.

Siguiente documento: [Proceso actual y propuesto](02-proceso-actual-y-propuesto.md).
