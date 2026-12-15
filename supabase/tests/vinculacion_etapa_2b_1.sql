-- Ejecutar como propietario SQL después de 0003 en la base local desechable.
begin;

create schema conecta_pruebas_vinculo;
revoke all on schema conecta_pruebas_vinculo from public;
grant usage on schema conecta_pruebas_vinculo to anon, authenticated, service_role;

create function conecta_pruebas_vinculo.afirmar(ok boolean, caso text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if ok is not true then raise exception 'Falló: %', caso; end if;
end
$$;

create function conecta_pruebas_vinculo.rechazar(sentencia text, codigo text, caso text)
returns void language plpgsql security invoker set search_path = '' as $$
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

revoke all on all functions in schema conecta_pruebas_vinculo from public;
grant execute on all functions in schema conecta_pruebas_vinculo to anon, authenticated, service_role;

insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data) values
  ('a1000000-0000-4000-8000-000000000001', 'a-2b@example.invalid', now(), '{"role":"administrador"}'),
  ('a1000000-0000-4000-8000-000000000002', 'b-2b@example.invalid', now(), '{}'),
  ('a1000000-0000-4000-8000-000000000003', 'sin-vinculo-2b@example.invalid', now(), '{}'),
  ('a1000000-0000-4000-8000-000000000004', 'pendiente-2b@example.invalid', now(), '{}'),
  ('a1000000-0000-4000-8000-000000000005', 'sin-confirmar-2b@example.invalid', null, '{}'),
  ('a1000000-0000-4000-8000-000000000006', 'staff-2b@example.invalid', now(), '{}');
insert into auth.sessions (id, user_id)
select ('a101' || substring(u.id::text from 5))::uuid, u.id
from auth.users u where u.id::text like 'a1000000-0000-4000-8000-%';

insert into public.user_roles(user_id, role)
values ('a1000000-0000-4000-8000-000000000006', 'funcionario');

insert into conecta_portal_privado.fichas(id) values
  ('a2000000-0000-4000-8000-000000000001'),
  ('a2000000-0000-4000-8000-000000000002'),
  ('a2000000-0000-4000-8000-000000000003');

insert into public.portal_citas(id, ficha_id, revision, especialidad, establecimiento, inicio_en, estado_hospitalario)
values
  ('a3000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001',1,'Especialidad A','Centro ficticio','2030-12-01T15:00:00Z','asignada'),
  ('a3000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002',1,'Especialidad B','Centro ficticio','2030-12-02T15:00:00Z','asignada'),
  ('a3000000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000003',1,'Especialidad C','Centro ficticio','2030-12-03T15:00:00Z','asignada');

insert into public.portal_solicitudes_espera(id, ficha_id, especialidad, establecimiento, estado_hospitalario, actualizada_en)
values
  ('a4000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Especialidad A','Centro ficticio','cita_asignada',now()),
  ('a4000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','Especialidad B','Centro ficticio','en_espera',now()),
  ('a4000000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000003','Especialidad C','Centro ficticio','cita_asignada',now());

-- Un vínculo histórico de la demo tampoco habilita la proyección ni las tablas antiguas.
insert into public.pacientes(id, rut, nombre, es_ficticio)
values ('a5000000-0000-4000-8000-000000000003', 'DEMO-2B', 'Ficha antigua ficticia', true);
select conecta_admin.vincular_paciente_demo('a1000000-0000-4000-8000-000000000003','a5000000-0000-4000-8000-000000000003');

select conecta_pruebas_vinculo.rechazar(
  $$select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','verificada')$$,
  '23514', 'requiere una transición inicial a pendiente');
select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','pendiente');
select conecta_pruebas_vinculo.rechazar(
  $$select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001','pendiente')$$,
  '23505', 'otra cuenta no puede reservar una ficha pendiente');
select conecta_pruebas_vinculo.rechazar(
  $$select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002','pendiente')$$,
  '23514', 'una cuenta requiere revocación antes de cambiar de ficha');
select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','verificada');
select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','verificada');
select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','pendiente');
select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000002','verificada');
select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000004','a2000000-0000-4000-8000-000000000003','pendiente');
select conecta_pruebas_vinculo.rechazar(
  $$select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000005','a2000000-0000-4000-8000-000000000003','pendiente')$$,
  '42501', 'el correo pendiente impide iniciar un vínculo');
select conecta_pruebas_vinculo.rechazar(
  $$select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000006','a2000000-0000-4000-8000-000000000003','pendiente')$$,
  '42501', 'una cuenta de funcionario queda fuera del flujo de pacientes');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select conecta_pruebas_vinculo.rechazar('select public.estado_vinculacion_portal()', '42501', 'visitante no consulta vínculo');
select conecta_pruebas_vinculo.rechazar('select id from public.portal_citas', '42501', 'visitante no lee citas');
select conecta_pruebas_vinculo.rechazar('select id from public.portal_solicitudes_espera', '42501', 'visitante no lee espera');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","session_id":"a1010000-0000-4000-8000-000000000001","role":"authenticated","user_metadata":{"role":"administrador"}}';
select conecta_pruebas_vinculo.afirmar(
  public.estado_vinculacion_portal() ->> 'cuentaId' = 'a1000000-0000-4000-8000-000000000001'
  and public.estado_vinculacion_portal() #>> '{vinculacion,estado}' = 'verificada'
  and public.estado_vinculacion_portal() #>> '{vinculacion,fichaId}' = 'a2000000-0000-4000-8000-000000000001'
  and public.estado_vinculacion_portal() #>> '{vinculacion,verificadaEn}' ~ 'T[0-9:.]+Z$',
  'RPC usa auth.uid y devuelve fecha ISO');
select conecta_pruebas_vinculo.afirmar(
  (select array_agg(id::text) from public.portal_citas) = array['a3000000-0000-4000-8000-000000000001'],
  'A solo ve su cita');
select conecta_pruebas_vinculo.afirmar(
  (select array_agg(id::text) from public.portal_solicitudes_espera) = array['a4000000-0000-4000-8000-000000000001'],
  'A solo ve su solicitud');
select conecta_pruebas_vinculo.afirmar(
  not exists (select id from public.portal_citas where id = 'a3000000-0000-4000-8000-000000000002')
  and not exists (select id from public.portal_solicitudes_espera where id = 'a4000000-0000-4000-8000-000000000002'),
  'un UUID conocido no concede acceso');
select conecta_pruebas_vinculo.rechazar('select ficha_id from public.portal_citas', '42501', 'la FK de citas queda privada');
select conecta_pruebas_vinculo.rechazar('select ficha_id from public.portal_solicitudes_espera', '42501', 'la FK de espera queda privada');
select conecta_pruebas_vinculo.rechazar('select * from conecta_portal_privado.vinculos', '42501', 'no se enumeran vínculos');
select conecta_pruebas_vinculo.rechazar('select * from conecta_portal_privado.auditoria_vinculos', '42501', 'la bitácora es privada');
select conecta_pruebas_vinculo.rechazar(
  $$select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002','verificada')$$,
  '42501', 'el paciente no modifica su vínculo');
select conecta_pruebas_vinculo.rechazar($$update public.user_roles set role = 'administrador'$$, '42501', 'el paciente no cambia roles');
select conecta_pruebas_vinculo.rechazar($$update public.portal_citas set estado_hospitalario = 'cancelada'$$, '42501', 'el paciente no cambia citas');
select conecta_pruebas_vinculo.rechazar($$update public.portal_solicitudes_espera set estado_hospitalario = 'cerrada'$$, '42501', 'el paciente no cambia la espera');
select conecta_pruebas_vinculo.rechazar('select public.reservar_cupo(null)', '42501', 'los metadatos no habilitan RPC de agenda');
select conecta_pruebas_vinculo.rechazar('select public.cancelar_cita(null)', '42501', 'el paciente no cancela cupos');
select conecta_pruebas_vinculo.rechazar('select public._slot_label(null)', '42501', 'el auxiliar de agenda permanece privado');

set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000002","session_id":"a1010000-0000-4000-8000-000000000002","role":"authenticated"}';
select conecta_pruebas_vinculo.afirmar(
  (select array_agg(id::text) from public.portal_citas) = array['a3000000-0000-4000-8000-000000000002']
  and (select array_agg(id::text) from public.portal_solicitudes_espera) = array['a4000000-0000-4000-8000-000000000002']
  and public.estado_vinculacion_portal() #>> '{vinculacion,fichaId}' = 'a2000000-0000-4000-8000-000000000002',
  'B solo obtiene sus registros');

set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000003","session_id":"a1010000-0000-4000-8000-000000000003","role":"authenticated"}';
select conecta_pruebas_vinculo.afirmar(
  public.estado_vinculacion_portal() -> 'vinculacion' = '{"estado":"sin_vincular"}'::jsonb
  and not exists (select id from public.portal_citas)
  and not exists (select id from public.portal_solicitudes_espera)
  and not exists (select id from public.pacientes)
  and not exists (select id from public.cupos),
  'una cuenta sin vínculo y con ficha demo previa queda aislada');
select conecta_pruebas_vinculo.rechazar('select public.mi_posicion_espera()', '42501', 'RPC de espera heredada revocada');
select conecta_pruebas_vinculo.rechazar(
  'select public.actualizar_mis_datos(null,null,null,null)', '42501', 'RPC de contacto heredada revocada');

set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000004","session_id":"a1010000-0000-4000-8000-000000000004","role":"authenticated"}';
select conecta_pruebas_vinculo.afirmar(
  public.estado_vinculacion_portal() #>> '{vinculacion,estado}' = 'pendiente'
  and public.estado_vinculacion_portal() #>> '{vinculacion,fichaId}' is null
  and not exists (select id from public.portal_citas)
  and not exists (select id from public.portal_solicitudes_espera),
  'el vínculo pendiente no habilita información hospitalaria');

set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","session_id":"a1010000-0000-4000-8000-000000000001","role":"authenticated","user_metadata":{"role":"administrador"}}';
select conecta_pruebas_vinculo.afirmar(
  exists (select id from public.portal_citas), 'la sesión de A lee antes de revocar');
reset role;
select conecta_portal_privado.cambiar_vinculo('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','revocada');
set local role authenticated;
-- Mismas claims de A, sin renovar la sesión.
select conecta_pruebas_vinculo.afirmar(
  public.estado_vinculacion_portal() #>> '{vinculacion,estado}' = 'revocada'
  and public.estado_vinculacion_portal() #>> '{vinculacion,fichaId}' is null
  and not exists (select id from public.portal_citas)
  and not exists (select id from public.portal_solicitudes_espera),
  'la revocación corta las lecturas nuevas aunque la sesión siga vigente');
reset role;

set local role service_role;
select conecta_pruebas_vinculo.rechazar('select public.estado_vinculacion_portal()', '42501', 'service_role carece de EXECUTE directo');
select conecta_pruebas_vinculo.rechazar('select id from public.portal_citas', '42501', 'BYPASSRLS no sustituye una concesión de columnas');
reset role;

select conecta_pruebas_vinculo.afirmar(
  (select array_agg(estado_nuevo order by id) from conecta_portal_privado.auditoria_vinculos
   where cuenta_id = 'a1000000-0000-4000-8000-000000000001') = array['pendiente','verificada','revocada']
  and not exists (select 1 from conecta_portal_privado.auditoria_vinculos where actor_sql <> current_user or sesion_sql <> session_user),
  'auditoría privada con transiciones ordenadas, actor y reintento idempotente');

rollback;
