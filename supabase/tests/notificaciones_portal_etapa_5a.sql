-- Laboratorio local, después de 0005. Todas las filas se revierten.
begin;

create schema prueba_avisos;
grant usage on schema prueba_avisos to authenticated, anon, service_role;
create function prueba_avisos.id(grupo integer, n integer) returns uuid
language sql immutable as $$
  select format('e50%s0000-0000-4000-8000-%s', grupo, lpad(n::text,12,'0'))::uuid
$$;
create function prueba_avisos.exige(ok boolean, caso text) returns void
language plpgsql set search_path = '' as $$
begin
  if ok is not true then raise exception '%', caso; end if;
end $$;
create function prueba_avisos.denegado(sentencia text, esperado text default '42501') returns void
language plpgsql security invoker set search_path = '' as $$
begin
  begin execute sentencia; exception when others then
    if sqlstate = esperado then return; end if;
    raise;
  end;
  raise exception 'Se esperaba %', esperado;
end $$;
create function prueba_avisos.huella() returns text language sql stable set search_path = '' as $$
  select md5(jsonb_build_array(
    (select jsonb_agg(to_jsonb(c) order by c.id) from public.portal_citas c),
    (select jsonb_agg(to_jsonb(s) order by s.id) from public.portal_solicitudes_espera s),
    (select jsonb_agg(to_jsonb(c) order by c.id) from public.cupos c),
    (select jsonb_agg(to_jsonb(p) order by p.id) from public.pacientes p),
    (select jsonb_agg(to_jsonb(a) order by a.id) from public.ausencias a),
    (select jsonb_agg(to_jsonb(p) order by p.id) from public.profesionales p),
    (select jsonb_agg(to_jsonb(n) order by n.id) from public.notificaciones n)
  )::text)
$$;
revoke all on all functions in schema prueba_avisos from public;
grant execute on function prueba_avisos.id(integer,integer), prueba_avisos.exige(boolean,text),
  prueba_avisos.denegado(text,text) to authenticated, anon, service_role;

insert into auth.users (id,email,email_confirmed_at)
select prueba_avisos.id(0,n),format('prueba-%s-etapa5a@example.invalid',n),now()
from generate_series(1,5) n;
insert into auth.sessions (id,user_id,created_at,updated_at)
select prueba_avisos.id(1,n),prueba_avisos.id(0,n),now(),now() from generate_series(1,5) n;
insert into conecta_portal_privado.fichas (id)
select prueba_avisos.id(2,n) from (values (1),(2),(4),(5)) v(n);
select conecta_portal_privado.cambiar_vinculo(prueba_avisos.id(0,n),prueba_avisos.id(2,n),'pendiente')
from (values (1),(2),(4),(5)) v(n);
select conecta_portal_privado.cambiar_vinculo(prueba_avisos.id(0,n),prueba_avisos.id(2,n),'verificada')
from (values (1),(2),(5)) v(n);
select conecta_portal_privado.cambiar_vinculo(prueba_avisos.id(0,5),prueba_avisos.id(2,5),'revocada');

insert into public.portal_citas (id,ficha_id,revision,especialidad,establecimiento,inicio_en,estado_hospitalario,abre_en,cierra_en)
select prueba_avisos.id(3,n),prueba_avisos.id(2,ficha),revision,'Área sintética','Centro local',
  now()+interval '3 days',estado,now()-interval '1 day',now()+interval '1 day'
from (values (1,1,1,'asignada'),(2,1,2,'asignada'),(3,1,2,'cancelada'),
  (4,2,1,'asignada'),(5,4,1,'asignada')) v(n,ficha,revision,estado);
insert into public.portal_solicitudes_espera(id,ficha_id,especialidad,establecimiento,estado_hospitalario,actualizada_en)
values (prueba_avisos.id(4,1),prueba_avisos.id(2,1),'Área sintética','Centro local','en_espera',now());
create temp table huella_avisos as select prueba_avisos.huella() antes;

select prueba_avisos.exige(conecta_portal_privado.publicar_evento_portal(prueba_avisos.id(5,n),evento,prueba_avisos.id(grupo,registro),revision),'publicación ' || evento)
from (values (1,'nueva_cita',3,1,1),(2,'actualizacion_cita',3,2,2),(3,'cancelacion_cita',3,3,2),
  (4,'actualizacion_espera',4,1,null),(5,'nueva_cita',3,4,1)) v(n,evento,grupo,registro,revision);
select prueba_avisos.exige(not conecta_portal_privado.publicar_evento_portal(prueba_avisos.id(5,1),'nueva_cita',prueba_avisos.id(3,1),1),'repetición de origen');
select prueba_avisos.exige(not conecta_portal_privado.publicar_evento_portal(prueba_avisos.id(5,6),'nueva_cita',prueba_avisos.id(3,1),1),'repetición del mismo evento con otro origen');
select prueba_avisos.exige(not conecta_portal_privado.publicar_evento_portal(prueba_avisos.id(5,7),'nueva_cita',prueba_avisos.id(3,5),1),'no emite para vínculo pendiente');
select prueba_avisos.denegado($s$select conecta_portal_privado.publicar_evento_portal(prueba_avisos.id(5,8),'nueva_cita',prueba_avisos.id(3,2),2)$s$,'22023');
select prueba_avisos.exige(conecta_portal_privado.generar_recordatorio_portal(prueba_avisos.id(5,9),prueba_avisos.id(3,1),1,now()-interval '1 hour',now()+interval '1 hour'),'recordatorio vigente');
select prueba_avisos.exige(not conecta_portal_privado.generar_recordatorio_portal(prueba_avisos.id(5,10),prueba_avisos.id(3,1),1,now()-interval '1 hour',now()+interval '1 hour'),'recordatorio repetido');
select prueba_avisos.exige(not conecta_portal_privado.generar_recordatorio_portal(prueba_avisos.id(5,11),prueba_avisos.id(3,2),2,now()+interval '1 hour',now()+interval '2 hour'),'ventana futura');
select prueba_avisos.exige(not conecta_portal_privado.generar_recordatorio_portal(prueba_avisos.id(5,12),prueba_avisos.id(3,2),2,now()-interval '2 hour',now()-interval '1 hour'),'ventana vencida');
select prueba_avisos.exige(not conecta_portal_privado.generar_recordatorio_portal(prueba_avisos.id(5,13),prueba_avisos.id(3,2),1,now()-interval '1 hour',now()+interval '1 hour'),'revisión obsoleta');
select prueba_avisos.exige(not conecta_portal_privado.generar_recordatorio_portal(prueba_avisos.id(5,14),prueba_avisos.id(3,3),2,now()-interval '1 hour',now()+interval '1 hour'),'cita cancelada');
select set_config('prueba_avisos.otro', (select id::text from public.portal_notificaciones where ficha_id=prueba_avisos.id(2,2)), true);

set local role anon;
select prueba_avisos.denegado('select id from public.portal_notificaciones');
select prueba_avisos.denegado('select public.marcar_avisos_portal_leidos(null)');
reset role;
set local role service_role;
select prueba_avisos.denegado('select id from public.portal_notificaciones');
select prueba_avisos.denegado('select public.marcar_avisos_portal_leidos(null)');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"e5000000-0000-4000-8000-000000000001","session_id":"e5010000-0000-4000-8000-000000000001","role":"authenticated"}';
select prueba_avisos.denegado('select cuenta_id, ficha_id, origen_id, actor_sql from public.portal_notificaciones');
select prueba_avisos.denegado('insert into public.portal_notificaciones(id) values (null)');
select prueba_avisos.denegado('update public.portal_notificaciones set leida_en = now()');
select prueba_avisos.denegado('delete from public.portal_notificaciones');
select prueba_avisos.denegado('select conecta_portal_privado.publicar_evento_portal(null,null,null,null)');
select prueba_avisos.denegado('select conecta_portal_privado.generar_recordatorio_portal(null,null,null,null,null)');
select prueba_avisos.denegado($s$select public.registrar_respuesta_cita_portal(prueba_avisos.id(3,3),2,'confirmada')$s$,'PT422');
select public.registrar_respuesta_cita_portal(prueba_avisos.id(3,1),1,'confirmada');
select public.registrar_respuesta_cita_portal(prueba_avisos.id(3,1),1,'confirmada');
select public.registrar_respuesta_cita_portal(prueba_avisos.id(3,2),2,'inasistencia_informada');
select prueba_avisos.exige((select count(distinct tipo_evento) from public.portal_notificaciones)=7,'los siete eventos');
select prueba_avisos.exige((select count(id) from public.portal_notificaciones)=7,'recibo único e aislamiento');
select prueba_avisos.exige(public.marcar_avisos_portal_leidos(current_setting('prueba_avisos.otro')::uuid)=0,'no marca un UUID ajeno');
do $$
declare aviso uuid := (select id from public.portal_notificaciones where tipo_evento='nueva_cita');
begin
  perform prueba_avisos.exige(public.marcar_avisos_portal_leidos(aviso)=1,'marca individual');
  perform prueba_avisos.exige(public.marcar_avisos_portal_leidos(aviso)=0,'repetición individual');
  perform prueba_avisos.exige(public.marcar_avisos_portal_leidos(null)=6,'marca masiva propia');
  perform prueba_avisos.exige(public.marcar_avisos_portal_leidos(null)=0,'repetición masiva');
end $$;
select prueba_avisos.exige(not exists(select id from public.portal_notificaciones where estado='disponible' or leida_en is null),'estado de lectura persistido');

set local request.jwt.claims = '{"sub":"e5000000-0000-4000-8000-000000000002","session_id":"e5010000-0000-4000-8000-000000000002","role":"authenticated"}';
select prueba_avisos.exige((select count(id) from public.portal_notificaciones where estado='disponible')=1,'B conserva su aviso sin leer');
set local request.jwt.claims = '{"sub":"e5000000-0000-4000-8000-000000000003","session_id":"e5010000-0000-4000-8000-000000000003","role":"authenticated"}';
select prueba_avisos.exige(not exists(select id from public.portal_notificaciones),'sin vínculo no hay lectura');
select prueba_avisos.denegado('select public.marcar_avisos_portal_leidos(null)');
set local request.jwt.claims = '{"sub":"e5000000-0000-4000-8000-000000000004","session_id":"e5010000-0000-4000-8000-000000000004","role":"authenticated"}';
select prueba_avisos.exige(not exists(select id from public.portal_notificaciones),'vínculo pendiente sin lectura');
select prueba_avisos.denegado('select public.marcar_avisos_portal_leidos(null)');
set local request.jwt.claims = '{"sub":"e5000000-0000-4000-8000-000000000005","session_id":"e5010000-0000-4000-8000-000000000005","role":"authenticated"}';
select prueba_avisos.exige(not exists(select id from public.portal_notificaciones),'vínculo revocado sin lectura');
select prueba_avisos.denegado('select public.marcar_avisos_portal_leidos(null)');
reset role;
select prueba_avisos.exige(prueba_avisos.huella()=(select antes from huella_avisos),'proyecciones, agenda demo y avisos heredados intactos');

-- Cambios de fuente deliberados en un fixture, después de comparar la huella.
update public.portal_citas set revision=2 where id=prueba_avisos.id(3,1);
select prueba_avisos.exige(conecta_portal_privado.generar_recordatorio_portal(prueba_avisos.id(5,15),prueba_avisos.id(3,2),2,now()-interval '1 hour',now()+interval '1 hour'),'recordatorio previo a cancelación');
update public.portal_citas set estado_hospitalario='cancelada' where id=prueba_avisos.id(3,2);
set local role authenticated;
set local request.jwt.claims = '{"sub":"e5000000-0000-4000-8000-000000000001","session_id":"e5010000-0000-4000-8000-000000000001","role":"authenticated"}';
select prueba_avisos.exige(not exists(select id from public.portal_notificaciones where tipo_evento='recordatorio_cita'),'recordatorio obsoleto oculto');
reset role;
select conecta_portal_privado.cambiar_vinculo(prueba_avisos.id(0,1),prueba_avisos.id(2,1),'revocada');
set local role authenticated;
select prueba_avisos.exige(not exists(select id from public.portal_notificaciones),'revocación quita acceso a avisos existentes');
select prueba_avisos.denegado('select public.marcar_avisos_portal_leidos(null)');
reset role;
delete from auth.sessions where id=prueba_avisos.id(1,2);
set local role authenticated;
set local request.jwt.claims = '{"sub":"e5000000-0000-4000-8000-000000000002","session_id":"e5010000-0000-4000-8000-000000000002","role":"authenticated"}';
select prueba_avisos.exige(not exists(select id from public.portal_notificaciones),'sesión eliminada sin lectura');
select prueba_avisos.denegado('select public.marcar_avisos_portal_leidos(null)');
reset role;
rollback;
