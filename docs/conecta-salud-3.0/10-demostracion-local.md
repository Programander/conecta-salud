# Conecta Salud 3.0 · Reunión del 7 de diciembre

La demostración empieza después de la confirmación hospitalaria. Las cuentas, las referencias y las especialidades pertenecen a un laboratorio sintético. Auth, las solicitudes, las constancias, la bandeja y las estadísticas utilizan el mismo PostgreSQL local en el navegador y en la aplicación instalada.

## Preparar el equipo

Abrir Docker Desktop y esperar al motor Linux. Desde PowerShell, en la raíz del proyecto, ejecutar:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/cs3-demo.ps1 -Accion iniciar
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/cs3-demo.ps1 -Accion estado
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/cs3-demo.ps1 -Accion accesos
```

El inicio comprueba el volumen existente y el historial SHA-256. Arranca Auth y REST en loopback y utiliza las imágenes y dependencias instaladas. La comprobación muestra servicios y migraciones. La última orden muestra las seis cuentas desechables en la consola del presentador. El archivo de accesos se encuentra en `%TEMP%\conecta-salud-academica\accesos-demo.json`. Mantener la consola de accesos fuera de la proyección.

| Módulo | Dirección en el equipo de la reunión |
| --- | --- |
| Portada e instalación | http://127.0.0.1:5283/ |
| Paciente e invitaciones | http://127.0.0.1:5283/cs3/paciente |
| SOME | http://127.0.0.1:5283/cs3/some |
| Jefatura CAE | http://127.0.0.1:5283/cs3/cae |

Usar pestañas separadas por rol, abiertas directamente desde la barra de direcciones. En Edge, abrir la portada y elegir **Instalar** en el control de la página o en el menú de aplicaciones del navegador. Abrir desde Aplicaciones, ingresar y cerrar la sesión al terminar. Los enlaces oficiales requieren Internet.

## Cuentas y reinicio

| Alias | Recorrido |
| --- | --- |
| paciente-a | Cita a 120 horas. Tiene además una citación a 168 horas pendiente de invitación. |
| paciente-b | Cita a 36 horas, elegible para solicitud especial. |
| paciente-c | Cita a 144 horas en otra especialidad. |
| some | Medicina interna, pacientes A y B, emisión de invitaciones y recuperación. |
| some-b | Traumatología y paciente C. |
| jefatura | Agregados de ambas especialidades. |

Para repetir desde cero, cerrar las sesiones y ejecutar `scripts/cs3-demo.ps1 -Accion nuevo-escenario` mediante PowerShell con los mismos parámetros de ejecución indicados arriba. Se generan nuevas cuentas, ámbitos, fechas y referencias. Las cuentas nuevas ven exclusivamente el nuevo escenario en sus módulos operativos. El procedimiento conserva las generaciones anteriores y los demás laboratorios. Volver a consultar los accesos.

Para mostrar un registro desde cero, SOME puede registrar una cita para **Registro nuevo**. La persona abre la invitación y crea una cuenta `@example.test`. El operador del equipo contrasta la identidad sintética y ejecuta `scripts/cs3-demo.ps1 -Accion acreditar -Correo ejemplo@example.test`, sustituyendo el correo por el del ensayo. Se admite una cuenta para esa identidad en cada generación. La acreditación y el canje son operaciones distintas. El paciente regresa al enlace y elige **Aceptar invitación**. La autorización se limita a esa citación. La reemisión invalida el enlace anterior y el vencimiento se limita a 24 horas o al inicio de la cita, lo que ocurra antes.

## Guion de diez minutos

| Tiempo | Qué mostrar |
| --- | --- |
| 0–1 min | Portada. Explicar que el hospital ya confirmó la citación y que todas las actuaciones oficiales se simulan. |
| 1–3 min | En SOME, elegir una citación pendiente de incorporación, generar el enlace individual y copiarlo. Abrirlo en la pestaña de paciente A, ingresar y aceptar. Para demostrar el registro manual, usar **Paciente A**, una referencia nueva, confirmación anterior a la hora actual y una atención futura. |
| 3–4 min | En el calendario, mostrar especialidad, lugar y plazo. Descargar el ICS y enviar la solicitud oportuna. Señalar el estado pendiente. |
| 4–6 min | En SOME, actualizar la página si es necesario. Tomar la solicitud, registrar la cancelación oficial simulada, confirmar liberación y registrar reasignación. Mostrar el historial. |
| 6–7 min | Volver al paciente, actualizar y leer el agradecimiento. Comparar con el paciente B y su solicitud especial. |
| 7–8 min | Abrir CAE. Seleccionar la especialidad y distinguir reasignación de atención efectiva. |
| 8–9 min | Mostrar instalación y pantalla móvil. Revisar el próximo recordatorio y la preferencia de previsualización. |
| 9–10 min | Pedir retroalimentación sobre referencia oficial, verificación de identidad, responsables de conciliación, plazos SOME y significado de los indicadores. |

## Datos y límites del prototipo

- El servidor decide la clase de solicitud bajo bloqueo, incluyendo 72 horas exactas como oportunas. Al comenzar la cita, el paciente debe usar los canales del establecimiento.
- El agradecimiento se inserta dentro de la transacción de reasignación y se deduplica por liberación y destinatario. La redacción depende de la clase de la solicitud.
- Los recordatorios internos se materializan al consultar la bandeja. Se prevé un aviso 96 horas antes de la cita y otro 24 horas antes. Las revisiones canceladas o sustituidas quedan excluidas. El push se previsualiza en pantalla. La demostración funciona sin correo, SMS ni servicios de entrega externos.
- El ICS descargado contiene un título genérico, fecha, identificador opaco y revisión. Una copia que se importe en otra aplicación queda bajo control de esa aplicación.
- Los indicadores usan la especialidad y el inicio de la revisión vigente, desde hace 30 días hasta los próximos 180. Las invitaciones incluyen reemisiones. Los incorporados son cuentas distintas con acceso a citas de esa cohorte. Las solicitudes oportunas y especiales incluyen las recibidas. Las cancelaciones oportunas exigen resolución oficial registrada. La tasa divide reasignaciones por liberaciones de la cohorte. Con cero liberaciones se muestra «Sin datos». Las atenciones realizadas requieren una constancia independiente.
- Para un piloto siguen pendientes identidad institucional, textos y canales aprobados, tratamiento de correcciones, retención y protección de agregados con pocos casos. La confirmación automática de correo y el aprovisionamiento SQL se limitan al laboratorio.

## Repetir la validación

### Archivos de la demostración

| Área | Archivos |
| --- | --- |
| Base y autorización | `supabase/conecta-salud-3.0/migrations/0004_incorporacion.sql`, `0005_destinatarios.sql`, `0006_recordatorios.sql`, `0007_incorporados_some.sql`, `0008_proyecciones_paciente.sql` y `tests/invariantes.sql`. En `.gitattributes` se fijan los finales de línea para que los SHA-256 se conserven en Windows. |
| Web | `src/routes/index.tsx`, `cs3.paciente.tsx`, `cs3.some.tsx`, `cs3.cae.tsx`, `cs3-auth.$accion.ts`, el árbol generado `src/routeTree.gen.ts`, `src/styles.css`, los componentes `PortalCs3.tsx` y `PanelesCs3.tsx` y el adaptador `src/lib/conecta-salud-3.0/api.ts`. |
| Laboratorio y ensayos | `scripts/cs3-demo.ps1`, `cs3-escenario.mjs`, `cs3-aceptacion.mjs`, `conecta-salud-3.0-lab.ps1`, `conecta-salud-3.0-lab.test.mjs`, `scripts/pwa/trabajador.js`, `src/test/app-routing.test.tsx` y `src/lib/conecta-salud-3.0/calendario.test.ts`. |
| Presentación | El plan 07 enlaza esta guía. La carpeta `capturas/` contiene siete imágenes y el recorrido en WebM. |

El ensayo de la reunión pasó en Edge con Auth y PostgreSQL reales del laboratorio. Se comprobó el flujo desde el registro SOME hasta los indicadores, la descarga ICS, el registro de una cuenta sin citas, la acreditación por SQL, la solicitud especial y el cierre de sesión. El ensayo móvil y la caída de un origen de prueba verificaron la caché pública y la pantalla offline. La instalación nativa en el escritorio queda pendiente de comprobación interactiva en Edge.

Las 91 pruebas Vitest y 10 verificaciones con transporte simulado pasaron, además de TypeScript y la compilación Node. La suite SQL y el arnés Auth/REST pasaron con ocho migraciones aplicadas, incluidas las proyecciones que separan la vista personal de las atribuciones SOME de una cuenta con dos roles. La [galería de capturas](capturas/) y la [grabación local del recorrido](capturas/recorrido.webm) están disponibles sin conexión.

La copia independiente de Etapa 2 contiene el historial base y los 19 archivos originales en `../conecta-salud-3.0-respaldo-etapa2-20261206` desde la raíz del proyecto. La etiqueta anotada `recuperacion/conecta-salud-3.0-etapa2-20261206` apunta a `b363e92`. Durante la validación se recuperó la configuración de Compose a una copia con acceso limitado al usuario, en `%LOCALAPPDATA%\ConectaSalud\LaboratorioAcademico`. El lanzador la admite cuando falta el archivo temporal original.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion probar
node scripts/cs3-aceptacion.mjs
```

Ejecutar el recorrido Edge con un escenario nuevo y la web iniciada. El ensayo registra operaciones reales en los fixtures y guarda sus capturas en la carpeta `capturas` junto a esta guía. Generar otra cohorte antes de la reunión si se desea empezar con todos los casos abiertos. El portal web utiliza Auth del laboratorio a través de una ruta de mismo origen y REST local con el JWT del usuario. Las políticas de PostgreSQL determinan el acceso.
