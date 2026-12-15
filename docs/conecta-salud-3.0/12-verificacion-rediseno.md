# Verificación del rediseño de Conecta Salud 3.0

**7 de diciembre de 2026 · Laboratorio local de demostración**

El [guion de la presentación](11-guion-rediseno.md) contiene las URL, las cuentas por rol, el arranque, la recuperación de acceso, la preparación de otra generación de fixtures y los pasos de instalación y prueba de avisos. El flujo usa datos sintéticos. El hospital sigue siendo la fuente oficial de una atención real.

## Estado comprobado

| Área | Resultado |
|---|---|
| Portada | Acceso público al directorio del hospital, OIRS, servicios oficiales, guía, instalación y campaña de aviso oportuno. El Portal Paciente MINSAL también es accesible desde la sesión del paciente. |
| Paciente | Registro manual persistente, edición, eliminación, agenda mensual, selección de día, historial, descarga ICS con alarmas, presentación a SOME y bandeja personal. |
| SOME | Revisión por especialidad, aprobación, corrección, rechazo, invitación y vinculación. La revisión de una presentación puede comenzar antes de acreditar la identidad. La aprobación exige identidad verificada y destinatario habilitado en el ámbito. |
| Recuperación de cupos | Solicitud, cancelación oficial simulada, liberación y reasignación se registran por separado. El agradecimiento se materializa al constatar la reasignación. |
| Jefatura CAE | Agregados por especialidad y fecha, evolución mensual, recuperación de cupos y tiempo medio de resolución. Los registros personales solo entran a la cohorte oficial después de una vinculación autorizada. |
| Base y servicios | PostgreSQL local saludable, con 15 migraciones cotejadas por SHA-256. Auth y portada respondieron HTTP 200. PostgREST rechazó la lectura anónima. El planificador se ejecuta separado del servidor web. |

## Pruebas y observaciones

- La referencia anterior al rediseño pasó 91 pruebas Vitest y 10 verificaciones con transporte simulado. La versión del rediseño pasó **92/92 pruebas Vitest**, **6/6 verificaciones de la suite de autenticación con mocks**, TypeScript y la compilación de producción de Nitro.
- La suite sobre PostgreSQL, Auth y PostgREST reales verificó límites de plazo, estados, RLS, permisos por especialidad, aislamiento de cuentas con más de un rol, idempotencia, concurrencia y revocación. También comprobó los asientos de auditoría, las constancias separadas de gestión y el agradecimiento único.
- El recorrido en Edge comprobó la edición y persistencia de una cita, la solicitud a SOME, su aprobación y la aparición de una sola citación vinculada. Comprobó además invitación, ICS, solicitud oportuna y especial, cancelación oficial simulada, liberación, reasignación, agradecimiento, indicadores y cierre de sesión.
- La prueba de alta independiente comprobó que una cuenta nueva presenta su cita, SOME ve la solicitud y la aprobación devuelve HTTP 403 antes de acreditar. Tras ejecutar la acreditación administrativa dos veces sobre la misma cuenta, SOME aprobó esa misma solicitud. El calendario devolvió una sola citación vinculada. La especialidad de la prueba quedó inactiva al terminar.
- El planificador generó un recordatorio en PostgreSQL mientras el paciente permanecía sin consultar el portal. Después de eliminar la cita, su recordatorio dejó de aparecer. La recuperación de contraseña con una cuenta independiente pasó por el proxy de la aplicación y Auth rechazó reutilizar el código de recuperación.
- La [evidencia de Web Push](capturas-rediseno/prueba-push.json) contiene los eventos registrados por Edge. La prueba distingue que el proveedor acepte el envío, que el navegador reciba el mensaje y que muestre el aviso con la pestaña del paciente cerrada. En el ensayo del 7 de diciembre, la pestaña se cerró a las 13:44:50 y Edge 158 mostró la notificación a las 13:47:25, hora de Santiago. Se comprobó también la revocación del consentimiento y el rechazo posterior de un envío de prueba al mismo dispositivo.
- Edge verificó los recursos públicos de CacheStorage y mostró la pantalla sin conexión al detener un servidor de ensayo. Se comprobó el ancho móvil de 390 px, la navegación inferior y la agenda. El comando de instalación automática no estuvo disponible en este Edge headless. Quedan pendientes la instalación desde la interfaz nativa, una prueba en teléfonos físicos y la evaluación de accesibilidad con usuarios.

## Respaldo y Git

La rama de trabajo es `conecta-salud-3.0`. Su HEAD permanece en `b363e92`, con la etiqueta local de recuperación. Git registró 10 archivos rastreados modificados y 63 archivos sin seguimiento, incluidos los de la demostración previa. No había cambios preparados para commit. No se realizaron commits ni push. El respaldo independiente es `<carpeta-de-proyectos>\conecta-salud-3.0-respaldo-demo-20261207-092840`. La verificación cubrió las 217 entradas del manifiesto SHA-256 y el historial completo del bundle de Git. Las ocho migraciones previas y los ocho archivos de la galería anterior coinciden byte por byte con el respaldo.

## Archivos del rediseño

El inventario compara el trabajo con la carpeta respaldada justo antes del rediseño. El estado general de Git incluye además archivos de la demo anterior que ya estaban modificados o pendientes de seguimiento.

| Grupo | Archivos nuevos o modificados |
|---|---|
| Portada, paciente y funcionarios | `src/routes/index.tsx`, `src/routes/cs3-auth.$accion.ts`, `src/components/app/AgendaCs3.tsx`, `DispositivoCs3.tsx`, `PanelesCs3.tsx`, `PortalCs3.tsx`, `ServiciosCs3.tsx`, `ValidacionesCs3.tsx`, `cs3.css` |
| API, calendario y PWA | `src/lib/conecta-salud-3.0/api.ts`, `calendario.test.ts`, `scripts/pwa/trabajador.js` |
| Operación del laboratorio | `scripts/cs3-demo.ps1`, `cs3-escenario.mjs`, `cs3-iniciar-recordatorios.ps1`, `cs3-recordatorios.mjs`, `cs3-recuperar.mjs` |
| Verificación | `scripts/conecta-salud-3.0-lab.test.mjs`, `cs3-aceptacion.mjs`, `cs3-agenda.test.mjs`, `cs3-recuperacion.test.mjs` |
| Migraciones de PostgreSQL | `0009_agenda_validaciones.sql`, `0010_recordatorios_dispositivos.sql`, `0011_resumen_cohortes.sql`, `0012_listados_operativos.sql`, `0013_auditoria_validacion.sql`, `0014_concurrencia_validacion.sql`, `0015_presentacion_sin_acreditar.sql` en `supabase/conecta-salud-3.0/migrations/` |
| Material de presentación | [Guion](11-guion-rediseno.md), [tres afiches](afiches-rediseno.html), [16 capturas y evidencia](capturas-rediseno/), [grabación WebM](capturas-rediseno/recorrido.webm) y este informe |

## Decisiones para la reunión

Validar el plazo propuesto de 72 horas, los canales oficiales para cada gestión, el procedimiento institucional de acreditación y los responsables de conciliación. La futura adopción requiere definir infraestructura, conservación de datos y accesos, además de autorizar la URL definitiva para los QR. La instalación móvil física y la configuración institucional de avisos deberán verificarse sobre ese origen autorizado.
