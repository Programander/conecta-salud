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
function credencialBuzon(mensaje, email, tipo) {
  const html = mensaje.HTML || mensaje.Text || "";
  const enlace = html.replaceAll("&amp;", "&").match(
    /https?:\/\/[^ "'<>]+[?&]type=(?:signup|email_change)[^ "'<>]*/i,
  )?.[0];
  if (enlace) {
    const parametros = new URL(enlace).searchParams;
    const token_hash = parametros.get("token");
    if (token_hash && parametros.get("type") === tipo) return { token_hash, type: tipo };
  }
  const token = (mensaje.Text || html).match(/\b\d{6}\b/)?.[0];
  return token ? { token, email, type: tipo } : null;
}
async function codigoCorreo(email) {
  for (let i = 0; i < 25; i++) {
    const lista = await mailJson("/api/v1/messages");
    const mensaje = lista.messages?.find((m) => m.To?.some((d) => d.Address === email));
    if (mensaje?.ID) {
      const m = await mailJson("/api/v1/message/" + encodeURIComponent(mensaje.ID));
      const credencial = credencialBuzon(m, email, "signup");
      if (credencial) return credencial;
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
  const confirmacion = await codigoCorreo(email);
  const confirmada = await llamada("/auth/v1/verify", {
    method: "POST",
    body: confirmacion,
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

async function rpc(nombre, cuenta, body = {}, permitidos = [200, 204]) {
  const r = await llamada("/rest/v1/rpc/" + nombre, {
    method: "POST",
    body,
    token: cuenta?.access,
  });
  status(r, permitidos, nombre);
  return r;
}
async function perfil(cuenta) {
  return (await rpc("leer_contactos_preferencias_portal", cuenta)).data;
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
const tablas = [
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
      tablas
        .map((t) => "(select jsonb_agg(to_jsonb(x) order by x.id) from public." + t + " x)")
        .join(",") +
      ")::text)",
  );
}
async function confirmacionBuzon(email, desde = new Set()) {
  for (let intento = 0; intento < 35; intento++) {
    const lista = await mailJson("/api/v1/messages");
    for (const m of lista.messages?.filter(
      (x) => !desde.has(x.ID) && x.To?.some((d) => d.Address === email),
    ) ?? []) {
      const contenido = await mailJson("/api/v1/message/" + encodeURIComponent(m.ID));
      const html = contenido.HTML || contenido.Text || "";
      if (
        !/email_change|confirmar cambio de correo|confirm email change/i.test(
          html + " " + m.Subject,
        )
      )
        continue;
      const credencial = credencialBuzon(contenido, email, "email_change");
      if (credencial) return { id: m.ID, body: credencial };
    }
    await delay(250);
  }
  throw new Error("Mailpit no contiene un correo de cambio para el buzón sintético");
}
const verificar = (cuenta, confirmacion) =>
  llamada("/auth/v1/verify", { method: "POST", body: confirmacion.body, token: cuenta.access });
const solicitar = (cuenta, email) =>
  llamada("/auth/v1/user", { method: "PUT", body: { email }, token: cuenta.access });

try {
  exige(
    db === "supabase_db_conecta-salud-pruebas-v2" && key?.startsWith("sb_publishable_"),
    "Configuración no verificada",
  );
  const password = randomBytes(25).toString("base64url") + "-Aa9!";
  const [a, b] = await Promise.all([registrar("a", password), registrar("b", password)]);
  a.ficha = randomUUID();
  sql(
    "insert into conecta_portal_privado.fichas(id) values(" +
      uuid(a.ficha) +
      ");" +
      cambiar(a, "pendiente") +
      cambiar(a, "verificada"),
  );
  const vinculo = await estado(a, "verificada");
  await estado(b, "sin_vincular");
  const antes = huella();
  paso = "perfiles y permisos";
  exige(
    (await perfil(a)).correo.valor === a.email && (await perfil(b)).cuentaId === b.id,
    "Perfil propio",
  );
  await rpc("leer_contactos_preferencias_portal", null, {}, [401, 403, 404]);
  await rpc("leer_contactos_preferencias_portal", a, { _cuenta: b.id }, [400, 404]);
  await rpc(
    "registrar_telefono_portal",
    a,
    { _numero: "+56900000000", _revision: 0, _estado: "verificado" },
    [400, 404],
  );
  await rpc(
    "guardar_preferencia_portal",
    a,
    { _canal: "administrador", _seleccionada: true, _consentimiento: true, _revision: 0 },
    [400],
  );
  await rpc("registrar_telefono_portal", a, { _numero: "+5690000000", _revision: 0 }, [400]);
  const red = await llamada("/rest/v1/user_roles?user_id=eq." + encodeURIComponent(a.id), {
    method: "PATCH",
    token: a.access,
    body: { role: "administrador" },
  });
  status(red, [401, 403, 404], "Escritura de roles");
  await rpc(
    "cambiar_vinculo",
    a,
    { _cuenta: a.id, _ficha: a.ficha, _estado: "revocada" },
    [401, 403, 404],
  );
  prueba("Contactos propios, API cerrada y validación REST");
  paso = "concurrencia y consentimiento";
  const respuestas = await Promise.all(
    ["+56900000000", "+56200000000"].map((n) =>
      rpc("registrar_telefono_portal", a, { _numero: n, _revision: 0 }, [200, 204, 409]),
    ),
  );
  exige(
    respuestas.filter((r) => r.status === 409).length === 1,
    "La segunda edición obsoleta tenía que fallar",
  );
  const pA = await perfil(a);
  exige(
    pA.telefono.revision === 1 &&
      pA.telefono.estado === "pendiente" &&
      (await perfil(b)).telefono.valor === null,
    "Aislamiento de teléfono",
  );
  await rpc("guardar_preferencia_portal", a, {
    _canal: "correo",
    _seleccionada: true,
    _consentimiento: true,
    _revision: 0,
  });
  const vigente = (await perfil(a)).preferencias.correo;
  exige(
    vigente.consentidaEn && !vigente.entregaHabilitada && !vigente.disponible,
    "Consentimiento separado de entrega",
  );
  await rpc("guardar_preferencia_portal", a, {
    _canal: "correo",
    _seleccionada: true,
    _consentimiento: false,
    _revision: 1,
  });
  const revocada = (await perfil(a)).preferencias.correo;
  exige(
    !revocada.consentidaEn && revocada.revocadaEn && revocada.seleccionada,
    "Revocación sin borrar preferencia",
  );
  prueba(
    "Concurrencia y consentimiento auditado",
    "una escritura vigente y HTTP 409 para la obsoleta",
  );

  paso = "Mailpit, expiración y cambio seguro";
  const correoOriginal = a.email;
  const nuevo = "cs6-" + randomBytes(6).toString("hex") + "@example.test";
  const primero = await solicitar(a, nuevo);
  status(primero, [200], "Solicitud de cambio");
  const previa = await Promise.all([confirmacionBuzon(correoOriginal), confirmacionBuzon(nuevo)]);
  exige(
    (await perfil(a)).correo.valor === correoOriginal &&
      (await perfil(a)).correo.cambioPendiente.valor === nuevo,
    "Vigencia antes de verificar",
  );
  sql("update auth.users set email_change_sent_at=now()-interval '2 days' where id=" + uuid(a.id));
  status(await verificar(a, previa[0]), [400, 403, 422], "Confirmación vencida local");
  status(await solicitar(a, nuevo), [200], "Reintento del cambio");
  const nuevas = await Promise.all([
    confirmacionBuzon(correoOriginal, new Set(previa.map((m) => m.id))),
    confirmacionBuzon(nuevo, new Set(previa.map((m) => m.id))),
  ]);
  status(await verificar(a, nuevas[0]), [200], "Confirmación del buzón actual");
  exige(
    (await perfil(a)).correo.valor === correoOriginal &&
      (await perfil(a)).correo.cambioPendiente.valor === nuevo,
    "La primera confirmación sustituyó el correo",
  );
  const final = await verificar(a, nuevas[1]);
  status(final, [200], "Confirmación del buzón nuevo");
  const comprobado = await perfil(a);
  exige(
    comprobado.correo.valor === nuevo &&
      comprobado.correo.cambioPendiente === null &&
      comprobado.cuentaId === a.id,
    "No se completó la misma cuenta",
  );
  exige((await estado(a, "verificada")).fichaId === vinculo.fichaId, "Cambio de ficha");
  status(await verificar(a, nuevas[1]), [400, 403, 422], "Reutilización de la confirmación");
  exige(
    sql(
      "select count(*) from conecta_portal_privado.auditoria_preferencias_contactos where evento='correo_actualizado' and cuenta_id=" +
        uuid(a.id),
    ) === "1",
    "Cambio de correo sin auditoría única",
  );
  a.email = nuevo;
  prueba(
    "Mailpit: doble confirmación, expiración, reintento y no reutilización",
    nuevas[0].body.token ? "OTP" : "confirmaciones del enlace del laboratorio",
  );

  if (process.env.LOCAL_2B2_UI === "1") {
    paso = "Edge";
    const { verificarInterfaz } = await import("./contactos-interfaz-etapa6.mjs");
    await verificarInterfaz({ root: process.env.LOCAL_2B2_ROOT, key, cuentas: { a, b }, password });
  }
  paso = "revocación e integridad";
  sql(cambiar(a, "revocada"));
  await estado(a, "revocada");
  exige((await perfil(a)).cuentaId === a.id, "Revocar ficha no debe cerrar el perfil de cuenta");
  const salida = await llamada("/auth/v1/logout", { method: "POST", token: a.access });
  status(salida, [200, 204], "Cierre de sesión local");
  await rpc("leer_contactos_preferencias_portal", a, {}, [401, 403]);
  await rpc("registrar_telefono_portal", a, { _numero: null, _revision: 1 }, [401, 403]);
  exige(antes === huella(), "Cambios en datos de agenda, proyecciones o fichas heredadas");
  prueba("Revocación, cierre y huella de agenda idéntica");
  console.log("TOTAL ETAPA 6 " + total + " grupos Auth y REST");
} catch (error) {
  console.error("FALLO " + paso + ": " + error.message);
  process.exitCode = 1;
}
