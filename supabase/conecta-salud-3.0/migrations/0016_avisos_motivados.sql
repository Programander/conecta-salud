create table cs3_private.motivos (codigo text primary key, etiqueta text not null);
alter table cs3_private.motivos enable row level security;
insert into cs3_private.motivos values
 ('transporte','Problemas de transporte o traslado'),('laboral','Motivos laborales'),
 ('academico','Motivos académicos'),('personal','Motivos personales o familiares'),
 ('salud','Problemas de salud'),('horario','Incompatibilidad de horario'),
 ('otra_atencion','Ya recibió atención por otra vía'),('no_requiere','No requiere actualmente la atención'),
 ('otro','Otro motivo'),('reservado','Prefiero no indicar el motivo');

-- Conservar el motivo desconocido de los avisos anteriores a esta migración.
alter table cs3_private.solicitudes
 add column historica boolean not null default true,
 add column motivo text references cs3_private.motivos,
 add column revisada_en timestamptz,
 add column revisor uuid references auth.users,
 add constraint motivo_obligatorio check (historica or motivo is not null);
alter table cs3_private.solicitudes alter column historica set default false;
create unique index cs3_aviso_revision on cs3_private.solicitudes(citacion_id,revision) where not historica;

create function cs3_private.fecha_revision_aviso() returns trigger language plpgsql set search_path='' as $$
begin
 if new.estado='en_revision' and old.revisada_en is null then
   new.revisada_en=clock_timestamp();
   new.revisor=cs3_private.cuenta_activa();
 end if;
 return new;
end $$;
create trigger cs3_revision_aviso before update of estado on cs3_private.solicitudes
 for each row execute function cs3_private.fecha_revision_aviso();

drop function cs3_api.solicitar_cancelacion(uuid,integer,uuid);
create function cs3_api.solicitar_cancelacion(_cita uuid,_revision integer,_operacion uuid,_motivo text)
returns uuid language plpgsql security definer set search_path='' as $$
declare r cs3_private.revisiones; previa cs3_private.solicitudes; ahora timestamptz; clase cs3_private.clase;
 actor uuid:=cs3_private.cuenta_activa(); comprobante uuid;
begin
 if not cs3_private.cita_propia(_cita) then raise sqlstate 'PT403' using message='Acceso no disponible'; end if;
 if _operacion is null or not exists(select from cs3_private.motivos where codigo=_motivo) then
   raise sqlstate 'PT400' using message='Seleccione un motivo del catálogo'; end if;
 r:=cs3_private.bloquear_revision(_cita);
 select * into previa from cs3_private.solicitudes where cuenta_id=actor and operacion_id=_operacion;
 if found and (previa.citacion_id,previa.revision,previa.motivo) is not distinct from (_cita,_revision,_motivo)
 then return previa.id; end if;
 ahora:=clock_timestamp();
 clase:=cs3_private.clasificar_solicitud(r.inicio_en,ahora);
 if found or r.revision is distinct from _revision or clase is null or r.estado<>'confirmada' or r.calidad<>'vigente'
 or exists(select from cs3_private.solicitudes where citacion_id=_cita and revision=_revision) then
   raise sqlstate 'PT409' using message='Aviso incompatible con la cita'; end if;
 insert into cs3_private.solicitudes(citacion_id,revision,cuenta_id,operacion_id,clase,recibida_en,motivo)
 values(_cita,_revision,actor,_operacion,clase,ahora,_motivo) returning id into comprobante;
 perform cs3_private.auditar(actor,comprobante,r.especialidad_id,'solicitud_recibida');
 return comprobante;
exception when unique_violation then raise sqlstate 'PT409' using message='Aviso duplicado';
end $$;
grant execute on function cs3_api.solicitar_cancelacion(uuid,integer,uuid,text) to authenticated;

create function cs3_api.avisos_some(_especialidad uuid) returns table
 (id uuid, cita uuid, referencia text, paciente text, inicio timestamptz, motivo text, recibida timestamptz,
 horas numeric, estado text, revisada timestamptz, responsable text, resultado text)
language plpgsql stable security definer set search_path='' as $$
begin
 perform cs3_private.exigir_some(_especialidad);
 return query select s.id,c.id,c.referencia_oficial::text,coalesce(d.etiqueta,'Sin nombre informado'),r.inicio_en,
 coalesce(m.etiqueta,'Sin motivo histórico'),s.recibida_en,round(extract(epoch from r.inicio_en-s.recibida_en)/3600,1),
 s.estado::text,s.revisada_en,u.email::text,res.estado::text
 from cs3_private.solicitudes s join cs3_private.citaciones c on c.id=s.citacion_id
 join cs3_private.revisiones r on (r.citacion_id,r.revision)=(s.citacion_id,s.revision)
 left join cs3_private.destinatarios_lab d on d.paciente_id=c.paciente_id and d.especialidad_id=_especialidad
 left join cs3_private.motivos m on m.codigo=s.motivo left join auth.users u on u.id=s.revisor
 left join cs3_private.resoluciones res on res.solicitud_id=s.id
 where r.especialidad_id=_especialidad order by s.recibida_en desc;
end $$;
grant execute on function cs3_api.avisos_some(uuid) to authenticated;

-- Solo el custodio de la base puede incorporar un consolidado institucional validado.
create table cs3_private.base_nsp(especialidad uuid references cs3_private.especialidades,
 desde date not null,hasta date not null, elegibles integer not null check(elegibles>=0),
 inasistencias integer not null check(inasistencias between 0 and elegibles), fuente text not null check(btrim(fuente)<>''),
 primary key(especialidad,desde,hasta),check(hasta>=desde));
alter table cs3_private.base_nsp enable row level security;

create function cs3_api.estadistica_avisos(_especialidad uuid,_desde timestamptz,_hasta timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
 perform * from cs3_api.indicadores(_especialidad,_desde,_hasta);
 with avisos as (
 select s.* from cs3_private.solicitudes s join cs3_private.revisiones r
 on (r.citacion_id,r.revision)=(s.citacion_id,s.revision)
 where r.especialidad_id=_especialidad and r.inicio_en>=_desde and r.inicio_en<_hasta
 ), categorias as (select * from cs3_private.motivos union all select 'historico','Sin motivo histórico'
 where exists(select from avisos where motivo is null)),
 frecuencias as (select m.codigo,m.etiqueta,count(a.id) n from categorias m left join avisos a
 on coalesce(a.motivo,'historico')=m.codigo group by m.codigo,m.etiqueta)
 select jsonb_build_object('motivos',(select jsonb_agg(to_jsonb(f) order by n desc,codigo) from frecuencias f),
 'total',count(*),'oportunos',count(*) filter(where clase='oportuna'),
 'horas',round(avg(extract(epoch from revisada_en-recibida_en)/3600),2),
 'nsp',(select jsonb_build_object('elegibles',b.elegibles,'inasistencias',b.inasistencias,'fuente',b.fuente)
 from cs3_private.base_nsp b where b.especialidad=_especialidad
 and b.desde::timestamp at time zone 'America/Santiago'=_desde
 and (b.hasta+1)::timestamp at time zone 'America/Santiago'=_hasta)) into resultado from avisos;
 return resultado;
end $$;
grant execute on function cs3_api.estadistica_avisos(uuid,timestamptz,timestamptz) to authenticated;
revoke all on function cs3_api.estadistica_avisos(uuid,timestamptz,timestamptz),cs3_api.avisos_some(uuid),
 cs3_api.solicitar_cancelacion(uuid,integer,uuid,text) from public,anon,service_role;
notify pgrst,'reload schema';

