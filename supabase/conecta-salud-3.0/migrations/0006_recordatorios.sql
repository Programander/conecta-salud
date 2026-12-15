-- Entrega interna al consultar el portal. Sin tareas ni transmisiones externas.
create or replace function cs3_api.bandeja() returns table(mensaje text,creada_en timestamptz)
language plpgsql security definer set search_path='' as $$
declare cuenta uuid:=cs3_private.cuenta_activa(); ahora timestamptz:=clock_timestamp(); fila record; r cs3_private.revisiones;
begin
  if cuenta is null then raise sqlstate 'PT403'; end if;
  for fila in select a.citacion_id from cs3_private.accesos a where a.cuenta_id=cuenta order by a.citacion_id loop
    r:=cs3_private.bloquear_revision(fila.citacion_id);
    if cs3_private.cita_propia(r.citacion_id) and r.estado='confirmada' and r.calidad='vigente' and r.inicio_en>ahora then
      insert into cs3_private.notificaciones(cuenta_id,citacion_id,revision,tipo,clave_evento,mensaje)
        select cuenta,r.citacion_id,r.revision,'recordatorio',r.citacion_id::text||':'||r.revision||':'||v.regla,v.texto
        from (values ('plazo',interval '96 hours', interval '72 hours','Se acerca el cierre del plazo de cancelación oportuna.'),
                     ('atencion',interval '24 hours',interval '0 hours','Tienes una cita próxima. Consulta tu calendario.')) v(regla,anticipacion,fin,texto)
        where ahora>=r.inicio_en-v.anticipacion and ahora<r.inicio_en-v.fin
        on conflict(cuenta_id,clave_evento) do nothing;
    end if;
  end loop;
  return query select n.mensaje,n.creada_en from cs3_private.notificaciones n
    join cs3_private.citaciones c on c.id=n.citacion_id
    join cs3_private.revisiones v on (v.citacion_id,v.revision)=(c.id,c.revision_actual)
    where n.cuenta_id=cuenta and cs3_private.cita_propia(c.id) and (n.tipo<>'recordatorio'
      or (n.revision=c.revision_actual and v.estado='confirmada' and v.calidad='vigente' and v.inicio_en>ahora))
    order by n.creada_en desc;
end $$;
create function cs3_api.cancelaciones_oportunas(_especialidad uuid,_desde timestamptz,_hasta timestamptz) returns bigint
language plpgsql stable security definer set search_path='' as $$
begin
  perform * from cs3_api.indicadores(_especialidad,_desde,_hasta);
  return (select count(distinct c.id) from cs3_private.citaciones c join cs3_private.revisiones r
    on (r.citacion_id,r.revision)=(c.id,c.revision_actual) join cs3_private.solicitudes s on s.citacion_id=c.id
    where r.especialidad_id=_especialidad and r.inicio_en>=_desde and r.inicio_en<_hasta and r.calidad='vigente'
      and r.estado='cancelada' and s.estado='cancelacion_oficial_registrada' and s.clase='oportuna');
end $$;
revoke all on function cs3_api.cancelaciones_oportunas(uuid,timestamptz,timestamptz) from public,anon,service_role;
grant execute on function cs3_api.cancelaciones_oportunas(uuid,timestamptz,timestamptz) to authenticated;
notify pgrst,'reload schema';
