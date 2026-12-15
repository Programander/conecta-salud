-- Rutas de recepción publicadas por el operador para la generación de presentación.
create table cs3_private.rutas_validacion(nombre text primary key, ambito uuid not null unique references cs3_private.especialidades);
alter table cs3_private.rutas_validacion enable row level security;
alter table cs3_private.validaciones alter column paciente drop not null;
create or replace function cs3_api.especialidades_validacion() returns table(id uuid,nombre text)
language sql stable security definer set search_path='' as $$
 select e.id,e.nombre from cs3_private.especialidades e where e.activa and cs3_private.cuenta_activa() is not null and
 (exists(select from cs3_private.destinatarios_lab d where d.paciente_id=cs3_private.paciente_actual() and d.especialidad_id=e.id)
 or (cs3_private.paciente_actual() is null and exists(select from cs3_private.rutas_validacion r where r.ambito=e.id)))
 order by e.nombre
$$;
create or replace function cs3_api.validaciones_some(_ambito uuid) returns table(id uuid,nombre text,original jsonb,estado text,presentada timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 perform cs3_private.exigir_some(_ambito);
 return query select v.id,coalesce(d.etiqueta,'Cuenta solicitante · '||u.email),v.original,v.estado,v.presentada
 from cs3_private.validaciones v join cs3_private.personales p on p.id=v.personal join auth.users u on u.id=p.cuenta
 left join cs3_private.destinatarios_lab d on d.paciente_id=v.paciente and d.especialidad_id=v.ambito
 where v.ambito=_ambito order by v.presentada desc;
end $$;
create or replace function cs3_api.resolver_validacion(_id uuid,_decision text,_motivo text,_referencia text default null,
 _crear boolean default false,_confirmada timestamptz default null) returns void
language plpgsql security definer set search_path='' as $$
declare v cs3_private.validaciones; p cs3_private.personales; actor_id uuid; identidad uuid; cita uuid; r cs3_private.revisiones;
begin
 select * into v from cs3_private.validaciones where id=_id for update;
 actor_id:=cs3_private.exigir_some(v.ambito);
 if v.estado<>'pendiente' or _decision not in ('aprobada','rechazada','correccion') then raise sqlstate 'PT409'; end if;
 select * into strict p from cs3_private.personales where id=v.personal for update;
 if p.revision<>v.revision or p.eliminada or p.oficial is not null then raise sqlstate 'PT409'; end if;
 if _decision='aprobada' then
   select paciente_id into identidad from cs3_private.vinculos where cuenta_id=p.cuenta and estado='verificado' for update;
   if identidad is null or (v.paciente is not null and identidad<>v.paciente) then raise sqlstate 'PT403'; end if;
   v.paciente:=identidad;
   if not exists(select from cs3_private.destinatarios_lab where paciente_id=v.paciente and especialidad_id=v.ambito)
   or p.inicio<=clock_timestamp() or _referencia is null then raise sqlstate 'PT403'; end if;
   if (select count(*) from cs3_private.citaciones c join cs3_private.revisiones x on (x.citacion_id,x.revision)=(c.id,c.revision_actual)
      where c.paciente_id=v.paciente and x.especialidad_id=v.ambito and c.referencia_oficial=_referencia and c.fuente in ('oficial_simulado','lab'))>1 then raise sqlstate 'PT409'; end if;
   select c.id into cita from cs3_private.citaciones c join cs3_private.revisiones x on (x.citacion_id,x.revision)=(c.id,c.revision_actual)
   where c.referencia_oficial=_referencia and c.paciente_id=v.paciente and x.especialidad_id=v.ambito
   and c.fuente in ('oficial_simulado','lab') order by c.id limit 1;
   if cita is null and _crear and _confirmada is not null then
     if exists(select from cs3_private.citaciones c join cs3_private.revisiones x on (x.citacion_id,x.revision)=(c.id,c.revision_actual)
      where c.paciente_id=v.paciente and x.especialidad_id=v.ambito and date_trunc('minute',x.inicio_en)=p.inicio and x.estado='confirmada') then raise sqlstate 'PT409'; end if;
     cita:=cs3_api.registrar_citacion(v.paciente,v.ambito,'oficial_simulado',v.ambito::text,_referencia,p.inicio,p.lugar,_confirmada);
   end if;
   r:=cs3_private.bloquear_revision(cita);
   if r.citacion_id is null or r.estado<>'confirmada' or r.calidad<>'vigente' or r.especialidad_id<>v.ambito
   or date_trunc('minute',r.inicio_en)<>p.inicio or lower(r.establecimiento)<>lower(p.lugar) then raise sqlstate 'PT409'; end if;
   insert into cs3_private.accesos(citacion_id,cuenta_id) values(cita,p.cuenta) on conflict do nothing;
   if not exists(select from cs3_private.accesos where citacion_id=cita and cuenta_id=p.cuenta) then raise sqlstate 'PT409'; end if;
   update cs3_private.personales set oficial=cita where id=p.id;
   update cs3_private.invitaciones set revocada_en=now() where citacion_id=cita and revocada_en is null and consumida_en is null;
   perform cs3_private.auditar(actor_id,cita,v.ambito,'validacion_aprobada');
 elsif nullif(btrim(_motivo),'') is null then raise sqlstate 'PT400'; end if;
 update cs3_private.validaciones set estado=_decision,paciente=v.paciente,actor=actor_id,resuelta=clock_timestamp(),motivo=btrim(_motivo) where id=_id;
end $$;
notify pgrst,'reload schema';
