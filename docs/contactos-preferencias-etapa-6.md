# Conecta Salud · Contactos y preferencias

## Perfil de cuenta

**Mi perfil** en `/acceso-paciente` muestra el correo confirmado, solicitudes de cambio, el teléfono declarado y las preferencias de la cuenta. Una persona con sesión vigente, correo confirmado y rol paciente puede administrar su propio perfil con vínculo pendiente, ausente, verificado o revocado. Citas, lista de espera, respuestas y avisos siguen sujetos a vínculo verificado. Los cambios en el perfil no actualizan la ficha hospitalaria ni permiten otorgar roles.

El correo de inicio de sesión de Supabase Auth es la fuente autorizada del correo actual. Esta versión lo reutiliza como candidato para futuras comunicaciones por correo. Esa decisión mantiene una sola verificación del buzón. Una dirección de comunicaciones distinta requerirá su propia verificación y política de consentimiento.

## Datos, permisos y concurrencia

| Recurso | Contenido |
| --- | --- |
| `auth.users` | Correo de la cuenta, confirmación y solicitud pendiente administrados por Auth. El perfil selecciona únicamente el correo verificado, la dirección pendiente y fechas pertinentes. |
| `conecta_portal_privado.telefonos_portal` | Teléfono normalizado, revisión y fecha de actualización del servidor. Un valor presente se muestra como pendiente de verificación. Retirar el teléfono conserva la revisión para detectar ediciones obsoletas. |
| `conecta_portal_privado.preferencias_portal` | Por cuenta y canal, selección, fecha de consentimiento vigente o fecha de retiro, revisión y última actualización del servidor. |
| `conecta_portal_privado.auditoria_preferencias_contactos` | Hechos consumados de cambio de correo, registro/retiro de teléfono y cambios de preferencias. Registra actor, canal, acción, estado de consentimiento y fecha, sin guardar direcciones ni números anteriores. |

RLS está activo sobre las tres tablas privadas. Los roles REST carecen de acceso directo. Las RPC `leer_contactos_preferencias_portal`, `registrar_telefono_portal` y `guardar_preferencia_portal` se conceden solo a `authenticated`. Son funciones `SECURITY DEFINER` con `search_path` vacío. Derivan la cuenta de `auth.uid()`, revisan la sesión activa en `auth.sessions` y comprueban elegibilidad de paciente. Los UUID arbitrarios, los atributos de verificación y los roles quedan fuera de la interfaz de escritura.

Las escrituras bloquean la cuenta antes de la sesión, comparan la revisión y registran la auditoría en la misma transacción. Una edición distinta con revisión obsoleta devuelve HTTP 409; repetir el estado vigente es idempotente. Los cambios de correo completados dejan un asiento mediante un trigger sobre `auth.users.email`. El trigger no lee códigos ni hashes.

La regresión reveló que las lecturas de las etapas anteriores podían seguir resolviendo un vínculo con un JWT todavía vigente tras eliminar la sesión. `0006` exige una fila activa en `auth.sessions` al resolver el vínculo que consumen las políticas del portal, y los fixtures SQL de vinculación y portal incluyen ahora el identificador real de su sesión sintética. Las migraciones históricas se mantienen intactas.

El navegador fija el token comprobado por `getUser` para cada operación. La consulta de perfil pertenece a la misma familia de caché privada que el portal, con una clave que incluye el UUID de la cuenta. El cierre, el cambio de cuenta, la revocación del acceso a la ficha y la revalidación invalidan la caché. El flujo conserva solicitudes y datos del perfil en memoria. El SDK mantiene su almacenamiento habitual de la sesión de Auth. El SSR entrega el estado público de carga. Los errores de proveedor se traducen a mensajes del portal.

## Confirmaciones de correo y teléfono

El cambio seguro de correo debe permanecer habilitado en Supabase Auth. La solicitud se envía a Auth con el token validado y conserva el correo anterior activo. Cada buzón recibe su propia confirmación. El portal comprueba la solicitud vigente antes de presentar una acción y relee la proyección de Auth después de cada respuesta. Auth gobierna expiración, enfriamiento, sustitución de solicitudes y reutilización. Un error de código permite reintentar. El reenvío puede quedar sujeto al límite de Auth. El portal no adopta las credenciales de sesión que pueda devolver la verificación.

Un teléfono chileno se puede ingresar con nueve dígitos, con `+56` o con `0056`. También se acepta un número internacional en formato E.164. Guardarlo acredita que la cuenta declaró ese número. Una etapa posterior deberá confirmar control mediante un desafío con vida útil, intentos limitados y un estado verificado asignado por el servidor. No hay OTP de teléfono en esta etapa.

## Consentimiento y entregas

Seleccionar un canal y registrar consentimiento son acciones distintas. El consentimiento vigente se puede retirar conservando la preferencia seleccionada. Se puede cambiar la selección en cualquier momento. El contacto confirmado, el consentimiento, la disponibilidad técnica y la habilitación de entregas se mantienen separados.

Los recordatorios internos conservan el comportamiento de Etapa 5A cuando la cuenta aún no ha configurado su preferencia. Al retirarla o retirar el consentimiento de una preferencia configurada, los recordatorios internos nuevos se suprimen. Los avisos operativos y el historial siguen disponibles. Correo, SMS y push mantienen sus entregas deshabilitadas. Los mensajes de confirmación de Auth son parte de la seguridad de la cuenta.

## Visualización local y pruebas

Usar el [laboratorio de loopback y copia local de la app](portal-paciente-etapa-3.md#visualizar-el-portal-en-el-laboratorio). Aplicar `0006_contactos_preferencias_portal.sql` solo en el laboratorio con el esquema comprobado hasta `0005`. Recargar el esquema de PostgREST con `select pg_notify('pgrst','reload schema');`. Ingresar con una cuenta sintética y abrir **Mi perfil**. En una cuenta sin vínculo, abrir **Mis datos y preferencias**. La [suite SQL](../supabase/tests/contactos_preferencias_etapa_6.sql) revierte sus fixtures. El [arnés Auth y REST](../scripts/contactos-etapa6.mjs) puede invocar la [prueba Edge](../scripts/contactos-interfaz-etapa6.mjs). Usa las variables de proceso y puertos descritos en el [manual de Etapa 5A](notificaciones-etapa-5a.md#visualizar-en-supabase-local).

Para probar los códigos desde el formulario, configurar en Auth la [plantilla de cambio de correo](../supabase/templates/cambio-correo-portal.html) con seis dígitos y habilitar el cambio seguro. En Supabase CLI, configurar `[auth.email.template.email_change]` para esa plantilla en la copia desechable. Si el laboratorio conserva la plantilla predeterminada con enlaces, Mailpit permite verificar ambos enlaces y releer el perfil. El arnés detecta ambos formatos y aplica las confirmaciones exclusivamente mediante la API Auth local.

La validación aislada obtuvo 67 pruebas Vitest en 8 archivos, 10 verificaciones adicionales con mocks y código 0 para TypeScript y compilación. Seis suites SQL con `ROLLBACK` pasaron en PostgreSQL local. El laboratorio conservó su plantilla con enlaces. El arnés comprobó que era necesario acreditar ambos buzones, el rechazo de una confirmación vencida, la solicitud de reemplazo y el rechazo de la reutilización. La variante de seis dígitos del formulario queda cubierta con mocks hasta configurar esa plantilla en Auth local. Las huellas de citas, lista de espera, cupos, pacientes, ausencias, profesionales y avisos heredados coincidieron.

## Dependencias futuras

- La configuración de Auth debe verificarse antes de habilitar el flujo en otro entorno. Definir políticas de retención de auditoría y atención si el paciente perdió acceso al buzón actual.
- Acordar si el correo reutilizado de Auth satisface el proceso institucional de consentimiento y preparar verificación de teléfono, suscripciones push y revocación por dispositivo. Cada futura entrega debe recomprobar autorización y vigencia.
- En el rediseño visual, probar legibilidad, navegación con teclado, lector de pantalla y pasos de confirmación con adultos mayores. En una futura PWA, excluir el perfil privado de cachés persistentes y exigir sesión válida al abrir un enlace de notificación.
