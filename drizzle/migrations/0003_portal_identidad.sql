-- Requiere el esquema de demostración hasta 0002. No importa fichas ni cupos.
do $$
begin
  if pg_catalog.to_regprocedure('conecta_admin.normalizar_agenda_demo(timestamp with time zone)') is null then
    raise exception 'Se requiere el esquema local de demostración hasta 0002';
  end if;
end
$$;

create schema conecta_portal_privado;
revoke all on schema conecta_portal_privado from public, anon, authenticated, service_role;

create table conecta_portal_privado.fichas (id uuid primary key);

create table conecta_portal_privado.vinculos (
  cuenta_id uuid primary key references auth.users(id) on delete cascade,
  ficha_id uuid not null references conecta_portal_privado.fichas(id),
  estado text not null check (estado in ('pendiente', 'verificada', 'revocada')),
  solicitada_en timestamptz(3) not null,
  verificada_en timestamptz(3),
  revocada_en timestamptz(3),
  check (
    (estado = 'pendiente' and verificada_en is null and revocada_en is null)
    or (estado = 'verificada' and verificada_en is not null and revocada_en is null)
    or (estado = 'revocada' and revocada_en is not null)
  )
);

create unique index vinculos_ficha_activa
  on conecta_portal_privado.vinculos(ficha_id)
  where estado in ('pendiente', 'verificada');

create table conecta_portal_privado.auditoria_vinculos (
  id bigint generated always as identity primary key,
  cuenta_id uuid not null,
  ficha_id uuid not null,
  estado_anterior text,
  estado_nuevo text not null,
  actor_sql name not null,
  sesion_sql name not null,
  registrada_en timestamptz(3) not null
);

alter table conecta_portal_privado.fichas enable row level security;
alter table conecta_portal_privado.vinculos enable row level security;
alter table conecta_portal_privado.auditoria_vinculos enable row level security;
revoke all on all tables in schema conecta_portal_privado from public, anon, authenticated, service_role;
revoke all on all sequences in schema conecta_portal_privado from public, anon, authenticated, service_role;

create function conecta_portal_privado.cuenta_elegible(_cuenta uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from auth.users where id = _cuenta and email <> '' and email_confirmed_at is not null
  ) and exists (
    select 1 from public.user_roles where user_id = _cuenta and role = 'paciente'
  ) and not exists (
    select 1 from public.user_roles where user_id = _cuenta and role in ('funcionario', 'administrador')
  )
$$;

-- Operación del rol SQL propietario. Los UUID son el objetivo de la operación,
-- no la identidad del actor. El estado de Auth y los roles provienen de la base.
create function conecta_portal_privado.cambiar_vinculo(_cuenta uuid, _ficha uuid, _estado text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  anterior conecta_portal_privado.vinculos%rowtype;
  ahora timestamptz(3);
begin
  if current_user in ('anon', 'authenticated', 'service_role') then
    raise insufficient_privilege using message = 'Operación exclusiva del administrador SQL';
  end if;
  if _cuenta is null or _ficha is null or _estado is null
     or _estado not in ('pendiente', 'verificada', 'revocada') then
    raise invalid_parameter_value using message = 'Transición de vínculo inválida';
  end if;

  perform 1 from auth.users where id = _cuenta for update;
  if not found then
    raise foreign_key_violation using message = 'Cuenta de Auth desconocida';
  end if;
  select * into anterior from conecta_portal_privado.vinculos where cuenta_id = _cuenta;

  -- Revocar sigue siendo posible si la cuenta perdió su correo confirmado o cambió de rol.
  if _estado <> 'revocada' and not conecta_portal_privado.cuenta_elegible(_cuenta) then
    raise insufficient_privilege using message = 'Cuenta sin elegibilidad para el portal';
  end if;
  if anterior.ficha_id = _ficha and anterior.estado = _estado then return; end if;
  ahora := pg_catalog.clock_timestamp();

  if _estado = 'pendiente' and (anterior.estado is null or anterior.estado = 'revocada') then
    insert into conecta_portal_privado.vinculos(cuenta_id, ficha_id, estado, solicitada_en)
    values (_cuenta, _ficha, _estado, ahora)
    on conflict (cuenta_id) do update set
      ficha_id = excluded.ficha_id, estado = excluded.estado, solicitada_en = excluded.solicitada_en,
      verificada_en = null, revocada_en = null;
  elsif _estado = 'verificada' and anterior.estado = 'pendiente' and anterior.ficha_id = _ficha then
    update conecta_portal_privado.vinculos set estado = _estado, verificada_en = ahora
      where cuenta_id = _cuenta;
  elsif _estado = 'revocada' and anterior.estado in ('pendiente', 'verificada')
        and anterior.ficha_id = _ficha then
    update conecta_portal_privado.vinculos set estado = _estado, revocada_en = ahora
      where cuenta_id = _cuenta;
  else
    raise check_violation using message = 'Conflicto con el vínculo vigente o transición inválida';
  end if;

  insert into conecta_portal_privado.auditoria_vinculos
    (cuenta_id, ficha_id, estado_anterior, estado_nuevo, actor_sql, sesion_sql, registrada_en)
  values (_cuenta, _ficha, anterior.estado, _estado, current_user, session_user, ahora);
end
$$;

revoke all on all functions in schema conecta_portal_privado
  from public, anon, authenticated, service_role;

-- Un único contrato de lectura para la UI y las políticas. Solo la vinculación
-- vigente y elegible incluye fichaId. El llamador no proporciona argumentos.
create function public.estado_vinculacion_portal()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cuenta uuid := auth.uid();
  vinculo conecta_portal_privado.vinculos%rowtype;
  resultado jsonb;
begin
  if cuenta is null then
    raise insufficient_privilege using message = 'Se requiere una sesión autenticada';
  end if;
  if conecta_portal_privado.cuenta_elegible(cuenta) then
    select * into vinculo from conecta_portal_privado.vinculos where cuenta_id = cuenta;
  end if;

  resultado := case vinculo.estado
    when 'pendiente' then pg_catalog.jsonb_build_object(
      'estado', 'pendiente', 'solicitadaEn',
      pg_catalog.to_char(vinculo.solicitada_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    when 'verificada' then pg_catalog.jsonb_build_object(
      'estado', 'verificada', 'fichaId', vinculo.ficha_id, 'verificadaEn',
      pg_catalog.to_char(vinculo.verificada_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    when 'revocada' then pg_catalog.jsonb_build_object(
      'estado', 'revocada', 'revocadaEn',
      pg_catalog.to_char(vinculo.revocada_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    else pg_catalog.jsonb_build_object('estado', 'sin_vincular')
  end;
  return pg_catalog.jsonb_build_object('cuentaId', cuenta, 'vinculacion', resultado);
end
$$;

revoke all on function public.estado_vinculacion_portal() from public, anon, authenticated, service_role;
grant execute on function public.estado_vinculacion_portal() to authenticated;

create table public.portal_citas (
  id uuid primary key,
  ficha_id uuid not null references conecta_portal_privado.fichas(id),
  revision integer not null check (revision > 0),
  especialidad text not null check (char_length(btrim(especialidad)) between 1 and 160),
  establecimiento text not null check (char_length(btrim(establecimiento)) between 1 and 160),
  inicio_en timestamptz(3) not null,
  estado_hospitalario text not null check (estado_hospitalario in ('asignada', 'cancelada', 'realizada')),
  abre_en timestamptz(3),
  cierra_en timestamptz(3),
  check (
    (abre_en is null and cierra_en is null)
    or (abre_en is not null and cierra_en is not null and abre_en < cierra_en and cierra_en <= inicio_en)
  )
);

create table public.portal_solicitudes_espera (
  id uuid primary key,
  ficha_id uuid not null references conecta_portal_privado.fichas(id),
  especialidad text not null check (char_length(btrim(especialidad)) between 1 and 160),
  establecimiento text not null check (char_length(btrim(establecimiento)) between 1 and 160),
  estado_hospitalario text not null check (estado_hospitalario in ('en_espera', 'cita_asignada', 'atendida', 'cerrada')),
  actualizada_en timestamptz(3) not null
);

create index portal_citas_por_ficha on public.portal_citas(ficha_id, inicio_en);
create index portal_espera_por_ficha on public.portal_solicitudes_espera(ficha_id);
alter table public.portal_citas enable row level security;
alter table public.portal_solicitudes_espera enable row level security;

revoke all on table public.portal_citas, public.portal_solicitudes_espera
  from public, anon, authenticated, service_role;
grant select (id, revision, especialidad, establecimiento, inicio_en, estado_hospitalario, abre_en, cierra_en)
  on public.portal_citas to authenticated;
grant select (id, especialidad, establecimiento, estado_hospitalario, actualizada_en)
  on public.portal_solicitudes_espera to authenticated;

create policy portal_citas_propias on public.portal_citas for select to authenticated
  using (ficha_id = (select (public.estado_vinculacion_portal() #>> '{vinculacion,fichaId}')::uuid));
create policy portal_espera_propia on public.portal_solicitudes_espera for select to authenticated
  using (ficha_id = (select (public.estado_vinculacion_portal() #>> '{vinculacion,fichaId}')::uuid));

-- Los vínculos antiguos ya no constituyen un permiso de paciente. Se conserva
-- el acceso operativo preexistente para roles de funcionario registrados en SQL.
alter policy "staff or linked patient reads ficha" on public.pacientes using ((select public.is_staff()));
alter policy "staff or linked patient reads appointments" on public.cupos using ((select public.is_staff()));
alter policy "authenticated catalog access" on public.establecimientos using ((select public.is_staff()));
alter policy "authenticated catalog access" on public.especialidades using ((select public.is_staff()));
alter policy "authenticated catalog access" on public.profesionales using ((select public.is_staff()));
alter policy "own or staff" on public.solicitudes_telemedicina using ((select public.is_staff()));
alter policy "own or staff" on public.notificaciones using ((select public.is_staff()));

revoke all on function
  public.my_patient_id(), public.mi_posicion_espera(),
  public.actualizar_mis_datos(text, text, text, text)
  from public, anon, authenticated, service_role;
