create function cs3_api.mis_confirmaciones_entel() returns table(cita uuid, referencia text, profesional text)
language sql stable security definer set search_path='' as $$
 select c.id,c.referencia_oficial::text,e.profesional from cs3_private.fichas_entel e join cs3_private.citaciones c on c.id=e.cita
 where cs3_private.cita_propia(c.id);
$$;
revoke all on function cs3_api.mis_confirmaciones_entel() from public,anon,service_role;
grant execute on function cs3_api.mis_confirmaciones_entel() to authenticated;
notify pgrst,'reload schema';

