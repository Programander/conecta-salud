# Conecta Salud · Autenticación e identidad del paciente

## Flujo de la Etapa 2A

La entrada del paciente está en `/acceso-paciente`. El servidor renderiza una pantalla de carga pública y el navegador inicializa Supabase Auth después de la hidratación. La inicialización del store de demostración queda en sus dos rutas consumidoras, `/paciente` y `/funcionarios`.

1. El registro envía correo y contraseña a Supabase Auth. Si corresponde, Auth genera un código de confirmación. El formulario también permite solicitar el reenvío.
2. El formulario de verificación acepta un código de seis dígitos de tipo `signup`. El ingreso usa correo y contraseña. Tras una operación, el portal consulta `auth.getUser()` para validar la sesión y obtener el UUID de la cuenta. Ignora los metadatos de usuario y no acepta un identificador suministrado al portal.
3. En recuperación, el formulario solicita un código y luego pide el correo, el código de tipo `recovery` y la contraseña nueva. Un cliente temporal en memoria verifica el código, cambia la contraseña y cierra su sesión local. Ese cliente usa la misma URL y clave publicable, con almacenamiento persistente, renovación automática y detección de URL deshabilitados. El paciente puede iniciar sesión con la nueva contraseña.
4. El cliente principal suscribe los eventos de Auth y vuelve a validar la sesión cuando cambia. Las respuestas que llegan de una lectura anterior se descartan. El cierre de sesión local y los cambios en la sesión cancelan y eliminan las consultas privadas del módulo. Las futuras consultas privadas deben usar el prefijo `["portal-paciente", "privado", cuentaId]` y respetar la cancelación de TanStack Query.

El cliente generado se reutiliza únicamente en el navegador para este flujo. La inicialización requiere una URL válida y una clave `sb_publishable_…`. Un entorno con configuración ausente o incorrecta muestra un error controlado. El portal de acceso requiere una pestaña de nivel superior para mantener la sesión fuera del adaptador de vistas embebidas de Lovable. La persistencia de Auth en el navegador corresponde al SDK. Los formularios conservan los códigos y las contraseñas únicamente durante la operación. El portal usa códigos escritos en pantalla y limpia los parámetros de la URL antes de inicializar el cliente. Los mensajes son propios de la aplicación y no reproducen los errores del SDK.

## Estados y autorización

La pantalla distingue carga, sesión ausente o terminada, error de conexión o sesión, contacto pendiente y vinculación `sin_vincular`, `pendiente`, `verificada` o `revocada`. En esta etapa, una cuenta con contacto verificado queda sin ficha. El puerto de vinculación está preparado para una lectura futura por sesión y comprueba que el resultado pertenezca a la misma cuenta. Las pruebas ejercitan otros estados con dobles locales.

`SoloPacienteVinculado` permite renderizar contenido protegido solo después de validar la cuenta y su vínculo. Esta protección visual no reemplaza la autorización de la API ni RLS. El portal de acceso no consulta datos hospitalarios en esta etapa. Si falla el cierre, la pantalla oculta el contenido, conserva el bloqueo y permite reintentar. El cierre local corresponde al dispositivo actual. La revocación de accesos a datos depende también de las políticas y del ciclo de vida de los tokens.

Verificar un correo acredita control de ese canal. La vinculación a una ficha requiere una verificación de identidad y un proceso autorizado independiente. La configuración del entorno es parte de la garantía de verificación de contacto. Con la confirmación desactivada, un alta puede emitir una sesión de inmediato y el portal la cierra y muestra un error.

## Configuración pendiente para un entorno desechable

1. Usar una instancia desechable de Supabase Auth con el proveedor de correo y contraseña, altas habilitadas y confirmación de correo obligatoria. La configuración de producción queda fuera de esta etapa.
2. Configurar `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` para la instancia de pruebas. Se acepta HTTPS y, para pruebas locales, HTTP en loopback. Usar la clave publicable moderna. Mantener las claves privilegiadas fuera de Vite y del navegador.
3. Configurar el Site URL del entorno y limitar las URLs de redirección a sus orígenes explícitos. Las plantillas de **confirmación de registro** y **recuperación** deben mostrar `{{ .Token }}` como código de seis dígitos. El cliente no implementa un retorno con tokens por enlace. Consultar la [documentación oficial de plantillas](https://supabase.com/docs/guides/auth/auth-email-templates).
4. Dirigir los mensajes a un buzón local de captura. Usar direcciones sintéticas y comprobar caducidad y reenvío del código, límites de intentos, política de contraseña y recuperación desde otra pestaña. El formulario exige al menos ocho caracteres para alta y recuperación. Supabase conserva la validación final.
5. Revisar los triggers de alta activos antes de habilitar registros. El flujo de alta debe crear como máximo la cuenta sin ficha ni privilegios operativos. Verificar expresamente que el esquema activo carezca de vinculación automática por RUT, correo, teléfono o metadatos. Revisar también que el frontend se sirva en un origen separado de la demo antes de procesar datos reales y que el despliegue preserve las cabeceras de la ruta de acceso.

## Propuesta de Etapa 2B

Implementar un vínculo de identidad administrado por un actor autorizado y auditable. Publicar exclusivamente un estado de vínculo derivado en el servidor de la sesión autenticada. Mantener privada la correlación con la ficha externa y limitar las lecturas a las columnas y filas necesarias. Probar contra una instancia desechable el acceso anónimo, dos pacientes distintos, una cuenta sin ficha, una vinculación pendiente y una revocada. Incluir acceso directo por ID, intentos de cambiar el vínculo o rol desde el cliente, cambios de cuenta durante una consulta y revocación durante una sesión. Antes de habilitar datos privados, validar también los efectos del cambio de contraseña y del vencimiento de tokens en otras sesiones.
