# Conecta Salud 3.0 · Seguridad y privacidad

## Control de acceso propuesto

La API deriva el actor de una sesión autenticada y vigente. Las asignaciones se consultan desde PostgreSQL para cada operación protegida. Una cuenta con acceso a más de un rol actúa dentro de un contexto servidor validado. El cliente carece de permisos para conceder roles o modificar los estados oficiales por acceso directo a tablas.

| Rol | Lectura | Escritura |
| --- | --- | --- |
| Público | Información institucional aprobada, enlaces y página genérica de incorporación. | Operaciones públicas de Auth habilitadas por política. |
| Paciente sin vínculo activo | Estado propio de incorporación y perfil según política. | Perfil propio y flujo de incorporación sujeto a verificación. |
| Paciente vinculado | Citas propias, calendario, solicitud y bandeja propios. | Enviar solicitudes y administrar lectura, contacto y preferencias propios. |
| SOME | Citaciones, solicitudes y resultados dentro de especialidades asignadas. | Registrar y conciliar revisiones, invitaciones y resultados observados en su ámbito. |
| Jefatura CAE | Indicadores agregados dentro del ámbito asignado. | Ninguna operación de citación o recuperación bajo este rol. |
| Administración autorizada | Evidencia mínima para verificación, roles y auditoría según función separada. | Verificar o revocar vínculos y gestionar asignaciones con trazabilidad. |
| Procesos internos | Cola pertinente y proyecciones mínimas. | Entrega o cambio de estado de tareas dentro de privilegios específicos. |

Aplicar denegación por defecto, separación de esquemas, RLS y concesiones mínimas. Mantener tablas internas fuera de la API pública. Las operaciones transaccionales que requieran privilegios elevados deben limitarse a una función con búsqueda de esquemas controlada, validación explícita de actor y permisos, y concesiones restringidas. Comprobar revocación, cambio de cuenta y consultas cruzadas en pruebas contra PostgreSQL local.

## Invitación y verificación separadas

1. SOME emite una invitación solo para una revisión confirmada de su especialidad. El servidor genera un token aleatorio de alta entropía, de uso único, temporal y revocable. Persiste su digest, nunca el token. Emitir un reemplazo revoca el anterior. La vigencia y el canal se acuerdan con el hospital.
2. La página de apertura muestra información genérica. Una apertura GET, un previsualizador o un escáner de enlaces no consume la invitación. Se propone transportar el token en el fragmento y retirarlo de la URL al recibirlo. Se mantiene en memoria durante el paso activo, se excluye de la telemetría y se envía solo por POST al origen de confianza. Si se pierde durante un cambio de dispositivo o una navegación, el paciente puede reabrir el enlace original mientras esté vigente.
3. El paciente cumple el mecanismo de identidad que autorice el hospital. Para el prototipo se simula una validación administrativa sobre referencias sintéticas. Correo verificado, teléfono declarado, RUT declarado y posesión del enlace ofrecen evidencias distintas de la verificación institucional y no habilitan acceso por sí solos. Las reglas de representación y recuperación de acceso siguen pendientes.
4. El canje verifica sesión, vínculo vigente, correspondencia con el destinatario, revisión y expiración, en la misma transacción que consume el token y registra la auditoría. Una cuenta incorrecta no consume el enlace. Se limitan intentos y los errores públicos evitan confirmar si existe la citación o quién es su destinatario.

## Datos, operación y portabilidad

- Clasificar identidad, fechas y especialidad relacionadas con una persona como información de acceso restringido. Excluir diagnósticos, prioridad clínica, motivos libres, copias de fichas y datos del nuevo paciente que recibe un cupo. Limitar la precisión de ubicación a lo que se autorice.
- Mantener credenciales privilegiadas fuera del cliente. Evitar tokens, correo, teléfono e identificadores oficiales en bitácoras, URL públicas, analítica y mensajes de error. Las acciones de personal registran actor, ámbito, operación y resultado en una bitácora de acceso limitado.
- Mantener caché PWA en una lista explícita de recursos públicos. En rutas privadas usar red y `private, no-store`; descartar datos al salir, revocar, cambiar de cuenta o perder la sesión. Al recuperar conectividad o volver de segundo plano se valida de nuevo el acceso. Sincronizar tareas en el servidor; evitar una cola de mutaciones privadas en el navegador.
- Push y otros canales externos usarán mensajes genéricos y enlaces hacia el portal autenticado. La vista de bloqueo no revelará especialidad, fecha ni motivos. El permiso del navegador y la preferencia registrada se comprueban separadamente. Los endpoints y el material de suscripción se protegen; la clave VAPID privada reside en el servidor. En el prototipo el adaptador de entrega es sintético.
- Evitar exposición por recuentos muy pequeños. Definir umbrales para desgloses, exportaciones y cruces antes de usar indicadores operativos. Restringir lecturas y probar que un funcionario fuera de ámbito no puede reconstruir registros por API.
- Definir borrado y retención por tipo de dato, incluida auditoría, invitaciones, suscripciones, soportes de respaldo, conservación legal y restauración. Mantener contratos de aplicación y adaptadores separados de Auth, entrega y despliegue. Antes de portar, verificar extensiones de PostgreSQL, equivalencia de RLS, revocación, exportación cifrada y restauración en destino autorizado.

## Riesgos y decisiones legales pendientes

El hospital y sus equipos jurídico, de protección de datos y seguridad deben confirmar quién responde por el tratamiento, su base jurídica y finalidad, derechos de los titulares, menores y representantes, transferencias y ubicación, retención, incidentes, encargados y convenios. La información de una citación puede revelar atención de salud incluso con pocos campos. Debe revisarse si alguna información integra o deriva de la ficha clínica y qué régimen corresponde. La normativa de ficha clínica no se traduce automáticamente en el plazo de retención de esta plataforma. [Ley 20.584](https://www.bcn.cl/leychile/Navegar?idNorma=1039348)

La BCN indica el **1 de diciembre de 2026** para la vigencia diferida de la reforma de la Ley 21.719. Se debe revisar el régimen aplicable al momento del piloto y el encaje institucional de las obligaciones de ciberseguridad e incidentes. Este diseño identifica materias para evaluación institucional. [Ley 19.628 y modificación diferida](https://www.bcn.cl/leychile/Navegar?idNorma=141599&idVersion=2026-12-01) · [Ley Marco de Ciberseguridad](https://www.bcn.cl/leychile/Navegar?idNorma=1202434)
