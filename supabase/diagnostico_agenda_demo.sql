-- Funciona en staging después de 0001, incluso antes de aplicar 0002.
-- La selección se calcula a la hora de ejecutar esta consulta, en America/Santiago.
-- «revisar_*» impide aplicar 0002. «fuera_de_alcance» deja cupos de casos cerrados intactos.
with reloj as (
  select statement_timestamp() as ahora
), cupos as (
  select c.id as cupo_id, f.id as ficha_id, f.nombre as paciente,
    f.rut, f.estado_espera, c.fecha, c.hora, c.modalidad, c.estado as estado_actual,
    c.asistencia,
    case when c.hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      then (c.fecha + c.hora::time) at time zone 'America/Santiago'
    end as inicio,
    exists (
      select 1 from public.ausencias a
      where a.profesional_id = c.profesional_id and c.fecha between a.desde and a.hasta
    ) as ausencia,
    exists (
      select 1 from public.solicitudes_telemedicina t where t.cupo_id = c.id
    ) as vinculada
  from public.cupos c
  join public.pacientes f on f.id = c.paciente_id and f.es_ficticio is true
  where c.estado in ('reservada', 'afectada')
), orden as (
  select c.*,
    row_number() over (
      partition by c.ficha_id
      order by (c.estado_actual = 'reservada' and not c.ausencia) desc, c.inicio, c.cupo_id
    ) as posicion
  from cupos c
  cross join reloj r
  where c.inicio > r.ahora
    or (c.inicio is null and c.fecha >= (r.ahora at time zone 'America/Santiago')::date)
), cambios as (
  select o.*,
    case
      when o.estado_espera not in ('En espera', 'Citado') then o.estado_actual
      when o.rut = '27.450.873-5' or o.posicion > 1 then
        case when o.ausencia or o.estado_actual = 'afectada' then 'bloqueada' else 'disponible' end
      when o.ausencia then 'afectada'
      else o.estado_actual
    end as estado_resultante
  from orden o
)
select c.cupo_id, c.ficha_id, c.paciente, c.fecha, c.hora, c.modalidad,
  c.estado_actual, c.estado_resultante,
  case
    when c.estado_espera not in ('En espera', 'Citado') then 'fuera_de_alcance'
    when c.inicio is null then 'revisar_hora'
    when c.asistencia is not null and c.estado_resultante <> c.estado_actual then 'revisar_asistencia'
    when c.vinculada and c.estado_resultante in ('disponible', 'bloqueada') then 'revisar_telemedicina'
    when c.estado_resultante = 'disponible' then 'liberar'
    when c.estado_resultante = 'bloqueada' then 'liberar_bloqueado'
    when c.estado_resultante = 'afectada' then 'conservar_afectada'
    else 'conservar_reservada'
  end as accion
from cambios c
order by c.paciente, c.fecha, c.hora, c.cupo_id;
