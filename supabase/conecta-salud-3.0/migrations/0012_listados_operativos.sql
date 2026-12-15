create function cs3_api.lista_some(_ambito uuid) returns table(id uuid,nombre text,incorporada boolean,liberada boolean,reasignada boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 perform cs3_private.exigir_some(_ambito);
 return query select c.id,d.etiqueta,exists(select from cs3_private.accesos a join cs3_private.vinculos v
 on v.cuenta_id=a.cuenta_id and v.paciente_id=c.paciente_id and v.estado='verificado' where a.citacion_id=c.id),
 l.id is not null,reas.id is not null from cs3_private.citaciones c join cs3_private.revisiones r
 on (r.citacion_id,r.revision)=(c.id,c.revision_actual) left join cs3_private.destinatarios_lab d
 on d.paciente_id=c.paciente_id and d.especialidad_id=_ambito left join cs3_private.liberaciones l on l.citacion_id=c.id
 left join cs3_private.reasignaciones reas on reas.liberacion_id=l.id where r.especialidad_id=_ambito;
end $$;
create function cs3_api.periodo_santiago(_desde date,_hasta date) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('desde',_desde::timestamp at time zone 'America/Santiago','hasta',(_hasta+1)::timestamp at time zone 'America/Santiago')
$$;
revoke all on function cs3_api.lista_some(uuid),cs3_api.periodo_santiago(date,date) from public,anon,service_role;
grant execute on function cs3_api.lista_some(uuid),cs3_api.periodo_santiago(date,date) to authenticated;
notify pgrst,'reload schema';
