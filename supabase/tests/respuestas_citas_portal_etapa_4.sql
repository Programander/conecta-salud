-- Solo después de 0004 en el laboratorio local. Todas las filas se revierten.
begin;

create schema conecta_prueba_resp;
grant usage on schema conecta_prueba_resp to authenticated, anon, service_role;
create function conecta_prueba_resp.id(grupo integer, n integer)
returns uuid language sql immutable as $$
  select format('e40%s0000-0000-4000-8000-%s', grupo, lpad(n::text, 12, '0'))::uuid
$$;
create function conecta_prueba_resp.denegar(sentencia text, esperado text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  begin execute sentencia; exception when others then
    if sqlstate = esperado then return; end if;
    raise;
  end;
  raise exception 'Se esperaba rechazo %', esperado;
end
$$;
create function conecta_prueba_resp.huella()
returns text language sql stable set search_path = '' as $$
  select md5(jsonb_build_array(
    (select jsonb_agg(to_jsonb(c) order by c.id) from public.portal_citas c),
    (select jsonb_agg(to_jsonb(s) order by s.id) from public.portal_solicitudes_espera s),
    (select jsonb_agg(to_jsonb(c) order by c.id) from public.cupos c),
    (select jsonb_agg(to_jsonb(p) order by p.id) from public.pacientes p)
  )::text)
$$;
revoke all on all functions in schema conecta_prueba_resp from public;
grant execute on function conecta_prueba_resp.id(integer,integer), conecta_prueba_resp.denegar(text,text)
  to authenticated, anon, service_role;

insert into auth.users (id,email,email_confirmed_at)
select conecta_prueba_resp.id(0,n), format('prueba-%s-etapa4@example.invalid',n), now()
from generate_series(1,5) n;
insert into auth.sessions (id,user_id,created_at,updated_at)
select conecta_prueba_resp.id(1,n), conecta_prueba_resp.id(0,n), now(), now()
from generate_series(1,5) n;
insert into conecta_portal_privado.fichas (id)
select conecta_prueba_resp.id(2,n) from generate_series(1,5) n where n <> 3;
select conecta_portal_privado.cambiar_vinculo(conecta_prueba_resp.id(0,n),conecta_prueba_resp.id(2,n),'pendiente')
from generate_series(1,5) n where n <> 3;
select conecta_portal_privado.cambiar_vinculo(conecta_prueba_resp.id(0,n),conecta_prueba_resp.id(2,n),'verificada')
from (values (1),(2),(5)) v(n);
select conecta_portal_privado.cambiar_vinculo(conecta_prueba_resp.id(0,5),conecta_prueba_resp.id(2,5),'revocada');

insert into public.portal_citas (id,ficha_id,revision,especialidad,establecimiento,inicio_en,estado_hospitalario,abre_en,cierra_en)
select conecta_prueba_resp.id(3,n), conecta_prueba_resp.id(2,ficha), revision,
  'Área sintética','Centro local',now()+interval '3 days',estado,
  now()+abre, now()+cierra
from (values
  (1,1,1,'asignada',interval '-1 day',interval '1 day'),
  (2,1,1,'asignada',interval '-1 day',interval '1 day'),
  (3,1,1,'asignada',interval '-2 days',interval '-1 day'),
  (4,1,1,'asignada',interval '1 day',interval '2 days'),
  (5,1,1,'cancelada',interval '-1 day',interval '1 day'),
  (6,1,1,'realizada',interval '-1 day',interval '1 day'),
  (7,1,2,'asignada',interval '-1 day',interval '1 day'),
  (8,1,1,'asignada',null::interval,null::interval),
  (9,2,1,'asignada',interval '-1 day',interval '1 day')
) v(n,ficha,revision,estado,abre,cierra);

create temp table huella_respuestas_etapa4 as select conecta_prueba_resp.huella() as antes;

do $$
declare
  abre timestamptz := '2026-12-01 12:00:00+00';
  cierra timestamptz := '2026-12-01 13:00:00+00';
begin
  if conecta_portal_privado.ventana_respuesta_abierta(abre,cierra,abre - interval '1 millisecond')
    or not conecta_portal_privado.ventana_respuesta_abierta(abre,cierra,abre)
    or not conecta_portal_privado.ventana_respuesta_abierta(abre,cierra,cierra - interval '1 millisecond')
    or conecta_portal_privado.ventana_respuesta_abierta(abre,cierra,cierra) then
    raise exception 'La ventana no cumple apertura inclusiva y cierre exclusivo';
  end if;
end
$$;

set local role anon;
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(null,1,'confirmada')$s$,'42501');
reset role;
set local role service_role;
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(null,1,'confirmada')$s$,'42501');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"e4000000-0000-4000-8000-000000000001","session_id":"e4010000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
declare
  confirmada jsonb;
  inasistencia jsonb;
begin
  confirmada := public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'confirmada');
  inasistencia := public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,2),1,'inasistencia_informada');
  if confirmada ->> 'estado' <> 'confirmada'
    or inasistencia ->> 'estado' <> 'inasistencia_informada'
    or confirmada is distinct from public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'confirmada')
    or (select count(cita_id) from public.portal_respuestas_citas) <> 2 then
    raise exception 'Falló la recepción persistida o su repetición idempotente';
  end if;
end
$$;
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'inasistencia_informada')$s$,'PT409');
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,9),1,'confirmada')$s$,'42501');
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,7),1,'confirmada')$s$,'PT409');
select conecta_prueba_resp.denegar(format('select public.registrar_respuesta_cita_portal(%L,1,%L)',conecta_prueba_resp.id(3,n),'confirmada'),'PT422')
from (values (3),(4),(5),(6),(8)) v(n);
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,7),2,'otro')$s$,'22023');
select conecta_prueba_resp.denegar($s$insert into public.portal_respuestas_citas(cita_id) values (null)$s$,'42501');
select conecta_prueba_resp.denegar($s$update public.portal_respuestas_citas set estado='inasistencia_informada'$s$,'42501');
select conecta_prueba_resp.denegar($s$delete from public.portal_respuestas_citas$s$,'42501');
select conecta_prueba_resp.denegar($s$select cuenta_id from public.portal_respuestas_citas$s$,'42501');

set local request.jwt.claims = '{"sub":"e4000000-0000-4000-8000-000000000002","session_id":"e4010000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$ begin
  if exists(select cita_id from public.portal_respuestas_citas) then raise exception 'B lee respuestas de A'; end if;
end $$;
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'confirmada')$s$,'42501');

set local request.jwt.claims = '{"sub":"e4000000-0000-4000-8000-000000000003","session_id":"e4010000-0000-4000-8000-000000000003","role":"authenticated"}';
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'confirmada')$s$,'42501');
set local request.jwt.claims = '{"sub":"e4000000-0000-4000-8000-000000000004","session_id":"e4010000-0000-4000-8000-000000000004","role":"authenticated"}';
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'confirmada')$s$,'42501');
set local request.jwt.claims = '{"sub":"e4000000-0000-4000-8000-000000000005","session_id":"e4010000-0000-4000-8000-000000000005","role":"authenticated"}';
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'confirmada')$s$,'42501');
reset role;
delete from auth.sessions where id=conecta_prueba_resp.id(1,1);
set local role authenticated;
set local request.jwt.claims = '{"sub":"e4000000-0000-4000-8000-000000000001","session_id":"e4010000-0000-4000-8000-000000000001","role":"authenticated"}';
select conecta_prueba_resp.denegar($s$select public.registrar_respuesta_cita_portal(conecta_prueba_resp.id(3,1),1,'confirmada')$s$,'42501');
reset role;

do $$
begin
  if conecta_prueba_resp.huella() is distinct from (select antes from huella_respuestas_etapa4) then
    raise exception 'La agenda o las proyecciones hospitalarias cambiaron';
  end if;
  if (select count(*) from conecta_portal_privado.auditoria_respuestas_citas a
      join public.portal_respuestas_citas r on r.id=a.respuesta_id
      where r.cuenta_id=conecta_prueba_resp.id(0,1)) <> 2 then
    raise exception 'La auditoría no tiene exactamente un asiento por respuesta';
  end if;
end
$$;
rollback;
