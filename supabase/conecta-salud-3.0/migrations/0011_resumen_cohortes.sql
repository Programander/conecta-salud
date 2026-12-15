create table cs3_private.vapid_publica(unica boolean primary key check(unica),clave text not null check(clave ~ '^[A-Za-z0-9_-]{87}$'));
alter table cs3_private.vapid_publica enable row level security;
create function cs3_api.clave_dispositivo() returns text language sql stable security definer set search_path='' as $$
 select clave from cs3_private.vapid_publica where cs3_private.cuenta_activa() is not null
$$;
create function cs3_api.resumen_cae(_especialidad uuid,_desde timestamptz,_hasta timestamptz) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare serie jsonb; tiempo numeric; pendientes bigint;
begin
 perform * from cs3_api.indicadores(_especialidad,_desde,_hasta);
 with cohorte as (select c.id,r.inicio_en from cs3_private.citaciones c join cs3_private.revisiones r
 on (r.citacion_id,r.revision)=(c.id,c.revision_actual) where r.especialidad_id=_especialidad and r.calidad='vigente'
 and r.inicio_en>=_desde and r.inicio_en<_hasta)
 select (select coalesce(jsonb_agg(jsonb_build_object('mes',mes,'total',total) order by mes),'[]') from
 (select to_char(inicio_en at time zone 'America/Santiago','YYYY-MM') mes,count(*) total from cohorte group by 1) meses),
 (select round(avg(extract(epoch from (res.resuelta_en-s.recibida_en))/3600),2) from cohorte c
 join cs3_private.solicitudes s on s.citacion_id=c.id join cs3_private.resoluciones res on res.solicitud_id=s.id)
 into serie,tiempo;
 select count(*) into pendientes from cs3_private.validaciones v where v.ambito=_especialidad and estado='pendiente'
 and v.presentada>=_desde and v.presentada<_hasta;
 return jsonb_build_object('meses',serie,'horas',tiempo,'validaciones',pendientes);
end $$;
revoke all on function cs3_api.clave_dispositivo(),cs3_api.resumen_cae(uuid,timestamptz,timestamptz) from public,anon,service_role;
grant execute on function cs3_api.clave_dispositivo(),cs3_api.resumen_cae(uuid,timestamptz,timestamptz) to authenticated;
notify pgrst,'reload schema';
