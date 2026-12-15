import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

const [docker, composeFile, envFile] = process.argv.slice(2);
const engine = "npipe:////./pipe/dockerDesktopLinuxEngine";
const project = "conecta-salud-academica";
const compose = ["-H", engine, "compose", "--project-name", project, "--env-file", envFile, "-f", composeFile];
const auth = "http://127.0.0.1:57425";
const api = "http://127.0.0.1:57421";
const started = new Date().toISOString();
const run = randomBytes(7).toString("hex");
const tokensDePrueba = new Set();
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let group = "verificación de destino";

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}
function literal(value) {
  ensure(uuid.test(value), "UUID sintético inválido");
  return "'" + value + "'";
}
function dockerOutput(args, input) {
  try {
    return execFileSync(docker, args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 25_000 }).trim();
  } catch {
    throw new Error("Operación Docker/SQL falló; salida omitida");
  }
}
function sql(statement) {
  return dockerOutput([...compose, "exec", "-T", "db", "psql", "-X", "-qAt", "-U", "supabase_admin",
    "-d", "postgres", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-f", "-"], statement);
}
function verifyTarget() {
  // Compose toma estas variables del archivo propio, nunca del entorno de la prueba.
  delete process.env.CS3_DB_PASSWORD;
  delete process.env.CS3_JWT_SECRET;
  const content = readFileSync(envFile, "utf8");
  ensure(/^CS3_DB_PASSWORD=[a-f0-9]{64}\r?\nCS3_JWT_SECRET=[a-f0-9]{64}\r?\n?$/.test(content), "Configuración local inesperada");
  for (const [service, port, target] of [["auth", "57425", "9999"], ["rest", "57421", "3000"], ["db", null, null]]) {
    const container = dockerOutput([...compose, "ps", "-q", service]);
    ensure(/^[a-f0-9]{12,64}$/.test(container), "Contenedor 3.0 no localizado");
    const info = JSON.parse(dockerOutput(["-H", engine, "inspect", "--format",
      '{{json .Config.Labels}}', container]));
    ensure(info["com.docker.compose.project"] === project && info["com.docker.compose.service"] === service, "Contenedor distinto");
    const bindings = JSON.parse(dockerOutput(["-H", engine, "inspect", "--format",
      '{{json .HostConfig.PortBindings}}', container])) ?? {};
    const ports = Object.entries(bindings);
    if (port) {
      ensure(ports.length === 1 && ports[0][0] === target + "/tcp" && ports[0][1].length === 1
        && ports[0][1][0].HostIp === "127.0.0.1" && ports[0][1][0].HostPort === port, "Puerto fuera de loopback");
    } else {
      ensure(ports.length === 0, "PostgreSQL no debe publicarse");
    }
    if (service === "auth") {
      const logDriver = dockerOutput(["-H", engine, "inspect", "--format", "{{.HostConfig.LogConfig.Type}}", container]);
      ensure(logDriver === "none", "GoTrue retiene diagnósticos que pueden incluir correo");
    }
  }
  ensure(readdirSync(new URL("../supabase/conecta-salud-3.0/migrations/",import.meta.url)).filter(n=>n.endsWith(".sql")).length===Number(sql("select count(*) from cs3_local.migraciones")), "Migraciones de 3.0 no comprobadas");
}
async function request(base, path, { method = "GET", token, body, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method, redirect: "error", signal: AbortSignal.timeout(10_000),
    headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: "Bearer " + token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
async function status(promise, expected) {
  const result = await promise;
  const code = /^[A-Z0-9]{5,8}$/.test(result.body?.code) ? " (" + result.body.code + ")" : "";
  ensure(result.status === expected, "HTTP " + result.status + code + ", se esperaba " + expected);
  return result.body;
}
async function user(label) {
  const body = { email: "cs3-" + run + "-" + label + "@example.test",
    password: "CS3-" + randomBytes(14).toString("hex") };
  await status(request(auth, "/signup", { method: "POST", body }), 200);
  const data = await status(request(auth, "/token?grant_type=password", { method: "POST", body }), 200);
  ensure(uuid.test(data.user?.id) && typeof data.access_token === "string", "Sesión real no obtenida");
  const claims = JSON.parse(Buffer.from(data.access_token.split(".")[1], "base64url"));
  ensure(uuid.test(claims.session_id), "Sesión sin UUID");
  return { id: data.user.id, token: data.access_token, session: claims.session_id };
}
function rest(path, token, body, method = body === undefined ? "GET" : "POST") {
  return request(api, path, { method, token, body,
    headers: { "Accept-Profile": "cs3_api", "Content-Profile": "cs3_api" } });
}
function rpc(name, user, body) {
  const args = name === "solicitar_cancelacion" ? { _motivo: "reservado", ...body } : body;
  return rest("/rpc/" + name, user.token, args);
}
function mark(message) { process.stdout.write("OK " + message + "\n"); }
function setGroup(message) { group = message; }
function assertPrivateError(result, ids) {
  ensure(result.body && typeof result.body.message === "string"
    && result.body.details == null && result.body.hint == null
    && ids.every((id) => !JSON.stringify(result.body).includes(id)), "Error reveló detalles privados");
}

function verifyLogs() {
  const result = spawnSync(docker, [...compose, "logs", "--no-color", "--since", started, "db", "rest"],
    { encoding: "utf8", timeout: 15_000 });
  ensure(result.status === 0, "No se pudieron revisar los diagnósticos locales");
  const output = result.stdout + result.stderr;
  ensure([...tokensDePrueba].every(token => !output.includes(token)) && !output.includes("cs3-" + run + "-")
    && !/CS3-[a-f0-9]{28}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{12,}/.test(output),
  "Los diagnósticos locales incluyeron un correo, contraseña o JWT");
}

async function main() {
  verifyTarget();
  setGroup("Supabase Auth");
  const a = await user("paciente-a"), b = await user("paciente-b");
  const sa = await user("some-a"), sb = await user("some-b");
  const jefe = await user("jefatura"), admin = await user("administracion");
  mark("Auth real: seis cuentas sintéticas con sesiones propias");
  const ids = Object.fromEntries(["pa","pb","ea","eb","fa","fb","fj","ft"].map((key) => [key,literal(randomUUID())]));
  sql(`
    insert into cs3_private.especialidades (id,codigo,nombre) values
      (${ids.ea},'sint_a_${run}','Especialidad de prueba A'),(${ids.eb},'sint_b_${run}','Especialidad de prueba B');
    insert into cs3_private.identidades_paciente values
      (${ids.pa},'sint_pa_${run}'),(${ids.pb},'sint_pb_${run}');
    insert into cs3_private.funcionarios values
      (${ids.fa},${literal(sa.id)}),(${ids.fb},${literal(sb.id)}),(${ids.fj},${literal(jefe.id)}),(${ids.ft},${literal(admin.id)});
    insert into cs3_private.permisos (funcionario_id,rol) values (${ids.ft},'administracion_tecnica');
    set local role cs3_provisionador;
    select cs3_private.registrar_permiso(${literal(admin.id)},${ids.fa},'some',${ids.ea},false),
      cs3_private.registrar_permiso(${literal(admin.id)},${ids.fb},'some',${ids.eb},false),
      cs3_private.registrar_permiso(${literal(admin.id)},${ids.fj},'jefatura_cae',${ids.ea},false);
    select cs3_private.registrar_vinculo(${literal(admin.id)},${literal(a.id)},${ids.pa},'verificado'),
      cs3_private.registrar_vinculo(${literal(admin.id)},${literal(b.id)},${ids.pb},'verificado');
  `);
  const ea = ids.ea.slice(1,-1), eb = ids.eb.slice(1,-1);
  const now = Date.now();
  const fecha = (hours) => new Date(now + hours * 3_600_000).toISOString();
  const nuevo = (paciente, especialidad, ref, hours) => ({ _paciente: paciente.slice(1,-1), _especialidad: especialidad,
    _fuente: "manual_sintetico", _ambito: "cae_sintetico", _referencia: run + "_" + ref, _inicio: fecha(hours),
    _establecimiento: "Centro de prueba", _confirmada: fecha(-48) });
  const nuevoA = nuevo(ids.pa, ea, "cita_a", 100), nuevoB = nuevo(ids.pb, eb, "cita_b", 24);

  setGroup("registro y RLS");
  const ca = await status(rpc("registrar_citacion", sa, nuevoA), 200);
  const cb = await status(rpc("registrar_citacion", sb, nuevoB), 200);
  const pasada = await status(rpc("registrar_citacion", sa, nuevo(ids.pa, ea, "pasada", -1)), 200);
  ensure(await status(rpc("registrar_citacion", sa, nuevoA), 200) === ca, "Referencia idéntica no idempotente");
  await status(rpc("registrar_citacion", sa, { ...nuevoA, _inicio: fecha(101) }), 409);
  await status(rpc("registrar_citacion", sb, nuevoA), 403);
  if (Number(sql("select count(*) from cs3_local.migraciones")) >= 5) {
    ensure((await status(rest("/citaciones", a.token), 200)).length === 0, "Identidad otorgó acceso sin invitación");
    const emitir = async (cita, staff) => {
      const token = await status(rpc("invitacion_some", staff, { _cita: cita, _revision: 1 }), 200);
      tokensDePrueba.add(token);
      return token;
    };
    const canjear = (persona, token) => rpc("canjear", persona, { _token: token });
    const anterior = await emitir(ca, sa);
    await status(rpc("invitacion_some",sa,{_cita:ca,_revision:1,_revocar:true}),200);
    await status(canjear(a, anterior),403);
    const vencido=await emitir(ca,sa);
    sql("update cs3_private.invitaciones set emitida_en=now()-interval '3 hours', vence_en=now()-interval '1 hour' where citacion_id="+literal(ca)+" and revocada_en is null");
    await status(canjear(a,vencido),403);
    const vigente = await emitir(ca, sa);
    await status(canjear(a, anterior), 403);
    await status(canjear(b, vigente), 403);
    const par = await Promise.all([canjear(a, vigente), canjear(a, vigente)]);
    ensure(par.map(x=>x.status).sort().join() === "200,403", "Canje concurrente incorrecto");
    await status(canjear(b, await emitir(cb, sb)), 200);
    await status(rpc("solicitar_cancelacion", a, {_cita:pasada,_revision:1,_operacion:randomUUID()}),403);
    mark("Invitación individual, reemisión, cuenta incorrecta y canje concurrente");
  }
  const citasA = await status(rest("/citaciones", a.token), 200);
  const ajena = await status(rest("/citaciones?id=eq." + cb, a.token), 200);
  const delSome = await status(rest("/citaciones?id=eq." + ca, sb.token), 200);
  const individual = Number(sql("select count(*) from cs3_local.migraciones")) >= 5;
  ensure(citasA.length === (individual ? 1 : 2) && citasA.some((x) => x.id === ca) && citasA.every((x) => !("paciente_id" in x))
    && ajena.length === 0 && delSome.length === 0, "Aislamiento de cita falló");
  ensure((await status(rest("/citaciones", b.token), 200)).map((x) => x.id).join() === cb, "Paciente B recibió citas ajenas");
  mark("RLS real: dos pacientes y dos SOME por especialidades independientes; filtros por UUID ajeno vacíos");

  setGroup("escalamiento y errores");
  const ajenaOperacion = await rpc("solicitar_cancelacion", a, { _cita: cb, _revision: 1, _operacion: randomUUID() });
  ensure(ajenaOperacion.status === 403, "Solicitud ajena permitida");
  assertPrivateError(ajenaOperacion, [ca, cb, a.id, b.id]);
  const campos = { _cita: ca, _revision: 1, _especialidad: ea, _estado: "cancelada",
    _calidad: "vigente", _inicio: fecha(100), _establecimiento: "Centro de prueba" };
  await status(rpc("revisar_citacion", sb, campos), 403);
  await status(rpc("revisar_citacion", a, campos), 403);
  await status(rpc("revisar_citacion", admin, campos), 403);
  const escritura = await rest("/citaciones?id=eq." + ca, sa.token, { estado: "cancelada" }, "PATCH");
  ensure(escritura.status === 403 || (escritura.status === 500 && escritura.body?.code === "55000"),
    "Escritura directa con una respuesta inesperada");
  ensure((await status(rest("/citaciones?id=eq." + ca, sa.token), 200))[0]?.estado === "confirmada",
    "La escritura directa modificó la citación");
  await status(rest("/rpc/registrar_vinculo", a.token, {}), 404);
  ensure((await status(rest("/citaciones", admin.token), 200)).length === 0, "Administración tuvo lectura operativa");
  const publico = await rest("/citaciones");
  ensure([401,403,404,406].includes(publico.status), "Acceso anónimo permitido");
  mark("Sin escalamiento ni escritura directa; error por UUID ajeno sin datos privados");

  setGroup("concurrencia e idempotencia");
  const solicitud = { _cita: ca, _revision: 1, _operacion: randomUUID() };
  const pareja = await Promise.all([rpc("solicitar_cancelacion", a, solicitud), rpc("solicitar_cancelacion", a, solicitud)]);
  ensure(pareja.every((x) => x.status === 200 && x.body === pareja[0].body && uuid.test(x.body)), "Concurrencia con la misma clave falló");
  const sc = pareja[0].body;
  const solB = await Promise.all([1,2].map(() => rpc("solicitar_cancelacion", b, {
    _cita: cb, _revision: 1, _operacion: randomUUID() })));
  ensure(solB.map((x) => x.status).sort().join() === "200,409", "Dos solicitudes activas atravesaron el bloqueo");
  await status(rpc("solicitar_cancelacion", a, { ...solicitud, _cita: pasada, _operacion: randomUUID() }), individual ? 403 : 409);
  const propias = await status(rest("/solicitudes", a.token), 200);
  const historicoB = await status(rest("/solicitudes", b.token), 200);
  ensure(propias.length === 1 && propias[0].clase === "oportuna" && historicoB.length === 1
    && historicoB[0].clase === "especial", "Clasificación del servidor o RLS de solicitud falló");
  ensure(sql("select count(*) from cs3_private.liberaciones where citacion_id = " + literal(ca)) === "0", "Solicitud liberó cupo");
  mark("Concurrencia real: la misma clave devuelve un comprobante; claves distintas producen 200/409");

  setGroup("cancelación oficial y recuperación");
  await status(rpc("registrar_liberacion", sa, { _cita: ca, _revision: 1, _referencia: run + "_lib" }), 409);
  await status(rpc("actualizar_solicitud", sa, { _cita: ca, _revision: 1, _solicitud: sc, _estado: "en_revision" }), 200);
  ensure(await status(rpc("revisar_citacion", sa, campos), 200) === 2, "Revisión oficial incorrecta");
  await status(rpc("solicitar_cancelacion", a, { ...solicitud, _operacion: randomUUID() }), 409);
  ensure(await status(rpc("solicitar_cancelacion", a, solicitud), 200) === sc, "Reintento obsoleto perdió el comprobante");
  await status(rpc("actualizar_solicitud", sa, { _cita: ca, _revision: 2, _solicitud: sc, _estado: "en_revision" }), 200);
  await status(rpc("actualizar_solicitud", sa, { _cita: ca, _revision: 2, _solicitud: sc, _estado: "cancelacion_oficial_registrada" }), 200);
  const liberar = { _cita: ca, _revision: 2, _referencia: run + "_lib" };
  const reasignar = { _cita: ca, _revision: 2, _liberacion: randomUUID(), _referencia: run + "_reasig" };
  await status(rpc("registrar_reasignacion", sa, reasignar), 409);
  await status(rpc("registrar_liberacion", a, liberar), 403);
  const li = await status(rpc("registrar_liberacion", sa, liberar), 200);
  ensure(await status(rpc("registrar_liberacion", sa, liberar), 200) === li, "Liberación duplicada");
  reasignar._liberacion = li;
  await status(rpc("registrar_reasignacion", a, reasignar), 403);
  const reas = await status(rpc("registrar_reasignacion", sa, reasignar), 200);
  ensure(await status(rpc("registrar_reasignacion", sa, reasignar), 200) === reas, "Reasignación duplicada");
  if (individual) ensure((await status(rpc("bandeja",a,{}),200)).length===1, "Agradecimiento ausente o duplicado");
  ensure(sql("select clave_agradecimiento from cs3_private.reasignaciones where id=" + literal(reas))
    === "agradecimiento:" + li, "Idempotencia de agradecimiento incorrecta");
  ensure(sql("select count(*) from cs3_private.constancias_atencion where reasignacion_id=" + literal(reas))
    === "0", "Se presumió atención");
  await status(rpc("registrar_atencion", sa, { _cita: ca, _revision: 2, _reasignacion: reas, _atencion: "realizada" }), 200);
  mark("Solicitud, constancia oficial, liberación, reasignación y atención persisten separadas");

  setGroup("agregados y auditoría");
  const rango = { _especialidad: ea, _desde: fecha(-2), _hasta: fecha(150) };
  const totals = (await status(rpc("indicadores", jefe, rango), 200))[0];
  ensure(totals.reasignadas === 1 && totals.atenciones_constatadas === 1 && totals.canceladas === 1
    && !("paciente_id" in totals), "Indicadores incompatibles");
  ensure((await status(rest("/citaciones", jefe.token), 200)).length === 0, "Jefatura recibió filas individuales");
  await status(rpc("indicadores", jefe, { ...rango, _especialidad: eb }), 403);
  if (Number(sql("select count(*) from cs3_local.migraciones")) >= 7) {
    await status(rpc("incorporados", jefe, {_especialidad:ea}),403);
    await status(rpc("incorporados", sb, {_especialidad:ea}),403);
    await status(rpc("incorporados", a, {_especialidad:ea}),403);
    await status(rpc("incorporados", sa, {_especialidad:ea}),200);
    ensure(await status(rpc("cancelaciones_oportunas",jefe,rango),200)===1,"Cancelaciones oportunas inconsistentes");
    const actividad=(await status(rpc("actividad",jefe,rango),200))[0];
    ensure(actividad.incorporados===1 && actividad.pendientes===0 && actividad.invitaciones>=1,"Cohorte incorrecta");
  }
  ensure(sql("select count(*) from cs3_private.auditoria where entidad_id in (" + [sc,li,reas].map(literal).join(",") + ")")
    === "6", "Auditoría faltante o duplicada");
  mark("Jefatura recibe agregados por ámbito; seis asientos esperados en el tramo auditado");
  if (Number(sql("select count(*) from cs3_local.migraciones"))>=6) {
    const bandeja=()=>status(rpc("bandeja",b,{}),200);
    ensure((await bandeja()).length===1 && (await bandeja()).length===1,"Recordatorio interno no idempotente");
    const ss=historicoB[0].id;
    await status(rpc("actualizar_solicitud",sb,{_cita:cb,_revision:1,_solicitud:ss,_estado:"en_revision"}),200);
    const revision=await status(rpc("revisar_citacion",sb,{_cita:cb,_revision:1,_especialidad:eb,_estado:"cancelada",_calidad:"vigente",_inicio:nuevoB._inicio,_establecimiento:nuevoB._establecimiento}),200);
    for(const estado of ["en_revision","cancelacion_oficial_registrada"])await status(rpc("actualizar_solicitud",sb,{_cita:cb,_revision:revision,_solicitud:ss,_estado:estado}),200);
    const lib=await status(rpc("registrar_liberacion",sb,{_cita:cb,_revision:revision,_referencia:run+"_lib_b"}),200);
    ensure((await bandeja()).length===0,"Aviso obsoleto tras cancelación o agradecimiento prematuro");
    const body={_cita:cb,_revision:revision,_liberacion:lib,_referencia:run+"_reas_b"};
    await status(rpc("registrar_reasignacion",sb,body),200);
    await status(rpc("registrar_reasignacion",sb,body),200);
    const mensajes=await bandeja();
    ensure(mensajes.length===1 && mensajes[0].mensaje==="Gracias por avisar. Tu hora médica pudo ser reasignada a otra persona.","Agradecimiento especial incorrecto");
    mark("Recordatorio único, supresión tras cancelación y agradecimiento especial único");
  }

  setGroup("revocación y sesiones");
  if (Number(sql("select count(*) from cs3_local.migraciones")) >= 8) {
    const funcionario=literal(randomUUID());
    sql("insert into cs3_private.funcionarios values("+funcionario+","+literal(a.id)+"); set local role cs3_provisionador; select cs3_private.registrar_permiso("+literal(admin.id)+","+funcionario+",'some',"+literal(eb)+",false);");
    const personal=await status(rpc("mis_citaciones",a,{}),200);
    const recibos=await status(rpc("mis_solicitudes",a,{}),200);
    ensure(personal.length===1 && personal[0].id===ca && recibos.length===1 && recibos[0].id===sc,"La función SOME contaminó la lectura personal");
    ensure((await status(rest("/citaciones?id=eq."+cb,a.token),200)).length===1,"El segundo contexto no estuvo activo");
    sql("set local role cs3_provisionador; select cs3_private.registrar_permiso("+literal(admin.id)+","+funcionario+",'some',"+literal(eb)+",true);");
    mark("Cuenta con dos roles: calendario y solicitudes personales limitados a la citación incorporada");
  }
  sql(`
    set local role cs3_provisionador;
    select cs3_private.registrar_vinculo(${literal(admin.id)},${literal(a.id)},${ids.pa},'revocado'),
      cs3_private.registrar_permiso(${literal(admin.id)},${ids.fa},'some',${ids.ea},true);
  `);
  ensure((await status(rest("/citaciones", a.token), 200)).length === 0, "Vínculo revocado conservó lectura");
  ensure((await status(rest("/citaciones", sa.token), 200)).length === 0, "Rol revocado conservó lectura");
  await status(rpc("revisar_citacion", sa, campos), 403);
  sql("update auth.sessions set not_after = clock_timestamp() - interval '1 second' where id = " + literal(b.session));
  ensure((await status(rest("/citaciones", b.token), 200)).length === 0, "Sesión expirada conservó lectura");
  await status(rpc("solicitar_cancelacion", b, { _cita: cb, _revision: 1, _operacion: randomUUID() }), 403);
  await status(request(auth, "/logout?scope=local", { method: "POST", token: sb.token }), 204);
  ensure((await status(rest("/citaciones", sb.token), 200)).length === 0, "Sesión cerrada conservó lectura");
  mark("El mismo JWT pierde acceso después de revocar vínculo, permiso, expirar o cerrar sesión");
  setGroup("diagnósticos");
  verifyLogs();
  mark("Logs Docker de GoTrue desactivados; revisión de PostgreSQL y PostgREST sin correos de la corrida, contraseñas ni JWT");
}

try {
  await main();
} catch (error) {
  process.stderr.write("Prueba local falló en " + group + ": " + (error instanceof Error ? error.message : "error") + "\n");
  process.exitCode = 1;
}
