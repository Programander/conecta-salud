# Conecta Salud 3.0 · Plan de desarrollo

La Etapa 1 entrega preservación, auditoría y diseño. Cada fase siguiente requiere una revisión de alcance. El entorno previsto para desarrollar y comprobar el prototipo es PostgreSQL y Supabase local, con datos sintéticos, orígenes diferenciados y simulado el transporte externo.

**Trazabilidad.** La [Etapa 2](09-etapa-2-datos-y-seguridad.md) incorpora el laboratorio independiente y los contratos, migraciones, permisos y operaciones fundamentales. Las fases posteriores continúan pendientes.

| Fase propuesta | Entrega | Criterio de salida |
| --- | --- | --- |
| 2 · Contratos y autorización | Validar estados, modelo, atributos mínimos y matriz de roles. Crear posteriormente contratos y pruebas de PostgreSQL en un laboratorio 3.0 desechable, con registros sintéticos y privilegios acotados. | Pruebas negativas para público, paciente ajeno, SOME de otra especialidad, jefatura y cuenta revocada. Sin acceso desde el store demo. |
| 3 · Incorporación | Adaptar Auth, implementar verificación sintética y canje transaccional. Probar vencimiento, revocación, reemisión, escáner de enlaces y uso concurrente. | Dos peticiones válidas concurrentes consumen una sola invitación. Una cuenta incorrecta y un enlace abierto por GET no la consumen. |
| 4 · Citación y calendario | Panel SOME para registro y conciliación. Calendario del paciente y aviso de información desactualizada. Modelar cambios oficiales y distinguir duplicados. | Se puede registrar, revisar y conciliar una cita sintética. La revisión nueva invalida acciones sobre la anterior y nunca cruza especialidades. |
| 5 · Cancelación y recuperación | Registrar solicitudes, colas SOME y constancias separadas de cancelación, liberación y reasignación. Emisión del agradecimiento interno. | Pruebas de 72 horas exactas y ambos lados del límite, cambio de hora chilena, reintentos, concurrencia, modificación oficial y agradecimiento único. |
| 6 · Recordatorios, PWA e indicadores | Programador, adaptador de push simulado, bandeja, indicadores agregados, accesibilidad y materiales de orientación para revisión. | Sin duplicados en la cola, sin avisos tras revocación o reemplazo, caché pública comprobada y métricas reproducibles sin datos identificables. |
| 7 · Preparación de eventual piloto | Revisión institucional del flujo, seguridad, continuidad, privacidad, identidad, canales, afiches y procedimiento de retiro. | Aprobación documentada y autorización separada para cualquier entorno externo, datos o envío real. |

## Primer incremento después de aprobar el diseño

El [ensayo local del 7 de diciembre](10-demostracion-local.md) implementa la incorporación por citación y un recorrido sintético de las fases 4 a 6. Los criterios institucionales de piloto siguen pendientes.

1. Revisar con SOME y jefatura CAE un ejemplo sintético completo, incluida una solicitud fuera de plazo y un cupo que no se reasigna.
2. Acordar una referencia oficial opaca, el ámbito de especialidad, los campos mínimos y los estados oficiales que un funcionario puede constatar.
3. Convertir esas decisiones en contratos y una matriz de pruebas. Incluir idempotencia con respuesta perdida, dos funcionarios sobre el mismo caso, cambio de revisión y revocación de rol al resolver.
4. Diseñar el primer corte local de PostgreSQL con pruebas RLS antes de conectar vistas. Mantener cuentas y citaciones sintéticas. Implementar el caso completo con bandeja interna y transporte simulado.
5. Revisar los criterios de aceptación con un recorrido en navegador y PWA. Usar la versión 2.0 preservada como referencia visual y de regresión.

Para cada fase se propone ejecutar pruebas unitarias, mocks, TypeScript y compilación. Los cambios de permisos o persistencia requerirán pruebas SQL y con Auth/PostgREST local. La etapa de despliegue y las notificaciones externas se decidirán por separado.
