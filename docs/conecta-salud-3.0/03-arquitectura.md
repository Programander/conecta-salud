# Conecta Salud 3.0 · Arquitectura y reutilización

## Propuesta

**Propuesto.** Conservar TanStack Start, Vite, Nitro y la PWA. Separar las vistas públicas, del paciente, de SOME y de jefatura por módulos. Supabase Auth autentica en el prototipo. Una API de aplicación expone lecturas acotadas y operaciones de dominio que PostgreSQL autoriza mediante sesión, vínculo, permisos vigentes y RLS. Una cola transaccional registra eventos y tareas futuras. Transportes simulados permiten verificar recordatorios sin emitir mensajes externos.

```mermaid
flowchart LR
    PUB["Portada, enlaces oficiales y QR público"] --> WEB["TanStack Start y PWA"]
    PAT["Paciente"] --> WEB
    SOME["Funcionario SOME por especialidad"] --> WEB
    CAE["Jefatura CAE"] --> WEB
    WEB --> AUTH["Supabase Auth local"]
    WEB --> API["API de aplicación con autorización por operación"]
    AUTH --> API
    API --> PG[("PostgreSQL local: proyecciones, RLS y auditoría")]
    PG --> JOB["Cola transaccional y recordatorios"]
    JOB --> INBOX["Bandeja interna"]
    JOB --> MOCK["Transporte sintético para push e invitaciones"]
    SOME --> OFICIAL["Sistema oficial consultado por el funcionario"]
    OFICIAL -. "Información que verifica el funcionario" .-> SOME
    WEB --> CACHE["Service worker: recursos públicos permitidos"]
```

| Módulo | Rutas propuestas | Responsabilidad |
| --- | --- | --- |
| Información | `/`, `/enlaces-oficiales`, `/orientacion` | Portada, enlaces revisados, información para afiches y QR. |
| Acceso e incorporación | `/acceso-paciente`, `/incorporacion` | Sesión, verificación, aceptación de invitación. La página inicial de incorporación es genérica. |
| Paciente | `/mi-salud/calendario`, `/mi-salud/citaciones/$id`, `/mi-salud/notificaciones`, `/mi-salud/perfil` | Citas propias, solicitudes, bandeja, correo y preferencias. |
| SOME | `/some/citaciones`, `/some/solicitudes`, `/some/recuperaciones` | Registro, conciliación y trazabilidad por especialidad. |
| Jefatura | `/cae/indicadores` | Agregados operativos de especialidades autorizadas. |

Son rutas conceptuales. `/paciente`, `/funcionarios` y `/telemedicina` identifican las rutas heredadas. La arquitectura usa rutas diferenciadas para proteger el nuevo flujo. La exposición futura de las rutas demo se decidirá antes de habilitar un entorno institucional.

## Auditoría de reutilización

Se compararon `app-notificaciones` en `52be9ac` y la instantánea 2.0 en `6784f34`. La primera incluye infraestructura y clientes de Supabase, mientras sus pantallas de agenda y pacientes consumen `src/lib/store.ts`. En 2.0, `/acceso-paciente` dispone de un flujo separado que utiliza Auth, una RPC de vínculo y proyecciones protegidas en PostgreSQL.

| Capacidad | Conecta Salud 1.0 en `app-notificaciones` | Conecta Salud 2.0 y propuesta de reutilización |
| --- | --- | --- |
| Portada y diseño | `src/routes/index.tsx`, `SiteHeader.tsx`, estilos y componentes UI reutilizables. | Tema institucional, portada, `VisualPaciente.tsx`, navegación adaptativa y recurso de portada. Adaptar el contenido y revisar autorización de marca. |
| Autenticación e identidad | Clientes y middleware de Supabase en el árbol. Las pantallas demo de paciente y funcionario no constituyen autenticación institucional. | `auth-navegador.ts`, `use-auth-paciente.ts`, `AccesoPaciente.tsx`, `vinculacion-supabase.ts` y `0003_portal_identidad.sql`. Reutilizar Auth, revalidación y patrón de vínculo administrado. La verificación de identidad autorizada es una dependencia nueva. |
| Seguridad | Controles de la agenda heredada en migraciones. Los roles de ese flujo no acreditan permisos SOME por especialidad. | Sesión vigente y RLS del portal, pruebas SQL y aislamiento de la demo. Incorporar permisos por ámbito y bitácora de personal. |
| PWA | Sin manifiesto ni worker equivalentes en esa rama. | `ControlesPwa.tsx`, manifiesto, iconos y worker. Adaptar rutas, probar el límite de caché y definir un origen separado si las versiones conviven. |
| Bandeja interna, perfil y preferencias | Avisos y fichas de la demo en su store. | Bandeja y perfil de `PortalPacientePrivado.tsx`, `NotificacionesPaciente.tsx`, `PerfilContactoPaciente.tsx`, `contactos-supabase.ts` y SQL `0005`–`0006`. Reutilizar presentación, lectura y patrones de deduplicación. Cambiar el catálogo de eventos y los criterios de entrega. |
| SOME, cancelación y recuperación | `funcionarios.tsx` y `store.ts` simulan agenda, cancelación, liberación, reasignación y métricas. | 2.0 conserva esas rutas demo. `0004_respuestas_citas_portal.sql` implementa respuestas del paciente, separadas de la cita. Reutilizar revisiones, recibos y espera de confirmación como patrones. Construir el flujo SOME, solicitudes y recuperación con contratos nuevos. |
| Calendario y pruebas | Calendario de demostración, primitivas UI y pruebas de rutas. | Reutilizar `src/components/ui/calendar.tsx`, componentes visuales y pruebas de sesión, RLS, caché y rutas. Construir una vista personal sobre proyecciones autorizadas y pruebas con datos sintéticos. |

**Propuesto.** Extraer solo las piezas visuales del panel de funcionarios y calendario demo. Los datos autenticados se obtendrán de PostgreSQL mediante contratos propios. El store demo, sus operaciones de cupo, diagnósticos y estadísticas sintéticas quedan fuera de ese circuito. La versión 3.0 puede usar un proyecto y origen separados para evitar mezcla de sesiones o cachés con 2.0.

[Arquitectura 2.0](../arquitectura-portal-paciente.md) · [Vinculación y autorización](../vinculacion-paciente-etapa-2b-1.md) · [Respuestas a citas](../respuestas-citas-etapa-4.md) · [PWA 2.0](../pwa-etapa-8.md).
