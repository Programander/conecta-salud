create function cs3_private.exigir_some(_especialidad uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not cs3_private.tiene_permiso('some', _especialidad) then
    raise sqlstate 'PT403' using message = 'Operación no autorizada';
  end if;
  return cs3_private.cuenta_activa();
end;
$$;

create function cs3_private.clasificar_solicitud(_inicio timestamptz, _recibida timestamptz)
returns cs3_private.clase language sql immutable set search_path = '' as $$
  select case when _recibida < _inicio then
    case when _inicio - _recibida >= interval '72 hours' then 'oportuna'::cs3_private.clase
      else 'especial'::cs3_private.clase end end;
$$;

create function cs3_private.transicion_solicitud(_anterior cs3_private.estado_solicitud, _nueva cs3_private.estado_solicitud)
returns boolean language sql immutable set search_path = '' as $$
  select case _anterior
    when 'recibida' then _nueva in ('en_revision','requiere_conciliacion')
    when 'en_revision' then _nueva in ('requiere_conciliacion','cancelacion_oficial_registrada','cerrada_sin_cancelacion')
    when 'requiere_conciliacion' then _nueva = 'en_revision'
    else false end;
$$;

-- El llamador autoriza la revisión antes de revelar su estado o número.
create function cs3_private.bloquear_revision(_cita uuid) returns cs3_private.revisiones
language plpgsql security definer set search_path = '' as $$
declare _r cs3_private.revisiones;
begin
  select r.* into _r from cs3_private.citaciones c join cs3_private.revisiones r
    on (r.citacion_id, r.revision) = (c.id, c.revision_actual)
    where c.id = _cita for update of c;
  -- La consulta posterior toma la revisión que resulte del bloqueo si se esperó otra transacción.
  select r.* into _r from cs3_private.citaciones c join cs3_private.revisiones r
    on (r.citacion_id, r.revision) = (c.id, c.revision_actual) where c.id = _cita;
  return _r;
end;
$$;

create function cs3_api.registrar_citacion(_paciente uuid, _especialidad uuid,
  _fuente text, _ambito text, _referencia text, _inicio timestamptz, _establecimiento text,
  _confirmada timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _actor uuid := cs3_private.exigir_some(_especialidad); _cita uuid;
begin
  insert into cs3_private.citaciones (paciente_id, fuente, ambito, referencia_oficial)
    values (_paciente, _fuente, _ambito, _referencia)
    on conflict (fuente,ambito,referencia_oficial) do nothing returning id into _cita;
  if _cita is null then
    select c.id into _cita from cs3_private.citaciones c join cs3_private.revisiones r
      on (r.citacion_id,r.revision) = (c.id,c.revision_actual)
      where (c.fuente,c.ambito,c.referencia_oficial) = (_fuente,_ambito,_referencia)
        and r.revision = 1 and c.paciente_id = _paciente and r.especialidad_id = _especialidad
        and r.inicio_en = _inicio and r.establecimiento = btrim(_establecimiento) and r.confirmada_en = _confirmada;
    if _cita is null then raise sqlstate 'PT409' using message = 'Referencia requiere conciliación'; end if;
    return _cita;
  end if;
  insert into cs3_private.revisiones values
    (_cita,1,_especialidad,'confirmada','vigente',_inicio,btrim(_establecimiento),_confirmada,clock_timestamp(),_actor);
  perform cs3_private.auditar(_actor,_cita,_especialidad,'citacion_registrada');
  return _cita;
exception when check_violation or not_null_violation or foreign_key_violation then
  raise sqlstate 'PT400' using message = 'Datos incompatibles';
end;
$$;

create function cs3_api.revisar_citacion(_cita uuid, _revision integer, _especialidad uuid,
  _estado cs3_private.estado_oficial, _calidad cs3_private.calidad, _inicio timestamptz, _establecimiento text)
returns integer language plpgsql security definer set search_path = '' as $$
declare _r cs3_private.revisiones := cs3_private.bloquear_revision(_cita); _actor uuid; _nueva integer;
begin
  _actor := cs3_private.exigir_some(_r.especialidad_id);
  perform cs3_private.exigir_some(_especialidad);
  if _revision is distinct from _r.revision then raise sqlstate 'PT409' using message = 'Revisión obsoleta'; end if;
  if _r.estado <> 'confirmada' and _estado is distinct from _r.estado then
    raise sqlstate 'PT409' using message = 'Transición no disponible';
  end if;
  if (_estado,_calidad,_especialidad,_inicio,btrim(_establecimiento)) is not distinct from
    (_r.estado,_r.calidad,_r.especialidad_id,_r.inicio_en,_r.establecimiento) then
    return _r.revision;
  end if;
  _nueva := _r.revision + 1;
  insert into cs3_private.revisiones values
    (_cita,_nueva,_especialidad,_estado,_calidad,_inicio,btrim(_establecimiento),_r.confirmada_en,clock_timestamp(),_actor);
  update cs3_private.citaciones set revision_actual = _nueva where id = _cita;
  update cs3_private.invitaciones set revocada_en = clock_timestamp()
    where citacion_id = _cita and revocada_en is null and consumida_en is null;
  update cs3_private.solicitudes set estado = 'requiere_conciliacion'
    where citacion_id = _cita and estado in ('recibida','en_revision');
  perform cs3_private.auditar(_actor,_cita,_especialidad,'revision_registrada');
  return _nueva;
exception when check_violation or not_null_violation or foreign_key_violation then
  raise sqlstate 'PT400' using message = 'Datos incompatibles';
end;
$$;

create function cs3_api.solicitar_cancelacion(_cita uuid, _revision integer, _operacion uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  _r cs3_private.revisiones := cs3_private.bloquear_revision(_cita);
  _cuenta uuid := cs3_private.cuenta_activa();
  _previa cs3_private.solicitudes;
  _id uuid;
  _ahora timestamptz;
  _clase cs3_private.clase;
begin
  if _cuenta is null or not exists (
    select 1 from cs3_private.citaciones where id = _cita and paciente_id = cs3_private.paciente_actual()) then
    raise sqlstate 'PT403' using message = 'Operación no autorizada';
  end if;
  select * into _previa from cs3_private.solicitudes where cuenta_id = _cuenta and operacion_id = _operacion;
  if found then
    if (_previa.citacion_id,_previa.revision) is distinct from (_cita,_revision) then
      raise sqlstate 'PT409' using message = 'Operación incompatible';
    end if;
    return _previa.id;
  end if;
  if _revision is distinct from _r.revision then raise sqlstate 'PT409' using message = 'Revisión obsoleta'; end if;
  _ahora := clock_timestamp();
  _clase := cs3_private.clasificar_solicitud(_r.inicio_en,_ahora);
  if _operacion is null or _clase is null or _r.estado <> 'confirmada' or _r.calidad <> 'vigente' then
    raise sqlstate 'PT409' using message = 'Solicitud no disponible';
  end if;
  insert into cs3_private.solicitudes (citacion_id, revision, cuenta_id, operacion_id, clase, recibida_en)
    values (_cita,_revision,_cuenta,_operacion,_clase,_ahora) returning id into _id;
  perform cs3_private.auditar(_cuenta,_id,_r.especialidad_id,'solicitud_recibida');
  return _id;
exception when unique_violation then
  raise sqlstate 'PT409' using message = 'Solicitud duplicada o incompatible';
end;
$$;

create function cs3_api.actualizar_solicitud(_cita uuid, _revision integer, _solicitud uuid,
  _estado cs3_private.estado_solicitud) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _r cs3_private.revisiones := cs3_private.bloquear_revision(_cita); _actor uuid;
  _previa cs3_private.estado_solicitud;
begin
  _actor := cs3_private.exigir_some(_r.especialidad_id);
  if _revision is distinct from _r.revision then raise sqlstate 'PT409' using message = 'Revisión obsoleta'; end if;
  select estado into _previa from cs3_private.solicitudes where id = _solicitud and citacion_id = _cita;
  if not found then raise sqlstate 'PT403' using message = 'Operación no autorizada'; end if;
  if _estado = _previa then return _solicitud; end if;
  if cs3_private.transicion_solicitud(_previa,_estado) is not true
    or (_estado = 'cancelacion_oficial_registrada' and (_r.estado <> 'cancelada' or _r.calidad <> 'vigente')) then
    raise sqlstate 'PT409' using message = 'Transición no disponible';
  end if;
  update cs3_private.solicitudes set estado = _estado where id = _solicitud;
  if _estado in ('cancelacion_oficial_registrada','cerrada_sin_cancelacion') then
    insert into cs3_private.resoluciones (solicitud_id,citacion_id,revision_resolucion,estado,actor_id)
      values (_solicitud,_cita,_revision,_estado,_actor);
  end if;
  perform cs3_private.auditar(_actor,_solicitud,_r.especialidad_id,'solicitud_actualizada');
  return _solicitud;
end;
$$;

create function cs3_api.registrar_liberacion(_cita uuid, _revision integer, _referencia text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _r cs3_private.revisiones := cs3_private.bloquear_revision(_cita); _actor uuid; _l cs3_private.liberaciones;
begin
  _actor := cs3_private.exigir_some(_r.especialidad_id);
  if _revision is distinct from _r.revision or _r.estado <> 'cancelada' or _r.calidad <> 'vigente' then
    raise sqlstate 'PT409' using message = 'Liberación no disponible';
  end if;
  select * into _l from cs3_private.liberaciones where citacion_id = _cita;
  if found then
    if (_l.revision,_l.referencia_oficial) is distinct from (_revision,_referencia) then
      raise sqlstate 'PT409' using message = 'Liberación requiere conciliación';
    end if;
    return _l.id;
  end if;
  insert into cs3_private.liberaciones (citacion_id,revision,referencia_oficial,actor_id)
    values (_cita,_revision,_referencia,_actor) returning id into _l.id;
  perform cs3_private.auditar(_actor,_l.id,_r.especialidad_id,'liberacion_registrada');
  return _l.id;
exception when unique_violation or check_violation or not_null_violation then
  raise sqlstate 'PT409' using message = 'Liberación incompatible';
end;
$$;

create function cs3_api.registrar_reasignacion(_cita uuid, _revision integer, _liberacion uuid, _referencia text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare _r cs3_private.revisiones := cs3_private.bloquear_revision(_cita); _actor uuid; _a cs3_private.reasignaciones;
begin
  _actor := cs3_private.exigir_some(_r.especialidad_id);
  if _revision is distinct from _r.revision or _r.estado <> 'cancelada' or _r.calidad <> 'vigente'
    or not exists (select 1 from cs3_private.liberaciones l
      where (l.id,l.citacion_id,l.revision) = (_liberacion,_cita,_revision)) then
    raise sqlstate 'PT409' using message = 'Reasignación no disponible';
  end if;
  select * into _a from cs3_private.reasignaciones where liberacion_id = _liberacion;
  if found then
    if _a.referencia_oficial is distinct from _referencia then
      raise sqlstate 'PT409' using message = 'Reasignación requiere conciliación';
    end if;
    return _a.id;
  end if;
  insert into cs3_private.reasignaciones (liberacion_id,referencia_oficial,actor_id)
    values (_liberacion,_referencia,_actor) returning id into _a.id;
  perform cs3_private.auditar(_actor,_a.id,_r.especialidad_id,'reasignacion_registrada');
  return _a.id;
exception when unique_violation or check_violation or not_null_violation then
  raise sqlstate 'PT409' using message = 'Reasignación incompatible';
end;
$$;

create function cs3_api.registrar_atencion(_cita uuid, _revision integer, _reasignacion uuid,
  _atencion cs3_private.atencion) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _r cs3_private.revisiones := cs3_private.bloquear_revision(_cita); _actor uuid; _a cs3_private.constancias_atencion;
begin
  _actor := cs3_private.exigir_some(_r.especialidad_id);
  if _revision is distinct from _r.revision or _r.calidad <> 'vigente' or _atencion is null
    or _atencion = 'sin_constancia' or not exists (
      select 1 from cs3_private.reasignaciones a join cs3_private.liberaciones l on l.id = a.liberacion_id
      where a.id = _reasignacion and (l.citacion_id,l.revision) = (_cita,_revision)) then
    raise sqlstate 'PT409' using message = 'Constancia no disponible';
  end if;
  select * into _a from cs3_private.constancias_atencion where reasignacion_id = _reasignacion
    order by constatada_en desc, id desc limit 1;
  if _a.atencion = _atencion then return _a.id; end if;
  insert into cs3_private.constancias_atencion (reasignacion_id,atencion,actor_id)
    values (_reasignacion,_atencion,_actor) returning id into _a.id;
  perform cs3_private.auditar(_actor,_a.id,_r.especialidad_id,'atencion_registrada');
  return _a.id;
end;
$$;

create function cs3_api.indicadores(_especialidad uuid, _desde timestamptz, _hasta timestamptz)
returns table (solicitudes bigint, oportunas bigint, especiales bigint, canceladas bigint,
  liberadas bigint, reasignadas bigint, atenciones_constatadas bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not cs3_private.tiene_permiso('jefatura_cae', _especialidad) then
    raise sqlstate 'PT403' using message = 'Operación no autorizada';
  end if;
  if _desde is null or _hasta is null or not isfinite(_desde) or not isfinite(_hasta)
    or _desde >= _hasta or _hasta - _desde > interval '366 days' then
    raise sqlstate 'PT400' using message = 'Período incompatible';
  end if;
  return query
    with cohorte as (
      select c.id, r.estado from cs3_private.citaciones c join cs3_private.revisiones r
        on (r.citacion_id,r.revision) = (c.id,c.revision_actual)
        where r.especialidad_id = _especialidad and r.inicio_en >= _desde and r.inicio_en < _hasta
          and r.calidad = 'vigente'
    ), recuperadas as (
      select l.id, a.id as reasignacion_id from cohorte c join cs3_private.liberaciones l on l.citacion_id = c.id
        left join cs3_private.reasignaciones a on a.liberacion_id = l.id
    )
    select count(*), count(*) filter (where s.clase = 'oportuna'), count(*) filter (where s.clase = 'especial'),
      (select count(*) from cohorte where estado = 'cancelada'),
      (select count(*) from recuperadas), (select count(reasignacion_id) from recuperadas),
      (select count(*) from recuperadas x where 'realizada' = (
        select h.atencion from cs3_private.constancias_atencion h where h.reasignacion_id = x.reasignacion_id
          order by h.constatada_en desc,h.id desc limit 1))
    from cs3_private.solicitudes s join cohorte c on c.id = s.citacion_id;
end;
$$;

revoke execute on function cs3_private.exigir_some(uuid), cs3_private.clasificar_solicitud(timestamptz,timestamptz),
  cs3_private.transicion_solicitud(cs3_private.estado_solicitud,cs3_private.estado_solicitud),
  cs3_private.bloquear_revision(uuid) from public, anon, authenticated, service_role;
revoke all on all functions in schema cs3_api from public, anon, service_role;
grant execute on all functions in schema cs3_api to authenticated;
notify pgrst, 'reload schema';
