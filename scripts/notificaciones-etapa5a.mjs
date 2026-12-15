import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const api = "http://127.0.0.1:55421";
const mail = "http://127.0.0.1:55424";
const key = process.env.LOCAL_2B2_PUBLIC;
const db = process.env.LOCAL_2B2_DB;
const docker = process.env.LOCAL_2B2_DOCKER;
const pipe = "npipe:////./pipe/dockerDesktopLinuxEngine";
let paso = "validar destino";
let total = 0;

function exige(ok, nombre, evidencia = "") {
  if (!ok) throw new Error(nombre + (evidencia ? " (" + evidencia + ")" : ""));
}
function prueba(nombre, evidencia = "") {
  total++;
  console.log("OK " + nombre + (evidencia ? " | " + evidencia : ""));
}
async function llamada(path, { method = "GET", body, token, headers = {} } = {}) {
  if (!/^\/(?:auth|rest)\/v1\//.test(path)) throw new Error("Ruta fuera de Auth o PostgREST");
  const response = await fetch(api + path, {
    method,
    headers: {
      apikey: key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}
function status(result, estados, nombre) {
  exige(
    estados.includes(result.status),
    nombre,
    "HTTP " +
      result.status +
      " " +
      (String(result.data?.error_code || result.data?.code || "").match(
        /^[a-zA-Z0-9_]{1,50}$/,
      )?.[0] || ""),
  );
}
function sql(source) {
  const r = spawnSync(
    docker,
    [
      "-H",
      pipe,
      "exec",
      "-i",
      db,
      "psql",
      "-X",
      "-qAt",
      "-h",
      "/var/run/postgresql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      "-f",
      "-",
    ],
    { input: source, encoding: "utf8", windowsHide: true },
  );
  exige(r.status === 0, "psql administrativo local falló");
  return r.stdout.trim();
}
function uuid(value) {
  exige(
    typeof value === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value),
    "UUID sintético inválido",
  );
  return "'" + value + "'::uuid";
}
async function mailJson(path) {
  const r = await fetch(mail + path, { redirect: "error", signal: AbortSignal.timeout(4000) });
  exige(r.ok, "Buzón local no disponible", "HTTP " + r.status);
  return r.json();
}
async function codigoCorreo(email) {
  for (let i = 0; i < 25; i++) {
    const lista = await mailJson("/api/v1/messages");
    const mensaje = lista.messages?.find((m) => m.To?.some((d) => d.Address === email));
    if (mensaje?.ID) {
      const m = await mailJson("/api/v1/message/" + encodeURIComponent(mensaje.ID));
      const codigo = (m.Text || m.HTML || "").match(/\b\d{6}\b/)?.[0];
      exige(codigo, "Plantilla local sin código de seis dígitos");
      return codigo;
    }
    await delay(300);
  }
  throw new Error("No se recibió el correo sintético en el buzón local");
}
async function registrar(nombre, password) {
  const email = "cs2b2-" + randomBytes(5).toString("hex") + "-" + nombre + "@example.test";
  const alta = await llamada("/auth/v1/signup", {
    method: "POST",
    body: {
      email,
      password,
      data: { role: "administrador", rut: "DEMO-SINTETICO" },
    },
  });
  status(alta, [200], "Registro " + nombre);
  exige(!alta.data?.access_token, "Registro entrega sesión sin confirmar");
  const authBody = { email, password };
  if (nombre === "a") {
    const noConfirmado = await llamada("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: authBody,
    });
    status(noConfirmado, [400, 403], "Ingreso antes de confirmar");
    exige(
      noConfirmado.data?.error_code === "email_not_confirmed",
      "Rechazo inesperado antes de confirmar",
    );
    prueba("Registro exige confirmación", "HTTP " + noConfirmado.status);
  }
  const token = await codigoCorreo(email);
  const confirmada = await llamada("/auth/v1/verify", {
    method: "POST",
    body: { email, token, type: "signup" },
  });
  status(confirmada, [200], "Verificación " + nombre);
  exige(confirmada.data?.user?.email_confirmed_at, "Verificación no confirmó el correo");
  const login = await llamada("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: authBody,
  });
  status(login, [200], "Ingreso " + nombre);
  exige(login.data?.access_token && login.data?.refresh_token, "Ingreso sin sesión válida");
  const user = await llamada("/auth/v1/user", { token: login.data.access_token });
  status(user, [200], "Identidad " + nombre);
  exige(user.data?.id === confirmada.data.user.id, "La identidad devuelta no coincide");
  return {
    id: user.data.id,
    email,
    access: login.data.access_token,
    refresh: login.data.refresh_token,
  };
}
async function estado(cuenta, esperado) {
  const r = await llamada("/rest/v1/rpc/estado_vinculacion_portal", {
    method: "POST",
    body: {},
    token: cuenta.access,
  });
  status(r, [200], "RPC de vínculo");
  exige(
    r.data.cuentaId === cuenta.id && r.data.vinculacion.estado === esperado,
    "Estado de vínculo inesperado",
  );
  return r.data.vinculacion;
}
async function ids(cuenta, tabla, esperados, filtro = "") {
  const r = await llamada("/rest/v1/" + tabla + "?select=id" + filtro, { token: cuenta.access });
  status(r, [200], "Lectura de " + tabla);
  exige(
    Array.isArray(r.data) &&
      r.data
        .map((f) => f.id)
        .sort()
        .join() === [...esperados].sort().join(),
    "Filas inesperadas en " + tabla,
  );
}

const objetivos = [
  "portal_citas",
  "portal_solicitudes_espera",
  "cupos",
  "pacientes",
  "ausencias",
  "profesionales",
  "notificaciones",
];
function huella() {
  return sql(
    "select md5(jsonb_build_array(" +
      objetivos
        .map((t) => "(select jsonb_agg(to_jsonb(f) order by f.id) from public." + t + " f)")
        .join(",") +
      ")::text);",
  );
}
function cambiar(c, estado) {
  return (
    "select conecta_portal_privado.cambiar_vinculo(" +
    uuid(c.id) +
    "," +
    uuid(c.ficha) +
    ",'" +
    estado +
    "');"
  );
}
function citaFixture(
  cuenta,
  titulo,
  { revision = 1, estado = "asignada", abre = "-1 day", cierra = "1 day", dias = 4 } = {},
) {
  exige(/^[A-Za-z0-9 ÁÉÍÓÚáéíóúñÑ]+$/.test(titulo), "Título sintético inválido");
  const id = randomUUID();
  const inicio = "now()+interval '" + dias + " days'";
  const v = (d) => (d === null ? "null" : "now()+interval '" + d + "'");
  return {
    id,
    revision,
    titulo,
    sql:
      "insert into public.portal_citas (id,ficha_id,revision,especialidad,establecimiento,inicio_en,estado_hospitalario,abre_en,cierra_en) values (" +
      uuid(id) +
      "," +
      uuid(cuenta.ficha) +
      "," +
      revision +
      ",'" +
      titulo +
      "','Centro sintético'," +
      inicio +
      ",'" +
      estado +
      "'," +
      v(abre) +
      "," +
      v(cierra) +
      ");",
  };
}
function responder(cuenta, cita, estado = "confirmada", revision = cita.revision) {
  return llamada("/rest/v1/rpc/registrar_respuesta_cita_portal", {
    token: cuenta?.access,
    method: "POST",
    body: { _cita: cita.id, _revision: revision, _estado: estado },
  });
}
async function aceptada(cuenta, cita, respuesta) {
  const r = await responder(cuenta, cita, respuesta);
  status(r, [200], "Registro de respuesta");
  exige(
    r.data?.citaId === cita.id &&
      r.data?.revisionCita === cita.revision &&
      r.data?.estado === respuesta &&
      typeof r.data?.registradaEn === "string",
    "Recibo inesperado",
  );
  return r.data;
}

async function avisos(cuenta, filtro = "") {
  const r = await llamada(
    "/rest/v1/portal_notificaciones?select=id,tipo_evento,titulo,estado,leida_en,cita_id,solicitud_id&order=creada_en.desc,id.desc" +
      filtro,
    { token: cuenta?.access },
  );
  status(r, [200], "Lectura");
  return r.data;
}
async function marcar(cuenta, id, esperados = [200]) {
  const r = await llamada("/rest/v1/rpc/marcar_avisos_portal_leidos", {
    method: "POST",
    body: { _id: id },
    token: cuenta?.access,
  });
  status(r, esperados, "Marcar avisos");
  return r.data;
}
try {
  exige(
    db === "supabase_db_conecta-salud-pruebas-v2" && key?.startsWith("sb_publishable_"),
    "Configuración local inválida",
  );
  const password = randomBytes(24).toString("base64url") + "-A9!";
  paso = "registro y vinculación sintéticos";
  const [a, b, c] = await Promise.all([
    registrar("a", password),
    registrar("b", password),
    registrar("c", password),
  ]);
  for (const cuenta of [a, b]) {
    cuenta.ficha = randomUUID();
    sql(
      "insert into conecta_portal_privado.fichas(id) values (" +
        uuid(cuenta.ficha) +
        ");" +
        cambiar(cuenta, "pendiente") +
        cambiar(cuenta, "verificada"),
    );
    await estado(cuenta, "verificada");
  }
  await estado(c, "sin_vincular");
  const nueva = citaFixture(a, "Cita sintética de notificaciones");
  const cambio = citaFixture(a, "Revisión sintética", { revision: 2 });
  const cancelada = citaFixture(a, "Cancelación sintética", { revision: 2, estado: "cancelada" });
  const otra = citaFixture(b, "Cita sintética de otra cuenta");
  const solicitud = randomUUID();
  sql(
    [nueva, cambio, cancelada, otra].map((x) => x.sql).join("") +
      "insert into public.portal_solicitudes_espera(id,ficha_id,especialidad,establecimiento,estado_hospitalario,actualizada_en) values (" +
      uuid(solicitud) +
      "," +
      uuid(a.ficha) +
      ",'Solicitud sintética','Centro local','en_espera', now());",
  );
  const antes = huella();
  paso = "publicación y deduplicación";
  function publicar(origen, evento, id, revision = "null") {
    return sql(
      "select conecta_portal_privado.publicar_evento_portal(" +
        uuid(origen) +
        ",'" +
        evento +
        "'," +
        uuid(id) +
        "," +
        revision +
        ");",
    );
  }
  const origen = randomUUID();
  exige(publicar(origen, "nueva_cita", nueva.id, 1) === "t", "No publicó nueva cita");
  exige(
    publicar(origen, "nueva_cita", nueva.id, 1) === "f" &&
      publicar(randomUUID(), "nueva_cita", nueva.id, 1) === "f",
    "Publicación duplicada",
  );
  exige(publicar(randomUUID(), "actualizacion_cita", cambio.id, 2) === "t", "No publicó revisión");
  exige(
    publicar(randomUUID(), "cancelacion_cita", cancelada.id, 2) === "t",
    "No publicó cancelación",
  );
  exige(publicar(randomUUID(), "actualizacion_espera", solicitud) === "t", "No publicó espera");
  exige(publicar(randomUUID(), "nueva_cita", otra.id, 1) === "t", "No publicó aviso B");
  exige(
    sql(
      "select conecta_portal_privado.generar_recordatorio_portal(" +
        uuid(randomUUID()) +
        "," +
        uuid(nueva.id) +
        ",1,now()-interval '1 hour',now()+interval '1 hour');",
    ) === "t",
    "No publicó recordatorio",
  );
  const recibos = await Promise.all([
    aceptada(a, nueva, "confirmada"),
    aceptada(a, nueva, "confirmada"),
    aceptada(a, cambio, "inasistencia_informada"),
  ]);
  exige(recibos[0].registradaEn === recibos[1].registradaEn, "Respuesta duplicada");
  const listado = await avisos(a);
  exige(
    listado.length === 7 && new Set(listado.map((n) => n.tipo_evento)).size === 7,
    "Eventos esperados ausentes",
  );
  prueba("Siete tipos con Auth y REST locales", "7 únicos; respuesta simultánea idempotente");
  paso = "aislamiento y denegaciones";
  const [otraCuenta, mismasFilas, sinVinculo] = await Promise.all([
    avisos(b),
    avisos(a),
    avisos(c),
  ]);
  const ajeno = otraCuenta[0];
  exige(
    mismasFilas.map((n) => n.id).join() === listado.map((n) => n.id).join() &&
      sinVinculo.length === 0,
    "Consultas simultáneas no aisladas",
  );
  exige(
    ajeno.cita_id === otra.id &&
      (await avisos(a, "&id=eq." + ajeno.id)).length === 0 &&
      (await avisos(c)).length === 0,
    "Aislamiento falló",
  );
  exige(
    (await marcar(a, ajeno.id)) === 0 && (await marcar(a, randomUUID())) === 0,
    "Sondeo de UUID no aislado",
  );
  status(await llamada("/rest/v1/portal_notificaciones?select=id"), [401, 403], "SELECT anónimo");
  await marcar(null, null, [401, 403, 404]);
  await marcar(c, null, [403]);
  for (const [method, body] of [
    ["PATCH", { leida_en: new Date().toISOString() }],
    ["POST", { titulo: "prueba" }],
    ["DELETE", undefined],
  ]) {
    status(
      await llamada("/rest/v1/portal_notificaciones?id=eq." + listado[0].id, {
        method,
        body,
        token: a.access,
      }),
      [401, 403],
      "DML directo",
    );
  }
  status(
    await llamada("/rest/v1/portal_notificaciones?select=cuenta_id,origen_id,actor_sql", {
      token: a.access,
    }),
    [401, 403],
    "Proyección privada",
  );
  status(
    await llamada("/rest/v1/rpc/publicar_evento_portal", {
      method: "POST",
      body: {},
      token: a.access,
    }),
    [401, 403, 404],
    "Publicación privada",
  );
  prueba(
    "Aislamiento de cuenta, UUID ajeno, lecturas simultáneas y permisos REST",
    "A/B/C, anónimo y DML",
  );
  paso = "lectura concurrente e interfaz";
  const id = listado.find((n) => n.tipo_evento === "respuesta_confirmada").id;
  const simultaneas = await Promise.all([marcar(a, id), marcar(a, id)]);
  exige(
    simultaneas.sort().join() === "0,1" &&
      (await avisos(a)).filter((n) => n.estado === "leida").length === 1,
    "Marca concurrente no idempotente",
  );
  prueba("Marca simultánea e idempotente", "200/200 y conteos 0/1");
  if (process.env.LOCAL_2B2_UI === "1") {
    const { verificarInterfaz } = await import("./notificaciones-interfaz-etapa5a.mjs");
    await verificarInterfaz({
      root: process.env.LOCAL_2B2_ROOT,
      key,
      cuentas: { a, b, c },
      password,
      enfoques: { nueva, otra },
    });
  }
  exige(
    (await marcar(a, null)) === (process.env.LOCAL_2B2_UI === "1" ? 0 : 6) &&
      (await marcar(a, null)) === 0,
    "Marca masiva no idempotente",
  );
  exige(
    (await avisos(a)).every((n) => n.estado === "leida" && n.leida_en),
    "No persistió la marca",
  );
  exige(antes === huella(), "Se alteró una proyección o la agenda");
  prueba("Lectura masiva persistida y huellas iguales");
  paso = "invalidación de recordatorio y revocación";
  sql("update public.portal_citas set revision=2 where id=" + uuid(nueva.id) + ";");
  exige(
    !(await avisos(a)).some((n) => n.tipo_evento === "recordatorio_cita"),
    "Se filtró recordatorio obsoleto",
  );
  sql(cambiar(a, "revocada"));
  exige((await avisos(a)).length === 0, "Revocación sin efecto");
  await marcar(a, null, [403]);
  prueba("Recordatorio obsoleto y revocación efectiva");
  console.log("TOTAL REST " + total + " comprobaciones agrupadas");
} catch (error) {
  console.error("FALLO " + paso + ": " + error.message);
  process.exitCode = 1;
}
