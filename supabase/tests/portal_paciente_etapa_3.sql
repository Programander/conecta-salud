-- Ejecutar después de 0003 exclusivamente en un PostgreSQL local desechable.
begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('e3000000-0000-4000-8000-000000000001', 'etapa3-a@example.invalid', now()),
  ('e3000000-0000-4000-8000-000000000002', 'etapa3-b@example.invalid', now());
insert into auth.sessions (id, user_id) values
  ('e3010000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000001'),
  ('e3010000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-000000000002');

insert into public.pacientes (id, rut, nombre, es_ficticio)
values ('e3000000-0000-4000-8000-000000000010', 'DEMO-ETAPA3', 'Ficha sintética heredada', true);
select conecta_admin.vincular_paciente_demo('e3000000-0000-4000-8000-000000000001','e3000000-0000-4000-8000-000000000010');

insert into conecta_portal_privado.fichas (id) values
  ('e3000000-0000-4000-8000-000000000011'),
  ('e3000000-0000-4000-8000-000000000012');
select conecta_portal_privado.cambiar_vinculo(cuenta, ficha, 'pendiente') from (values
  ('e3000000-0000-4000-8000-000000000001'::uuid, 'e3000000-0000-4000-8000-000000000011'::uuid),
  ('e3000000-0000-4000-8000-000000000002'::uuid, 'e3000000-0000-4000-8000-000000000012'::uuid)
) as v(cuenta, ficha);
select conecta_portal_privado.cambiar_vinculo(cuenta_id, ficha_id, 'verificada')
from conecta_portal_privado.vinculos
where cuenta_id in ('e3000000-0000-4000-8000-000000000001','e3000000-0000-4000-8000-000000000002');

insert into public.portal_citas (id, ficha_id, revision, especialidad, establecimiento, inicio_en, estado_hospitalario)
values
  ('e3000000-0000-4000-8000-000000000021','e3000000-0000-4000-8000-000000000011',1,'Sintética A','Centro de prueba',now(),'asignada'),
  ('e3000000-0000-4000-8000-000000000022','e3000000-0000-4000-8000-000000000012',1,'Sintética B','Centro de prueba',now(),'asignada');
insert into public.portal_solicitudes_espera (id, ficha_id, especialidad, establecimiento, estado_hospitalario, actualizada_en)
values
  ('e3000000-0000-4000-8000-000000000031','e3000000-0000-4000-8000-000000000011','Sintética A','Centro de prueba','en_espera',now()),
  ('e3000000-0000-4000-8000-000000000032','e3000000-0000-4000-8000-000000000012','Sintética B','Centro de prueba','en_espera',now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"e3000000-0000-4000-8000-000000000001","session_id":"e3010000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
begin
  if (select array_agg(id::text) from public.portal_citas) is distinct from array['e3000000-0000-4000-8000-000000000021']
    or (select array_agg(id::text) from public.portal_solicitudes_espera) is distinct from array['e3000000-0000-4000-8000-000000000031']
    or exists (select id from public.pacientes where id = 'e3000000-0000-4000-8000-000000000010')
    or exists (select id from public.cupos) then
    raise exception 'A requiere acceso exclusivo a sus proyecciones, sin ficha ni cupos heredados';
  end if;
end
$$;

set local request.jwt.claims = '{"sub":"e3000000-0000-4000-8000-000000000002","session_id":"e3010000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$
begin
  if (select array_agg(id::text) from public.portal_citas) is distinct from array['e3000000-0000-4000-8000-000000000022']
    or (select array_agg(id::text) from public.portal_solicitudes_espera) is distinct from array['e3000000-0000-4000-8000-000000000032']
    or exists (select id from public.portal_citas where id = 'e3000000-0000-4000-8000-000000000021') then
    raise exception 'B requiere acceso exclusivo a sus proyecciones';
  end if;
end
$$;
reset role;
rollback;
