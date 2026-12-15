-- Run as the SQL owner after both migrations in a disposable local database.
-- Fixtures, helpers and writes are rolled back, including on a connection failure.
begin;

create schema conecta_pruebas;
revoke all on schema conecta_pruebas from public;
grant usage on schema conecta_pruebas to anon, authenticated;

create function conecta_pruebas.afirmar(ok boolean, caso text)
returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'Falló: %', caso; end if;
end
$$;

create function conecta_pruebas.rechazar(sentencia text, codigo text, caso text)
returns void language plpgsql as $$
begin
  begin
    execute sentencia;
  exception when others then
    if sqlstate = codigo then return; end if;
    raise;
  end;
  raise exception 'Esperaba rechazo: %', caso;
end
$$;

revoke all on all functions in schema conecta_pruebas from public;
grant execute on all functions in schema conecta_pruebas to anon, authenticated;

insert into public.pacientes(id, rut, nombre, estado_espera, prioridad, es_ficticio)
values
  ('10000000-0000-4000-8000-000000000001', 'DEMO-A', 'Paciente ficticio A', 'En espera', 'Alta', true),
  ('10000000-0000-4000-8000-000000000002', 'DEMO-B', 'Paciente ficticio B', 'En espera', 'Media', true);

insert into auth.users(id, email, raw_user_meta_data, email_confirmed_at)
values
  ('20000000-0000-4000-8000-000000000001', 'paciente-a@example.invalid', '{"rut":"DEMO-B","role":"administrador"}', now()),
  ('20000000-0000-4000-8000-000000000002', 'paciente-b@example.invalid', '{}', now()),
  ('20000000-0000-4000-8000-000000000003', 'funcionario@example.invalid', '{}', now());

delete from public.user_roles where user_id = '20000000-0000-4000-8000-000000000003';
insert into public.user_roles(user_id, role)
values ('20000000-0000-4000-8000-000000000003', 'funcionario');

select conecta_pruebas.afirmar(not exists (
  select 1 from public.pacientes
  where id in ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')
  and user_id is not null
), 'los metadatos de Auth no vinculan fichas');
select conecta_pruebas.afirmar(not exists (
  select 1 from public.user_roles
  where user_id = '20000000-0000-4000-8000-000000000001' and role <> 'paciente'
), 'los metadatos de Auth no asignan privilegios');

set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}';
select conecta_pruebas.afirmar((select count(*) = 0 from public.pacientes), 'cuenta sin vincular no accede a fichas');
select conecta_pruebas.afirmar((select count(*) = 0 from public.profesionales), 'cuenta sin vincular no accede al catálogo');
select conecta_pruebas.rechazar('select * from public.mi_posicion_espera()', '42501', 'posición sin ficha');
reset role;

select conecta_pruebas.rechazar(
  $$select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001')$$,
  'P0001', 'una cuenta de funcionario no puede vincularse como paciente'
);
select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001');
select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001');
select conecta_pruebas.rechazar(
  $$select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001')$$,
  '23505', 'la ficha no se puede reasignar a otra cuenta'
);
select conecta_pruebas.rechazar(
  $$select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')$$,
  '23505', 'la cuenta no se puede vincular a otra ficha'
);
select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002');
select conecta_pruebas.afirmar((select count(*) = 2 from public.registro_auditoria
  where accion = 'vincular_paciente_demo' and entidad_id in
    ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')),
  'las vinculaciones quedan auditadas una sola vez');

insert into public.cupos(id, profesional_id, fecha, hora, modalidad, estado, paciente_id)
select x.id, p.id, current_date + x.dias, '08:00', x.modalidad, x.estado, x.paciente_id
from public.profesionales p
cross join (values
  ('30000000-0000-4000-8000-000000000001'::uuid, 35, 'presencial', 'reservada', '10000000-0000-4000-8000-000000000001'::uuid),
  ('30000000-0000-4000-8000-000000000002'::uuid, 36, 'presencial', 'reservada', '10000000-0000-4000-8000-000000000002'::uuid),
  ('30000000-0000-4000-8000-000000000003'::uuid, 37, 'presencial', 'disponible', null::uuid),
  ('30000000-0000-4000-8000-000000000004'::uuid, 38, 'telemedicina', 'disponible', null::uuid)
) x(id, dias, modalidad, estado, paciente_id)
where p.codigo = 'd1';

insert into public.notificaciones(paciente_id, texto)
values ('10000000-0000-4000-8000-000000000001', 'Aviso ficticio A'),
       ('10000000-0000-4000-8000-000000000002', 'Aviso ficticio B');
insert into public.solicitudes_telemedicina(paciente_id, motivo)
values ('10000000-0000-4000-8000-000000000001', 'Evaluación ficticia A'),
       ('10000000-0000-4000-8000-000000000002', 'Evaluación ficticia B');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select conecta_pruebas.rechazar('select * from public.pacientes', '42501', 'visitante no lee pacientes');
select conecta_pruebas.rechazar('select * from public.cupos', '42501', 'visitante no lee cupos');
select conecta_pruebas.rechazar('select * from public.profesionales', '42501', 'visitante no lee el catálogo');
select conecta_pruebas.rechazar('select * from public.notificaciones', '42501', 'visitante no lee avisos');
select conecta_pruebas.rechazar('select * from public.solicitudes_telemedicina', '42501', 'visitante no lee telemedicina');
select conecta_pruebas.rechazar('select * from public.mi_posicion_espera()', '42501', 'visitante no invoca RPC');
select conecta_pruebas.rechazar('select public.reservar_cupo(null)', '42501', 'visitante no reserva');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}';
select conecta_pruebas.afirmar((select array_agg(id::text) = array['10000000-0000-4000-8000-000000000001'] from public.pacientes), 'A solo lee su ficha');
select conecta_pruebas.afirmar((select count(*) = 1 and bool_and(id = '30000000-0000-4000-8000-000000000001') from public.cupos), 'A solo lee su cita, sin cupos libres');
select conecta_pruebas.afirmar((select array_agg(texto) = array['Aviso ficticio A'] from public.notificaciones), 'A solo lee su aviso');
select conecta_pruebas.afirmar((select array_agg(motivo) = array['Evaluación ficticia A'] from public.solicitudes_telemedicina), 'A solo lee su evaluación');
select conecta_pruebas.afirmar((select count(*) = 1 and bool_and(id = auth.uid()) from public.profiles), 'A solo lee su perfil');
select conecta_pruebas.afirmar((select count(*) = 1 and bool_and(user_id = auth.uid() and role = 'paciente') from public.user_roles), 'A solo lee su rol');
select conecta_pruebas.afirmar((select count(*) = 0 from public.registro_auditoria), 'A no lee auditoría');
select conecta_pruebas.afirmar((select count(*) = 0 from public.ausencias), 'A no lee ausencias');
select conecta_pruebas.afirmar((select posicion = 1 and total = 2 from public.mi_posicion_espera()), 'A obtiene posición y total de su lista');
select conecta_pruebas.afirmar(not public.has_role('20000000-0000-4000-8000-000000000003', 'funcionario'), 'A no inspecciona roles ajenos');
select conecta_pruebas.rechazar(
  $$select public.reservar_cupo('30000000-0000-4000-8000-000000000003')$$,
  '42501', 'A no puede reservar, ni siquiera omitiendo paciente'
);
select conecta_pruebas.rechazar(
  $$select public.cancelar_cita('30000000-0000-4000-8000-000000000001')$$,
  '42501', 'A no puede cancelar su cita'
);
select conecta_pruebas.rechazar(
  $$select public.mover_cita('30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000003')$$,
  'P0001', 'A no puede mover su cita'
);
select conecta_pruebas.rechazar(
  $$select public.solicitar_telemedicina('Prueba ficticia')$$,
  '42883', 'la RPC antigua de telemedicina fue retirada'
);
select conecta_pruebas.rechazar(
  $$select public.registrar_evaluacion_telemedicina('10000000-0000-4000-8000-000000000001','Prueba ficticia')$$,
  '42501', 'A no puede iniciar evaluación'
);
select conecta_pruebas.rechazar(
  $$insert into public.solicitudes_telemedicina(paciente_id,motivo) values ('10000000-0000-4000-8000-000000000001','Prueba ficticia')$$,
  '42501', 'A no inserta solicitudes por tabla'
);
select conecta_pruebas.rechazar($$update public.cupos set estado = 'disponible'$$, '42501', 'A no actualiza cupos por tabla');
select conecta_pruebas.rechazar($$update public.pacientes set prioridad = 'Baja'$$, '42501', 'A no actualiza ficha por tabla');
select conecta_pruebas.rechazar($$update public.user_roles set role = 'administrador'$$, '42501', 'A no cambia roles');
select conecta_pruebas.rechazar($$select public._slot_label('30000000-0000-4000-8000-000000000002')$$, '42501', 'A no obtiene detalles ajenos por una función auxiliar');
select conecta_pruebas.rechazar($$select public.reiniciar_demo()$$, '42501', 'A no puede restablecer la agenda');
select conecta_pruebas.rechazar(
  $$select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002')$$,
  '42501', 'A no puede vincular fichas'
);
select public.actualizar_mis_datos('+56 9 0000 0000', 'contacto-a@example.invalid', 'Dirección ficticia', ' Coquimbo ');
select conecta_pruebas.afirmar((select comuna = 'Coquimbo' and prioridad = 'Alta' from public.pacientes), 'A actualiza comuna sin cambiar prioridad');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated"}';
select conecta_pruebas.afirmar((select array_agg(id::text) = array['10000000-0000-4000-8000-000000000002'] from public.pacientes), 'B solo lee su ficha');
select conecta_pruebas.afirmar((select count(*) = 1 and bool_and(id = '30000000-0000-4000-8000-000000000002') from public.cupos), 'B solo lee su cita');
select conecta_pruebas.afirmar((select array_agg(texto) = array['Aviso ficticio B'] from public.notificaciones), 'B solo lee su aviso');
select conecta_pruebas.afirmar((select array_agg(motivo) = array['Evaluación ficticia B'] from public.solicitudes_telemedicina), 'B solo lee su evaluación');
select conecta_pruebas.afirmar((select posicion = 2 and total = 2 from public.mi_posicion_espera()), 'B obtiene su propia posición');
select conecta_pruebas.afirmar((select comuna = '' from public.pacientes), 'editar A no altera B');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000003","role":"authenticated"}';
select conecta_pruebas.afirmar((select count(*) = 2 from public.pacientes where rut in ('DEMO-A','DEMO-B')), 'funcionario lee ambas fichas');
select conecta_pruebas.afirmar(public.is_staff(), 'funcionario tiene rol operativo');
select conecta_pruebas.rechazar('select * from public.mi_posicion_espera()', '42501', 'funcionario sin ficha no invoca posición de paciente');
select public.cancelar_cita('30000000-0000-4000-8000-000000000001');
select public.reservar_cupo('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001');
select public.mover_cita('30000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000001');
select public.decidir_telemedicina(
  public.registrar_evaluacion_telemedicina('10000000-0000-4000-8000-000000000002','Evaluación interna ficticia'),
  true, '30000000-0000-4000-8000-000000000004'
);
select conecta_pruebas.afirmar((select count(*) = 5 from public.registro_auditoria
  where user_id = auth.uid() and accion in ('cancelar_cita','reservar_cupo','mover_cita',
    'registrar_evaluacion_telemedicina','decidir_telemedicina')), 'funcionario gestiona y audita las operaciones');
select conecta_pruebas.afirmar((select estado = 'reservada' and modalidad = 'telemedicina'
  and paciente_id = '10000000-0000-4000-8000-000000000002' from public.cupos
  where id = '30000000-0000-4000-8000-000000000004'), 'funcionario asigna control remoto a B');
select conecta_pruebas.rechazar(
  $$select conecta_admin.vincular_paciente_demo('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001')$$,
  '42501', 'funcionario no tiene permisos de aprovisionamiento'
);
reset role;

rollback;
