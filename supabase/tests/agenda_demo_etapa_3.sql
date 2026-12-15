-- Ejecutar solo en una base local desechable con 0000, 0001 y 0002 aplicadas.
begin;

create schema conecta_pruebas_agenda;
create function conecta_pruebas_agenda.afirmar(ok boolean, caso text)
returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'Falló: %', caso; end if;
end
$$;

do $pruebas$
declare
  hoy date := (statement_timestamp() at time zone 'America/Santiago')::date;
  dia date := hoy + 40;
  desde timestamptz := (dia + time '08:00') at time zone 'America/Santiago';
  ana uuid := (select id from public.pacientes where rut = '14.359.704-2' and es_ficticio);
  andres uuid := (select id from public.pacientes where rut = '27.450.873-5' and es_ficticio);
  hospital uuid := (select establecimiento_id from public.pacientes where id = ana);
  ausente uuid := (select id from public.profesionales where codigo = 'd1');
  presente uuid := (select id from public.profesionales where codigo = 'd2');
  fecha_generada date := (
    select hoy + n
    from generate_series(8, 20) n
    where extract(isodow from hoy + n) <= 5
      and not exists (
        select 1 from public.cupos c where c.profesional_id = ausente and c.fecha = hoy + n
          and c.estado in ('reservada', 'afectada')
      )
    order by n
    limit 1
  );
  cuenta_ana uuid := gen_random_uuid();
  cuenta_andres uuid := gen_random_uuid();
  cuenta_staff uuid := gen_random_uuid();
  caso_afectado uuid := gen_random_uuid();
  caso_cerrado uuid := gen_random_uuid();
  caso_externo uuid := gen_random_uuid();
  caso_generado uuid := gen_random_uuid();
  caso_staff uuid := gen_random_uuid();
  keep_ana uuid := gen_random_uuid();
  pasado_ana uuid := gen_random_uuid();
  dup_ana uuid := gen_random_uuid();
  absent_ana uuid := gen_random_uuid();
  libera_andres uuid := gen_random_uuid();
  conserva_afectada uuid := gen_random_uuid();
  externo_uno uuid := gen_random_uuid();
  externo_dos uuid := gen_random_uuid();
  cerrado_uno uuid := gen_random_uuid();
  cerrado_dos uuid := gen_random_uuid();
  solicitud uuid := gen_random_uuid();
  snapshot jsonb;
  despues jsonb;
  historia jsonb;
  futuro_generado jsonb;
  sin_reserva boolean := false;
  rechazo_tele boolean := false;
  primer_cupo_staff uuid;
  segundo_cupo_staff uuid;
begin
  perform conecta_pruebas_agenda.afirmar(not exists (
    select 1 from conecta_admin.plan_agenda_demo(statement_timestamp())
    where accion in ('liberar', 'liberar_bloqueado')
  ), 'la propia migración ya corrigió las reservas originales');

  insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
  values
    (cuenta_ana, 'ana-agenda@example.invalid', '{}', now()),
    (cuenta_andres, 'andres-agenda@example.invalid', '{}', now()),
    (cuenta_staff, 'staff-agenda@example.invalid', '{}', now());
  perform conecta_admin.vincular_paciente_demo(cuenta_ana, ana);
  perform conecta_admin.vincular_paciente_demo(cuenta_andres, andres);
  update public.user_roles set role = 'funcionario' where user_id = cuenta_staff;

  insert into public.pacientes (id, rut, nombre, estado_espera, establecimiento_id, es_ficticio)
  values
    (caso_afectado, 'TEST-AFECTADA', 'Ficha sintética afectada', 'En espera', hospital, true),
    (caso_cerrado, 'TEST-CERRADA', 'Ficha sintética cerrada', 'Atendido', hospital, true),
    (caso_externo, 'TEST-EXTERNA', 'Ficha sintética fuera de la demo', 'En espera', hospital, false),
    (caso_generado, 'TEST-GENERADA', 'Ficha sintética para generación', 'Citado', hospital, true),
    (caso_staff, 'TEST-STAFF', 'Ficha sintética para operación', 'En espera', hospital, true);

  insert into public.ausencias (profesional_id, desde, hasta, motivo)
  values
    (ausente, dia, dia, 'Ausencia sintética para normalización'),
    (ausente, fecha_generada, fecha_generada, 'Ausencia sintética para generación');

  -- Una reserva anterior a la válida de Ana coincide con la ausencia.
  insert into public.cupos (id, profesional_id, fecha, hora, estado, paciente_id, reasignada)
  values
    (absent_ana, ausente, dia, '08:30', 'reservada', ana, true),
    (keep_ana, presente, dia, '09:15', 'reservada', ana, true),
    (dup_ana, presente, dia, '10:00', 'reservada', ana, true),
    (libera_andres, presente, dia, '10:45', 'reservada', andres, false),
    (conserva_afectada, ausente, dia, '11:30', 'reservada', caso_afectado, true),
    (cerrado_uno, presente, dia, '12:00', 'reservada', caso_cerrado, false),
    (cerrado_dos, presente, dia, '12:15', 'reservada', caso_cerrado, false),
    (externo_uno, presente, dia, '12:30', 'reservada', caso_externo, false),
    (externo_dos, presente, dia, '12:45', 'reservada', caso_externo, false);
  insert into public.cupos (id, profesional_id, fecha, hora, estado, paciente_id, asistencia)
  values (pasado_ana, presente, dia, '07:30', 'reservada', ana, 'asistió');
  insert into public.notificaciones(paciente_id, texto) values (ana, 'Aviso sintético preexistente');
  insert into public.solicitudes_telemedicina(id, paciente_id, motivo, estado, cupo_id)
  values (solicitud, ana, 'Telemedicina sintética para proteger', 'Aprobada', dup_ana);

  begin
    perform conecta_admin.normalizar_agenda_demo(desde);
  exception when raise_exception then
    if sqlerrm like 'Hay cupos demo que requieren revisión%' then rechazo_tele := true;
    else raise;
    end if;
  end;
  perform conecta_pruebas_agenda.afirmar(rechazo_tele, 'una cita vinculada a telemedicina requiere revisión');
  perform conecta_pruebas_agenda.afirmar(
    (select estado = 'reservada' from public.cupos where id = dup_ana), 'el rechazo no libera el cupo');
  update public.solicitudes_telemedicina set cupo_id = keep_ana where id = solicitud;

  begin
    perform conecta_admin.normalizar_agenda_demo((dia + 1)::timestamp at time zone 'America/Santiago');
  exception when raise_exception then
    if sqlerrm like 'Ana Pérez no tiene una reserva futura válida%' then sin_reserva := true;
    else raise;
    end if;
  end;
  perform conecta_pruebas_agenda.afirmar(sin_reserva, 'si no hay reserva futura de Ana se detiene la corrección');

  snapshot := jsonb_build_array(
    (select jsonb_agg(to_jsonb(a) order by a.id) from auth.users a),
    (select jsonb_agg(to_jsonb(p) order by p.id) from public.profiles p),
    (select jsonb_agg(to_jsonb(r) order by r.id) from public.user_roles r),
    (select jsonb_agg(to_jsonb(p) - 'estado_espera' order by p.id) from public.pacientes p),
    (select jsonb_agg(to_jsonb(a) order by a.id) from public.ausencias a),
    (select jsonb_agg(to_jsonb(t) order by t.id) from public.solicitudes_telemedicina t),
    (select jsonb_agg(to_jsonb(n) order by n.id) from public.notificaciones n),
    (select jsonb_agg(to_jsonb(a) order by a.id) from public.registro_auditoria a)
  );
  select jsonb_agg(to_jsonb(c) order by c.id) into historia from public.cupos c where c.fecha < dia;

  perform conecta_pruebas_agenda.afirmar(
    (select accion = 'conservar_reservada' from conecta_admin.plan_agenda_demo(desde) where cupo_id = keep_ana),
    'la vista previa elige la próxima reserva válida de Ana');
  perform conecta_pruebas_agenda.afirmar(
    (select accion = 'liberar' from conecta_admin.plan_agenda_demo(desde) where cupo_id = dup_ana),
    'la vista previa identifica la reserva sobrante');
  perform conecta_pruebas_agenda.afirmar(
    (select accion = 'liberar_bloqueado' from conecta_admin.plan_agenda_demo(desde) where cupo_id = absent_ana),
    'la vista previa mantiene bloqueado el cupo ausente');
  perform conecta_pruebas_agenda.afirmar(not exists (
    select 1 from conecta_admin.plan_agenda_demo(desde) where cupo_id = pasado_ana
  ), 'un cupo anterior del mismo día queda fuera del plan según la hora de Chile');

  perform conecta_admin.normalizar_agenda_demo(desde);

  perform conecta_pruebas_agenda.afirmar(
    (select estado = 'reservada' and paciente_id = ana and reasignada from public.cupos where id = keep_ana),
    'conserva íntegra la próxima cita válida de Ana');
  perform conecta_pruebas_agenda.afirmar(
    (select estado = 'disponible' and paciente_id is null and not reasignada from public.cupos where id = dup_ana),
    'libera la duplicada sin ausencia');
  perform conecta_pruebas_agenda.afirmar(
    (select estado = 'bloqueada' and paciente_id is null from public.cupos where id = absent_ana),
    'la duplicada con ausencia queda bloqueada');
  perform conecta_pruebas_agenda.afirmar(
    (select estado = 'afectada' and paciente_id = caso_afectado and reasignada from public.cupos where id = conserva_afectada),
    'una única cita bajo ausencia conserva el vínculo y queda afectada');
  perform conecta_pruebas_agenda.afirmar(
    (select estado_espera = 'Citado' from public.pacientes where id = caso_afectado),
    'una cita afectada sigue asignada y pendiente de reprogramar');
  perform conecta_pruebas_agenda.afirmar(
    (select estado_espera = 'Citado' and user_id = cuenta_ana from public.pacientes where id = ana),
    'Ana queda citada con su vínculo');
  perform conecta_pruebas_agenda.afirmar(
    (select estado_espera = 'En espera' and user_id = cuenta_andres from public.pacientes where id = andres)
    and (select paciente_id is null and estado = 'disponible' from public.cupos where id = libera_andres),
    'Andrés sigue vinculado y en espera, sin reserva futura');
  perform conecta_pruebas_agenda.afirmar(
    (select estado_espera = 'En espera' from public.pacientes where id = caso_generado),
    'una ficha activa sin citas vuelve a espera');
  perform conecta_pruebas_agenda.afirmar(
    (select count(*) = 2 and bool_and(estado = 'reservada') from public.cupos
     where id in (cerrado_uno, cerrado_dos) and paciente_id = caso_cerrado)
    and (select estado_espera = 'Atendido' from public.pacientes where id = caso_cerrado),
    'un caso cerrado queda fuera del ajuste automático');
  perform conecta_pruebas_agenda.afirmar(
    (select count(*) = 2 and bool_and(estado = 'reservada') from public.cupos
     where id in (externo_uno, externo_dos) and paciente_id = caso_externo),
    'la limitación demo no afecta fichas fuera de la demo');
  perform conecta_pruebas_agenda.afirmar(
    historia is not distinct from (select jsonb_agg(to_jsonb(c) order by c.id) from public.cupos c where c.fecha < dia),
    'la corrección conserva los cupos anteriores a la fecha de referencia');
  perform conecta_pruebas_agenda.afirmar(
    (select estado = 'reservada' and paciente_id = ana and asistencia = 'asistió' from public.cupos where id = pasado_ana),
    'la corrección conserva la asistencia de un cupo anterior del mismo día');

  -- Una nueva ejecución mantiene la reserva y no vuelve a liberar nada.
  perform conecta_admin.normalizar_agenda_demo(desde);
  perform conecta_pruebas_agenda.afirmar(not exists (
    select 1 from conecta_admin.plan_agenda_demo(desde) where accion in ('liberar', 'liberar_bloqueado')
  ), 'la corrección es repetible');

  -- Generar una agenda en el horizonte real. Abrir un día sin cupos para comprobar
  -- la creación de turnos bloqueados y de una única asignación para esta ficha.
  delete from public.cupos where profesional_id = ausente and fecha = fecha_generada
    and paciente_id is null and estado = 'disponible' and hora = '08:30';
  update public.pacientes set estado_espera = 'Citado' where id = caso_generado;
  perform public._generar_agenda_demo();
  select jsonb_agg(to_jsonb(c) order by c.id) into futuro_generado from public.cupos c;
  perform public._generar_agenda_demo();
  perform conecta_pruebas_agenda.afirmar(
    futuro_generado is not distinct from (select jsonb_agg(to_jsonb(c) order by c.id) from public.cupos c),
    'repetir la generación no sustituye ni incorpora reservas adicionales');
  perform conecta_pruebas_agenda.afirmar(
    (select count(*) = 1 and bool_and(estado = 'reservada') from public.cupos
     where paciente_id = caso_generado and fecha > hoy),
    'la generación crea una única reserva para la ficha citada seleccionada');
  perform conecta_pruebas_agenda.afirmar(
    (select estado_espera = 'Citado' from public.pacientes where id = caso_generado),
    'la ficha con reserva nueva conserva el estado citado');
  perform conecta_pruebas_agenda.afirmar(exists (
    select 1 from public.cupos
    where profesional_id = ausente and fecha = fecha_generada and estado = 'bloqueada' and hora = '08:30'
  ) and not exists (
    select 1 from public.cupos where profesional_id = ausente and fecha = fecha_generada and estado <> 'bloqueada'
  ), 'la generación respeta las ausencias en cupos nuevos y disponibles');

  despues := jsonb_build_array(
    (select jsonb_agg(to_jsonb(a) order by a.id) from auth.users a),
    (select jsonb_agg(to_jsonb(p) order by p.id) from public.profiles p),
    (select jsonb_agg(to_jsonb(r) order by r.id) from public.user_roles r),
    (select jsonb_agg(to_jsonb(p) - 'estado_espera' order by p.id) from public.pacientes p),
    (select jsonb_agg(to_jsonb(a) order by a.id) from public.ausencias a),
    (select jsonb_agg(to_jsonb(t) order by t.id) from public.solicitudes_telemedicina t),
    (select jsonb_agg(to_jsonb(n) order by n.id) from public.notificaciones n),
    (select jsonb_agg(to_jsonb(a) order by a.id) from public.registro_auditoria a)
  );
  perform conecta_pruebas_agenda.afirmar(snapshot = despues,
    'corrección y generación preservan fichas, cuentas, vínculos, roles, ausencias, solicitudes, avisos y auditoría');

  -- El flujo operativo de funcionarios sigue aceptando múltiples citas.
  select id into primer_cupo_staff from public.cupos
  where estado = 'disponible' and fecha > hoy order by fecha, hora, id limit 1;
  select id into segundo_cupo_staff from public.cupos
  where estado = 'disponible' and fecha > hoy and id <> primer_cupo_staff
  order by fecha, hora, id limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', cuenta_staff)::text, true);
  perform public.reservar_cupo(primer_cupo_staff, caso_staff);
  perform public.reservar_cupo(segundo_cupo_staff, caso_staff);
  perform public._generar_agenda_demo();
  perform conecta_pruebas_agenda.afirmar(
    (select count(*) = 2 from public.cupos where paciente_id = caso_staff and estado = 'reservada'),
    'el flujo operativo de funcionarios conserva la posibilidad de múltiples reservas');
end
$pruebas$;

-- Los controles privados conservan sus ACL incluso con los grants por defecto de Supabase.
select conecta_pruebas_agenda.afirmar(not exists (
  select 1
  from (values ('anon'), ('authenticated'), ('service_role')) as r(rol)
  cross join (values
    ('public._generar_agenda_demo()'), ('public.reiniciar_demo()'),
    ('conecta_admin.plan_agenda_demo(timestamptz)'), ('conecta_admin.normalizar_agenda_demo(timestamptz)')
  ) as f(firma)
  where has_function_privilege(r.rol, to_regprocedure(f.firma), 'EXECUTE')
), 'ningún rol de la Data API puede generar, reiniciar o normalizar la agenda demo');

select conecta_pruebas_agenda.afirmar(
  (select relrowsecurity from pg_class where oid = 'public.cupos'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.pacientes'::regclass),
  'RLS continúa activo en fichas y cupos');

rollback;
