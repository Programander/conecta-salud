create function cs3_api.incorporados(_especialidad uuid) returns table(nombre text, citas bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  perform cs3_private.exigir_some(_especialidad);
  return query select d.etiqueta,count(*) from cs3_private.destinatarios_lab d
    join cs3_private.citaciones c on c.paciente_id=d.paciente_id
    join cs3_private.revisiones r on (r.citacion_id,r.revision)=(c.id,c.revision_actual)
    join cs3_private.accesos a on a.citacion_id=c.id
    join cs3_private.vinculos v on v.cuenta_id=a.cuenta_id and v.paciente_id=d.paciente_id and v.estado='verificado'
    where d.especialidad_id=_especialidad and r.especialidad_id=_especialidad
    group by d.paciente_id,d.etiqueta order by d.etiqueta;
end $$;
revoke all on function cs3_api.incorporados(uuid) from public,anon,service_role;
grant execute on function cs3_api.incorporados(uuid) to authenticated;
notify pgrst,'reload schema';
