create table conecta_portal_privado.telefonos_portal (
  cuenta_id uuid primary key references auth.users(id) on delete cascade,
  numero text check (numero ~ '^\+[1-9][0-9]{6,14}$' and
    (numero not like '+56%' or numero ~ '^\+56[2-9][0-9]{8}$')),
  revision integer not null check (revision > 0),
  actualizado_en timestamptz(3) not null
);

create table conecta_portal_privado.preferencias_portal (
  cuenta_id uuid not null references auth.users(id) on delete cascade,
  canal text not null check (canal in ('interna','correo','sms','push')),
  seleccionada boolean not null,
  consentida_en timestamptz(3),
  revocada_en timestamptz(3),
  revision integer not null check (revision > 0),
  actualizado_en timestamptz(3) not null,
  check (consentida_en is null or (seleccionada and revocada_en is null)),
  primary key (cuenta_id, canal)
);

create table conecta_portal_privado.auditoria_preferencias_contactos (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  cuenta_id uuid not null references auth.users(id) on delete cascade,
  canal text not null check (canal in ('interna','correo','telefono','sms','push')),
  evento text not null check (evento in ('correo_actualizado','telefono_registrado','telefono_retirado','preferencia')),
  seleccionada boolean,
  consentimiento boolean,
  registrada_en timestamptz(3) not null default pg_catalog.clock_timestamp()
);
create index auditoria_contacto_por_cuenta on conecta_portal_privado.auditoria_preferencias_contactos
  (cuenta_id, canal, registrada_en desc);

alter table conecta_portal_privado.telefonos_portal enable row level security;
alter table conecta_portal_privado.preferencias_portal enable row level security;
alter table conecta_portal_privado.auditoria_preferencias_contactos enable row level security;
revoke all on conecta_portal_privado.telefonos_portal, conecta_portal_privado.preferencias_portal,
  conecta_portal_privado.auditoria_preferencias_contactos from public, anon, authenticated, service_role;

-- El cierre o la eliminación de una sesión espera a que termine una escritura ya autorizada.
create function conecta_portal_privado.cuenta_sesion_contactos(_escritura boolean)
returns uuid language plpgsql volatile security invoker set search_path = '' as $$
declare
  cuenta uuid := auth.uid();
  sesion text := auth.jwt()->>'session_id';
begin
  if cuenta is null or sesion is null or sesion !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;
  if _escritura then
    perform 1 from auth.users where id=cuenta for no key update;
  else
    perform 1 from auth.users where id=cuenta for share;
  end if;
  perform 1 from auth.sessions s where s.id=sesion::uuid and s.user_id=cuenta
    and (s.not_after is null or s.not_after > pg_catalog.clock_timestamp()) for share;
  if not found or not conecta_portal_privado.cuenta_elegible(cuenta) then
    raise insufficient_privilege using message = 'acceso_denegado';
  end if;
  return cuenta;
end
$$;

-- Auth gobierna el cambio y las pruebas criptográficas del correo. El portal
-- registra sólo el hecho consumado y no consulta hashes o códigos.
create function conecta_portal_privado.auditar_cambio_correo_auth()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into conecta_portal_privado.auditoria_preferencias_contactos(cuenta_id,canal,evento)
    values (new.id,'correo','correo_actualizado');
  return new;
end
$$;
create trigger auditar_cambio_correo_portal
  after update of email on auth.users for each row
  when (old.email is distinct from new.email)
  execute function conecta_portal_privado.auditar_cambio_correo_auth();

create function public.leer_contactos_preferencias_portal()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  cuenta uuid := conecta_portal_privado.cuenta_sesion_contactos(false);
  telefono conecta_portal_privado.telefonos_portal%rowtype;
  correo jsonb;
  preferencias jsonb;
begin
  select pg_catalog.jsonb_build_object(
    'valor', u.email,
    'estado', 'verificado',
    'verificadoEn', greatest(u.email_confirmed_at, (
      select max(a.registrada_en) from conecta_portal_privado.auditoria_preferencias_contactos a
      where a.cuenta_id=cuenta and evento='correo_actualizado'
    ))::timestamptz(3),
    'cambioPendiente', case when nullif(u.email_change,'') is null then null else
      pg_catalog.jsonb_build_object('valor', u.email_change, 'solicitadoEn', u.email_change_sent_at::timestamptz(3)) end
  ) into correo from auth.users u where u.id=cuenta;
  select t.* into telefono from conecta_portal_privado.telefonos_portal t where t.cuenta_id=cuenta;
  select pg_catalog.jsonb_object_agg(c.canal,pg_catalog.jsonb_build_object(
    'seleccionada',coalesce(p.seleccionada,c.canal='interna'),
    'consentidaEn',p.consentida_en,'revocadaEn',p.revocada_en,
    'disponible',c.canal='interna','entregaHabilitada',c.canal='interna'
      and (p.revision is null or (p.seleccionada and p.consentida_en is not null)),
    'revision',coalesce(p.revision,0),'actualizadaEn',p.actualizado_en
  )) into preferencias from (values ('interna'),('correo'),('sms'),('push')) c(canal)
    left join conecta_portal_privado.preferencias_portal p on p.cuenta_id=cuenta and p.canal=c.canal;
  return pg_catalog.jsonb_build_object('cuentaId',cuenta,'correo',correo,'telefono',pg_catalog.jsonb_build_object(
    'valor',telefono.numero, 'estado',case when telefono.numero is null then 'sin_registrar' else 'pendiente' end,
    'revision',coalesce(telefono.revision,0),'actualizadoEn',telefono.actualizado_en
  ),'preferencias',preferencias);
end
$$;

create function public.registrar_telefono_portal(_numero text, _revision integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  cuenta uuid := conecta_portal_privado.cuenta_sesion_contactos(true);
  t conecta_portal_privado.telefonos_portal%rowtype;
  momento timestamptz(3) := pg_catalog.clock_timestamp();
begin
  if _revision is null or _revision < 0 or
    (_numero is not null and (_numero !~ '^\+[1-9][0-9]{6,14}$' or
      (_numero like '+56%' and _numero !~ '^\+56[2-9][0-9]{8}$'))) then
    raise invalid_parameter_value using message = 'telefono_invalido';
  end if;
  select t0.* into t from conecta_portal_privado.telefonos_portal t0 where t0.cuenta_id=cuenta;
  if t.numero is not distinct from _numero then return; end if;
  if coalesce(t.revision,0) <> _revision then raise sqlstate 'PT409' using message = 'revision_obsoleta'; end if;
  insert into conecta_portal_privado.telefonos_portal(cuenta_id,numero,revision,actualizado_en)
    values(cuenta,_numero,_revision+1,momento)
    on conflict(cuenta_id) do update set numero=excluded.numero,revision=excluded.revision,actualizado_en=excluded.actualizado_en;
  insert into conecta_portal_privado.auditoria_preferencias_contactos(cuenta_id,canal,evento)
    values(cuenta,'telefono',case when _numero is null then 'telefono_retirado' else 'telefono_registrado' end);
end
$$;

create function public.guardar_preferencia_portal(_canal text, _seleccionada boolean, _consentimiento boolean, _revision integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  cuenta uuid := conecta_portal_privado.cuenta_sesion_contactos(true);
  p conecta_portal_privado.preferencias_portal%rowtype;
  momento timestamptz(3) := pg_catalog.clock_timestamp();
begin
  if _canal is null or _canal not in ('interna','correo','sms','push') or _seleccionada is null
    or _consentimiento is null or (_consentimiento and not _seleccionada) or _revision is null or _revision < 0 then
    raise invalid_parameter_value using message = 'preferencia_invalida';
  end if;
  select p0.* into p from conecta_portal_privado.preferencias_portal p0 where p0.cuenta_id=cuenta and p0.canal=_canal;
  if coalesce(p.seleccionada,_canal='interna')=_seleccionada and (p.consentida_en is not null)=_consentimiento then return; end if;
  if coalesce(p.revision,0) <> _revision then raise sqlstate 'PT409' using message = 'revision_obsoleta'; end if;
  insert into conecta_portal_privado.preferencias_portal
    (cuenta_id,canal,seleccionada,consentida_en,revocada_en,revision,actualizado_en)
    values(cuenta,_canal,_seleccionada,
      case when _consentimiento then coalesce(p.consentida_en,momento) end,
      case when not _consentimiento then case when p.consentida_en is not null then momento else p.revocada_en end end,
      _revision+1,momento)
    on conflict(cuenta_id,canal) do update set seleccionada=excluded.seleccionada,
      consentida_en=excluded.consentida_en,revocada_en=excluded.revocada_en,revision=excluded.revision,actualizado_en=excluded.actualizado_en;
  insert into conecta_portal_privado.auditoria_preferencias_contactos(cuenta_id,canal,evento,seleccionada,consentimiento)
    values(cuenta,_canal,'preferencia',_seleccionada,_consentimiento);
end
$$;

revoke all on function conecta_portal_privado.cuenta_sesion_contactos(boolean),
  conecta_portal_privado.auditar_cambio_correo_auth(),
  public.leer_contactos_preferencias_portal(),public.registrar_telefono_portal(text,integer),
  public.guardar_preferencia_portal(text,boolean,boolean,integer) from public, anon, authenticated, service_role;
grant execute on function public.leer_contactos_preferencias_portal(), public.registrar_telefono_portal(text,integer),
  public.guardar_preferencia_portal(text,boolean,boolean,integer) to authenticated;

-- La preferencia interna gobierna recordatorios nuevos. Los avisos operativos
-- y el historial de la bandeja siguen accesibles.
create function conecta_portal_privado.respetar_preferencia_recordatorio()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from conecta_portal_privado.preferencias_portal p
    where p.cuenta_id=new.cuenta_id and p.canal='interna'
      and (not p.seleccionada or p.consentida_en is null)
  ) then return null; end if;
  return new;
end
$$;
create trigger respetar_preferencia_recordatorio
  before insert on public.portal_notificaciones for each row
  when (new.tipo_evento='recordatorio_cita')
  execute function conecta_portal_privado.respetar_preferencia_recordatorio();
revoke all on function conecta_portal_privado.respetar_preferencia_recordatorio()
  from public, anon, authenticated, service_role;

-- La sesión debe seguir activa también para el vínculo que usan las políticas
-- de lectura del portal. Un JWT aún sin vencer no basta tras cerrar sesión.
create or replace function public.estado_vinculacion_portal()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cuenta uuid := auth.uid();
  sesion text := auth.jwt()->>'session_id';
  sesion_id uuid;
  vinculo conecta_portal_privado.vinculos%rowtype;
  resultado jsonb;
begin
  if cuenta is null then
    raise insufficient_privilege using message = 'Se requiere una sesión autenticada';
  end if;
  if sesion ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
    sesion_id := sesion::uuid;
  end if;
  if exists (select 1 from auth.sessions s where s.id=sesion_id and s.user_id=cuenta
    and (s.not_after is null or s.not_after > pg_catalog.statement_timestamp()))
    and conecta_portal_privado.cuenta_elegible(cuenta) then
    select * into vinculo from conecta_portal_privado.vinculos where cuenta_id=cuenta;
  end if;
  resultado := case vinculo.estado
    when 'pendiente' then pg_catalog.jsonb_build_object(
      'estado', 'pendiente', 'solicitadaEn',
      pg_catalog.to_char(vinculo.solicitada_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    when 'verificada' then pg_catalog.jsonb_build_object(
      'estado', 'verificada', 'fichaId', vinculo.ficha_id, 'verificadaEn',
      pg_catalog.to_char(vinculo.verificada_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    when 'revocada' then pg_catalog.jsonb_build_object(
      'estado', 'revocada', 'revocadaEn',
      pg_catalog.to_char(vinculo.revocada_en at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    else pg_catalog.jsonb_build_object('estado', 'sin_vincular')
  end;
  return pg_catalog.jsonb_build_object('cuentaId', cuenta, 'vinculacion', resultado);
end
$$;
