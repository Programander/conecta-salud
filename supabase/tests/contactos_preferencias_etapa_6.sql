begin;
create schema prueba_contacto;
grant usage on schema prueba_contacto to anon,authenticated,service_role;
create function prueba_contacto.exige(ok boolean, caso text) returns void
language plpgsql set search_path='' as $$ begin if ok is not true then raise exception '%', caso; end if; end $$;
create function prueba_contacto.deniega(consulta text, codigo text default '42501') returns void
language plpgsql security invoker set search_path='' as $$
begin
  begin execute consulta; exception when others then if sqlstate=codigo then return; end if; raise; end;
  raise exception 'Se esperaba rechazo %',codigo;
end $$;
create function prueba_contacto.huella() returns text language sql stable set search_path='' as $$
  select md5(jsonb_build_array(
    (select jsonb_agg(to_jsonb(x) order by id) from public.portal_citas x),
    (select jsonb_agg(to_jsonb(x) order by id) from public.portal_solicitudes_espera x),
    (select jsonb_agg(to_jsonb(x) order by id) from public.cupos x),
    (select jsonb_agg(to_jsonb(x) order by id) from public.ausencias x),
    (select jsonb_agg(to_jsonb(x) order by id) from public.pacientes x)
  )::text)
$$;
insert into auth.users(id,email,email_confirmed_at) values
  ('e6000000-0000-4000-8000-000000000001','a-etapa6@example.invalid',now()),
  ('e6000000-0000-4000-8000-000000000002','b-etapa6@example.invalid',now()),
  ('e6000000-0000-4000-8000-000000000003','c-etapa6@example.invalid',null);
insert into auth.sessions(id,user_id)
  select ('e601' || substring(id::text from 5))::uuid,id from auth.users where id::text like 'e6000000-%';
insert into conecta_portal_privado.fichas(id) values ('e6020000-0000-4000-8000-000000000001');
select conecta_portal_privado.cambiar_vinculo('e6000000-0000-4000-8000-000000000001','e6020000-0000-4000-8000-000000000001','pendiente');
select conecta_portal_privado.cambiar_vinculo('e6000000-0000-4000-8000-000000000001','e6020000-0000-4000-8000-000000000001','verificada');
insert into public.portal_citas(id,ficha_id,revision,especialidad,establecimiento,inicio_en,estado_hospitalario)
values ('e6030000-0000-4000-8000-000000000001','e6020000-0000-4000-8000-000000000001',1,'Ficha local','Centro local',now()+interval '1 day','asignada');
create temp table huella_etapa6 as select prueba_contacto.huella() antes;

set local role anon;
select prueba_contacto.deniega('select public.leer_contactos_preferencias_portal()');
reset role;
set local role service_role;
select prueba_contacto.deniega('select public.leer_contactos_preferencias_portal()');
reset role;

set local role authenticated;
set local request.jwt.claims='{"sub":"e6000000-0000-4000-8000-000000000001","session_id":"e6010000-0000-4000-8000-000000000001","role":"authenticated"}';
select prueba_contacto.exige(public.leer_contactos_preferencias_portal()#>>'{correo,estado}'='verificado','correo propio verificado');
select prueba_contacto.deniega('select * from conecta_portal_privado.telefonos_portal');
select prueba_contacto.deniega('select * from conecta_portal_privado.auditoria_preferencias_contactos');
select prueba_contacto.deniega($s$update auth.users set email_confirmed_at=now()$s$);
select prueba_contacto.deniega($s$update public.user_roles set role='administrador'$s$);
select prueba_contacto.deniega($s$select conecta_portal_privado.cambiar_vinculo(null,null,'verificada')$s$);
select prueba_contacto.deniega($s$select public.registrar_telefono_portal('+5690000000',0)$s$,'22023');
select public.registrar_telefono_portal('+56900000000',0);
select public.registrar_telefono_portal('+56900000000',0);
select prueba_contacto.deniega($s$select public.registrar_telefono_portal('+56200000000',0)$s$,'PT409');
select prueba_contacto.exige(public.leer_contactos_preferencias_portal()#>>'{telefono,estado}'='pendiente','teléfono pendiente');
select prueba_contacto.deniega($s$select public.guardar_preferencia_portal('correo',false,true,0)$s$,'22023');
select public.guardar_preferencia_portal('correo',true,true,0);
select prueba_contacto.exige(public.leer_contactos_preferencias_portal()#>>'{preferencias,correo,entregaHabilitada}'='false','consentimiento sin entrega externa');
select public.guardar_preferencia_portal('correo',true,false,1);
select prueba_contacto.exige(public.leer_contactos_preferencias_portal()#>>'{preferencias,correo,revocadaEn}' is not null,'fecha de revocación');
select public.guardar_preferencia_portal('interna',false,false,0);
reset role;
select prueba_contacto.exige(not conecta_portal_privado.generar_recordatorio_portal(
  gen_random_uuid(),'e6030000-0000-4000-8000-000000000001',1,now()-interval '5 min',now()+interval '5 min'),'recordatorio respeta preferencia');
select prueba_contacto.exige(conecta_portal_privado.publicar_evento_portal(
  gen_random_uuid(),'nueva_cita','e6030000-0000-4000-8000-000000000001',1),'aviso operativo sigue disponible');
select prueba_contacto.exige((select count(*) from conecta_portal_privado.auditoria_preferencias_contactos where evento='telefono_registrado' and cuenta_id='e6000000-0000-4000-8000-000000000001')=1,'auditoría única sin duplicado');
select conecta_portal_privado.cambiar_vinculo('e6000000-0000-4000-8000-000000000001','e6020000-0000-4000-8000-000000000001','revocada');
set local role authenticated;
select prueba_contacto.exige(public.leer_contactos_preferencias_portal()#>>'{telefono,estado}'='pendiente','revocación conserva datos de cuenta');
select prueba_contacto.exige(not exists(select id from public.portal_citas),'revocación corta cita');
select public.registrar_telefono_portal(null,1);
select prueba_contacto.exige(public.leer_contactos_preferencias_portal()#>>'{telefono,estado}'='sin_registrar','retira teléfono');

set local request.jwt.claims='{"sub":"e6000000-0000-4000-8000-000000000002","session_id":"e6010000-0000-4000-8000-000000000002","role":"authenticated"}';
select prueba_contacto.exige(public.leer_contactos_preferencias_portal()#>>'{correo,valor}'='b-etapa6@example.invalid'
  and public.leer_contactos_preferencias_portal()#>>'{preferencias,correo,revision}'='0','aislamiento sin ficha');
set local request.jwt.claims='{"sub":"e6000000-0000-4000-8000-000000000003","session_id":"e6010000-0000-4000-8000-000000000003","role":"authenticated"}';
select prueba_contacto.deniega('select public.leer_contactos_preferencias_portal()');
reset role;
delete from auth.sessions where id='e6010000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims='{"sub":"e6000000-0000-4000-8000-000000000001","session_id":"e6010000-0000-4000-8000-000000000001","role":"authenticated"}';
select prueba_contacto.deniega('select public.leer_contactos_preferencias_portal()');
select prueba_contacto.deniega('select public.registrar_telefono_portal(null,2)');
reset role;
select prueba_contacto.exige(prueba_contacto.huella()=(select antes from huella_etapa6),'agenda y proyecciones intactas');
rollback;
