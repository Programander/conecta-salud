-- Las citas personales pertenecen a la cuenta. Solo una presentación comparte datos con SOME.
create table cs3_private.personales (
 id uuid primary key, cuenta uuid not null references auth.users, revision integer not null default 1,
 especialidad text not null check(length(especialidad) between 1 and 120),
 profesional text not null check(length(profesional)<=120),
 inicio timestamptz not null check(isfinite(inicio)), lugar text not null check(length(lugar) between 1 and 120),
 avisos integer[] not null check(avisos <@ array[168,96,72,24,2] and cardinality(avisos)<=5 and array_position(avisos,null) is null),
 modificada timestamptz not null default now(), eliminada boolean not null default false,
 oficial uuid unique references cs3_private.citaciones
);
create index personales_cuenta on cs3_private.personales(cuenta,inicio);
create table cs3_private.validaciones (
 id uuid primary key default gen_random_uuid(), personal uuid not null references cs3_private.personales,
 revision integer not null, ambito uuid not null references cs3_private.especialidades,
 presentada timestamptz not null default now(), original jsonb not null,
 paciente uuid not null references cs3_private.identidades_paciente,
 estado text not null default 'pendiente' check(estado in ('pendiente','aprobada','rechazada','correccion')),
 actor uuid references auth.users, resuelta timestamptz, motivo text check(length(motivo)<=240),
 unique(personal,revision)
);
alter table cs3_private.personales enable row level security;
alter table cs3_private.validaciones enable row level security;

create function cs3_api.mi_agenda() returns table(id uuid, revision integer, especialidad text, profesional text,
 inicio timestamptz,lugar text,avisos integer[],modificada timestamptz,estado text,motivo text)
language sql stable security definer set search_path='' as $$
 select p.id,p.revision,p.especialidad,p.profesional,p.inicio,p.lugar,p.avisos,p.modificada,
 coalesce(v.estado,'personal'),v.motivo from cs3_private.personales p left join cs3_private.validaciones v
 on v.personal=p.id and v.revision=p.revision where cuenta=cs3_private.cuenta_activa()
 and not eliminada and oficial is null order by inicio
$$;
create function cs3_api.guardar_personal(_id uuid,_revision integer,_especialidad text,_profesional text,
 _fecha date,_hora time,_lugar text,_avisos integer[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare cuenta_actual uuid:=cs3_private.cuenta_activa(); fecha_cita timestamptz:=(_fecha+_hora) at time zone 'America/Santiago';
begin
 if cuenta_actual is null then raise sqlstate 'PT403'; end if;
 if fecha_cita at time zone 'America/Santiago' <> _fecha+_hora then raise sqlstate 'PT400'; end if;
 if _revision=0 then
   insert into cs3_private.personales(id,cuenta,especialidad,profesional,inicio,lugar,avisos)
   values(_id,cuenta_actual,btrim(_especialidad),btrim(_profesional),fecha_cita,btrim(_lugar),_avisos);
 else
   perform from cs3_private.personales where id=_id and cuenta=cuenta_actual for update;
   update cs3_private.personales p set especialidad=btrim(_especialidad),profesional=btrim(_profesional),
   inicio=fecha_cita,lugar=btrim(_lugar),avisos=_avisos,revision=revision+1,modificada=clock_timestamp()
   where id=_id and cuenta=cuenta_actual and revision=_revision and oficial is null and not eliminada
   and not exists(select from cs3_private.validaciones v where v.personal=p.id and v.estado='pendiente');
   if not found then raise sqlstate 'PT409'; end if;
 end if;
 return _id;
end $$;
create function cs3_api.eliminar_personal(_id uuid,_revision integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform from cs3_private.personales where id=_id and cuenta=cs3_private.cuenta_activa() for update;
 update cs3_private.personales p set eliminada=true, revision=revision+1, modificada=clock_timestamp()
 where id=_id and cuenta=cs3_private.cuenta_activa() and revision=_revision and oficial is null and not eliminada
 and not exists(select from cs3_private.validaciones v where v.personal=p.id and v.estado='pendiente');
 if not found then raise sqlstate 'PT409'; end if;
end $$;
create function cs3_api.especialidades_validacion() returns table(id uuid,nombre text)
language sql stable security definer set search_path='' as $$
 select e.id,e.nombre from cs3_private.destinatarios_lab d join cs3_private.especialidades e on e.id=d.especialidad_id
 where d.paciente_id=cs3_private.paciente_actual() and e.activa order by e.nombre
$$;
create function cs3_api.solicitar_validacion(_id uuid,_revision integer,_ambito uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p cs3_private.personales;
begin
 select * into p from cs3_private.personales where id=_id and cuenta=cs3_private.cuenta_activa()
 and not eliminada and oficial is null and revision=_revision for update;
 if not found or not exists(select from cs3_api.especialidades_validacion() e where e.id=_ambito
 and lower(e.nombre)=lower(p.especialidad)) then raise sqlstate 'PT403'; end if;
 insert into cs3_private.validaciones(personal,revision,ambito,original,paciente)
 values(p.id,p.revision,_ambito,jsonb_build_object('especialidad',p.especialidad,'profesional',p.profesional,
 'inicio',p.inicio,'lugar',p.lugar),cs3_private.paciente_actual()) on conflict(personal,revision) do nothing;
end $$;
create function cs3_api.validaciones_some(_ambito uuid) returns table(id uuid,nombre text,original jsonb,estado text,presentada timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 perform cs3_private.exigir_some(_ambito);
 return query select v.id,d.etiqueta,v.original,v.estado,v.presentada from cs3_private.validaciones v
 join cs3_private.destinatarios_lab d on d.paciente_id=v.paciente and d.especialidad_id=v.ambito
 where v.ambito=_ambito order by v.presentada desc;
end $$;
create function cs3_api.resolver_validacion(_id uuid,_decision text,_motivo text,_referencia text default null,
 _crear boolean default false,_confirmada timestamptz default null) returns void
language plpgsql security definer set search_path='' as $$
declare v cs3_private.validaciones; p cs3_private.personales; actor_id uuid; cita uuid; r cs3_private.revisiones;
begin
 select * into v from cs3_private.validaciones where id=_id for update;
 actor_id:=cs3_private.exigir_some(v.ambito);
 if v.estado<>'pendiente' or _decision not in ('aprobada','rechazada','correccion') then raise sqlstate 'PT409'; end if;
 select * into strict p from cs3_private.personales where id=v.personal for update;
 if p.revision<>v.revision or p.eliminada or p.oficial is not null then raise sqlstate 'PT409'; end if;
 if _decision='aprobada' then
   perform from cs3_private.vinculos where cuenta_id=p.cuenta and paciente_id=v.paciente and estado='verificado' for share;
   if not found or not exists(select from cs3_private.destinatarios_lab where paciente_id=v.paciente and especialidad_id=v.ambito)
   or p.inicio<=clock_timestamp() or _referencia is null then raise sqlstate 'PT403'; end if;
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
 update cs3_private.validaciones set estado=_decision,actor=actor_id,resuelta=clock_timestamp(),motivo=btrim(_motivo) where id=_id;
end $$;
revoke all on function cs3_api.mi_agenda(),cs3_api.guardar_personal(uuid,integer,text,text,date,time,text,integer[]),
 cs3_api.eliminar_personal(uuid,integer),cs3_api.especialidades_validacion(),cs3_api.solicitar_validacion(uuid,integer,uuid),
 cs3_api.validaciones_some(uuid),cs3_api.resolver_validacion(uuid,text,text,text,boolean,timestamptz) from public,anon,service_role;
grant execute on function cs3_api.mi_agenda(),cs3_api.guardar_personal(uuid,integer,text,text,date,time,text,integer[]),
 cs3_api.eliminar_personal(uuid,integer),cs3_api.especialidades_validacion(),cs3_api.solicitar_validacion(uuid,integer,uuid),
 cs3_api.validaciones_some(uuid),cs3_api.resolver_validacion(uuid,text,text,text,boolean,timestamptz) to authenticated;
notify pgrst,'reload schema';
