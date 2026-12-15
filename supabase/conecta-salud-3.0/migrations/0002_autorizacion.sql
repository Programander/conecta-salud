create function cs3_private.cuenta_activa() returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id
  from auth.users u
  join auth.sessions s on s.user_id = u.id
  where u.id = auth.uid()
    and s.id = case when auth.jwt()->>'session_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then (auth.jwt()->>'session_id')::uuid end
    and (s.not_after is null or s.not_after > statement_timestamp())
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= statement_timestamp())
    and case when auth.jwt()->>'exp' ~ '^[0-9]{1,12}$'
      then (auth.jwt()->>'exp')::numeric > extract(epoch from statement_timestamp()) else false end;
$$;

create function cs3_private.paciente_actual() returns uuid
language sql stable security definer set search_path = '' as $$
  select v.paciente_id from cs3_private.vinculos v
  where v.cuenta_id = cs3_private.cuenta_activa() and v.estado = 'verificado';
$$;

create function cs3_private.tiene_permiso(_rol cs3_private.rol, _especialidad uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from cs3_private.funcionarios f
    join cs3_private.permisos p on p.funcionario_id = f.id
    join cs3_private.especialidades e on e.id = p.especialidad_id
    where f.cuenta_id = cs3_private.cuenta_activa()
      and p.rol = _rol and p.especialidad_id = _especialidad and e.activa
      and p.vigente_desde <= statement_timestamp() and p.revocado_en is null
  );
$$;

create function cs3_private.puede_leer_cita(_cita uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from cs3_private.citaciones c
    join cs3_private.revisiones r on (r.citacion_id, r.revision) = (c.id, c.revision_actual)
    where c.id = _cita and (c.paciente_id = cs3_private.paciente_actual()
      or cs3_private.tiene_permiso('some', r.especialidad_id))
  );
$$;

create policy especialidades_visibles on cs3_private.especialidades for select to authenticated
  using (activa and cs3_private.cuenta_activa() is not null);
create policy citacion_autorizada on cs3_private.citaciones for select to authenticated
  using (cs3_private.puede_leer_cita(id));
create policy revision_autorizada on cs3_private.revisiones for select to authenticated
  using (cs3_private.puede_leer_cita(citacion_id) and exists (
    select 1 from cs3_private.citaciones c where c.id = citacion_id and c.revision_actual = revision));
create policy solicitud_autorizada on cs3_private.solicitudes for select to authenticated
  using (cs3_private.puede_leer_cita(citacion_id) and (
    cuenta_id = cs3_private.cuenta_activa()
    or exists (select 1 from cs3_private.revisiones r
      where r.citacion_id = solicitudes.citacion_id and cs3_private.tiene_permiso('some', r.especialidad_id))
  ));

create view cs3_api.especialidades with (security_invoker = true) as
  select id, codigo, nombre from cs3_private.especialidades where activa;
create view cs3_api.citaciones with (security_invoker = true) as
  select c.id, r.revision, r.especialidad_id, r.estado, r.calidad, r.inicio_en, r.establecimiento, r.constatada_en
  from cs3_private.citaciones c join cs3_private.revisiones r
    on (r.citacion_id, r.revision) = (c.id, c.revision_actual);
create view cs3_api.solicitudes with (security_invoker = true) as
  select id, citacion_id, revision, clase, estado, recibida_en from cs3_private.solicitudes;

grant select (id,codigo,nombre,activa) on cs3_private.especialidades to authenticated;
grant select (id,revision_actual) on cs3_private.citaciones to authenticated;
grant select (citacion_id,revision,especialidad_id,estado,calidad,inicio_en,establecimiento,constatada_en)
  on cs3_private.revisiones to authenticated;
grant select (id,citacion_id,revision,clase,estado,recibida_en) on cs3_private.solicitudes to authenticated;
grant select on cs3_api.especialidades, cs3_api.citaciones, cs3_api.solicitudes to authenticated;

create function cs3_private.auditar(_actor uuid, _entidad uuid, _especialidad uuid, _accion text) returns void
language sql security definer set search_path = '' as $$
  insert into cs3_private.auditoria (actor_id, entidad_id, especialidad_id, accion)
  values (_actor, _entidad, _especialidad, _accion);
$$;

-- Solo un ejecutor SQL del entorno de confianza puede llamar a estas funciones.
create function cs3_private.registrar_vinculo(_actor uuid, _cuenta uuid, _paciente uuid,
  _estado cs3_private.estado_vinculo) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _id uuid; _previo cs3_private.estado_vinculo;
begin
  if not exists (select 1 from cs3_private.funcionarios f join cs3_private.permisos p on p.funcionario_id = f.id
    where f.cuenta_id = _actor and p.rol = 'administracion_tecnica'
      and p.revocado_en is null and p.vigente_desde <= clock_timestamp()) then
    raise sqlstate 'PT403' using message = 'Operación no autorizada';
  end if;
  perform 1 from auth.users where id = _cuenta for update;
  select id, estado into _id, _previo from cs3_private.vinculos
    where cuenta_id = _cuenta and paciente_id = _paciente and estado <> 'revocado'
    order by actualizado_en desc limit 1 for update;
  if _estado is null or (_id is null and _estado = 'revocado')
    or (_previo = 'verificado' and _estado = 'pendiente') then
    raise sqlstate 'PT409' using message = 'Transición no disponible';
  end if;
  if _id is null then
    insert into cs3_private.vinculos (cuenta_id, paciente_id, estado)
      values (_cuenta, _paciente, _estado) returning id into _id;
  elsif _previo = _estado then
    return _id;
  else
    update cs3_private.vinculos set estado = _estado, actualizado_en = clock_timestamp() where id = _id;
  end if;
  perform cs3_private.auditar(_actor, _id, null, 'vinculo_registrado');
  return _id;
exception when unique_violation or foreign_key_violation or not_null_violation then
  raise sqlstate 'PT409' using message = 'Operación incompatible';
end;
$$;

create function cs3_private.registrar_permiso(_actor uuid, _funcionario uuid, _rol cs3_private.rol,
  _especialidad uuid, _revocar boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  if _revocar is null or _rol is null or _rol = 'administracion_tecnica' or not exists (
    select 1 from cs3_private.funcionarios f join cs3_private.permisos p on p.funcionario_id = f.id
    where f.cuenta_id = _actor and p.rol = 'administracion_tecnica'
      and p.revocado_en is null and p.vigente_desde <= clock_timestamp()) then
    raise sqlstate 'PT403' using message = 'Operación no autorizada';
  end if;
  perform 1 from cs3_private.funcionarios where id = _funcionario for update;
  select id into _id from cs3_private.permisos where funcionario_id = _funcionario
    and rol = _rol and especialidad_id = _especialidad and revocado_en is null;
  if _revocar and _id is not null then
    update cs3_private.permisos set revocado_en = clock_timestamp() where id = _id;
  elsif not _revocar and _id is null then
    insert into cs3_private.permisos (funcionario_id, rol, especialidad_id)
      values (_funcionario, _rol, _especialidad) returning id into _id;
  else
    return _id;
  end if;
  perform cs3_private.auditar(_actor, _id, _especialidad, 'permiso_registrado');
  return _id;
exception when foreign_key_violation or not_null_violation or check_violation then
  raise sqlstate 'PT409' using message = 'Operación incompatible';
end;
$$;

revoke all on all functions in schema cs3_private from public, anon, authenticated, service_role;
grant execute on function cs3_private.cuenta_activa(), cs3_private.puede_leer_cita(uuid),
  cs3_private.tiene_permiso(cs3_private.rol,uuid) to authenticated;
grant execute on function cs3_private.registrar_vinculo(uuid,uuid,uuid,cs3_private.estado_vinculo),
  cs3_private.registrar_permiso(uuid,uuid,cs3_private.rol,uuid,boolean) to cs3_provisionador;
