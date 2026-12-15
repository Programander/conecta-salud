# Conecta Salud · Etapa 8

Conecta Salud se puede abrir en una ventana independiente en navegadores compatibles. El manifiesto declara el identificador, inicio y alcance en `/`, con modo `standalone`, colores institucionales e iconos PNG de 192 y 512 px, incluidas variantes maskable. El icono de Apple mide 180 px. Los iconos reutilizan el motivo HeartPulse de Lucide usado en el portal. La portada sigue siendo la pantalla inicial.

## Arquitectura

La aplicación conserva Vite, TanStack Start, el SSR y Nitro. El complemento local registra un recurso estático `/sw.js` en Nitro y lo sirve desde el middleware de Vite en desarrollo. La compilación incorpora una revisión de los archivos de aplicación y sus recursos públicos en el worker. El navegador registra ese mismo URL con `updateViaCache: none`. Los artefactos compilados se generan fuera del código fuente. La PWA usa las rutas y servicios de cuenta existentes y mantiene las cinco secciones del portal.

| Solicitud | Comportamiento |
| --- | --- |
| Cinco iconos públicos y página genérica de ausencia de conexión | Precarga de URLs exactas, sin credenciales ni redirecciones. Se comprueba código de respuesta y tipo de contenido. |
| Documentos de portada y acceso del paciente | Red con `no-store`. Si falla la red, la respuesta es la página genérica con HTTP 503 y `no-store`. |
| API Supabase, recursos autenticados, mutaciones, archivos JavaScript y otras rutas | El service worker deja pasar la solicitud. Los adaptadores privados mantienen sus controles de sesión y de caché existentes. |

La caché pública se abre por revisión y solo guarda los seis recursos enumerados en el worker. Su activación elimina revisiones antiguas de esa caché. Los documentos SSR del portal, citas, listas, respuestas, notificaciones y datos de perfil se excluyen de CacheStorage. Supabase Auth sigue administrando el estado de sesión según la política que ya usaba la aplicación. La PWA no crea un almacén adicional de sesiones, contactos o datos hospitalarios.

Mientras el portal está abierto, los eventos de pérdida de conexión y paso a segundo plano ocultan la información privada y cancelan y retiran sus consultas. Al regresar o reconectar se vuelve a validar la sesión y el vínculo. Se conserva la comprobación periódica y la protección al volver desde el historial. Las políticas RLS y el aislamiento de la agenda demo permanecen vigentes.

## Instalar y actualizar

- En escritorio, abre la portada en Edge o Chrome. Pulsa **Instalar Conecta Salud** si el navegador lo ofrece. También puedes usar la opción de instalación del navegador. Abre la aplicación desde su acceso del sistema y comprueba que se presenta en su propia ventana.
- En iPhone, abre el sitio en Safari, toca **Compartir**, elige añadirlo a la pantalla de inicio y activa abrirlo como app web si aparece esa opción. La aplicación oculta la sugerencia cuando detecta que ya está en modo independiente. [Instrucciones de Apple](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios).
- En Android, abre una URL HTTPS de pruebas en un navegador compatible y acepta la instalación cuando la ofrezca. La disponibilidad del aviso depende del navegador.
- Si hay una revisión en espera, termina el trámite actual y vuelve a la portada. Selecciona **Actualizar aplicación** en la tarjeta de instalación. La aplicación recarga la portada que solicitó el cambio. Las vistas privadas y las demás pestañas conservan su navegación. En los despliegues conviene conservar los recursos con hash de la versión anterior durante la transición.

## Probar en este equipo

La [guía de la Etapa 7](redisenio-etapa-7.md#visualizar-desde-windows) explica cómo iniciar Supabase local y copiar la aplicación sin archivos de entorno. Para esta etapa, copia también `vite.config.ts` y `scripts/pwa/` a la copia aislada, además de `src/` y `public/`. Conserva el entorno de la demostración anterior si ya está en uso y elige otro puerto de loopback.

```powershell
# En la copia aislada, con VITE_SUPABASE_URL y la clave publicable local
# cargados según la guía anterior.
node node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 5190 --strictPort
```

Abre `http://127.0.0.1:5190/`. En las herramientas de desarrollo puedes inspeccionar **Manifest**, **Service Workers** y **Cache Storage**. Después de registrarse el worker, inicia sesión con una cuenta sintética. Prueba el modo sin conexión con la página abierta y después recarga el portal. La primera acción oculta la información privada en pantalla y la segunda devuelve la página genérica. Vuelve a activar la red y comprueba que el portal valida nuevamente la cuenta.

La validación en un iPhone o Android físico requiere una URL HTTPS alcanzable desde el dispositivo, un certificado confiable y un entorno de pruebas aislado con cuentas sintéticas, redirecciones Auth y CORS para el origen autorizado. `127.0.0.1` en el equipo Windows no es accesible como esa misma dirección desde un teléfono. Este ensayo conserva el laboratorio restringido a loopback.

## Resultados de validación

Pasaron 76 pruebas Vitest en 10 archivos, 10 verificaciones adicionales con mocks, TypeScript y las compilaciones de producción para Cloudflare y Node. En la compilación de Node servida por loopback, el worker devolvió HTTP 200, tipo JavaScript y `Cache-Control: no-cache`. El manifiesto declaró `standalone` y el acceso SSR conservó `private, no-store`. Nitro mantuvo el aviso sobre `inlineDynamicImports`.

En Edge se registró el worker, se validó el manifiesto y se comprobó la ventana con `display-mode: standalone` iniciada usando `--app`. El método `PWA.install` no estaba disponible para automatizar la instalación del sistema y quedó pendiente esa comprobación manual. Se emuló la presentación de Safari y el cambio de orientación. No se usaron dispositivos iPhone ni Android físicos.

Con Supabase local y datos sintéticos pasaron la desconexión con el portal abierto, la navegación sin red, la reconexión, la actualización voluntaria con un formulario en curso, el cierre de sesión, el cambio de cuenta y la revocación. La caché contenía solo la lista permitida y la actualización conservó una caché de prueba ajena. No aparecieron bases IndexedDB ni nuevas claves privadas en localStorage. Las huellas de agenda y proyecciones coincidieron.

## Siguiente diseño para push y correo

Registrar suscripciones push por dispositivo y cuenta después de un gesto explícito y con consentimiento vigente. Persistir el endpoint y las claves públicas de suscripción en el servidor. Mantener VAPID privado en el servidor y prever rotación. Retirar suscripciones cuando se retire el consentimiento, se pierda el permiso o el proveedor indique expiración. Evitar incluir datos de atención en la pantalla bloqueada y usar enlaces que vuelvan a validar sesión y vínculo dentro del portal.

Una cola transaccional futura puede registrar intentos idempotentes por aviso, canal y destinatario. Antes de enviar correo, validar destino confirmado, consentimiento y disponibilidad del canal. Conservar los estados de entrega separados de la lectura de la bandeja. Esta etapa no agrega suscripciones, credenciales VAPID ni envíos externos.
