create table cs3_private.horarios(cuenta uuid primary key references auth.users,horas integer[] not null,
 actualizada timestamptz not null default now(),check(horas <@ array[168,96,72,24,2] and cardinality(horas)<=5 and array_position(horas,null) is null));
create table cs3_private.dispositivos(id uuid primary key default gen_random_uuid(), cuenta uuid not null references auth.users,
 endpoint text not null unique, alta timestamptz not null default now(), activo boolean not null default true,
 prueba timestamptz, check(length(endpoint)<=1800 and endpoint ~ '^https://(fcm[.]googleapis[.]com/(fcm/send|wp)/|[a-z0-9-]+[.]notify[.]windows[.]com/w/([?]token=)?|web[.]push[.]apple[.]com/|updates[.]push[.]services[.]mozilla[.]com/wpush/v[12]/)[A-Za-z0-9_:.%~=/+-]+$'));
create table cs3_private.avisos_agenda(cuenta uuid not null references auth.users,evento text not null,
 programado timestamptz not null,mensaje text not null,primary key(cuenta,evento));
create table cs3_private.cola_push(id uuid primary key default gen_random_uuid(),dispositivo uuid not null references cs3_private.dispositivos,
 evento text not null,estado text not null default 'pendiente',intentos int not null default 0,proximo timestamptz not null default now(),
 creado timestamptz not null default now(),unique(dispositivo,evento));
alter table cs3_private.horarios enable row level security;
alter table cs3_private.dispositivos enable row level security;
alter table cs3_private.avisos_agenda enable row level security;
alter table cs3_private.cola_push enable row level security;
create function cs3_api.reloj() returns timestamptz language sql stable as $$select statement_timestamp()$$;
create function cs3_api.horas_preferidas(_horas integer[] default null) returns integer[]
language plpgsql security definer set search_path='' as $$
declare u uuid:=cs3_private.cuenta_activa();
begin
 if u is null then raise sqlstate 'PT403'; end if;
 if _horas is not null then insert into cs3_private.horarios(cuenta,horas) values(u,_horas)
 on conflict(cuenta) do update set horas=excluded.horas,actualizada=now() where cs3_private.horarios.horas<>excluded.horas; end if;
 return coalesce((select horas from cs3_private.horarios where cuenta=u),array[168,96,72,24,2]);
end $$;

-- El evento deriva de la revisión vigente. Un cambio en estado, acceso o consentimiento lo invalida.
create view cs3_private.eventos_agenda as
 select p.cuenta,'p:'||p.id||':'||p.revision||':'||h as evento,p.inicio-h*interval '1 hour' as programado,p.inicio as vence,
 'Recordatorio personal · Revisa tu cita en el calendario.'::text as mensaje
 from cs3_private.personales p cross join lateral unnest(p.avisos) h
 where not p.eliminada and p.oficial is null and p.inicio>now() and p.inicio-h*interval '1 hour'>=p.modificada
 union all
 select a.cuenta_id,'c:'||c.id||':'||r.revision||':'||h,r.inicio_en-h*interval '1 hour',r.inicio_en,
 case when h=72 then 'Citación vinculada · Revisa el plazo propuesto para avisar a SOME.' else 'Citación vinculada · Tienes una atención próxima.' end
 from cs3_private.accesos a join cs3_private.citaciones c on c.id=a.citacion_id
 join cs3_private.vinculos v on v.paciente_id=c.paciente_id and v.cuenta_id=a.cuenta_id and v.estado='verificado'
 join cs3_private.revisiones r on (r.citacion_id,r.revision)=(c.id,c.revision_actual)
 left join cs3_private.horarios pref on pref.cuenta=a.cuenta_id
 cross join lateral unnest(coalesce(pref.horas,array[168,96,72,24,2])) h
 where r.estado='confirmada' and r.calidad='vigente' and r.inicio_en>now()
 and r.inicio_en-h*interval '1 hour'>=greatest(r.constatada_en,a.concedido_en,pref.actualizada)
 union all
 select n.cuenta_id,'n:'||n.id,n.creada_en,n.creada_en+interval '7 days',n.mensaje from cs3_private.notificaciones n
 join cs3_private.citaciones c on c.id=n.citacion_id join cs3_private.accesos a on a.citacion_id=c.id and a.cuenta_id=n.cuenta_id
 join cs3_private.vinculos v on v.cuenta_id=n.cuenta_id and v.paciente_id=c.paciente_id and v.estado='verificado'
 where n.tipo='agradecimiento';

create function cs3_private.programar() returns void language plpgsql set search_path='' as $$
begin
 insert into cs3_private.avisos_agenda select cuenta,evento,programado,mensaje from cs3_private.eventos_agenda
 where programado<=now() and vence>now() on conflict do nothing;
 insert into cs3_private.cola_push(dispositivo,evento)
 select d.id,e.evento from cs3_private.eventos_agenda e join cs3_private.dispositivos d on d.cuenta=e.cuenta
 where d.activo and e.programado>=d.alta and e.programado<=now() and e.vence>now() on conflict do nothing;
end $$;
create function cs3_api.bandeja_agenda() returns table(mensaje text,creada_en timestamptz)
language sql stable security definer set search_path='' as $$
 select a.mensaje,a.programado from cs3_private.avisos_agenda a join cs3_private.eventos_agenda e using(cuenta,evento)
 where a.cuenta=cs3_private.cuenta_activa() and a.evento not like 'n:%'
 union all select e.mensaje,e.programado from cs3_private.eventos_agenda e where e.cuenta=cs3_private.cuenta_activa() and evento like 'n:%'
 union all select 'Validación · '||v.estado||coalesce(' · '||nullif(v.motivo,''),''),v.resuelta from cs3_private.validaciones v
 join cs3_private.personales p on p.id=v.personal where p.cuenta=cs3_private.cuenta_activa() and v.estado<>'pendiente'
 order by 2 desc
$$;
create function cs3_api.dispositivo(_endpoint text,_accion text) returns text language plpgsql security definer set search_path='' as $$
declare u uuid:=cs3_private.cuenta_activa(); d cs3_private.dispositivos;
begin
 if u is null or not exists(select from auth.users where id=u and email like '%@example.test') then raise sqlstate 'PT403'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 select * into d from cs3_private.dispositivos where endpoint=_endpoint and cuenta=u for update;
 if _accion='estado' then return case when d.activo then 'activo' else 'inactivo' end; end if;
 if _accion='activar' then
   if d.activo then return 'activo'; end if;
   if (select count(*) from cs3_private.dispositivos where cuenta=u and (activo or alta>now()-interval '24 hours'))>=4 then raise sqlstate 'PT429'; end if;
   insert into cs3_private.dispositivos(cuenta,endpoint) values(u,_endpoint) on conflict(endpoint) do update
    set activo=true,alta=now() where cs3_private.dispositivos.cuenta=u;
   if not found then raise sqlstate 'PT403'; end if;
   return 'activo';
 end if;
 if d.id is null then raise sqlstate 'PT403'; end if;
 if _accion='revocar' then update cs3_private.dispositivos set activo=false where id=d.id;
 update cs3_private.cola_push set estado='revocada' where dispositivo=d.id and estado in ('pendiente','en envio'); return 'inactivo'; end if;
 if _accion='probar' and d.activo then
 if d.prueba>now()-interval '5 minutes' then raise sqlstate 'PT429'; end if;
 update cs3_private.dispositivos set prueba=now() where id=d.id;
 insert into cs3_private.cola_push(dispositivo,evento) values(d.id,'test:'||gen_random_uuid()); return 'encolada';
 end if;
 raise sqlstate 'PT400';
end $$;
create view cs3_private.envios_vigentes as
 select q.id,q.evento,q.intentos,d.endpoint from cs3_private.cola_push q join cs3_private.dispositivos d on d.id=q.dispositivo
 join auth.users u on u.id=d.cuenta where d.activo and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
 and q.creado>=d.alta and q.creado>now()-interval '1 day' and
 ((q.evento like 'test:%' and q.creado>now()-interval '10 minutes') or exists(select from cs3_private.eventos_agenda e
 where e.cuenta=d.cuenta and e.evento=q.evento and e.programado>=d.alta and e.programado<=now() and e.vence>now()));
revoke all on function cs3_private.programar() from public,anon,authenticated,service_role;
revoke all on function cs3_api.horas_preferidas(integer[]),cs3_api.reloj(),cs3_api.bandeja_agenda(),cs3_api.dispositivo(text,text) from public,anon,service_role;
grant execute on function cs3_api.horas_preferidas(integer[]),cs3_api.reloj(),cs3_api.bandeja_agenda(),cs3_api.dispositivo(text,text) to authenticated;
notify pgrst,'reload schema';
