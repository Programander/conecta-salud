-- Extiende el vocabulario cerrado sin modificar los asientos existentes.
alter table cs3_private.auditoria drop constraint auditoria_accion_check,
 add constraint auditoria_accion_check check (accion in ('vinculo_registrado','permiso_registrado','citacion_registrada',
 'revision_registrada','solicitud_recibida','solicitud_actualizada','liberacion_registrada',
 'reasignacion_registrada','atencion_registrada','validacion_aprobada'));
create function cs3_api.nombre_mostrado() returns text language sql stable security definer set search_path='' as $$
 select coalesce((select d.etiqueta from cs3_private.destinatarios_lab d where d.paciente_id=cs3_private.paciente_actual()
 order by d.etiqueta limit 1),(select split_part(email,'@',1) from auth.users where id=cs3_private.cuenta_activa()))
$$;
revoke all on function cs3_api.nombre_mostrado() from public,anon,service_role;
grant execute on function cs3_api.nombre_mostrado() to authenticated;
notify pgrst,'reload schema';
