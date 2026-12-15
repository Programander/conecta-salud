# Conecta Salud 3.0 — importación Entel y avisos de inasistencia

**Informe técnico para el dossier académico · 13 de diciembre de 2026**
Ingeniería Civil Industrial, Universidad Católica del Norte. Propuesta para el CAE de Traumatología del Hospital San Pablo de Coquimbo. Fuente original del 13 de diciembre. La entrega independiente usa la etiqueta **v3.0-academica-entel**.

## Alcance y arquitectura

El funcionario SOME importa confirmaciones de asistencia prevista, el paciente comunica una posible inasistencia y la jefatura analiza la gestión de los avisos. Las pruebas y capturas corresponden a un escenario sintético. La constatación de una atención, la cancelación, la liberación y la reasignación requieren actuaciones hospitalarias diferenciadas.

La interfaz React de TanStack Start conserva las rutas `/cs3/paciente`, `/cs3/some` y `/cs3/cae`. Las entradas antiguas de paciente y funcionarios redirigen al portal correspondiente. Nitro sirve la PWA y el proxy local de Auth. Supabase Auth emite la sesión. PostgREST envía el JWT a funciones del esquema `cs3_api`, que comprueban la sesión activa, el vínculo o el permiso vigente por especialidad. PostgreSQL conserva los datos en `cs3_private` con RLS. La caché de la PWA contiene los recursos públicos para la pantalla sin conexión. La atención clínica, las prioridades y la agenda hospitalaria son responsabilidad del establecimiento.

```mermaid
flowchart TD
 A[Excel de confirmaciones] --> B[SOME selecciona especialidad y asocia columnas]
 B --> C[Validación transaccional y vista previa]
 C --> D[SOME confirma]
 D --> E[Citas confirmadas y registro de importación]
 E --> F[Cuenta Supabase con identidad acreditada]
 F --> G[Paciente ingresa con RUT y contraseña]
 G --> H[Consulta de citas propias]
 H --> I[Aviso con motivo y revisión de la cita]
 I --> J[SOME toma el aviso]
 J --> K[Cierre sin cancelación]
 J --> L[Registro de cancelación oficial]
 L --> M[Constancia de liberación]
 M --> N[Constancia de reasignación]
 N --> O[Constancia de atención efectiva]
 I --> P[Agregados por motivo para CAE]
 O --> P
 Q[Consolidado institucional del periodo] --> R[Indicador NSP]
```

## Importar un archivo

En SOME, seleccionar la especialidad y **Carga de pacientes**. Descargar la plantilla, abrir un XLSX y asociar sus encabezados. La primera hoja contiene los encabezados en la fila 1 y una cita por fila. La interfaz admite hasta 500 filas, 60 columnas y 2 MB. La asociación se puede cambiar en cada carga. El navegador lee el libro en memoria y envía las columnas asociadas al servidor local. La aplicación persiste los registros aceptados y el resultado por número de fila.

**Validar filas** ensaya las mismas operaciones de base de datos que la confirmación y revierte las escrituras antes de devolver la vista previa. Al **Confirmar importación**, el servidor vuelve a validar y conserva las filas válidas, junto con los motivos de rechazo de las demás. El historial indica el instante, funcionario y cuatro cantidades que suman el total de filas. Una fila aceptada crea una cita, una actualizada modifica datos, una sin cambios coincide con el registro vigente y una rechazada queda fuera de la carga.

| Columna asociable | Regla |
|---|---|
| RUT | Obligatoria. Formato normalizado y dígito verificador módulo 11. |
| Identificador de cita | Obligatoria. Referencia estable del proveedor, de 1 a 80 letras ASCII, dígitos, guiones o guiones bajos, comenzando con letra o dígito. |
| Fecha y hora | Obligatorias. Se interpretan en America/Santiago. Se admiten fechas y horas de Excel, fecha textual ISO o DD/MM/AAAA y hora HH:mm. Las horas ambiguas o inexistentes requieren conciliación. |
| Estado de confirmación | Obligatoria. El laboratorio reconoce «confirmada», «confirmado», «sí» y «si» sin distinción de mayúsculas. Otros valores requieren revisión. |
| Especialidad | Si se informa, debe coincidir con la seleccionada por SOME. Cuando falta, SOME asigna explícitamente el ámbito al seleccionar la especialidad del lote. |
| Nombre, teléfono, correo, comuna, profesional | Opcionales. Las celdas vacías conservan un valor anterior si existe. El correo y teléfono informados se validan. El contacto importado carece por sí solo de autorización para autenticar o enviar mensajes. |

La confirmación de Entel expresa intención de asistir. Un lugar o instante de confirmación desconocidos quedan nulos. Toda cita conserva un UUID propio, aunque comparta RUT con otras. Las referencias repetidas dentro del libro se rechazan en todas sus apariciones. Un cambio de titular o un conflicto con otra especialidad requiere conciliación. La referencia institucional coincidente de otro origen dentro de la especialidad se deriva a revisión. Con referencias distintas entre el hospital y Entel, la conciliación de identidades y citas requiere una correspondencia institucional validada.

Las cargas están serializadas en el laboratorio. Reintentar una confirmación con el mismo identificador de operación devuelve el comprobante original. Reimportar las mismas filas como otra operación conserva las citas. Un cambio de fecha u hora crea una revisión de la cita confirmada. Los datos omitidos de otras citas permanecen en la base. La clave compartida y el tamaño de lote están dimensionados para la presentación académica.

## Identidad y habilitación

El ingreso por RUT requiere contraseña de Supabase. La simulación local convierte el RUT normalizado a un alias de Auth bajo `example.test`. El servidor comprueba que la cuenta tiene sesión activa, vínculo acreditado para ese mismo RUT y al menos una cita importada. Concede acceso a las citas de esa identidad. El permiso vuelve a comprobarse al leer o avisar por una cita. La interfaz da el mismo mensaje al rechazar credenciales para un RUT válido existente o desconocido. Un error de dígito verificador se comunica antes de consultar el servidor.

La importación puede preceder a la acreditación. El operador conserva las credenciales de las dos personas de la plantilla en el directorio privado del laboratorio. Para otra identidad **ficticia** ya importada y contrastada por el operador, ejecutar `node scripts/cs3-pacientes-entel.mjs --acreditar RUT`, sustituyendo RUT por su forma normalizada. Las cuentas anteriores conservan el acceso con correo, las invitaciones y el vínculo por citación.

Para un piloto, el hospital debería contrastar la identidad con su padrón y un contacto previamente autorizado. Un servicio restringido podría iniciar la verificación con una respuesta indistinguible para cualquier RUT válido, aplicar límites de intentos y enviar un desafío breve de un solo uso por ese canal. Tras verificarlo, el operador o servicio autorizado vincularía el UUID de Auth con la identidad institucional y registraría el método y la fecha. Deben definirse recuperación, revocación, caducidad y atención presencial cuando el canal resulte inaccesible. La activación automática de correo y los alias de este laboratorio son exclusivos de la demostración.

## Catálogo y bandeja SOME

| Identificador | Etiqueta visible |
|---|---|
| transporte | Problemas de transporte o traslado |
| laboral | Motivos laborales |
| academico | Motivos académicos |
| personal | Motivos personales o familiares |
| salud | Problemas de salud |
| horario | Incompatibilidad de horario |
| otra_atencion | Ya recibió atención por otra vía |
| no_requiere | No requiere actualmente la atención |
| otro | Otro motivo |
| reservado | Prefiero no indicar el motivo |

El paciente elige un único motivo. «Otro motivo» también se registra como categoría cerrada. La interfaz, la RPC y la clave foránea del catálogo validan la selección. Los avisos anteriores conservan su motivo desconocido como dato histórico. Cada aviso nuevo corresponde a una única cita y revisión, incluso si SOME ya cerró su gestión. **Avisos de inasistencia** muestra paciente, referencia, hora de la cita, motivo, recepción, anticipación, estado, primera revisión, funcionario y resolución. El enlace de gestión lleva a las acciones de esa cita. Las actuaciones de SOME conservan la auditoría existente.

## Diccionario de datos

| Entidad en cs3_private | Campos y significado |
|---|---|
| padron_entel | RUT canónico único, UUID único de identidad de paciente. |
| fichas_entel | Cita, nombre, teléfono, correo, comuna y profesional opcionales por citación, instante de registro del origen. |
| cargas_entel | Operación UUID, ámbito, UUID del funcionario, fecha, huella del contenido para reintentos, contadores y resultado por fila. |
| citaciones / revisiones | Titular, fuente, ámbito, referencia y número de revisión. Estado oficial, calidad, fecha programada, procedencia y actor de la revisión. |
| vinculos / accesos | Verificación de la identidad de la cuenta y autorización individual sobre cada cita. La importación nunca acredita por sí sola una cuenta. |
| motivos / solicitudes | Código y etiqueta del catálogo. Cada aviso incluye cita, revisión, cuenta, clave de operación, motivo, clase, recepción, estado y primera revisión. |
| resoluciones / auditoria | Resultado de la gestión, actor y fecha. La primera revisión y la resolución pueden realizarse en momentos distintos. |
| liberaciones / reasignaciones / constancias_atencion | Cada constancia tiene actor e instante. La última constancia de atención determina si se recuperó el cupo con atención efectiva. |
| base_nsp | Especialidad, periodo inclusivo, citas elegibles, inasistencias y procedencia del consolidado. Solo el custodio de la base puede incorporar un consolidado. |

Las migraciones 0016 a 0019 extienden las quince migraciones del laboratorio. En `src/lib/conecta-salud-3.0/entel.ts` se encuentran la normalización, la proyección de columnas y los contratos de respuesta. Los componentes `CargaEntel` y `EstadisticasAvisos` consumen las RPC según el rol.

## Indicadores

Los avisos se agrupan por especialidad y fecha programada de la **revisión avisada**, con límites de día de Santiago. Los indicadores de cupos del panel existente se calculan sobre las citas vigentes en el periodo de atención. Una reprogramación puede situar esas dos revisiones en periodos distintos.

| Indicador | Fórmula e interpretación |
|---|---|
| Total y frecuencia absoluta | Conteo de avisos del periodo y conteo por motivo. Los históricos sin motivo tienen una fila propia si existen. |
| Frecuencia relativa y porcentaje | Conteo por motivo / total. El porcentaje multiplica por 100. |
| Pareto | Barras en orden descendente de frecuencia y curva de suma acumulada / total × 100. El número del eje identifica el motivo en la tabla. |
| Avisos oportunos | Avisos recibidos con al menos 72 horas de anticipación / avisos del periodo × 100. |
| Anticipación | Fecha y hora programada de la revisión avisada menos el instante de recepción, en horas. |
| Primera revisión | Promedio de las horas transcurridas entre la recepción y la primera toma por SOME entre los avisos con ambas marcas. El panel anterior conserva también el tiempo hasta resolución. |
| Cupos reasignados | Liberaciones con una reasignación registrada. |
| Recuperación con atención efectiva | Reasignaciones cuya última constancia acredita atención realizada. |
| NSP institucional | Inasistencias constatadas / citas programadas elegibles × 100, usando el consolidado que coincide exactamente con especialidad y periodo. Con denominador cero se muestra «Sin datos». |

Las frecuencias relativas requieren avisos en el periodo. La plataforma informa la ausencia de base institucional cuando corresponde. El Excel de confirmaciones deja fuera a personas que nunca confirmaron y no puede proporcionar el denominador general del NSP.

## Instalación y revisión local

En Windows, usar Node.js con npm, Docker Desktop con contenedores Linux y Microsoft Edge para el recorrido automatizado. El laboratorio verifica el volumen de Conecta Salud y los hashes de migraciones previas. En una instalación nueva se requieren las imágenes declaradas en `supabase/conecta-salud-3.0/compose.yaml`. Una instalación existente debe conservar su volumen y configuración privada. Desde la raíz del proyecto, ejecutar en PowerShell.

```powershell
npm.cmd ci
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/cs3-academica.ps1
```

La portada académica está en [127.0.0.1, puerto 5297](http://127.0.0.1:5297/). Las rutas de [paciente](http://127.0.0.1:5297/cs3/paciente), [SOME](http://127.0.0.1:5297/cs3/some) y [jefatura CAE](http://127.0.0.1:5297/cs3/cae) comparten origen. El presentador puede consultar los accesos de funcionarios mediante `scripts/cs3-demo.ps1 -Accion accesos` en su consola privada. Para la plantilla usar el funcionario **some-b**, de Traumatología, y la cuenta **jefatura**. Los accesos ficticios por RUT están en `%TEMP%\conecta-salud-academica\accesos-entel.json`, fuera del repositorio. Al arrancar un laboratorio nuevo, el primer ingreso por RUT requiere confirmar la importación desde SOME.

La plantilla contiene dos citas para el primer paciente y una para el segundo. Las fechas de la plantilla son de enero de 2027. Para una presentación posterior se pueden cambiar a fechas futuras. El ensayo de navegador actualiza fechas y referencias de una copia en memoria para repetir el proceso.

## Verificación y evidencias

Los resultados de ejecución, alcance de cada prueba y limitaciones están en el [registro de validación](validacion.md). La [plantilla descargable](../../public/plantilla-entel-ficticia.xlsx) forma parte del código versionado.

| Captura del laboratorio | Qué muestra |
|---|---|
| [Carga y vista previa](evidencias/01-carga-validada.png) | Encabezados asociados y validación de tres citas ficticias. |
| [Ingreso del paciente](evidencias/02-acceso-rut.png) | Identificador RUT y formulario de autenticación. |
| [Selección de motivo](evidencias/03-seleccion-motivo.png) | Cita importada, motivo elegido y aviso pendiente de envío. |
| [Revisión por SOME](evidencias/04-revision-some.png) | Primera revisión, responsable, anticipación y cierre sin cancelación. |
| [Panel de jefatura](evidencias/05-estadisticas-cae.png) | Distribución, barras, Pareto y disponibilidad del NSP. |

## Restricciones y pendientes institucionales

Falta acordar con Entel el formato real, la estabilidad y correspondencia del identificador, los valores de confirmación y la conciliación de excepciones. El hospital debe autorizar el canal de acreditación, las reglas de elegibilidad para el NSP, el plazo de aviso oportuno, la retención, el acceso a estadísticas de grupos pequeños y los procedimientos operativos. La demostración funciona con datos ficticios y sin conexión a la agenda oficial. La instalación nativa en dispositivos físicos y la evaluación de accesibilidad con usuarios continúan pendientes.

El [manifiesto original](manifiesto-entel-v1.0.json) identifica la instantánea de origen. El [registro de publicación](publicacion.md) documenta la creación de esta copia, los cambios y su verificación. La etiqueta **v3.0-academica-entel** resuelve el commit de entrega en el repositorio independiente.
