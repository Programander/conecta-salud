-- Directorio mínimo aprovisionado por el operador del laboratorio sintético.
create table cs3_private.destinatarios_lab(
  paciente_id uuid references cs3_private.identidades_paciente,
  especialidad_id uuid references cs3_private.especialidades,
  etiqueta text not null, primary key(paciente_id,especialidad_id)
);
alter table cs3_private.destinatarios_lab enable row level security;
create function cs3_api.destinatarios(_especialidad uuid) returns table(id uuid,nombre text)
language plpgsql stable security definer set search_path='' as $$
begin
  perform cs3_private.exigir_some(_especialidad);
  return query select d.paciente_id,d.etiqueta from cs3_private.destinatarios_lab d where d.especialidad_id=_especialidad order by d.etiqueta;
end $$;
revoke all on function cs3_api.destinatarios(uuid) from public,anon,service_role;
grant execute on function cs3_api.destinatarios(uuid) to authenticated;
notify pgrst,'reload schema';
