do $$
declare total integer;
begin
  if cs3_private.clasificar_solicitud('2026-09-08 12:00-03','2026-09-05 11:00-04') <> 'oportuna'
    or cs3_private.clasificar_solicitud('2026-09-08 12:00-03','2026-09-05 10:59:59.999999-04') <> 'oportuna'
    or cs3_private.clasificar_solicitud('2026-09-08 12:00-03','2026-09-05 11:00:00.000001-04') <> 'especial'
    or cs3_private.clasificar_solicitud('2026-09-08 12:00-03','2026-09-08 12:00-03') is not null then
    raise exception 'Clasificación incompatible';
  end if;
  if not cs3_private.transicion_solicitud('recibida','en_revision')
    or cs3_private.transicion_solicitud('recibida','cancelacion_oficial_registrada')
    or cs3_private.transicion_solicitud('cerrada_sin_cancelacion','en_revision') then
    raise exception 'Transiciones incompatibles';
  end if;
  select count(*) into total from pg_catalog.pg_class cl
    join pg_catalog.pg_namespace n on n.oid = cl.relnamespace
    where n.nspname = 'cs3_private' and cl.relkind = 'r' and cl.relrowsecurity;
  if total < 16 or total <> (select count(*) from pg_catalog.pg_tables where schemaname='cs3_private')
    then raise exception 'Cobertura RLS incompleta'; end if;
  if has_schema_privilege('anon','cs3_api','usage')
    or has_function_privilege('service_role','cs3_api.solicitar_cancelacion(uuid,integer,uuid,text)','execute')
    or has_function_privilege('authenticated','cs3_private.registrar_vinculo(uuid,uuid,uuid,cs3_private.estado_vinculo)','execute')
    or not has_function_privilege('cs3_provisionador','cs3_private.registrar_vinculo(uuid,uuid,uuid,cs3_private.estado_vinculo)','execute')
    or has_table_privilege('authenticated','cs3_private.auditoria','select')
    or has_table_privilege('authenticated','cs3_private.citaciones','update')
    or has_table_privilege('authenticated','cs3_private.invitaciones','select')
    or has_column_privilege('authenticated','cs3_private.citaciones','paciente_id','select') then
    raise exception 'Privilegio inesperado';
  end if;
end $$;
select 'OK SQL límites, estados, RLS, columna privada y concesiones';
