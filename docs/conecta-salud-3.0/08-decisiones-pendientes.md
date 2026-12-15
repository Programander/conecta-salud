# Conecta Salud 3.0 · Decisiones pendientes

Los responsables son interlocutores propuestos para la revisión. El prototipo tiene permiso de diseño local con datos sintéticos. Las decisiones de esta tabla condicionan el uso institucional.

| Decisión | Interlocutores propuestos | Evidencia para cerrar |
| --- | --- | --- |
| Confirmación oficial y referencia de citación | SOME, informática hospitalaria | Evidencia que puede consultar SOME, referencia opaca autorizada, campos mínimos, estados y ámbito de unicidad. |
| Verificación de identidad y representación | Hospital, seguridad, jurídico | Mecanismo autorizado y procedimiento para menores, representantes, recuperación de acceso y revocación. |
| Invitación | SOME, informática, privacidad | Canal, plantilla, vigencia, revocación, reemisión y atención de enlaces rechazados. |
| Solicitudes fuera de plazo | SOME y jefatura CAE | Atención fuera de horario, casos al inicio o después, escalamiento, plazos de gestión y qué informar al paciente. |
| Conciliación, liberación y reasignación | SOME y jefatura CAE | Fuente, evidencia suficiente, responsable, correcciones, cambio de especialidad y periodicidad de verificación. |
| Recitación | Hospital | Procedimiento oficial y mensaje al paciente tras cancelación. |
| Roles y ámbito | Jefatura CAE, informática, seguridad | Catálogo de especialidades, autorizaciones nominativas, permisos transversales, sustituciones, revocación y revisión periódica. |
| Recordatorios, push y comunicaciones | Hospital, SOME, privacidad | Horarios, frecuencia, consentimiento, canal, contenido, retiro y protocolo de corrección de avisos. |
| Indicadores y auditoría | Jefatura CAE, privacidad, seguridad | Cohortes, denominadores, fecha de corte, límites para grupos pequeños, exportación y acceso a bitácoras. |
| Privacidad e infraestructura | Hospital, jurídico, seguridad, informática | Finalidad y base jurídica, responsable, retención por entidad, encargados, ubicación, continuidad, portabilidad, incidentes y evaluación previa al piloto. |
| Portada, afiches y QR | Hospital, comunicaciones y SOME | Lista de enlaces oficiales, marca y textos autorizados, dominio, accesibilidad y circulación de materiales. |

## Supuestos que siguen abiertos

- El funcionario podrá consultar el sistema oficial con el permiso de su puesto y aportar una constancia sin acceder desde Conecta Salud a la base interna. La plataforma no presupone un convenio ni una interfaz de intercambio.
- El caso exacto de las 72 horas es oportuno según lo indicado por el usuario. Falta cerrar el tratamiento institucional del período posterior y el momento en que deja de aceptarse una solicitud especial.
- La infraestructura definitiva, el canal de entrega de invitación y el mecanismo institucional de identidad quedan sujetos a aprobación. PostgreSQL y Supabase local sirven para el prototipo.
- La lista de espera de 2.0 se conserva en su versión. Su eventual presencia en el nuevo portal requiere una decisión expresa. La recitación depende del hospital.
