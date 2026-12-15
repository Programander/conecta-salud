create function cs3_private.rut_normalizado(valor text) returns text language plpgsql immutable strict set search_path='' as $$
declare limpio text; cuerpo text; suma integer:=0; dv integer;
begin
 valor:=upper(btrim(valor));
 if valor !~ '^([1-9][0-9]{0,7}|[1-9][0-9]{0,2}(\.[0-9]{3}){1,2})-?[0-9K]$' then return null; end if;
 limpio:=translate(valor,'.-',''); cuerpo:=left(limpio,-1);
 if length(cuerpo)>8 then return null; end if;
 for i in 1..length(cuerpo) loop
 suma:=suma+substr(reverse(cuerpo),i,1)::integer*(2+(i-1)%6);
 end loop;
 dv:=(11-suma%11)%11;
 if right(limpio,1)<>(case when dv=10 then 'K' else dv::text end) then return null; end if;
 return cuerpo||'-'||right(limpio,1);
end $$;
create table cs3_private.padron_entel(
 rut text primary key check(rut is not distinct from cs3_private.rut_normalizado(rut)),
 paciente uuid not null unique references cs3_private.identidades_paciente
);
create table cs3_private.fichas_entel(
 cita uuid primary key references cs3_private.citaciones, nombre text, telefono text,
 correo text, comuna text, profesional text, registrada_en timestamptz not null default clock_timestamp()
);
create table cs3_private.cargas_entel(
 operacion uuid primary key, especialidad uuid not null references cs3_private.especialidades,
 responsable uuid not null references auth.users, fecha timestamptz not null default clock_timestamp(),
 huella text not null, resumen jsonb not null
);
alter table cs3_private.padron_entel enable row level security;
alter table cs3_private.fichas_entel enable row level security;
alter table cs3_private.cargas_entel enable row level security;

-- La fecha del contacto de Entel y el lugar pueden faltar en la planilla.
alter table cs3_private.revisiones alter column confirmada_en drop not null, alter column establecimiento drop not null;
create function cs3_private.campos_revision() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.confirmada_en is null or new.establecimiento is null) and
 not exists(select from cs3_private.citaciones where id=new.citacion_id and fuente='entel') then
 raise not_null_violation; end if;
 return new;
end $$;
create trigger campos_revision before insert or update on cs3_private.revisiones
 for each row execute function cs3_private.campos_revision();

create function cs3_private.fila_entel(f jsonb, amb uuid, etiqueta text, actor uuid) returns text
language plpgsql set search_path='' as $$
declare rut_forma text:=cs3_private.rut_normalizado(f->>'rut'); ref text:=f->>'referencia';
 instante timestamp; inicio timestamptz; identidad uuid; cita_id uuid; r cs3_private.revisiones;
 ficha cs3_private.fichas_entel; cambio boolean:=false; es_nueva boolean;
begin
 if rut_forma is null then raise exception 'RUT inválido'; end if;
 if ref is null or ref !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' then raise exception 'Identificador de cita inválido'; end if;
 if lower(coalesce(f->>'confirmacion','')) not in ('confirmada','confirmado','sí','si') then raise exception 'Sin confirmación explícita'; end if;
 if nullif(f->>'especialidad','') is not null and lower(f->>'especialidad')<>lower(etiqueta) then raise exception 'Especialidad diferente'; end if;
 if coalesce(f->>'fecha','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(f->>'hora','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 then raise exception 'Fecha u hora inválida'; end if;
 instante:=((f->>'fecha')||' '||(f->>'hora'))::timestamp;
 inicio:=instante at time zone 'America/Santiago';
 if (inicio at time zone 'America/Santiago')<>instante or ((inicio-interval '1 hour') at time zone 'America/Santiago')=instante
 then raise exception 'Hora ambigua o inexistente en Santiago'; end if;
 if exists(select from jsonb_each_text(f) x where length(x.value)>160) then raise exception 'Campo demasiado largo'; end if;
 if coalesce(f->>'correo','')<>'' and (f->>'correo') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Correo inválido'; end if;
 if coalesce(f->>'telefono','')<>'' and (f->>'telefono') !~ '^[+]?[0-9 ()-]{6,25}$' then raise exception 'Teléfono inválido'; end if;
 select p.paciente into identidad from cs3_private.padron_entel p where p.rut=rut_forma;
 select c.id into cita_id from cs3_private.citaciones c join cs3_private.revisiones v on (v.citacion_id,v.revision)=(c.id,c.revision_actual)
 where c.referencia_oficial=ref and v.especialidad_id=amb and c.fuente='entel' and c.ambito=amb::text for update of c;
 if exists(select from cs3_private.citaciones c join cs3_private.revisiones v on (v.citacion_id,v.revision)=(c.id,c.revision_actual)
 where c.referencia_oficial=ref and v.especialidad_id=amb and c.id is distinct from cita_id) then raise exception 'Referencia requiere conciliación'; end if;
 es_nueva:=cita_id is null;
 if not es_nueva and not exists(select from cs3_private.citaciones c join cs3_private.fichas_entel e on e.cita=c.id
 where c.id=cita_id and c.paciente_id=identidad) then raise exception 'Referencia requiere conciliación'; end if;
 if identidad is null then
 insert into cs3_private.identidades_paciente(referencia_institucional) values('entel_'||gen_random_uuid()) returning id into identidad;
 insert into cs3_private.padron_entel values(rut_forma,identidad);
 end if;
 if es_nueva then
 insert into cs3_private.citaciones(paciente_id,fuente,ambito,referencia_oficial) values(identidad,'entel',amb::text,ref) returning id into cita_id;
 insert into cs3_private.revisiones values(cita_id,1,amb,'confirmada','vigente',inicio,null,null,clock_timestamp(),actor);
 perform cs3_private.auditar(actor,cita_id,amb,'citacion_registrada');
 else
 r:=cs3_private.bloquear_revision(cita_id);
 if r.inicio_en<>inicio then
 if r.estado<>'confirmada' or r.calidad<>'vigente' then raise exception 'Cita requiere conciliación'; end if;
 perform cs3_api.revisar_citacion(cita_id,r.revision,amb,r.estado,r.calidad,inicio,r.establecimiento);
 cambio:=true;
 end if;
 end if;
 select * into ficha from cs3_private.fichas_entel where cita=cita_id;
 insert into cs3_private.fichas_entel as e(cita,nombre,telefono,correo,comuna,profesional)
 values(cita_id,nullif(f->>'nombre',''),nullif(f->>'telefono',''),nullif(f->>'correo',''),nullif(f->>'comuna',''),nullif(f->>'profesional',''))
 on conflict(cita) do update set nombre=coalesce(excluded.nombre,e.nombre),telefono=coalesce(excluded.telefono,e.telefono),
 correo=coalesce(excluded.correo,e.correo),comuna=coalesce(excluded.comuna,e.comuna),profesional=coalesce(excluded.profesional,e.profesional)
 where (e.nombre,e.telefono,e.correo,e.comuna,e.profesional) is distinct from
 (coalesce(excluded.nombre,e.nombre),coalesce(excluded.telefono,e.telefono),coalesce(excluded.correo,e.correo),coalesce(excluded.comuna,e.comuna),coalesce(excluded.profesional,e.profesional));
 cambio:=found or cambio;
 insert into cs3_private.destinatarios_lab as d values(identidad,amb,coalesce(nullif(f->>'nombre',''),'Sin nombre informado'))
 on conflict(paciente_id,especialidad_id) do update set etiqueta=excluded.etiqueta where nullif(f->>'nombre','') is not null and d.etiqueta<>excluded.etiqueta;
 insert into cs3_private.accesos(citacion_id,cuenta_id) select cita_id,v.cuenta_id from cs3_private.vinculos v
 where v.paciente_id=identidad and v.estado='verificado' on conflict do nothing;
 return case when es_nueva then 'aceptada' when cambio then 'actualizada' else 'sin_cambios' end;
end $$;

create function cs3_api.carga_entel(_especialidad uuid,_filas jsonb,_operacion uuid,_confirmar boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=cs3_private.exigir_some(_especialidad); etiqueta text; fila record;
 resultado text; detalle text; filas jsonb:='[]'; contadores jsonb:='{"aceptada":0,"actualizada":0,"rechazada":0,"sin_cambios":0}';
 anterior cs3_private.cargas_entel; resumen jsonb; huella text:=md5(_filas::text);
begin
 if jsonb_typeof(_filas) is distinct from 'array' or jsonb_array_length(_filas) not between 1 and 500
 or _operacion is null or _confirmar is null or octet_length(_filas::text)>1000000 then raise sqlstate 'PT400' using message='Lote inválido'; end if;
 perform pg_advisory_xact_lock(307016);
 select * into anterior from cs3_private.cargas_entel where operacion=_operacion;
 if found then
 if (actor,_especialidad,huella) is distinct from (anterior.responsable,anterior.especialidad,anterior.huella)
 then raise sqlstate 'PT409' using message='Lote incompatible'; end if;
 return anterior.resumen; end if;
 select nombre into strict etiqueta from cs3_private.especialidades where id=_especialidad;
 begin
 for fila in select f,n,count(*) over(partition by f->>'referencia') repeticiones from jsonb_array_elements(_filas) with ordinality t(f,n) order by n loop
 detalle:=null;
 begin
 if fila.repeticiones>1 and coalesce(fila.f->>'referencia','')<>'' then raise exception 'Identificador duplicado en el archivo'; end if;
 resultado:=cs3_private.fila_entel(fila.f,_especialidad,etiqueta,actor);
 exception when raise_exception then resultado:='rechazada'; detalle:=sqlerrm;
 when datetime_field_overflow or invalid_datetime_format then resultado:='rechazada'; detalle:='Fecha inválida';
 end;
 contadores:=jsonb_set(contadores,array[resultado],to_jsonb((contadores->>resultado)::integer+1));
 filas:=filas||jsonb_build_object('fila',fila.n+1,'estado',resultado,'detalle',detalle);
 end loop;
 if not _confirmar then raise sqlstate 'P3001'; end if;
 exception when sqlstate 'P3001' then null; -- La vista previa revierte todas las escrituras del bloque.
 end;
 resumen:=jsonb_build_object('conteo',contadores,'filas',filas);
 if _confirmar then insert into cs3_private.cargas_entel values(_operacion,_especialidad,actor,clock_timestamp(),huella,resumen); end if;
 return resumen;
end $$;
create function cs3_api.historial_entel(_especialidad uuid) returns table(fecha timestamptz,responsable text,conteo jsonb)
language plpgsql stable security definer set search_path='' as $$
begin
 perform cs3_private.exigir_some(_especialidad);
 return query select h.fecha,u.email::text,h.resumen->'conteo' from cs3_private.cargas_entel h join auth.users u on u.id=h.responsable
 where h.especialidad=_especialidad order by h.fecha desc;
end $$;
create function cs3_api.habilitar_rut(_rut text) returns boolean language plpgsql security definer set search_path='' as $$
declare identidad uuid:=cs3_private.paciente_actual(); actor uuid:=cs3_private.cuenta_activa();
begin
 if not exists(select from cs3_private.padron_entel where paciente=identidad and rut=cs3_private.rut_normalizado(_rut)) then return false; end if;
 insert into cs3_private.accesos(citacion_id,cuenta_id) select c.id,actor from cs3_private.citaciones c join cs3_private.fichas_entel e on e.cita=c.id
 where c.paciente_id=identidad on conflict(citacion_id) do update set cuenta_id=excluded.cuenta_id where cs3_private.accesos.cuenta_id<>excluded.cuenta_id;
 return exists(select from cs3_private.citaciones c join cs3_private.fichas_entel e on e.cita=c.id where c.paciente_id=identidad);
end $$;
revoke all on function cs3_private.fila_entel(jsonb,uuid,text,uuid),cs3_private.rut_normalizado(text),
 cs3_private.campos_revision() from public,anon,authenticated,service_role;
revoke all on function cs3_api.carga_entel(uuid,jsonb,uuid,boolean),cs3_api.historial_entel(uuid),
 cs3_api.habilitar_rut(text) from public,anon,service_role;
grant execute on function cs3_api.carga_entel(uuid,jsonb,uuid,boolean),cs3_api.historial_entel(uuid),cs3_api.habilitar_rut(text) to authenticated;
notify pgrst,'reload schema';

