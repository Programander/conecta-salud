# Registro de publicación académica

**14 de diciembre de 2026 · Conecta Salud 3.0 · Universidad Católica del Norte**

## Cadena de procedencia

| Elemento | Identificación |
| --- | --- |
| Respaldo de entrada | `conecta-salud-3.0-entel-v1.0.zip` · 4 125 879 bytes |
| SHA-256 del ZIP | `f84c09aac4bb2446115271acf3efd63d88864bdc7426fc15569bb1b2a1ae4c4f` |
| Commit de origen | `3bcba527bb4cbe8b3d3051d8a69cd001c25c3602` en `academica/carga-entel-rut` |
| Etiqueta de origen | `academica-entel-v1.0` |
| Evidencia de origen | [Manifiesto original sin cambios](manifiesto-entel-v1.0.json) |
| Commit de publicación | [Primer commit de la entrega](https://github.com/Programander/conecta-salud/commits/v3.0-academica-entel/), raíz del repositorio independiente |
| Etiqueta de entrega | [v3.0-academica-entel](https://github.com/Programander/conecta-salud/tree/v3.0-academica-entel) |

Se comprobó el SHA-256 antes de extraer. Las 275 rutas y los identificadores Git del contenido extraído coincidieron con el árbol del commit de origen. La extracción se hizo en un directorio independiente. Se inició Git sin importar objetos, ramas, etiquetas ni remotos anteriores. El ZIP queda fuera de la entrega. El manifiesto describe únicamente la entrada, antes de las adaptaciones.

Para identificar inequívocamente el commit nuevo, ejecute `git rev-parse 'v3.0-academica-entel^{commit}'`. La etiqueta anotada tiene su propio identificador de objeto. Con `git rev-list --parents -n 1 v3.0-academica-entel` se obtiene solo el hash del commit raíz, sin padres.

## Adaptaciones de la copia

- **Supabase**. En `supabase/config.toml` el nombre local es `conecta-salud-academica`. El verificador de staging usa el ejemplo `conecta-salud-ejemplo.example.invalid`, cinco UUID ficticios consecutivos con terminaciones 001 a 005 y transporte simulado. Se retiró la ejecución con credenciales remotas. El lanzador PowerShell ejecuta las pruebas del contrato y permite filtrar la validación de configuración.
- **Aislamiento del laboratorio**. El proyecto Compose y el directorio temporal utilizan `conecta-salud-academica`. Se cambiaron los identificadores locales `Laboratorio30` a `LaboratorioAcademico` y `cs3-local` a `cs3-academica`. Auth pasó de 56425 a 57425, PostgREST de 56421 a 57421, la aplicación de 5197 a 5297 y la demostración secundaria de 5183 a 5283. Se actualizaron las comprobaciones de origen, los scripts y las guías correspondientes.
- **Evidencias**. Las capturas nuevas se guardan en las subcarpetas `evidencias` y `capturas-rediseno` de `%TEMP%\conecta-salud-academica`. Se mantuvieron los archivos gráficos del respaldo. Las guías usan ejemplos de rutas sin el usuario local. Para los scripts y las guías de la versión 2.0 se sustituyó el nombre del laboratorio anterior por `conecta-salud-pruebas-v2`.
- **Editor e historial**. Se excluyó `.lovable/project.json` y se trasladó el plan a [docs/plan-original-de-desarrollo.md](../plan-original-de-desarrollo.md) sin alterar su contenido. Se adaptaron las instrucciones de colaboración y se ampliaron las exclusiones de Git para archivos de entorno, certificados, bases, accesos, exportaciones, libros de cálculo y respaldos. El único libro incluido es la [plantilla ficticia](../../public/plantilla-entel-ficticia.xlsx).
- **Documentación**. Se redactó el [README](../../README.md), se actualizó el [informe](informe-tecnico.md), se identificó la [validación del 13 de diciembre](validacion.md) como antecedente y se añadieron el manifiesto y este registro. Las referencias a puertos anteriores en la validación histórica describen aquella ejecución.

## Pruebas en la copia independiente

| Comprobación | Resultado del 14 de diciembre |
| --- | --- |
| Dependencias, TypeScript y compilación | Instalación con el archivo de bloqueo de npm, control de tipos y compilación Vite/Nitro correctos. Queda un aviso de tamaño de paquetes del cliente superior a 500 kB. |
| Pruebas automatizadas | Vitest 111/111 en 14 archivos. Verificador de autenticación 6/6 con respuestas simuladas. |
| Laboratorio nuevo | 19 migraciones aplicadas en un volumen independiente. Pruebas de roles, sesiones, revocación, concurrencia, auditoría y recuperación de horas superadas. |
| Seguridad por fila | RLS activa en las 31 tablas de `cs3_private`. Sin acceso directo anónimo a esas tablas ni escritura directa del rol autenticado. Las consultas sin sesión devolvieron cero citas y cero avisos. |
| Carga y avisos | Pruebas de filas inválidas, reimportación, actualización, aislamiento entre pacientes y rechazo de avisos con motivo vacío o inválido superadas. |
| Edge | Se comprobó el rechazo de un libro corrupto, la carga de la plantilla, el acceso con RUT, el envío de avisos, el cierre en SOME, el Pareto de jefatura y la pantalla sin conexión de la PWA. |

Se revisaron los archivos de entrega, las referencias de configuración, el contenido del libro y el material gráfico. Las grabaciones se revisaron por muestreo. En el laboratorio solo se utilizaron cuentas y citas sintéticas. No se cargaron consolidados institucionales. Los resultados describen este montaje local y no certifican el estado de instalaciones externas. Las [cinco capturas del informe](evidencias/) pertenecen al respaldo original.

## Inventario de diferencias con el ZIP

Las rutas corresponden a la raíz del repositorio. Las migraciones, la plantilla y el material gráfico se conservaron sin cambios.

### Rutas modificadas (38)

- `.gitignore`
- `AGENTS.md`
- `README.md`
- `docs/actualizacion-entel/informe-tecnico.md`
- `docs/actualizacion-entel/validacion.md`
- `docs/conecta-salud-3.0/09-etapa-2-datos-y-seguridad.md`
- `docs/conecta-salud-3.0/10-demostracion-local.md`
- `docs/conecta-salud-3.0/11-guion-rediseno.md`
- `docs/conecta-salud-3.0/12-verificacion-rediseno.md`
- `docs/notificaciones-etapa-5a.md`
- `docs/portal-paciente-etapa-3.md`
- `docs/redisenio-etapa-7.md`
- `docs/respuestas-citas-etapa-4.md`
- `docs/validacion-local-etapa-2b-2.md`
- `scripts/conecta-salud-3.0-lab.ps1`
- `scripts/conecta-salud-3.0-lab.test.mjs`
- `scripts/contactos-etapa6.mjs`
- `scripts/cs3-academica.ps1`
- `scripts/cs3-aceptacion.mjs`
- `scripts/cs3-agenda.test.mjs`
- `scripts/cs3-demo.ps1`
- `scripts/cs3-entel-navegador.mjs`
- `scripts/cs3-entel.test.mjs`
- `scripts/cs3-escenario.mjs`
- `scripts/cs3-iniciar-recordatorios.ps1`
- `scripts/cs3-pacientes-entel.mjs`
- `scripts/cs3-recordatorios.mjs`
- `scripts/cs3-recuperacion.test.mjs`
- `scripts/cs3-recuperar.mjs`
- `scripts/notificaciones-etapa5a.mjs`
- `scripts/pwa/trabajador.js`
- `scripts/verificar-auth-staging.mjs`
- `scripts/verificar-auth-staging.ps1`
- `scripts/verificar-auth-staging.test.mjs`
- `src/lib/conecta-salud-3.0/api.ts`
- `src/routes/cs3-auth.$accion.ts`
- `supabase/conecta-salud-3.0/compose.yaml`
- `supabase/config.toml`

### Rutas de origen ausentes en la entrega (2)

- `.lovable/plan/conecta-salud-de-maqueta-a-aplicación-funcional-2026-11-12.md`
- `.lovable/project.json`

### Rutas nuevas (3)

- `docs/actualizacion-entel/manifiesto-entel-v1.0.json`
- `docs/actualizacion-entel/publicacion.md`
- `docs/plan-original-de-desarrollo.md`
