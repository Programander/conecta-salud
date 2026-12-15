-- Una referencia del mismo proveedor no puede abrir otra cita al cambiar de especialidad.
create unique index cs3_entel_referencia_unica on cs3_private.citaciones(referencia_oficial) where fuente='entel';
alter function cs3_private.fila_entel(jsonb,uuid,text,uuid) rename to guardar_fila_entel;
create function cs3_private.fila_entel(f jsonb, amb uuid, etiqueta text, actor uuid)
returns text language plpgsql set search_path='' as $$
begin
 if jsonb_typeof(f) is distinct from 'object' then raise exception 'Fila inválida'; end if;
 if exists(select from jsonb_each(f) e where jsonb_typeof(e.value) not in ('string','null') or
 e.key not in ('rut','nombre','telefono','correo','comuna','especialidad','profesional','fecha','hora','confirmacion','referencia'))
 then raise exception 'Campo inválido'; end if;
 if exists(select from cs3_private.citaciones where fuente='entel' and referencia_oficial=f->>'referencia' and ambito<>amb::text)
 then raise exception 'Referencia requiere conciliación'; end if;
 return cs3_private.guardar_fila_entel(f,amb,etiqueta,actor);
end $$;
revoke all on function cs3_private.fila_entel(jsonb,uuid,text,uuid),cs3_private.guardar_fila_entel(jsonb,uuid,text,uuid)
 from public,anon,authenticated,service_role;

