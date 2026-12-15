# Conecta Salud · Arquitectura del portal del paciente

## Alcance de la etapa 1

El nuevo módulo define los contratos de lectura y las reglas de respuesta a citas. La interfaz existente continúa como demostración. Las futuras interfaces web responsiva y PWA utilizarán la misma autenticación y el mismo contrato de datos. El proyecto aún carece de integración hospitalaria autorizada y de un adaptador real para este módulo.

```mermaid
flowchart TD
    DEMO["Web demo actual"] --> STORE["Store de agenda demo"]
    TEST["Pruebas unitarias"] --> FIX["Adaptador de fixtures sintéticos"]
    FIX --> PORT["AccesoPortalPaciente"]
    PORT --> CONTRACT["Contratos TypeScript y validación Zod"]
    TEST --> RULE["Ventana de respuesta y hora de Santiago"]
    RULE --> CONTRACT
    WEB["Portal web y PWA futuros"] -.-> PORT
    PORT -.-> ADAPTER["Futuro adaptador Supabase con sesión autenticada"]
    ADAPTER -.-> DB["Futura proyección por ficha, RLS y respuestas"]
    SOURCE["Fuente hospitalaria sujeta a autorización"] -.-> DB
```

Las flechas punteadas representan componentes o conexiones futuras. La proyección por ficha contiene solo los datos necesarios para el portal.

## Contratos públicos

Los esquemas estrictos de [contratos.ts](../src/lib/portal-paciente/contratos.ts) validan los datos en el límite de acceso y generan los tipos TypeScript a partir de la misma definición.

| Contrato | Contenido y estados |
| --- | --- |
| `CuentaPaciente` | UUID estable y fecha de creación. |
| `VinculacionPaciente` | `sin_vincular`, `pendiente`, `verificada` o `revocada`. Solo el estado verificado devuelve el ID opaco de ficha. |
| `DatosContacto` | Correo y teléfono opcionales. Cada canal puede estar `sin_verificar`, `pendiente` o `verificado` con fecha de verificación. El teléfono lleva prefijo internacional y dígitos. |
| `SolicitudEspera` | UUID, especialidad, establecimiento, última actualización y estado hospitalario `en_espera`, `cita_asignada`, `atendida` o `cerrada`. |
| `CitaHospitalaria` | UUID estable, revisión, especialidad, establecimiento, inicio y ventana opcional. Estado hospitalario `asignada`, `cancelada` o `realizada`. |
| `RespuestaCita` | ID y revisión de cita, acción `confirmada` o `inasistencia_informada` y fecha de registro. La falta de un registro para la revisión actual representa una cita sin respuesta. |
| `Notificacion` | UUID, tipo `aviso` o `recordatorio`, título, mensaje, fecha de publicación y estado de bandeja `disponible`, `leida` o `archivada`. Estos estados describen la bandeja del portal. |
| `PreferenciasComunicacion` | Indicadores de preferencia para correo, SMS y push. Una preferencia activa por sí sola no habilita un envío. |

El contrato omite diagnósticos, prioridades clínicas, posiciones estimadas y referencias externas del hospital. Los estados en español son un vocabulario propuesto para el portal. Su correspondencia con los estados de una fuente autorizada queda pendiente. Los UUID de los fixtures son fijos y sus correos usan el dominio reservado `example.invalid`.

## Dependencias y reglas de respuesta

- [AccesoPortalPaciente](../src/lib/portal-paciente/acceso-datos.ts) expone `obtenerPortal()` para el contexto de una sola cuenta. Devuelve su vista o `null` cuando no hay cuenta disponible. Las fallas de validación o acceso deben propagarse. Un futuro adaptador deberá obtener la cuenta de la sesión autenticada. El ID seleccionable de la fábrica de fixtures solo sirve para pruebas.
- Las cuentas pendientes, sin vínculo o con vínculo revocado pueden consultar sus propios contactos y preferencias. Las listas de citas, solicitudes, respuestas y notificaciones quedan vacías. El validador detecta inconsistencias del contenido y el adaptador sintético selecciona el fixture por cuenta. La autorización real requiere RLS y verificación de sesión en la infraestructura.
- Los instantes aceptan ISO 8601 con segundos, zona explícita y hasta tres decimales. La ventana se compara por instante y se presenta con la zona IANA `America/Santiago`. La apertura es inclusiva y el cierre exclusivo. El cierre puede coincidir con el inicio de la cita. Las citas canceladas, realizadas o sin ventana quedan fuera del flujo de respuesta.
- Las ventanas de los fixtures son ilustrativas. Cada cita declara sus límites y el módulo no fija un plazo institucional. Los estados hospitalarios y la revisión de una cita provienen de la proyección. El servidor futuro debe volver a comprobar el reloj, el vínculo, la revisión y la ventana al registrar cualquier respuesta.
- Una respuesta pertenece al par de cita y revisión. Las respuestas a revisiones anteriores quedan como historial. Si la hora cambia, la fuente debe incrementar la revisión y conservar el ID cuando siga siendo la misma cita. Confirmar o informar inasistencia registra la intención del paciente en una entidad propia y deja intacta la cita asignada.

## Propuesta de esquema PostgreSQL

Este diseño describe tablas, claves y restricciones para una etapa posterior.

| Tabla propuesta | Columnas y restricciones principales |
| --- | --- |
| `cuentas_paciente` | `id uuid` como PK y FK a `auth.users`, `creada_en timestamptz(3)`. |
| `fichas_portal` | `id uuid` opaco como PK. La correlación con un identificador de origen se mantiene en un esquema privado. |
| `vinculaciones_paciente` | Cuenta y ficha como FKs, estado, fechas de solicitud, verificación o revocación. Restricciones según estado y unicidad parcial para un vínculo verificado por cuenta y por ficha en el alcance inicial. |
| `contactos_paciente` | Cuenta como FK, canal, valor, estado y `verificado_en`. Una fila por cuenta y canal. Un cambio de valor requiere una nueva verificación. |
| `solicitudes_espera_portal` | UUID, ficha como FK, especialidad, establecimiento, estado hospitalario y `actualizada_en timestamptz(3)`. |
| `citas_hospitalarias_portal` | UUID, ficha como FK, revisión positiva, especialidad, establecimiento, inicio, estado hospitalario, apertura y cierre. Ambos extremos de ventana son nulos o satisfacen apertura < cierre ≤ inicio. |
| `respuestas_citas_paciente` | Cuenta y cita como FKs, revisión de cita, estado y `registrada_en timestamptz(3)`. Unicidad por cuenta, cita y revisión. |
| `notificaciones_portal` | UUID, ficha como FK, tipo, título, mensaje y fecha de publicación. Guardar el estado privado de bandeja asociado a cuenta y aviso si se debe conservar una vinculación histórica. |
| `preferencias_comunicacion` | Cuenta como PK y FK, indicadores de correo, SMS y push. Los indicadores se inicializan desactivados. |

Para cuentas, contactos y preferencias, las lecturas se limitan a la cuenta autenticada. Las solicitudes, citas y avisos requieren un vínculo verificado con la ficha de cada fila. Las respuestas requieren vínculo vigente y propiedad de la cuenta. La escritura futura de una respuesta debe validar estas condiciones y la revisión en la misma transacción, con un reloj de servidor, y mantener la idempotencia ante reintentos. La cuenta autenticada carece de permisos para modificar vínculos, proyecciones hospitalarias o marcas de verificación. Los cambios de estado de la bandeja y las preferencias deben tener permisos acotados. Una bitácora privada puede registrar cambios de vínculo, contacto y respuesta sin copiar los datos sensibles.

## Pendientes para la siguiente etapa

Definir el método autorizado de verificación de identidad, el ciclo de recuperación y revocación, y el tratamiento de contactos en proceso de cambio. Verificar autenticación y autorización con dos cuentas sintéticas y una cuenta sin vínculo, incluidas lecturas directas por ID y revocación de acceso. Las pruebas unitarias del módulo cubren contratos, ventanas y aislamiento lógico en memoria. La validación de políticas de Supabase requiere pruebas contra una instancia desechable con una configuración definida. El intercambio hospitalario y el despacho de notificaciones quedan sujetos a sus propios contratos y autorizaciones.
