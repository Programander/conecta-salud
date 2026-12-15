create table public.portal_notificaciones (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  cuenta_id uuid not null references auth.users(id) on delete restrict,
  ficha_id uuid not null references conecta_portal_privado.fichas(id) on delete restrict,
  tipo_evento text not null check (tipo_evento in (
    'nueva_cita', 'actualizacion_cita', 'cancelacion_cita', 'actualizacion_espera',
    'recordatorio_cita', 'respuesta_confirmada', 'respuesta_inasistencia'
  )),
  titulo text not null check (char_length(titulo) between 1 and 160),
  mensaje text not null check (char_length(mensaje) between 1 and 500),
  cita_id uuid,
  revision_cita integer,
  solicitud_id uuid,
  origen text not null check (origen in ('fuente_hospitalaria', 'recordatorio_local', 'respuesta_portal')),
  origen_id uuid not null,
  clave_deduplicacion text not null check (char_length(clave_deduplicacion) between 1 and 250),
  actor_sql name not null default session_user,
  creada_en timestamptz(3) not null default pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp()),
  leida_en timestamptz(3) check (leida_en is null or leida_en >= creada_en),
  estado text generated always as (case when leida_en is null then 'disponible' else 'leida' end) stored,
  check (
    (tipo_evento = 'actualizacion_espera' and solicitud_id is not null and cita_id is null and revision_cita is null)
    or (tipo_evento <> 'actualizacion_espera' and solicitud_id is null and cita_id is not null
        and revision_cita is not null and revision_cita > 0)
  ),
  unique (cuenta_id, ficha_id, clave_deduplicacion),
  unique (cuenta_id, ficha_id, origen, origen_id)
);
create index portal_notificaciones_por_cuenta on public.portal_notificaciones(cuenta_id, ficha_id, creada_en desc);
alter table public.portal_notificaciones enable row level security;
revoke all on table public.portal_notificaciones from public, anon, authenticated, service_role;
grant select (id, tipo_evento, titulo, mensaje, cita_id, revision_cita, solicitud_id, creada_en, leida_en, estado)
  on public.portal_notificaciones to authenticated;
create policy portal_notificaciones_propias on public.portal_notificaciones
  for select to authenticated using (
    cuenta_id = (select auth.uid())
    and ficha_id = (select (public.estado_vinculacion_portal() #>> '{vinculacion,fichaId}')::uuid)
    and (
      tipo_evento <> 'recordatorio_cita' or exists (
        select 1 from public.portal_citas c
        where c.id = portal_notificaciones.cita_id and c.revision = portal_notificaciones.revision_cita
          and c.estado_hospitalario = 'asignada' and c.inicio_en > pg_catalog.statement_timestamp()
      )
    )
  );

-- Operación interna. Las únicas fuentes escriben plantillas fijas.
create function conecta_portal_privado.insertar_aviso_portal(
  _cuenta uuid, _ficha uuid, _evento text, _cita uuid, _revision integer,
  _solicitud uuid, _origen text, _origen_id uuid, _clave text
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  titulo_aviso text;
  mensaje_aviso text;
begin
  select t.titulo, t.mensaje into titulo_aviso, mensaje_aviso
  from (values
    ('nueva_cita','Nueva cita asignada','Hay una cita asignada en el portal. Consulte sus datos en Mis citas.'),
    ('actualizacion_cita','Cita actualizada','La fuente hospitalaria actualizó una cita. Consulte su versión vigente.'),
    ('cancelacion_cita','Cita cancelada','La fuente hospitalaria informó la cancelación de una cita.'),
    ('actualizacion_espera','Lista de espera actualizada','Hay una actualización en una solicitud de lista de espera.'),
    ('recordatorio_cita','Recordatorio de cita','Tiene una cita próxima. Revise el detalle en Mis citas.'),
    ('respuesta_confirmada','Asistencia confirmada','Su confirmación quedó registrada en Conecta Salud.'),
    ('respuesta_inasistencia','Inasistencia informada','Su aviso quedó registrado en Conecta Salud. El estado de la cita depende de la fuente hospitalaria.')
  ) t(evento, titulo, mensaje) where t.evento = _evento;
  if not found then raise invalid_parameter_value using message = 'evento_invalido'; end if;

  insert into public.portal_notificaciones
    (cuenta_id, ficha_id, tipo_evento, titulo, mensaje, cita_id, revision_cita, solicitud_id, origen, origen_id, clave_deduplicacion)
  values (_cuenta, _ficha, _evento, titulo_aviso, mensaje_aviso, _cita, _revision, _solicitud, _origen, _origen_id, _clave)
  on conflict do nothing;
  return found;
end
$$;

create function conecta_portal_privado.publicar_evento_portal(
  _origen uuid, _evento text, _registro uuid, _revision integer default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  ficha uuid;
  cuenta uuid;
  cita uuid;
  solicitud uuid;
  clave text;
begin
  if _origen is null or _registro is null or _evento is null then
    raise invalid_parameter_value using message = 'evento_invalido';
  end if;
  if _evento = 'actualizacion_espera' then
    if _revision is not null then raise invalid_parameter_value using message = 'evento_invalido'; end if;
    solicitud := _registro;
    select s.ficha_id, _evento || ':' || s.id || ':' || extract(epoch from s.actualizada_en)::text
      into ficha, clave from public.portal_solicitudes_espera s where s.id = _registro for share;
  elsif _evento in ('nueva_cita', 'actualizacion_cita', 'cancelacion_cita') then
    cita := _registro;
    select c.ficha_id into ficha from public.portal_citas c
    where c.id = _registro and c.revision = _revision
      and (
        (_evento = 'nueva_cita' and c.revision = 1 and c.estado_hospitalario = 'asignada')
        or (_evento = 'actualizacion_cita' and c.revision > 1 and c.estado_hospitalario = 'asignada')
        or (_evento = 'cancelacion_cita' and c.estado_hospitalario = 'cancelada')
      ) for share;
    clave := _evento || ':' || cita || ':' || _revision;
  else
    raise invalid_parameter_value using message = 'evento_invalido';
  end if;
  if ficha is null then raise invalid_parameter_value using message = 'proyeccion_invalida'; end if;
  select v.cuenta_id into cuenta from conecta_portal_privado.vinculos v
    where v.ficha_id = ficha and v.estado = 'verificada'
      and conecta_portal_privado.cuenta_elegible(v.cuenta_id);
  if cuenta is null then return false; end if;
  return conecta_portal_privado.insertar_aviso_portal(
    cuenta, ficha, _evento, cita, _revision, solicitud, 'fuente_hospitalaria', _origen, clave
  );
end
$$;

create function conecta_portal_privado.generar_recordatorio_portal(
  _origen uuid, _cita uuid, _revision integer, _desde timestamptz, _hasta timestamptz
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  cita public.portal_citas%rowtype;
  cuenta uuid;
begin
  if _origen is null or _cita is null or _revision is null or _desde is null or _hasta is null or _desde >= _hasta then
    raise invalid_parameter_value using message = 'ventana_invalida';
  end if;
  select c.* into cita from public.portal_citas c
    where c.id = _cita and c.revision = _revision and c.estado_hospitalario = 'asignada' for share;
  if not found or _hasta > cita.inicio_en or
    conecta_portal_privado.ventana_respuesta_abierta(_desde, _hasta, pg_catalog.clock_timestamp()) is not true then
    return false;
  end if;
  select v.cuenta_id into cuenta from conecta_portal_privado.vinculos v
    where v.ficha_id = cita.ficha_id and v.estado = 'verificada'
      and conecta_portal_privado.cuenta_elegible(v.cuenta_id);
  if cuenta is null then return false; end if;
  return conecta_portal_privado.insertar_aviso_portal(
    cuenta, cita.ficha_id, 'recordatorio_cita', cita.id, cita.revision, null, 'recordatorio_local',
    _origen, 'recordatorio:' || cita.id || ':' || cita.revision
  );
end
$$;

create function conecta_portal_privado.notificar_respuesta_cita()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  ficha uuid;
  evento text;
begin
  select c.ficha_id into ficha from public.portal_citas c where c.id = new.cita_id;
  evento := case new.estado when 'confirmada' then 'respuesta_confirmada' else 'respuesta_inasistencia' end;
  perform conecta_portal_privado.insertar_aviso_portal(
    new.cuenta_id, ficha, evento, new.cita_id, new.revision_cita, null,
    'respuesta_portal', new.id, 'respuesta:' || new.id
  );
  return new;
end
$$;
create trigger notificar_respuesta_cita
  after insert on public.portal_respuestas_citas for each row
  execute function conecta_portal_privado.notificar_respuesta_cita();

revoke all on function
  conecta_portal_privado.insertar_aviso_portal(uuid,uuid,text,uuid,integer,uuid,text,uuid,text),
  conecta_portal_privado.publicar_evento_portal(uuid,text,uuid,integer),
  conecta_portal_privado.generar_recordatorio_portal(uuid,uuid,integer,timestamptz,timestamptz),
  conecta_portal_privado.notificar_respuesta_cita()
  from public, anon, authenticated, service_role;

-- NULL selecciona todos los avisos visibles. Un UUID ajeno equivale a uno inexistente.
create function public.marcar_avisos_portal_leidos(_id uuid default null)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  cuenta uuid := auth.uid();
  sesion text := auth.jwt() ->> 'session_id';
  ficha uuid;
  cambios integer;
  momento timestamptz(3);
begin
  if cuenta is null or sesion is null or sesion !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;
  -- Mismo orden de bloqueo que el registro de respuestas. La cuenta serializa
  -- las marcas masivas entre sí y frente a marcas individuales de la misma cuenta.
  perform 1 from auth.users where id = cuenta for no key update;
  perform 1 from auth.sessions s where s.id = sesion::uuid and s.user_id = cuenta
    and (s.not_after is null or s.not_after > pg_catalog.clock_timestamp()) for share;
  if not found then raise insufficient_privilege using message = 'acceso_denegado'; end if;
  select v.ficha_id into ficha from conecta_portal_privado.vinculos v
    where v.cuenta_id = cuenta and v.estado = 'verificada' for share;
  if ficha is null or not conecta_portal_privado.cuenta_elegible(cuenta) then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;
  momento := pg_catalog.date_trunc('milliseconds', pg_catalog.clock_timestamp());
  update public.portal_notificaciones n set leida_en = greatest(momento, n.creada_en)
    where n.cuenta_id = cuenta and n.ficha_id = ficha and n.leida_en is null
      and (_id is null or n.id = _id)
      and (n.tipo_evento <> 'recordatorio_cita' or exists (
        select 1 from public.portal_citas c
        where c.id = n.cita_id and c.ficha_id = ficha and c.revision = n.revision_cita
          and c.estado_hospitalario = 'asignada' and c.inicio_en > momento
      ));
  get diagnostics cambios = row_count;
  return cambios;
end
$$;
revoke all on function public.marcar_avisos_portal_leidos(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.marcar_avisos_portal_leidos(uuid) to authenticated;
