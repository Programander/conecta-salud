-- Apply after 0000_migration.sql in the dedicated demo database.
do $$
begin
  if exists (select 1 from public.pacientes where user_id is not null) then
    raise exception 'La base tiene vinculaciones previas. Revise su origen antes de aplicar esta migración.';
  end if;
end
$$;

alter table public.pacientes
  add column comuna text not null default '' check (char_length(comuna) <= 100),
  add constraint pacientes_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete set null;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select _user_id = (select auth.uid()) and exists (
    select 1 from public.user_roles where user_id = _user_id and role = _role
  )
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid()) and role in ('funcionario', 'administrador')
  )
$$;

create or replace function public.my_patient_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.pacientes
  where user_id = (select auth.uid()) and es_ficticio
    and public.has_role((select auth.uid()), 'paciente')
$$;

drop policy "own profile update" on public.profiles;

drop policy "patient own or staff" on public.pacientes;
create policy "staff or linked patient reads ficha" on public.pacientes
  for select to authenticated
  using ((select public.is_staff()) or id = (select public.my_patient_id()));

drop policy "staff all, patient free or own" on public.cupos;
create policy "staff or linked patient reads appointments" on public.cupos
  for select to authenticated
  using ((select public.is_staff()) or paciente_id = (select public.my_patient_id()));

drop policy "public read" on public.establecimientos;
drop policy "public read" on public.especialidades;
drop policy "public read" on public.profesionales;
create policy "authenticated catalog access" on public.establecimientos
  for select to authenticated
  using ((select public.is_staff()) or (select public.my_patient_id()) is not null);
create policy "authenticated catalog access" on public.especialidades
  for select to authenticated
  using ((select public.is_staff()) or (select public.my_patient_id()) is not null);
create policy "authenticated catalog access" on public.profesionales
  for select to authenticated
  using ((select public.is_staff()) or (select public.my_patient_id()) is not null);

-- Data API access is explicit even when Supabase disables automatic table grants.
revoke all on table
  public.profiles, public.user_roles, public.establecimientos, public.especialidades,
  public.profesionales, public.pacientes, public.cupos, public.ausencias,
  public.solicitudes_telemedicina, public.notificaciones, public.registro_auditoria
  from public, anon, authenticated, service_role;
grant usage on schema public to authenticated;
grant usage on type public.app_role to authenticated;
grant select on table
  public.profiles, public.user_roles, public.establecimientos, public.especialidades,
  public.profesionales, public.pacientes, public.cupos, public.ausencias,
  public.solicitudes_telemedicina, public.notificaciones, public.registro_auditoria
  to authenticated;
revoke all on sequence public.registro_auditoria_id_seq
  from public, anon, authenticated, service_role;

create or replace function public.reservar_cupo(
  _cupo uuid, _paciente uuid default null, _reasignada boolean default false
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_c public.cupos;
begin
  if not public.is_staff() then
    raise insufficient_privilege using message = 'Operación reservada a funcionarios autorizados';
  end if;
  if not exists (select 1 from public.pacientes where id = _paciente and es_ficticio) then
    raise exception 'Paciente ficticio no encontrado';
  end if;
  select * into v_c from public.cupos where id = _cupo for update;
  if v_c.id is null or v_c.estado <> 'disponible' then
    raise exception 'El cupo ya no está disponible';
  end if;
  if v_c.fecha <= current_date then
    raise exception 'Solo se pueden reservar cupos futuros';
  end if;
  update public.cupos
  set estado = 'reservada', paciente_id = _paciente, reasignada = _reasignada, updated_at = now()
  where id = _cupo;
  update public.pacientes set estado_espera = 'Citado'
  where id = _paciente and estado_espera = 'En espera';
  perform public._notify(
    _paciente,
    (case when _reasignada then 'Se le ha asignado' else 'Cita agendada' end) || ': ' ||
      public._slot_label(_cupo) || ' (' || v_c.modalidad || ').',
    'recordatorio'
  );
  perform public._audit(
    case when _reasignada then 'reasignar_cupo' else 'reservar_cupo' end,
    'cupos', _cupo, jsonb_build_object('paciente', _paciente)
  );
end
$$;

create or replace function public.cancelar_cita(_cupo uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_c public.cupos;
begin
  if not public.is_staff() then
    raise insufficient_privilege using message = 'Operación reservada a funcionarios autorizados';
  end if;
  select * into v_c from public.cupos where id = _cupo for update;
  if v_c.id is null or v_c.paciente_id is null then
    raise exception 'Cita no encontrada';
  end if;
  update public.cupos
  set estado = case when v_c.estado = 'afectada' then 'bloqueada' else 'disponible' end,
    paciente_id = null, reasignada = false, updated_at = now()
  where id = _cupo;
  perform public._notify(
    v_c.paciente_id, 'Su cita del ' || public._slot_label(_cupo) || ' fue cancelada por el hospital.'
  );
  perform public._audit(
    'cancelar_cita', 'cupos', _cupo,
    jsonb_build_object('paciente', v_c.paciente_id, 'por', 'funcionario')
  );
end
$$;

drop function public.solicitar_telemedicina(text);
create function public.registrar_evaluacion_telemedicina(_paciente uuid, _motivo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_staff() then
    raise insufficient_privilege using message = 'Operación reservada a funcionarios autorizados';
  end if;
  if not exists (select 1 from public.pacientes where id = _paciente and es_ficticio) then
    raise exception 'Paciente ficticio no encontrado';
  end if;
  if _motivo is null or length(trim(_motivo)) < 3 or length(trim(_motivo)) > 500 then
    raise exception 'Motivo inválido';
  end if;
  insert into public.solicitudes_telemedicina(paciente_id, motivo)
  values (_paciente, trim(_motivo)) returning id into v_id;
  perform public._notify(
    _paciente, 'El equipo del hospital evaluará si su control puede realizarse a distancia.',
    'telemedicina'
  );
  perform public._audit('registrar_evaluacion_telemedicina', 'solicitudes_telemedicina', v_id, '{}');
  return v_id;
end
$$;

drop function public.actualizar_mis_datos(text, text, text);
create function public.actualizar_mis_datos(
  _telefono text, _email text, _direccion text, _comuna text
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pac uuid := public.my_patient_id();
begin
  if v_pac is null then
    raise insufficient_privilege using message = 'Cuenta sin ficha de paciente vinculada';
  end if;
  if _telefono is null or trim(_telefono) !~ '^[+0-9 ()-]{6,30}$' then
    raise exception 'Teléfono inválido';
  end if;
  if _email is null or length(trim(_email)) > 255 or trim(_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Correo inválido';
  end if;
  if _direccion is null or length(trim(_direccion)) > 200 then
    raise exception 'Dirección inválida';
  end if;
  if _comuna is null or length(trim(_comuna)) > 100 then
    raise exception 'Comuna inválida';
  end if;
  update public.pacientes
  set telefono = trim(_telefono), email = trim(_email), direccion = trim(_direccion), comuna = trim(_comuna)
  where id = v_pac;
  perform public._audit('actualizar_datos', 'pacientes', v_pac, '{}');
end
$$;

create or replace function public.mi_posicion_espera()
returns table(posicion int, total int)
language plpgsql stable security definer set search_path = '' as $$
declare v_pac uuid := public.my_patient_id();
begin
  if v_pac is null then
    raise insufficient_privilege using message = 'Cuenta sin ficha de paciente vinculada';
  end if;
  return query
  with lista as (
    select p.id, row_number() over (
      order by case p.prioridad when 'Alta' then 0 when 'Media' then 1 else 2 end,
        p.en_espera_desde, p.id
    )::int as orden
    from public.pacientes p
    where p.es_ficticio and p.estado_espera = 'En espera'
      and p.establecimiento_id is not distinct from (
        select establecimiento_id from public.pacientes where id = v_pac
      )
  )
  select coalesce(max(orden) filter (where id = v_pac), 0), count(*)::int from lista;
end
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, nombre)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'nombre'), ''), 'Cuenta demo'), 100));
  insert into public.user_roles(user_id, role) values (new.id, 'paciente');
  return new;
end
$$;

-- Ownership-only SQL operations. Keep this schema outside the Data API.
create schema conecta_admin;
revoke all on schema conecta_admin from public, anon, authenticated, service_role;

create function conecta_admin.vincular_paciente_demo(_usuario uuid, _paciente uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare v_usuario_actual uuid;
begin
  perform 1 from auth.users where id = _usuario for update;
  if not found then
    raise exception 'Cuenta de Auth no encontrada';
  end if;
  if not exists (
    select 1 from public.user_roles where user_id = _usuario and role = 'paciente'
  ) or exists (
    select 1 from public.user_roles where user_id = _usuario and role in ('funcionario', 'administrador')
  ) then
    raise exception 'La cuenta debe tener únicamente el rol de paciente';
  end if;
  select user_id into v_usuario_actual
  from public.pacientes where id = _paciente and es_ficticio for update;
  if not found then
    raise exception 'Ficha ficticia no encontrada';
  end if;
  if v_usuario_actual = _usuario then return; end if;
  if v_usuario_actual is not null or exists (
    select 1 from public.pacientes where user_id = _usuario
  ) then
    raise unique_violation using message = 'La ficha o la cuenta ya tiene una vinculación';
  end if;
  update public.pacientes set user_id = _usuario where id = _paciente;
  insert into public.registro_auditoria(accion, entidad, entidad_id, detalle)
  values (
    'vincular_paciente_demo', 'pacientes', _paciente,
    jsonb_build_object('usuario', _usuario, 'rol_sql', current_user)
  );
end
$$;
revoke all on function conecta_admin.vincular_paciente_demo(uuid, uuid)
  from public, anon, authenticated, service_role;

-- Existing privileged functions also use qualified names.
alter function public._audit(text, text, uuid, jsonb) set search_path = '';
alter function public._notify(uuid, text, text) set search_path = '';
alter function public._slot_label(uuid) set search_path = '';
alter function public._generar_agenda_demo() set search_path = '';
alter function public.reiniciar_demo() set search_path = '';
alter function public.mover_cita(uuid, uuid) set search_path = '';
alter function public.actualizar_paciente(uuid, text, text, text, text) set search_path = '';
alter function public.registrar_ausencia(uuid, date, date, text) set search_path = '';
alter function public.quitar_ausencia(uuid) set search_path = '';
alter function public.marcar_asistencia(uuid, text) set search_path = '';
alter function public.decidir_telemedicina(uuid, boolean, uuid, text) set search_path = '';

revoke all on function
  public._audit(text, text, uuid, jsonb), public._notify(uuid, text, text), public._slot_label(uuid),
  public._generar_agenda_demo(), public.reiniciar_demo(), public.handle_new_user(),
  public.has_role(uuid, public.app_role), public.is_staff(), public.my_patient_id(),
  public.reservar_cupo(uuid, uuid, boolean), public.cancelar_cita(uuid), public.mover_cita(uuid, uuid),
  public.actualizar_mis_datos(text, text, text, text),
  public.actualizar_paciente(uuid, text, text, text, text), public.registrar_ausencia(uuid, date, date, text),
  public.quitar_ausencia(uuid), public.marcar_asistencia(uuid, text),
  public.registrar_evaluacion_telemedicina(uuid, text),
  public.decidir_telemedicina(uuid, boolean, uuid, text), public.mi_posicion_espera()
  from public, anon, authenticated, service_role;

grant execute on function
  public.has_role(uuid, public.app_role), public.is_staff(), public.my_patient_id(),
  public.reservar_cupo(uuid, uuid, boolean), public.cancelar_cita(uuid), public.mover_cita(uuid, uuid),
  public.actualizar_mis_datos(text, text, text, text),
  public.actualizar_paciente(uuid, text, text, text, text), public.registrar_ausencia(uuid, date, date, text),
  public.quitar_ausencia(uuid), public.marcar_asistencia(uuid, text),
  public.registrar_evaluacion_telemedicina(uuid, text),
  public.decidir_telemedicina(uuid, boolean, uuid, text), public.mi_posicion_espera()
  to authenticated;
