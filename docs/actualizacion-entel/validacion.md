# Registro de validación técnica del respaldo de origen

Este registro conserva las condiciones y los puertos del ensayo original. Los resultados de la copia independiente figuran en [Publicación académica](publicacion.md).

**13 de diciembre de 2026 · Windows, Node.js 26.13.1, npm 11.20.0, Edge 159.0.4402.55.** Se utilizaron identidades y citas ficticias en el laboratorio de Conecta Salud. PostgreSQL, Supabase Auth y PostgREST se ejecutaron en los contenedores locales del proyecto `conecta-salud-30-etapa2`.

| Ejecución | Resultado observado |
|---|---|
| `npm.cmd test` | Vitest ejecutó 111 pruebas en 14 archivos. Todas pasaron. Se incluyeron normalización y dígito K, rechazo de formatos inválidos, lectura de la plantilla, campos opcionales, horas de Excel, reasociación de columnas, libro inválido, catálogo de diez motivos, NSP con base sintética, denominador cero y base ausente. |
| `node node_modules/typescript/bin/tsc --noEmit` | Código de salida 0. |
| `npm.cmd run build` con `NITRO_PRESET=node-server` y configuración de laboratorio | Vite compiló el cliente y SSR. Nitro generó el servidor local. Vite informó de paquetes de cliente superiores a 500 kB tras minificación y del uso del complemento para resolución de rutas de TypeScript. |
| `scripts/conecta-salud-3.0-lab.ps1 -Accion iniciar` | Se aplicaron las migraciones 0016–0019 en PostgreSQL local. El lanzador cotejó los hashes de las migraciones anteriores antes de aplicar las nuevas. |
| `scripts/conecta-salud-3.0-lab.ps1 -Accion probar` | Pasaron las invariantes SQL de RLS y privilegios, el ensayo de seis cuentas con Auth y las comprobaciones de accesos por especialidad, revocación, concurrencia, identidad con dos roles, auditoría y separación de las constancias oficiales. |
| `node scripts/cs3-entel.test.mjs` | Pasaron la validación previa sin escrituras, dos citas propias, seis filas rechazadas en un lote, importación concurrente con la misma operación, reimportación sin cambios, actualización de hora y profesional, rechazo de cambio de titular y rechazo de referencia en otra especialidad. Se comprobó el historial y la conservación de una cita ausente en una carga posterior. |
| Mismo ensayo de API | Pasaron el acceso por identidad acreditada, el rechazo de RUT ajeno y el aislamiento entre pacientes. La API rechazó motivo omitido, nulo, vacío y ajeno al catálogo. Se comprobó reintento idempotente, rechazo tras cierre en la misma revisión, motivo visible por SOME, responsable, primera revisión, incremento de frecuencia y exclusión del denominador Entel del NSP. |
| `node scripts/cs3-entel-navegador.mjs` | Edge descargó el XLSX de la aplicación, rechazó un archivo ilegible, validó una copia ficticia del libro e importó sus tres filas. El ingreso devolvió un mensaje genérico con contraseñas inválidas. Dos avisos se enviaron con motivos distintos. SOME tomó y cerró uno sin cancelar. CAE mostró los motivos y Pareto para el periodo filtrado. Se guardaron cinco PNG de estas pantallas. |
| PWA en Edge | Un Service Worker controló la portada. CacheStorage contuvo únicamente rutas públicas bajo `/pwa/`. Al desconectar el contexto de navegador y navegar a `/cs3/paciente`, se obtuvo la página sin conexión con estado HTTP 503. |
| Comprobación de entradas HTTP | Portada y CAE respondieron HTTP 200 en el puerto 5197. El seguimiento de redirecciones de `/funcionarios`, `/paciente` y `/acceso-paciente?modo=registro` terminó en el portal correspondiente y conservó la opción de registro. |

## Lectura de la evidencia

La captura final del CAE registra **6 avisos simulados**, con 5 por transporte (83,3 %) y 1 laboral (16,7 %). La suma acumulada llega al 100 %. El ensayo conservó los registros de ejecuciones anteriores en el mismo laboratorio. El tiempo medio se expresa en horas con dos decimales y las revisiones inmediatas del ensayo se muestran como 0 h. El NSP figura sin base institucional. Las capturas corresponden al navegador local de la corrida y se encuentran en [evidencias](evidencias/).

La plantilla estática se verificó mediante lectura XLSX y en la interfaz de importación. Para que el recorrido sea repetible, el ensayo de navegador modifica en memoria las referencias y fechas de la copia que carga. El archivo descargable versionado conserva sus tres registros de ejemplo.

## Alcance pendiente

La prueba de PWA cubre caché y navegación offline en Edge de escritorio. Quedan pendientes la instalación nativa en dispositivos físicos, las pruebas con el archivo oficial de Entel, la validación de identidad por un canal institucional y la evaluación del indicador NSP con un consolidado real. Los resultados del dossier describen funcionamiento técnico del prototipo. Estimar una reducción de inasistencia exige medir una población elegible y un periodo de comparación definidos por el hospital.
