# Conecta Salud 3.0 · Etapa 2 de datos y seguridad

## Revisión de la Etapa 1

| Documento | Resultado de revisión |
| --- | --- |
| 01 · Alcance | Se mantiene el inicio después de la confirmación hospitalaria y el uso exclusivo de datos sintéticos. |
| 02 · Proceso | La confirmación, cancelación, liberación, reasignación y recitación pertenecen al circuito oficial. El registro local distingue esas constancias de una solicitud. |
| 03 · Arquitectura | Se mantienen módulos separados. Este corte entrega contratos y API local directa; interfaz, adaptadores web y procesos de entrega corresponden a etapas posteriores. |
| 04 · Modelo | El diagrama de esta etapa muestra las tablas implementadas. Identidad de la citación queda fija dentro del prototipo. Su corrección requiere conciliación institucional. El modelo de colas, eventos de entrega y suscripciones queda como diseño futuro. |
| 05 · Reglas | Se valida el corte inclusivo de 72 horas y se bloquea la acción digital desde el inicio. Se separan los indicadores de reasignación y atención constatada. |
| 06 · Seguridad | La verificación y los permisos se aprovisionan bajo un rol SQL fuera de REST. Cada operación comprueba sesión, vínculo o permiso vigente. |
| 07 · Plan | Se ejecuta únicamente el corte de contratos y autorización de la Etapa 2. |
| 08 · Pendientes | Mecanismo de identidad, alcance y evidencia institucional, recitación, frescura, canales, retención e infraestructura requieren aprobación. |

Se eligió un **conjunto independiente de migraciones**. La 3.0 registra citaciones previamente confirmadas, solicitudes y constataciones operativas. Usar las tablas históricas habría incorporado significados, datos y privilegios de agenda que este flujo no necesita. Se reutilizaron patrones técnicos de revalidación y RLS. El laboratorio nuevo aplica únicamente las migraciones de `supabase/conecta-salud-3.0/migrations/` y registra sus SHA-256. El store demo, la aplicación y las migraciones de las versiones anteriores se conservan.

## Modelo implementado

```mermaid
erDiagram
    AUTH_USER ||--o{ VINCULOS : cuenta
    IDENTIDADES_PACIENTE ||--o{ VINCULOS : acredita
    AUTH_USER ||--o| FUNCIONARIOS : identifica
    FUNCIONARIOS ||--o{ PERMISOS : recibe
    ESPECIALIDADES o|--o{ PERMISOS : delimita
    IDENTIDADES_PACIENTE ||--o{ CITACIONES : destinataria
    CITACIONES ||--|{ REVISIONES : conserva
    ESPECIALIDADES ||--o{ REVISIONES : clasifica
    REVISIONES ||--o{ INVITACIONES : referencia
    REVISIONES ||--o{ SOLICITUDES : recibe
    SOLICITUDES ||--o| RESOLUCIONES : resuelve
    REVISIONES ||--o{ RESOLUCIONES : constata
    REVISIONES ||--o| LIBERACIONES : acredita
    LIBERACIONES ||--o| REASIGNACIONES : habilita
    REASIGNACIONES ||--o{ CONSTANCIAS_ATENCION : constata
    AUTH_USER ||--o| PREFERENCIAS : administra
    AUTH_USER ||--o{ NOTIFICACIONES : recibe
    REVISIONES ||--o{ NOTIFICACIONES : referencia
    AUTH_USER ||--o{ AUDITORIA : actor
```

| Migración | Objetos |
| --- | --- |
| `0001_modelo.sql` | Esquemas `cs3_private` y `cs3_api`, 16 tablas privadas con RLS, tipos, claves y restricciones. |
| `0002_autorizacion.sql` | Revalidación de cuenta y sesión, políticas, proyecciones de lectura, control de aprovisionamiento y auditoría. |
| `0003_operaciones.sql` | Operaciones de citación y revisión, solicitud, resolución, liberación, reasignación, atención e indicadores. |

Los contratos Zod en `src/lib/conecta-salud-3.0/` incluyen especialidad, identidad, vínculo, funcionario, permisos, citación y revisión, invitación, solicitud, resolución, recuperación, avisos, preferencias y auditoría. Son estrictos, usan UUID e instantes con zona y hasta seis decimales. Se conserva un único correo en Auth y quedan excluidos datos clínicos, teléfonos y tokens de invitación en lectura. PostgreSQL decide la clase con hora del servidor después de bloquear la citación. Las horas se presentan en `America/Santiago`.

## Permisos efectivos

| Rol | Lectura de REST | Escritura disponible |
| --- | --- | --- |
| Anónimo | Sin acceso al esquema API 3.0 | Ninguna |
| Autenticado sin vínculo válido | Catálogo activo con sesión vigente | Ninguna operación de paciente |
| Paciente vinculado | Catálogo, proyecciones propias y sus solicitudes | Envío idempotente de una solicitud elegible |
| SOME | Catálogo y citaciones y solicitudes vigentes de su ámbito | RPC de registro, revisión y constancias dentro de especialidades asignadas |
| Jefatura CAE | Catálogo e indicadores agregados asignados | Los permisos SOME requieren asignación independiente |
| Administración técnica | Su sesión en el navegador no concede filas ni RPC administrativas | Aprovisionamiento desde el ejecutor SQL de confianza con `cs3_provisionador`, actor autorizado y auditoría. El alta de administradores la realiza el custodio de la base. |

Las vistas son `security_invoker` y limitan las columnas que se conceden al rol autenticado. Las operaciones con privilegios usan `search_path` vacío, validaciones de sesión o rol y concesiones explícitas. Las tablas de identidad, permisos, invitaciones y auditoría quedan fuera de los esquemas expuestos por PostgREST. Una petición con un JWT aún válido pierde acceso al revocarse el permiso, el vínculo o la sesión subyacente.

El laboratorio deshabilita la persistencia de logs Docker de GoTrue porque sus eventos de diagnóstico pueden incluir el correo. La auditoría de operaciones 3.0 permanece en el esquema privado y usa identificadores opacos. Antes de un piloto se debe configurar un destino de diagnóstico que redacte datos personales y una API que normalice los errores de entrada del protocolo PostgREST.

## Operación local en Windows

Desde la raíz del repositorio, con Docker Desktop activo y las imágenes de Supabase disponibles localmente:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion iniciar
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion probar
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion estado
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/conecta-salud-3.0-lab.ps1 -Accion detener
```

El proyecto Compose `conecta-salud-academica` publica GoTrue en `127.0.0.1:57425` y PostgREST en `127.0.0.1:57421`. PostgreSQL usa el volumen `conecta-salud-academica_datos_v2` sin puerto publicado. Se conservó también el volumen del primer intento de inicialización. El laboratorio usa rutas directas para probar Auth y REST. El registro con confirmación automática es exclusivo de este laboratorio sintético, sin SMTP configurado. La configuración se crea en el directorio temporal con acceso limitado al usuario y se conserva para reinicios. La orden `detener` detiene solo los servicios 3.0 y conserva sus datos.

El laboratorio 2.0 usa el proyecto `conecta-salud-pruebas-v2`, con API, PostgreSQL y Mailpit en otros puertos. Para operarlo se deben usar sus nombres de contenedor exactos, tal como indica su [guía de arranque](../portal-paciente-etapa-3.md#visualizar-el-portal-en-el-laboratorio). Para detenerlo, use `docker -H npipe:////./pipe/dockerDesktopLinuxEngine stop` con los cinco nombres comprobados `supabase_db_conecta-salud-pruebas-v2`, `supabase_kong_conecta-salud-pruebas-v2`, `supabase_inbucket_conecta-salud-pruebas-v2`, `supabase_auth_conecta-salud-pruebas-v2` y `supabase_rest_conecta-salud-pruebas-v2`. Operar 3.0 no requiere detener 2.0.

## Evidencia de validación

- Vitest aprobó 89 pruebas en 11 archivos, incluidas las 76 previas y 13 específicas de la 3.0. Las fronteras cubren 72 horas exactas y ambos lados, el instante de inicio y el cambio de hora de Chile.
- Pasaron 10 verificaciones con mocks. Seis están en `scripts/verificar-auth-staging.test.mjs` y cuatro proceden del arnés histórico `verificador-auxiliar/verificar-write-tests.test.mjs`, con su módulo auxiliar, copiados a la validación aislada. TypeScript y las compilaciones Cloudflare y Node terminaron con código 0.
- Pasó la suite SQL de límites, transiciones, 16 tablas con RLS, concesiones y columnas privadas. Pasaron ocho grupos con Auth y REST reales. Incluyeron dos pacientes, dos ámbitos SOME, jefatura y administración, filtros de IDs ajenos, revocación, sesiones cerradas y vencidas, concurrencia, auditoría y revisión de diagnósticos.
- El intento de escribir mediante PATCH directo sobre la vista compuesta fue rechazado por PostgreSQL con código `55000`, presentado por PostgREST como HTTP 500. La lectura posterior comprobó que el estado oficial quedó intacto. Los rechazos de autorización de las RPC probadas devolvieron HTTP 403.

## Límites y decisiones para la Etapa 3

La etapa registra constancias de forma controlada. Las invitaciones y avisos tienen esquema, pero la emisión, el canje, la entrega, el manejo de dispositivos, el calendario y las interfaces quedan pendientes. Una revisión puede quedar marcada para conciliación manual. No se presume una política hospitalaria de frescura. Las correcciones de identidad, de resultados oficiales terminales o de una recuperación contra una revisión reemplazada quedan para el flujo de conciliación autorizado.

El indicador sintético ofrece conteos por período y especialidad. Antes de cualquier piloto se requieren política de cohortes, supresión de grupos pequeños y límites a consultas sucesivas, para evitar inferencia por diferencias. También se deben acordar retención, conservación de auditoría y correcciones. Las referencias de liberación y reasignación son globalmente únicas dentro de sus tablas en el prototipo hasta validar los ámbitos de unicidad institucionales.

La Etapa 3 debe acordar qué funcionario puede aportar evidencia de identidad y a qué referencia, cuándo emitir o revocar una invitación y cómo impedir enumeración, reutilización y filtraciones en el navegador. La comprobación local de JWT y RLS no acredita aprobación hospitalaria ni cumplimiento legal.

[Supabase Auth y sesiones](https://supabase.com/docs/guides/auth/sessions) · [RLS de Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Supabase con Docker](https://supabase.com/docs/guides/self-hosting/docker).
