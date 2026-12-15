-- Mantener esta consulta alineada con supabase/diagnostico_agenda_demo.sql.
create function conecta_admin.plan_agenda_demo(_ahora timestamptz)
returns table (
  cupo_id uuid, ficha_id uuid, paciente text, fecha date, hora text, modalidad text,
  estado_actual text, estado_resultante text, accion text
)
language sql stable security invoker set search_path = '' as $$
with reloj as (
  select _ahora as ahora
), cupos as (
  select c.id as cupo_id, f.id as ficha_id, f.nombre as paciente,
    f.rut, f.estado_espera, c.fecha, c.hora, c.modalidad, c.estado as estado_actual,
    c.asistencia,
    case when c.hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      then (c.fecha + c.hora::time) at time zone 'America/Santiago'
    end as inicio,
    exists (
      select 1 from public.ausencias a
      where a.profesional_id = c.profesional_id and c.fecha between a.desde and a.hasta
    ) as ausencia,
    exists (
      select 1 from public.solicitudes_telemedicina t where t.cupo_id = c.id
    ) as vinculada
  from public.cupos c
  join public.pacientes f on f.id = c.paciente_id and f.es_ficticio is true
  where c.estado in ('reservada', 'afectada')
), orden as (
  select c.*,
    row_number() over (
      partition by c.ficha_id
      order by (c.estado_actual = 'reservada' and not c.ausencia) desc, c.inicio, c.cupo_id
    ) as posicion
  from cupos c
  cross join reloj r
  where c.inicio > r.ahora
    or (c.inicio is null and c.fecha >= (r.ahora at time zone 'America/Santiago')::date)
), cambios as (
  select o.*,
    case
      when o.estado_espera not in ('En espera', 'Citado') then o.estado_actual
      when o.rut = '27.450.873-5' or o.posicion > 1 then
        case when o.ausencia or o.estado_actual = 'afectada' then 'bloqueada' else 'disponible' end
      when o.ausencia then 'afectada'
      else o.estado_actual
    end as estado_resultante
  from orden o
)
select c.cupo_id, c.ficha_id, c.paciente, c.fecha, c.hora, c.modalidad,
  c.estado_actual, c.estado_resultante,
  case
    when c.estado_espera not in ('En espera', 'Citado') then 'fuera_de_alcance'
    when c.inicio is null then 'revisar_hora'
    when c.asistencia is not null and c.estado_resultante <> c.estado_actual then 'revisar_asistencia'
    when c.vinculada and c.estado_resultante in ('disponible', 'bloqueada') then 'revisar_telemedicina'
    when c.estado_resultante = 'disponible' then 'liberar'
    when c.estado_resultante = 'bloqueada' then 'liberar_bloqueado'
    when c.estado_resultante = 'afectada' then 'conservar_afectada'
    else 'conservar_reservada'
  end as accion
from cambios c
$$;

create function conecta_admin.normalizar_agenda_demo(_ahora timestamptz)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if _ahora is null then raise exception 'La fecha de referencia es obligatoria'; end if;

  -- Mantener estable el plan hasta finalizar la corrección, sin bloquear las lecturas.
  lock table public.pacientes, public.cupos, public.ausencias, public.solicitudes_telemedicina
    in share row exclusive mode;

  if not exists (
    select 1 from public.pacientes
    where es_ficticio and rut = '27.450.873-5' and estado_espera in ('En espera', 'Citado')
  ) then
    raise exception 'No se encontró la ficha activa demo de Andrés Olivares';
  end if;

  if exists (
    select 1 from conecta_admin.plan_agenda_demo(_ahora)
    where accion in ('revisar_hora', 'revisar_asistencia', 'revisar_telemedicina')
  ) then
    raise exception 'Hay cupos demo que requieren revisión; consulte la vista previa antes de corregir';
  end if;

  if not exists (
    select 1 from conecta_admin.plan_agenda_demo(_ahora) a
    join public.pacientes f on f.id = a.ficha_id
    where f.rut = '14.359.704-2' and a.accion = 'conservar_reservada'
  ) then
    raise exception 'Ana Pérez no tiene una reserva futura válida; revise la vista previa';
  end if;

  -- Actualizar cupos sin invocar RPC operativas que generan avisos.
  update public.cupos c
  set estado = a.estado_resultante,
    paciente_id = case when a.accion = 'conservar_afectada' then c.paciente_id end,
    reasignada = case when a.accion = 'conservar_afectada' then c.reasignada else false end,
    updated_at = now()
  from conecta_admin.plan_agenda_demo(_ahora) a
  where c.id = a.cupo_id
    and a.accion in ('liberar', 'liberar_bloqueado', 'conservar_afectada')
    and c.estado is distinct from a.estado_resultante;

  -- Una cita afectada sigue asignada y se mantiene como pendiente de reprogramar.
  with citados as (
    select distinct a.ficha_id
    from conecta_admin.plan_agenda_demo(_ahora) a
    where a.accion in ('conservar_reservada', 'conservar_afectada')
  ), estados as (
    select f.id, case when c.ficha_id is not null then 'Citado' else 'En espera' end as estado
    from public.pacientes f
    left join citados c on c.ficha_id = f.id
    where f.es_ficticio and f.estado_espera in ('En espera', 'Citado')
  )
  update public.pacientes f set estado_espera = e.estado
  from estados e where f.id = e.id and f.estado_espera is distinct from e.estado;
end
$$;

-- Completar agenda futura demo sin reemplazar reservas ni borrar historial.
create or replace function public._generar_agenda_demo()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ahora timestamptz := statement_timestamp();
  v_hoy date := (v_ahora at time zone 'America/Santiago')::date;
  v_ficha public.pacientes;
  v_cupo uuid;
begin
  lock table public.pacientes, public.cupos, public.ausencias, public.solicitudes_telemedicina
    in share row exclusive mode;

  insert into public.cupos(profesional_id, fecha, hora, modalidad, estado)
  select p.id, v_hoy + dia.n, turno.hora,
    case when turno.hora >= '15:00' and p.codigo <> 'd4' then 'telemedicina' else 'presencial' end,
    case when exists (
      select 1 from public.ausencias a
      where a.profesional_id = p.id and v_hoy + dia.n between a.desde and a.hasta
    ) then 'bloqueada' else 'disponible' end
  from public.profesionales p
  join public.especialidades s on s.id = p.especialidad_id
  join public.establecimientos e on e.id = s.establecimiento_id and e.es_ficticio is true
  cross join generate_series(1, 20) as dia(n)
  cross join (values ('08:30'), ('09:15'), ('10:00'), ('10:45'), ('11:30'), ('15:00'), ('15:45')) as turno(hora)
  where p.activo and extract(isodow from v_hoy + dia.n) <= 5
  on conflict (profesional_id, fecha, hora) do update
  set estado = 'bloqueada', updated_at = now()
  where excluded.estado = 'bloqueada'
    and cupos.estado = 'disponible' and cupos.paciente_id is null and cupos.asistencia is null;

  -- Solo las fichas marcadas como citadas sirven de entrada al generador.
  for v_ficha in
    select f.* from public.pacientes f
    join public.establecimientos e on e.id = f.establecimiento_id and e.es_ficticio is true
    where f.es_ficticio and f.estado_espera = 'Citado' and f.rut <> '27.450.873-5'
      and not exists (
        select 1 from public.cupos c
        where c.paciente_id = f.id and c.estado in ('reservada', 'afectada')
          and (c.fecha > v_hoy or (c.fecha = v_hoy and (
            case when c.hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              then ((c.fecha + c.hora::time) at time zone 'America/Santiago') > v_ahora
              else true end
          )))
      )
    order by f.rut, f.id
  loop
    select c.id into v_cupo
    from public.cupos c
    join public.profesionales p on p.id = c.profesional_id and p.activo
    join public.especialidades s on s.id = p.especialidad_id
    join public.establecimientos e on e.id = s.establecimiento_id and e.es_ficticio is true
    where c.estado = 'disponible' and c.paciente_id is null and c.asistencia is null
      and e.id = v_ficha.establecimiento_id
      and c.fecha between v_hoy + 1 and v_hoy + 20
      and extract(isodow from c.fecha) <= 5
      and c.hora in ('08:30', '09:15', '10:00', '10:45', '11:30', '15:00', '15:45')
      and not exists (
        select 1 from public.ausencias a
        where a.profesional_id = c.profesional_id and c.fecha between a.desde and a.hasta
      )
      and not exists (select 1 from public.solicitudes_telemedicina t where t.cupo_id = c.id)
    order by c.fecha, c.hora, c.id
    limit 1;

    if found then
      update public.cupos
      set estado = 'reservada', paciente_id = v_ficha.id, reasignada = false, updated_at = now()
      where id = v_cupo;
    else
      update public.pacientes set estado_espera = 'En espera' where id = v_ficha.id;
    end if;
  end loop;
end
$$;

-- Conservar la entrada privada existente, sin restaurar estados por RUT ni borrar tablas.
create or replace function public.reiniciar_demo()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise insufficient_privilege using message = 'No autorizado'; end if;
  perform public._generar_agenda_demo();
  perform public._audit('reiniciar_demo', 'sistema', null, '{}');
end
$$;

revoke all on function
  conecta_admin.plan_agenda_demo(timestamptz), conecta_admin.normalizar_agenda_demo(timestamptz),
  public._generar_agenda_demo(), public.reiniciar_demo()
  from public, anon, authenticated, service_role;

select conecta_admin.normalizar_agenda_demo(statement_timestamp());
