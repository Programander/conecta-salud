# Conecta Salud · Rediseño del portal del paciente

## Sistema visual

El tema `.cs-institucional` se aplica a la portada y al acceso del paciente. Usa azul institucional y azul secundario, texto pizarra, fondo azul claro y estados de color con texto e icono. La tipografía del portal es del sistema. La fuente y la imagen de portada funcionan sin pedir recursos a terceros. Los controles existentes de formularios, botones y acordeón siguen siendo reutilizables. `VisualPaciente.tsx` unifica mensajes e indicadores de información, éxito, advertencia y error.

La portada dirige al ingreso y ofrece un acceso directo al modo de registro. Resume las acciones del paciente, explica la vinculación y la consulta, incluye preguntas frecuentes y presenta el estado de la futura aplicación móvil. El pie conserva la identidad del proyecto académico. Las rutas de la demo `/paciente`, `/funcionarios` y `/telemedicina` conservan sus componentes y sus rutas directas.

En el portal, **Inicio** comienza por la próxima cita. Muestra además estados de espera y avisos recientes. **Mis citas** destaca fecha, hora y acciones de respuesta. **Mi lista de espera** conserva los estados de su fuente en lenguaje sencillo. **Notificaciones** distingue avisos leídos y sin leer. **Mi perfil** agrupa vínculo, contactos, preferencias y controles de sesión. La navegación inferior mantiene cinco accesos y considera el área segura. En escritorio pasa a una columna lateral.

La imagen decorativa `public/portada-conecta-salud.jpg` se generó con la herramienta integrada ImageGen.

> Photorealistic-natural landscape editorial photograph for a Chilean patient web portal, 4:3 crop. A woman in her early sixties with silver dark hair and a textured navy blue cardigan is seated comfortably by a window at home in coastal Chile, calmly looking at a simple handheld smartphone, soft genuine smile, medium shot with her hands and phone visible, face roughly centered so it can crop to portrait. Soft cloudy daylight, muted blue curtains and a plant in gently blurred warm background, soft shades of teal and navy, documentary realism and natural skin texture. Keep scene respectful and reassuring. No hospital setting, no medical clothing, no clinician, no text, no branding, no logos or legible phone screen.

## Accesibilidad

El objetivo de diseño es [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Hay un enlace para saltar al contenido, foco visible, etiquetas de formularios, texto e iconos para estados, un encabezado que recibe el foco al cambiar de sección, controles táctiles de al menos 44 px en la navegación móvil y estilos de movimiento reducido. La revisión automatizada del árbol de accesibilidad complementa las pruebas de teclado. Una revisión con lectores de pantalla nativos y usuarios sigue siendo necesaria antes de acreditar el nivel AA.

| Par medido en Edge | Contraste |
| --- | --- |
| Texto principal sobre el fondo | 13,37:1 |
| Texto secundario sobre tarjeta | 7,59:1 |
| Texto del botón principal | 7,32:1 |
| Indicador favorable | 8,41:1 |
| Indicador de foco sobre el fondo | 6,87:1 |

## Validación

Pasaron 69 pruebas Vitest en 8 archivos y 10 verificaciones adicionales con mocks. TypeScript y la compilación de cliente y SSR terminaron con código 0 en la copia aislada. Vite compiló 2.449 módulos de cliente y 105 de SSR. Nitro mantuvo el aviso sobre `inlineDynamicImports`.

En Edge se capturaron siete pantallas a 360 × 800, 390 × 844, 768 × 1024, 1440 × 900 y 1920 × 1080. Pasaron el enfoque con teclado del enlace de salto, el acordeón, la navegación privada y el título de la sección seleccionada. En 360 px, la portada y el inicio del portal admitieron texto al 200% sin desborde horizontal. La inspección incluyó etiquetas en el árbol de accesibilidad, movimiento reducido y controles móviles. Las capturas muestran el indicador de foco del título después de navegar.

La prueba local comprobó el enlace directo a registro, acceso con cuenta sintética, confirmación de asistencia, lectura de un aviso, cierre de sesión y ausencia de datos privados en IndexedDB o CacheStorage. Las huellas de agenda y proyecciones coincidieron antes y después de operar con el navegador.

El Auth local conservó su plantilla de enlaces para cambio de correo. Mailpit verificó la doble confirmación, la expiración y el rechazo de reutilización mediante esos enlaces. Los códigos de seis dígitos del formulario conservan su cobertura con mocks y requieren activar la plantilla de cambio de correo en el Auth local para una comprobación de extremo a extremo.

## Visualizar desde Windows

Usa una copia local sin archivos de entorno para mantener el ensayo separado de la configuración existente. Los pasos reutilizan las dependencias ya instaladas y el laboratorio previamente preparado con la Etapa 6. Los [pasos para iniciar y comprobar el laboratorio](portal-paciente-etapa-3.md#visualizar-el-portal-en-el-laboratorio) identifican sus contenedores, enlaces de loopback y configuración publicable. Para esta etapa no se aplica SQL adicional.

```powershell
Set-Location '<ruta-local>\conecta-salud'
$web = Join-Path $env:TEMP 'conecta-portal-c1056b9fb9e540379701c52d76837a2d'
if (!(Test-Path -LiteralPath (Join-Path $web 'node_modules/vite/bin/vite.js')) -or
    (Get-ChildItem -LiteralPath $web -Force -File -Filter '.env*')) {
  throw 'Falta la copia web aislada o contiene archivos de entorno'
}
foreach ($carpeta in @('src','public')) {
  robocopy $carpeta (Join-Path $web $carpeta) /E /NFL /NDL /NJH /NJS /NP /XF '.env' '.env.*'
  if ($LASTEXITCODE -ge 8) { throw 'No se pudo actualizar la copia aislada' }
}
Get-ChildItem Env: | Where-Object Name -match '^(VITE_|SUPABASE)' |
  ForEach-Object { Remove-Item -LiteralPath ('Env:' + $_.Name) }
$env:VITE_SUPABASE_URL = 'http://127.0.0.1:55421'
$logLocal = Join-Path $env:TEMP 'conecta-salud-pruebas-v2/inicio-local-2.log'
$keys = @([regex]::Matches((Get-Content -Raw -LiteralPath $logLocal),'\bsb_publishable_[A-Za-z0-9_-]+\b') |
  ForEach-Object Value | Select-Object -Unique)
if ($keys.Count -ne 1) { throw 'Falta la clave publicable del laboratorio' }
$env:VITE_SUPABASE_PUBLISHABLE_KEY = $keys[0]
Set-Location -LiteralPath $web
node node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port 5177 --strictPort
```

Abre `http://127.0.0.1:5177/` para la portada y `http://127.0.0.1:5177/acceso-paciente` para el portal. Verifica el correo de una cuenta sintética mediante Mailpit en `http://127.0.0.1:55424`. La [guía del laboratorio](portal-paciente-etapa-3.md#visualizar-el-portal-en-el-laboratorio) contiene los comandos administrativos para vincularla y poblar proyecciones sintéticas. El cambio de correo por código de seis dígitos requiere la [plantilla de la Etapa 6](../supabase/templates/cambio-correo-portal.html) en la configuración del Auth local.

## Consideraciones para una futura PWA

Definir una experiencia de instalación con textos y activos propios, verificar áreas seguras y comportamiento con teclado en iOS y Android, y separar recursos públicos de datos privados. El diseño sin conexión debe mantener perfil, citas y avisos fuera de las cachés persistentes. La apertura de enlaces de futuras notificaciones debe volver a comprobar sesión, vínculo y autorización. Los permisos push y los consentimientos deben tratarse por canal y dispositivo.
