-- Mantener el contexto personal incluso cuando la misma cuenta también tiene un cargo SOME.
create function cs3_api.mis_citaciones() returns setof cs3_api.citaciones
language sql stable security definer set search_path='' as $$
  select v.* from cs3_api.citaciones v where cs3_private.cita_propia(v.id) order by v.inicio_en;
$$;
create function cs3_api.mis_solicitudes() returns setof cs3_api.solicitudes
language sql stable security definer set search_path='' as $$
  select v.* from cs3_api.solicitudes v join cs3_private.solicitudes s on s.id=v.id
    where s.cuenta_id=cs3_private.cuenta_activa() and cs3_private.cita_propia(v.citacion_id)
    order by v.recibida_en desc;
$$;
revoke all on function cs3_api.mis_citaciones(),cs3_api.mis_solicitudes() from public,anon,service_role;
grant execute on function cs3_api.mis_citaciones(),cs3_api.mis_solicitudes() to authenticated;
notify pgrst,'reload schema';
