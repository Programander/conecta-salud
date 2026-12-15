import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";

const project = "conecta-salud-ejemplo";
const origin = `https://${project}.example.invalid`;
export const accounts = [
  {
    label: "Paciente 1",
    email: "paciente1@example.com",
    uid: "00000000-0000-4000-8000-000000000001",
    role: "paciente",
    ficha: "00000000-0000-4000-8000-000000000002",
  },
  {
    label: "Paciente 2",
    email: "paciente2@example.com",
    uid: "00000000-0000-4000-8000-000000000003",
    role: "paciente",
    ficha: "00000000-0000-4000-8000-000000000004",
  },
  {
    label: "Funcionario",
    email: "funcionario@example.com",
    uid: "00000000-0000-4000-8000-000000000005",
    role: "funcionario",
    ficha: null,
  },
];

const tokenPath = "/auth/v1/token";
const logoutPath = "/auth/v1/logout";
const userPath = "/auth/v1/user";
const allowedRest = new Set(
  [
    "",
    "pacientes",
    "profiles",
    "user_roles",
    "cupos",
    "ausencias",
    "notificaciones",
    "solicitudes_telemedicina",
    "registro_auditoria",
    "rpc/is_staff",
    "rpc/my_patient_id",
    "rpc/mi_posicion_espera",
    "rpc/plan_agenda_demo",
    "rpc/_slot_label",
  ].map((path) => `/rest/v1/${path}`),
);
const revocationCodes = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_not_found",
  "session_expired",
]);
const planTime = "2026-11-26T00:00:00-03:00";
const appointmentColumns = "id,paciente_id,fecha,hora,estado,modalidad";

class CheckFailure extends Error {}
function check(condition, message) {
  if (!condition) throw new CheckFailure(message);
}

export function parseStagingConfig(text) {
  const config = parseEnv(text);
  const key = config.VITE_SUPABASE_PUBLISHABLE_KEY;
  check(
    config.VITE_SUPABASE_PROJECT_ID === project &&
      config.SUPABASE_PROJECT_ID === project &&
      config.VITE_SUPABASE_URL === origin &&
      config.SUPABASE_URL === origin,
    "Los identificadores y las URL locales deben apuntar a conecta-salud-staging.",
  );
  check(
    /^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? "") && key === config.SUPABASE_PUBLISHABLE_KEY,
    "Las dos variables deben contener la misma clave publicable de staging.",
  );
  return key;
}

function api(key, fetchImpl) {
  return async (method, path, { token, query, body, profile, accept } = {}) => {
    const authAllowed =
      (method === "GET" && path === userPath) ||
      (method === "POST" && (path === tokenPath || path === logoutPath));
    check(
      authAllowed || (method === "GET" && allowedRest.has(path)),
      "Solicitud fuera del alcance de la prueba.",
    );
    const url = new URL(path, origin);
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);
    const headers = { apikey: key, Accept: accept ?? "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (profile) headers["Accept-Profile"] = profile;
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetchImpl(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    const contentType = response.headers.get("content-type") ?? "";
    const json =
      response.status !== 204 && /[:+/]json\b/.test(contentType) ? await response.json() : null;
    return {
      status: response.status,
      ok: response.ok,
      json,
      code:
        typeof json?.code === "string"
          ? json.code
          : (json?.error_code ?? response.headers.get("x-sb-error-code")),
    };
  };
}

function chileWallTime(now) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const at = (type) => parts.find((part) => part.type === type).value;
  return `${at("year")}-${at("month")}-${at("day")}T${at("hour")}:${at("minute")}`;
}

function denied(response) {
  return response.status === 401 || response.status === 403;
}

function unavailable(response) {
  return denied(response) || (response.status === 404 && response.code === "PGRST202");
}

export async function runStagingChecks(
  key,
  passwords,
  { fetchImpl, write = console.log, now = new Date() } = {},
) {
  check(typeof fetchImpl === "function", "Se requiere transporte simulado.");
  const request = api(key, fetchImpl);
  const totals = { passed: 0, failed: 0, skipped: 0 };
  const wallTime = chileWallTime(now);
  let knownAccount;
  const verify = async (label, test) => {
    try {
      const skipped = await test();
      if (skipped) {
        totals.skipped++;
        write(`OMITIDO | ${label} | ${skipped}`);
      } else {
        totals.passed++;
        write(`OK | ${label}`);
      }
      return !skipped;
    } catch (error) {
      totals.failed++;
      const reason =
        error instanceof CheckFailure ? error.message : "Error de red o respuesta inesperada.";
      write(`FALLO | ${label} | ${reason}`);
      return false;
    }
  };
  const get = (path, token, query) => request("GET", `/rest/v1/${path}`, { token, query });
  const rows = async (path, token, query) => {
    const response = await get(path, token, query);
    check(
      response.ok && Array.isArray(response.json),
      `Se esperaba una lista HTTP 2xx; HTTP ${response.status}.`,
    );
    return response.json;
  };
  const login = (email, password) =>
    request("POST", tokenPath, {
      query: { grant_type: "password" },
      body: { email, password },
    });
  const logout = (token) => request("POST", logoutPath, { token, query: { scope: "local" } });

  for (const [i, account] of accounts.entries()) {
    const label = account.label;
    let session;
    const ok = await verify(`${label} · inicio de sesión y UID`, async () => {
      const response = await login(account.email, passwords[i]);
      if (response.ok && typeof response.json?.access_token === "string") session = response.json;
      check(
        session && typeof session.refresh_token === "string",
        `Auth no devolvió una sesión utilizable; HTTP ${response.status}.`,
      );
      check(session.user?.id === account.uid, "El UID devuelto por Auth no coincide.");
      const user = await request("GET", userPath, { token: session.access_token });
      check(
        user.ok && user.json?.id === account.uid && user.json?.email === account.email,
        `La identidad autenticada no coincide; HTTP ${user.status}.`,
      );
      knownAccount ??= account;
    });
    passwords[i] = null;
    if (!session) continue;

    try {
      if (!ok) continue;
      const token = session.access_token;
      await verify(`${label} · perfil, rol y alcance`, async () => {
        const ownProfile = await rows("profiles", token, { select: "id", id: `eq.${account.uid}` });
        const roles = await rows("user_roles", token, { select: "user_id,role" });
        check(
          ownProfile.length === 1 && ownProfile[0].id === account.uid,
          "No se encontró el perfil propio.",
        );
        check(
          roles.length === 1 && roles[0].user_id === account.uid && roles[0].role === account.role,
          "El rol propio o la visibilidad de roles no coincide.",
        );
        const staff = await get("rpc/is_staff", token);
        const patient = await get("rpc/my_patient_id", token);
        check(
          staff.ok && staff.json === (account.role === "funcionario"),
          "is_staff no coincide con el rol.",
        );
        check(
          patient.ok && patient.json === account.ficha,
          "my_patient_id no coincide con la vinculación.",
        );
      });

      if (account.ficha) {
        const other = accounts.find(
          (candidate) => candidate.ficha && candidate.uid !== account.uid,
        );
        await verify(`${label} · ficha propia y aislamiento entre pacientes`, async () => {
          const own = await rows("pacientes", token, {
            select: "id,user_id,estado_espera,es_ficticio",
          });
          check(
            own.length === 1 &&
              own[0].id === account.ficha &&
              own[0].user_id === account.uid &&
              own[0].es_ficticio === true &&
              own[0].estado_espera === (i === 0 ? "En espera" : "Citado"),
            "El resultado no corresponde exclusivamente a la ficha ficticia esperada.",
          );
          const foreign = await rows("pacientes", token, { select: "id", id: `eq.${other.ficha}` });
          check(foreign.length === 0, "La consulta por UUID devolvió una ficha ajena.");
          const queue = await rows("rpc/mi_posicion_espera", token);
          check(
            queue.length === 1 &&
              Number.isInteger(queue[0].posicion) &&
              Number.isInteger(queue[0].total) &&
              queue[0].total >= queue[0].posicion &&
              (i === 0 ? queue[0].posicion > 0 : queue[0].posicion === 0),
            "La posición de la lista de espera no coincide.",
          );
        });

        await verify(`${label} · citas propias, cupos libres y citas ajenas`, async () => {
          const appointments = await rows("cupos", token, {
            select: appointmentColumns,
            limit: "1000",
          });
          check(
            appointments.every((row) => row.paciente_id === account.ficha),
            "Se obtuvo un cupo ajeno o libre.",
          );
          const foreign = await rows("cupos", token, {
            select: "id",
            paciente_id: `eq.${other.ficha}`,
            limit: "1",
          });
          const free = await rows("cupos", token, {
            select: "id",
            estado: "eq.disponible",
            limit: "1",
          });
          check(
            foreign.length === 0 && free.length === 0,
            "Un paciente pudo consultar citas ajenas o cupos libres.",
          );
          if (i === 0) {
            check(
              !appointments.some(
                (row) =>
                  ["reservada", "afectada"].includes(row.estado) &&
                  `${row.fecha}T${row.hora}` > wallTime,
              ),
              "El paciente en espera tiene una cita futura activa.",
            );
          } else {
            check(
              appointments.some(
                (row) =>
                  row.fecha === "2026-11-26" &&
                  row.hora === "10:45" &&
                  row.estado === "reservada" &&
                  row.modalidad === "presencial",
              ),
              "No se encontró la reserva presencial revisada en 0002.",
            );
          }
        });
      } else {
        await verify(`${label} · lectura operativa de fichas, agenda y auditoría`, async () => {
          const ids = accounts
            .filter((candidate) => candidate.ficha)
            .map((candidate) => candidate.ficha);
          const patients = await rows("pacientes", token, {
            select: "id,es_ficticio",
            id: `in.(${ids.join(",")})`,
          });
          check(
            patients.length === 2 &&
              ids.every((id) => patients.some((row) => row.id === id && row.es_ficticio)),
            "El funcionario no pudo consultar ambas fichas ficticias.",
          );
          const appointment = await rows("cupos", token, {
            select: appointmentColumns,
            paciente_id: `eq.${ids[1]}`,
            fecha: "eq.2026-11-26",
            hora: "eq.10:45",
          });
          const free = await rows("cupos", token, {
            select: "id",
            estado: "eq.disponible",
            limit: "1",
          });
          const audit = await rows("registro_auditoria", token, { select: "id", limit: "1" });
          check(
            appointment.length === 1 &&
              appointment[0].estado === "reservada" &&
              appointment[0].modalidad === "presencial" &&
              free.length === 1 &&
              audit.length === 1,
            "La agenda, los cupos libres o la auditoría no están disponibles como se esperaba.",
          );
        });
      }

      await verify(`${label} · funciones privadas sin acceso por API`, async () => {
        const planner = await request("GET", "/rest/v1/rpc/plan_agenda_demo", {
          token,
          profile: "conecta_admin",
          query: { _ahora: planTime, limit: "0" },
        });
        check(
          (planner.status === 406 && planner.code === "PGRST106") || unavailable(planner),
          `El planificador privado no fue rechazado como se esperaba; HTTP ${planner.status}.`,
        );
        const slotLabel = await get("rpc/_slot_label", token, {
          _cupo: "00000000-0000-0000-0000-000000000000",
        });
        check(
          unavailable(slotLabel),
          `La función auxiliar privada no fue rechazada; HTTP ${slotLabel.status}.`,
        );
      });

      await verify(`${label} · catálogo HTTP de permisos de escritura`, async () => {
        const openapi = await request("GET", "/rest/v1/", {
          token,
          accept: "application/openapi+json",
        });
        if ([401, 403, 404, 406].includes(openapi.status))
          return `OpenAPI no disponible (HTTP ${openapi.status}).`;
        const paths = openapi.json?.paths;
        check(
          openapi.ok && paths?.["/user_roles"]?.get,
          `OpenAPI no devolvió los permisos de user_roles; HTTP ${openapi.status}.`,
        );
        for (const table of ["/user_roles", "/cupos", "/pacientes", "/solicitudes_telemedicina"]) {
          check(
            ["post", "patch", "put", "delete"].every((method) => !paths[table]?.[method]),
            `OpenAPI anuncia escritura directa en ${table}.`,
          );
        }
        check(
          !paths["/rpc/solicitar_telemedicina"] &&
            !paths["/rpc/reiniciar_demo"] &&
            !paths["/rpc/_generar_agenda_demo"] &&
            !paths["/rpc/_slot_label"],
          "OpenAPI anuncia una función retirada o privada.",
        );
      });
    } finally {
      await verify(`${label} · cierre de sesión local y revocación del refresh token`, async () => {
        try {
          const response = await logout(session.access_token);
          check(response.ok, `Auth rechazó el cierre local; HTTP ${response.status}.`);
          check(
            typeof session.refresh_token === "string",
            "La sesión carece de refresh token para verificar.",
          );
          const refresh = await request("POST", tokenPath, {
            query: { grant_type: "refresh_token" },
            body: { refresh_token: session.refresh_token },
          });
          if (refresh.ok && typeof refresh.json?.access_token === "string")
            await logout(refresh.json.access_token);
          check(
            [400, 401, 403].includes(refresh.status) && revocationCodes.has(refresh.code),
            `No se confirmó el rechazo del refresh token revocado; HTTP ${refresh.status}.`,
          );
        } finally {
          session = undefined;
        }
      });
    }
  }

  await verify("Visitante · acceso sin sesión", async () => {
    const user = await request("GET", userPath);
    check(denied(user), `Auth aceptó una consulta sin sesión; HTTP ${user.status}.`);
    for (const table of [
      "pacientes",
      "profiles",
      "user_roles",
      "cupos",
      "ausencias",
      "solicitudes_telemedicina",
      "notificaciones",
      "registro_auditoria",
    ]) {
      const response = await get(table, undefined, { select: "id", limit: "1" });
      check(
        denied(response),
        `El visitante no recibió una denegación en ${table}; HTTP ${response.status}.`,
      );
    }
  });

  await verify("Auth · rechazo de una contraseña incorrecta", async () => {
    check(knownAccount, "Se necesita una cuenta confirmada por un inicio de sesión correcto.");
    const response = await login(knownAccount.email, randomBytes(32).toString("hex"));
    if (response.ok && typeof response.json?.access_token === "string")
      await logout(response.json.access_token);
    check(
      [400, 401].includes(response.status) && response.code === "invalid_credentials",
      `Auth no devolvió invalid_credentials; HTTP ${response.status}.`,
    );
  });
  write(
    `Resumen | ${totals.passed} aprobadas, ${totals.failed} fallidas, ${totals.skipped} omitidas.`,
  );
  return totals;
}
