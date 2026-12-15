create table public.portal_respuestas_citas (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  cuenta_id uuid not null references auth.users(id) on delete restrict,
  cita_id uuid not null references public.portal_citas(id) on delete restrict,
  revision_cita integer not null check (revision_cita > 0),
  estado text not null check (estado in ('confirmada', 'inasistencia_informada')),
  registrada_en timestamptz(3) not null,
  unique (cuenta_id, cita_id, revision_cita)
);

create table conecta_portal_privado.auditoria_respuestas_citas (
  respuesta_id uuid primary key references public.portal_respuestas_citas(id) on delete restrict,
  registrada_en timestamptz(3) not null
);

alter table public.portal_respuestas_citas enable row level security;
alter table conecta_portal_privado.auditoria_respuestas_citas enable row level security;
revoke all on table public.portal_respuestas_citas, conecta_portal_privado.auditoria_respuestas_citas
  from public, anon, authenticated, service_role;
grant select (cita_id, revision_cita, estado, registrada_en)
  on public.portal_respuestas_citas to authenticated;

create policy portal_respuestas_propias on public.portal_respuestas_citas
  for select to authenticated
  using (
    cuenta_id = (select auth.uid()) and exists (
      select 1 from public.portal_citas as c where c.id = portal_respuestas_citas.cita_id
    )
  );

create function conecta_portal_privado.ventana_respuesta_abierta(
  _abre timestamptz, _cierra timestamptz, _ahora timestamptz
)
returns boolean language sql immutable strict security invoker set search_path = '' as $$
  select _ahora >= _abre and _ahora < _cierra
$$;

revoke all on function conecta_portal_privado.ventana_respuesta_abierta(timestamptz,timestamptz,timestamptz)
  from public, anon, authenticated, service_role;

create function public.registrar_respuesta_cita_portal(_cita uuid, _revision integer, _estado text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  cuenta uuid := auth.uid();
  sesion text := auth.jwt() ->> 'session_id';
  ficha uuid;
  cita public.portal_citas%rowtype;
  respuesta public.portal_respuestas_citas%rowtype;
  ahora timestamptz;
begin
  if cuenta is null or sesion is null
     or sesion !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;
  if _cita is null or _revision is null or _revision < 1 or _estado is null
     or _estado not in ('confirmada', 'inasistencia_informada') then
    raise invalid_parameter_value using message = 'respuesta_invalida';
  end if;

  -- Mismo orden que el administrador del vínculo; mantiene la autorización
  -- estable frente a la revocación hasta el fin de esta transacción.
  perform 1 from auth.users where id = cuenta for share;
  perform 1 from auth.sessions as s
    where s.id = sesion::uuid and s.user_id = cuenta
      and (s.not_after is null or s.not_after > pg_catalog.clock_timestamp())
    for share;
  if not found then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;
  select v.ficha_id into ficha
    from conecta_portal_privado.vinculos as v
    where v.cuenta_id = cuenta and v.estado = 'verificada'
    for share;
  if ficha is null or not conecta_portal_privado.cuenta_elegible(cuenta) then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;

  -- Serializa respuestas de la misma cita y las actualizaciones de su proyección.
  -- Este bloqueo no modifica la fila y la RPC nunca accede al cupo operativo.
  select c.* into cita from public.portal_citas as c
    where c.id = _cita and c.ficha_id = ficha for no key update;
  if not found then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;
  if cita.revision <> _revision then
    raise sqlstate 'PT409' using message = 'revision_obsoleta';
  end if;
  if cita.estado_hospitalario <> 'asignada' then
    raise sqlstate 'PT422' using message = 'cita_no_asignada';
  end if;

  select r.* into respuesta from public.portal_respuestas_citas as r
    where r.cuenta_id = cuenta and r.cita_id = _cita and r.revision_cita = _revision;
  if found then
    if respuesta.estado <> _estado then
      raise sqlstate 'PT409' using message = 'respuesta_existente';
    end if;
  else
    ahora := pg_catalog.clock_timestamp();
    if conecta_portal_privado.ventana_respuesta_abierta(cita.abre_en, cita.cierra_en, ahora) is not true then
      raise sqlstate 'PT422' using message = 'fuera_de_ventana';
    end if;
    insert into public.portal_respuestas_citas(cuenta_id, cita_id, revision_cita, estado, registrada_en)
    values (cuenta, _cita, _revision, _estado, pg_catalog.date_trunc('milliseconds', ahora))
    returning * into respuesta;

    insert into conecta_portal_privado.auditoria_respuestas_citas(respuesta_id, registrada_en)
    values (respuesta.id, respuesta.registrada_en);
  end if;

  return pg_catalog.jsonb_build_object(
    'citaId', respuesta.cita_id,
    'revisionCita', respuesta.revision_cita,
    'estado', respuesta.estado,
    'registradaEn', pg_catalog.to_char(respuesta.registrada_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
end
$$;

revoke all on function public.registrar_respuesta_cita_portal(uuid,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_respuesta_cita_portal(uuid,integer,text) to authenticated;
