create schema cs3_private;
create schema cs3_api;

revoke all on schema cs3_private, cs3_api from public, anon, authenticated, service_role;
alter default privileges in schema cs3_api revoke execute on functions from public;
alter default privileges in schema cs3_private revoke execute on functions from public;
create role cs3_provisionador nologin;
grant usage on schema cs3_api, cs3_private to authenticated;
grant usage on schema cs3_private to cs3_provisionador;

create type cs3_private.estado_vinculo as enum ('pendiente','verificado','revocado');
create type cs3_private.rol as enum ('some','jefatura_cae','administracion_tecnica');
create type cs3_private.estado_oficial as enum ('confirmada','cancelada','realizada','inasistencia_constatada');
create type cs3_private.calidad as enum ('vigente','por_conciliar');
create type cs3_private.clase as enum ('oportuna','especial');
create type cs3_private.estado_solicitud as enum
  ('recibida','en_revision','requiere_conciliacion','cancelacion_oficial_registrada','cerrada_sin_cancelacion');
create type cs3_private.atencion as enum ('sin_constancia','realizada','no_realizada');
create type cs3_private.aviso as enum ('recordatorio','actualizacion_citacion','agradecimiento');
create domain cs3_private.referencia as text check (value ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$');

create table cs3_private.especialidades (
  id uuid primary key default gen_random_uuid(),
  codigo cs3_private.referencia not null unique,
  nombre text not null check (length(btrim(nombre)) between 1 and 120),
  activa boolean not null default true
);

create table cs3_private.identidades_paciente (
  id uuid primary key default gen_random_uuid(),
  referencia_institucional cs3_private.referencia not null unique
);

create table cs3_private.vinculos (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references auth.users(id),
  paciente_id uuid not null references cs3_private.identidades_paciente,
  estado cs3_private.estado_vinculo not null default 'pendiente',
  actualizado_en timestamptz not null default clock_timestamp()
);
create unique index cs3_vinculo_cuenta_activa on cs3_private.vinculos (cuenta_id) where estado = 'verificado';
create unique index cs3_vinculo_paciente_activo on cs3_private.vinculos (paciente_id) where estado = 'verificado';

create table cs3_private.funcionarios (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null unique references auth.users(id)
);

create table cs3_private.permisos (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references cs3_private.funcionarios,
  rol cs3_private.rol not null,
  especialidad_id uuid references cs3_private.especialidades,
  vigente_desde timestamptz not null default clock_timestamp(),
  revocado_en timestamptz,
  check ((rol = 'administracion_tecnica') = (especialidad_id is null)),
  check (revocado_en is null or revocado_en >= vigente_desde)
);
create unique index cs3_permiso_activo on cs3_private.permisos
  (funcionario_id, rol, especialidad_id) nulls not distinct where revocado_en is null;

create table cs3_private.citaciones (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid not null references cs3_private.identidades_paciente,
  fuente cs3_private.referencia not null,
  ambito cs3_private.referencia not null,
  referencia_oficial cs3_private.referencia not null,
  revision_actual integer not null default 1 check (revision_actual > 0),
  unique (fuente, ambito, referencia_oficial)
);
create index cs3_citacion_paciente on cs3_private.citaciones (paciente_id);

create table cs3_private.revisiones (
  citacion_id uuid not null references cs3_private.citaciones,
  revision integer not null check (revision > 0),
  especialidad_id uuid not null references cs3_private.especialidades,
  estado cs3_private.estado_oficial not null,
  calidad cs3_private.calidad not null,
  inicio_en timestamptz not null check (isfinite(inicio_en)),
  establecimiento text not null check (length(btrim(establecimiento)) between 1 and 120),
  confirmada_en timestamptz not null check (isfinite(confirmada_en)),
  constatada_en timestamptz not null check (isfinite(constatada_en)),
  actor_id uuid not null references auth.users(id),
  primary key (citacion_id, revision),
  check (confirmada_en < inicio_en and confirmada_en <= constatada_en)
);
create index cs3_revision_especialidad on cs3_private.revisiones (especialidad_id, inicio_en);
alter table cs3_private.citaciones add foreign key (id, revision_actual)
  references cs3_private.revisiones (citacion_id, revision) deferrable initially deferred;

create table cs3_private.invitaciones (
  id uuid primary key default gen_random_uuid(),
  citacion_id uuid not null,
  revision integer not null,
  digest bytea not null unique check (octet_length(digest) = 32),
  version_clave cs3_private.referencia not null,
  emitida_en timestamptz not null default clock_timestamp(),
  vence_en timestamptz not null,
  revocada_en timestamptz,
  consumida_en timestamptz,
  foreign key (citacion_id, revision) references cs3_private.revisiones,
  check (isfinite(vence_en) and vence_en > emitida_en),
  check (revocada_en is null or revocada_en >= emitida_en),
  check (consumida_en is null or (consumida_en >= emitida_en and consumida_en < vence_en)),
  check (revocada_en is null or consumida_en is null)
);
create unique index cs3_invitacion_abierta on cs3_private.invitaciones (citacion_id, revision)
  where revocada_en is null and consumida_en is null;

create table cs3_private.solicitudes (
  id uuid primary key default gen_random_uuid(),
  citacion_id uuid not null,
  revision integer not null,
  cuenta_id uuid not null references auth.users(id),
  operacion_id uuid not null,
  clase cs3_private.clase not null,
  estado cs3_private.estado_solicitud not null default 'recibida',
  recibida_en timestamptz not null,
  unique (cuenta_id, operacion_id),
  unique (id, citacion_id),
  foreign key (citacion_id, revision) references cs3_private.revisiones
);
create unique index cs3_solicitud_activa on cs3_private.solicitudes (citacion_id)
  where estado in ('recibida','en_revision','requiere_conciliacion');
create index cs3_solicitud_cita on cs3_private.solicitudes (citacion_id, revision);
create index cs3_solicitud_cuenta on cs3_private.solicitudes (cuenta_id, recibida_en);

create table cs3_private.resoluciones (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null unique,
  citacion_id uuid not null,
  revision_resolucion integer not null,
  estado cs3_private.estado_solicitud not null check (estado in ('cancelacion_oficial_registrada','cerrada_sin_cancelacion')),
  resuelta_en timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users(id),
  foreign key (solicitud_id, citacion_id) references cs3_private.solicitudes (id, citacion_id),
  foreign key (citacion_id, revision_resolucion) references cs3_private.revisiones
);

create table cs3_private.liberaciones (
  id uuid primary key default gen_random_uuid(),
  citacion_id uuid not null unique,
  revision integer not null,
  referencia_oficial cs3_private.referencia not null unique,
  constatada_en timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users(id),
  foreign key (citacion_id, revision) references cs3_private.revisiones
);

create table cs3_private.reasignaciones (
  id uuid primary key default gen_random_uuid(),
  liberacion_id uuid not null unique references cs3_private.liberaciones,
  referencia_oficial cs3_private.referencia not null unique,
  constatada_en timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users(id),
  clave_agradecimiento text generated always as ('agradecimiento:' || liberacion_id::text) stored unique
);

create table cs3_private.constancias_atencion (
  id uuid primary key default gen_random_uuid(),
  reasignacion_id uuid not null references cs3_private.reasignaciones,
  atencion cs3_private.atencion not null check (atencion <> 'sin_constancia'),
  constatada_en timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users(id)
);
create index cs3_atencion_reasignacion on cs3_private.constancias_atencion (reasignacion_id, constatada_en desc);

create table cs3_private.preferencias (
  cuenta_id uuid primary key references auth.users(id),
  push_autorizado boolean not null default false,
  actualizado_en timestamptz not null default clock_timestamp()
);

create table cs3_private.notificaciones (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references auth.users(id),
  citacion_id uuid not null,
  revision integer not null,
  tipo cs3_private.aviso not null,
  clave_evento text not null,
  creada_en timestamptz not null default clock_timestamp(),
  leida_en timestamptz,
  foreign key (citacion_id, revision) references cs3_private.revisiones,
  unique (cuenta_id, clave_evento),
  check (leida_en is null or leida_en >= creada_en)
);

create table cs3_private.auditoria (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id),
  entidad_id uuid not null,
  especialidad_id uuid references cs3_private.especialidades,
  accion text not null check (accion in ('vinculo_registrado','permiso_registrado','citacion_registrada',
    'revision_registrada','solicitud_recibida','solicitud_actualizada','liberacion_registrada',
    'reasignacion_registrada','atencion_registrada')),
  creado_en timestamptz not null default clock_timestamp()
);
create index cs3_auditoria_entidad on cs3_private.auditoria (entidad_id, creado_en);

do $$
declare tabla text;
begin
  for tabla in select c.tablename from pg_catalog.pg_tables c where c.schemaname = 'cs3_private'
  loop
    execute format('alter table cs3_private.%I enable row level security', tabla);
  end loop;
end $$;
