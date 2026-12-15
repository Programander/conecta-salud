-- El derecho sobre cada cita se concede al canjear una invitación con identidad verificada.
create table cs3_private.accesos (
  citacion_id uuid primary key references cs3_private.citaciones,
  cuenta_id uuid not null references auth.users,
  concedido_en timestamptz not null default clock_timestamp()
);
alter table cs3_private.accesos enable row level security;

create function cs3_private.cita_propia(_cita uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from cs3_private.accesos a join cs3_private.citaciones c on c.id=a.citacion_id
    where c.id=_cita and a.cuenta_id=cs3_private.cuenta_activa() and c.paciente_id=cs3_private.paciente_actual());
$$;
create or replace function cs3_private.puede_leer_cita(_cita uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select cs3_private.cita_propia(_cita) or exists(select from cs3_private.citaciones c
    join cs3_private.revisiones r on (r.citacion_id,r.revision)=(c.id,c.revision_actual)
    where c.id=_cita and cs3_private.tiene_permiso('some',r.especialidad_id));
$$;
alter function cs3_api.solicitar_cancelacion(uuid,integer,uuid) set schema cs3_private;
revoke all on function cs3_private.solicitar_cancelacion(uuid,integer,uuid) from public,anon,authenticated,service_role;
create function cs3_api.solicitar_cancelacion(_cita uuid,_revision integer,_operacion uuid) returns uuid
language plpgsql security definer set search_path='' as $$
begin
  if not cs3_private.cita_propia(_cita) then raise sqlstate 'PT403' using message='Acceso no disponible'; end if;
  return cs3_private.solicitar_cancelacion(_cita,_revision,_operacion);
end $$;

create function cs3_api.invitacion_some(_cita uuid,_revision integer,_revocar boolean default false) returns text
language plpgsql security definer set search_path='' as $$
declare r cs3_private.revisiones:=cs3_private.bloquear_revision(_cita); token text;
begin
  perform cs3_private.exigir_some(r.especialidad_id);
  if r.revision is distinct from _revision or r.estado<>'confirmada' or r.calidad<>'vigente' or r.inicio_en<=clock_timestamp()
    or exists(select from cs3_private.accesos where citacion_id=_cita) then raise sqlstate 'PT409' using message='Invitación no disponible'; end if;
  update cs3_private.invitaciones set revocada_en=clock_timestamp() where citacion_id=_cita and revocada_en is null and consumida_en is null;
  if _revocar then return null; end if;
  token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  insert into cs3_private.invitaciones(citacion_id,revision,digest,version_clave,vence_en)
    values(_cita,_revision,sha256(convert_to(token,'UTF8')),'v1',least(r.inicio_en,clock_timestamp()+interval '24 hours'));
  return token;
end $$;

create function cs3_api.canjear(_token text) returns uuid
language plpgsql security definer set search_path='' as $$
declare i cs3_private.invitaciones; r cs3_private.revisiones; cuenta uuid:=cs3_private.cuenta_activa();
begin
  if cuenta is not null and length(_token)=64 then
    select * into i from cs3_private.invitaciones where digest=sha256(convert_to(_token,'UTF8'));
    if found then
      r:=cs3_private.bloquear_revision(i.citacion_id);
      if r.revision=i.revision and r.calidad='vigente' and r.estado='confirmada' and exists(
        select from cs3_private.citaciones c where c.id=i.citacion_id and c.paciente_id=cs3_private.paciente_actual()) then
        update cs3_private.invitaciones set consumida_en=clock_timestamp() where id=i.id and consumida_en is null
          and revocada_en is null and vence_en>clock_timestamp();
        if found then
          insert into cs3_private.accesos(citacion_id,cuenta_id) values(i.citacion_id,cuenta);
          return i.citacion_id;
        end if;
      end if;
    end if;
  end if;
  raise sqlstate 'PT403' using message='Invitación no disponible';
end $$;

alter table cs3_private.notificaciones add column mensaje text;
create function cs3_private.agradecer() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into cs3_private.notificaciones(cuenta_id,citacion_id,revision,tipo,clave_evento,mensaje)
    select s.cuenta_id,l.citacion_id,l.revision,'agradecimiento',new.clave_agradecimiento,
      case when s.clase='oportuna' then '¡Gracias por tu responsabilidad! Gracias a que avisaste con anticipación, tu hora médica pudo ser reasignada a otra persona.'
      else 'Gracias por avisar. Tu hora médica pudo ser reasignada a otra persona.' end
    from cs3_private.liberaciones l join cs3_private.resoluciones rs on rs.citacion_id=l.citacion_id
      and rs.revision_resolucion=l.revision and rs.estado='cancelacion_oficial_registrada'
    join cs3_private.solicitudes s on s.id=rs.solicitud_id
    where l.id=new.liberacion_id on conflict(cuenta_id,clave_evento) do nothing;
  return new;
end $$;
create trigger agradecimiento after insert on cs3_private.reasignaciones for each row execute function cs3_private.agradecer();

create function cs3_api.bandeja() returns table(mensaje text,creada_en timestamptz)
language sql stable security definer set search_path='' as $$
  select n.mensaje,n.creada_en from cs3_private.notificaciones n where cuenta_id=cs3_private.cuenta_activa()
    and cs3_private.cita_propia(n.citacion_id) order by creada_en desc;
$$;
create function cs3_api.preferencia(_push boolean default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare cuenta uuid:=cs3_private.cuenta_activa();
begin
  if cuenta is null then raise sqlstate 'PT403'; end if;
  if _push is not null then insert into cs3_private.preferencias values(cuenta,_push,clock_timestamp())
    on conflict(cuenta_id) do update set push_autorizado=excluded.push_autorizado,actualizado_en=excluded.actualizado_en; end if;
  return coalesce((select push_autorizado from cs3_private.preferencias where cuenta_id=cuenta),false);
end $$;

create function cs3_api.ambitos() returns table(id uuid,nombre text,rol text)
language sql stable security definer set search_path='' as $$
  select e.id,e.nombre,p.rol::text from cs3_private.especialidades e cross join
  (values ('some'::cs3_private.rol),('jefatura_cae'::cs3_private.rol)) p(rol)
  where cs3_private.tiene_permiso(p.rol,e.id) order by e.nombre;
$$;
create function cs3_api.seguimiento(_cita uuid) returns table(incorporada boolean,liberacion uuid,reasignacion uuid)
language plpgsql stable security definer set search_path='' as $$
begin
  perform cs3_private.exigir_some((select r.especialidad_id from cs3_private.revisiones r join cs3_private.citaciones c
    on (c.id,c.revision_actual)=(r.citacion_id,r.revision) where c.id=_cita));
  return query select exists(select from cs3_private.accesos where citacion_id=_cita),l.id,a.id
    from cs3_private.citaciones c left join cs3_private.liberaciones l on l.citacion_id=c.id
    left join cs3_private.reasignaciones a on a.liberacion_id=l.id where c.id=_cita;
end $$;

create function cs3_api.historial(_cita uuid) returns table(accion text,fecha timestamptz)
language sql stable security definer set search_path='' as $$
  select a.accion,a.creado_en from cs3_private.auditoria a
  where cs3_private.tiene_permiso('some',a.especialidad_id) and a.entidad_id in (
    select _cita union all select id from cs3_private.solicitudes where citacion_id=_cita
    union all select id from cs3_private.liberaciones where citacion_id=_cita
    union all select r.id from cs3_private.reasignaciones r join cs3_private.liberaciones l on l.id=r.liberacion_id where l.citacion_id=_cita)
  order by a.creado_en;
$$;
create function cs3_api.actividad(_especialidad uuid,_desde timestamptz,_hasta timestamptz)
returns table(citaciones bigint,invitaciones bigint,incorporados bigint,pendientes bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  perform * from cs3_api.indicadores(_especialidad,_desde,_hasta);
  return query with cohorte as (select r.citacion_id id from cs3_private.revisiones r join cs3_private.citaciones c
    on (c.id,c.revision_actual)=(r.citacion_id,r.revision) where r.especialidad_id=_especialidad and r.calidad='vigente'
    and r.inicio_en>=_desde and r.inicio_en<_hasta)
  select (select count(*) from cohorte),(select count(*) from cs3_private.invitaciones ci join cohorte c on c.id=ci.citacion_id),
    (select count(distinct cuenta_id) from cs3_private.accesos a join cohorte c on c.id=a.citacion_id),
    (select count(*) from cs3_private.solicitudes s join cohorte c on c.id=s.citacion_id where s.estado in ('recibida','en_revision','requiere_conciliacion'));
end $$;
revoke execute on function cs3_private.agradecer(),cs3_private.cita_propia(uuid) from public,anon,authenticated,service_role;
revoke all on all functions in schema cs3_api from public,anon,service_role;
grant execute on all functions in schema cs3_api to authenticated;
notify pgrst,'reload schema';
