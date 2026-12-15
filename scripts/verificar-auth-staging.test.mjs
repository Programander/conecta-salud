import assert from "node:assert/strict";
import test from "node:test";
import { accounts, parseStagingConfig, runStagingChecks } from "./verificar-auth-staging.mjs";

const project = "conecta-salud-ejemplo";
const origin = `https://${project}.example.invalid`;
const fakeKey = "sb_publishable_mock_example";

function config(key = fakeKey, url = origin) {
  return ["", "VITE_"]
    .flatMap((prefix) => [
      `${prefix}SUPABASE_URL=${url}`,
      `${prefix}SUPABASE_PROJECT_ID=${project}`,
      `${prefix}SUPABASE_PUBLISHABLE_KEY=${key}`,
    ])
    .join("\n");
}

function mockApi({
  leak = false,
  writableRoles = false,
  refreshed = false,
  metadata = false,
  visitorLeak = false,
  privateLeak = false,
} = {}) {
  const calls = [];
  const revoked = new Set();
  const json = (data, status = 200) => Response.json(data, { status });
  const denied = () => json({ code: "42501" }, 403);
  const appointment = {
    id: "appointment-ana",
    paciente_id: accounts[1].ficha,
    fecha: "2026-11-26",
    hora: "10:45",
    estado: "reservada",
    modalidad: "presencial",
  };
  async function fetchImpl(url, request) {
    const { pathname: path, searchParams: query } = url;
    const { method, headers } = request;
    assert.equal(url.origin, origin);
    assert.equal(headers.apikey, fakeKey);
    assert.equal(request.redirect, "error");
    assert.ok(method === "GET" || (method === "POST" && path.startsWith("/auth/v1/")));
    assert.equal(path.startsWith("/rest/v1/") ? request.body : undefined, undefined);
    calls.push([method, path]);
    const token = headers.Authorization?.split(" ")[1];
    const index = token === undefined ? -1 : Number(token.split("-").at(-1));
    const account = accounts[index];
    if (path === "/auth/v1/token") {
      const payload = JSON.parse(request.body);
      if (query.get("grant_type") === "refresh_token") {
        assert.ok(revoked.has(payload.refresh_token));
        return refreshed
          ? json({ access_token: "access-0" })
          : json({ error_code: "refresh_token_not_found" }, 400);
      }
      const position = accounts.findIndex((entry) => entry.email === payload.email);
      return payload.password === `test-password-${position}`
        ? json({
            access_token: `access-${position}`,
            refresh_token: `refresh-${position}`,
            user: { id: accounts[position].uid },
          })
        : json({ code: "invalid_credentials" }, 400);
    }
    if (path === "/auth/v1/logout") {
      assert.equal(query.get("scope"), "local");
      revoked.add(`refresh-${index}`);
      return new Response(null, { status: 204 });
    }
    if (!account)
      return visitorLeak && path === "/rest/v1/pacientes"
        ? json([{ id: "unprotected" }])
        : denied();
    if (path === "/auth/v1/user") return json({ id: account.uid, email: account.email });
    if (path === "/rest/v1/rpc/is_staff") return json(index === 2);
    if (path === "/rest/v1/rpc/my_patient_id") return json(account.ficha);
    if (path === "/rest/v1/rpc/mi_posicion_espera")
      return json([{ posicion: index === 0 ? 1 : 0, total: 4 }]);
    if (path === "/rest/v1/rpc/plan_agenda_demo") {
      assert.equal(headers["Accept-Profile"], "conecta_admin");
      return privateLeak && index === 2 ? json([]) : json({ code: "PGRST106" }, 406);
    }
    if (path === "/rest/v1/rpc/_slot_label") return json({ code: "PGRST202" }, 404);
    if (path === "/rest/v1/profiles") return json([{ id: account.uid }]);
    if (path === "/rest/v1/user_roles") return json([{ user_id: account.uid, role: account.role }]);
    if (path === "/rest/v1/pacientes") {
      const fixtures = accounts.slice(0, 2).map((entry, i) => ({
        id: entry.ficha,
        user_id: entry.uid,
        es_ficticio: true,
        estado_espera: i === 0 ? "En espera" : "Citado",
      }));
      if (index === 2 || (leak && index === 0)) return json(fixtures);
      const filter = query.get("id");
      return json(
        fixtures.filter(
          (row) => row.user_id === account.uid && (!filter || filter === `eq.${row.id}`),
        ),
      );
    }
    if (path === "/rest/v1/cupos") {
      if (query.get("estado") === "eq.disponible") return json(index === 2 ? [{ id: "free" }] : []);
      const filter = query.get("paciente_id");
      return json(
        (index === 1 || index === 2) && (!filter || filter === `eq.${appointment.paciente_id}`)
          ? [appointment]
          : [],
      );
    }
    if (path === "/rest/v1/registro_auditoria") return json(index === 2 ? [{ id: 1 }] : []);
    if (path === "/rest/v1/") {
      return metadata
        ? json({ paths: { "/user_roles": writableRoles ? { get: {}, patch: {} } : { get: {} } } })
        : denied();
    }
    throw new Error("La prueba llamó una ruta inesperada.");
  }
  return { fetchImpl, calls, revoked };
}

async function verify(options) {
  const mock = mockApi(options);
  const logs = [];
  const passwords = accounts.map((_, i) => `test-password-${i}`);
  const result = await runStagingChecks(fakeKey, passwords, {
    fetchImpl: mock.fetchImpl,
    write: (line) => logs.push(line),
    now: new Date("2026-11-26T00:00:00Z"),
  });
  assert.ok(passwords.every((password) => password === null));
  assert.equal(mock.revoked.size, 3);
  assert.ok(!logs.some((line) => /test-password|access-\d|refresh-\d|sb_publishable/.test(line)));
  return { result, logs, calls: mock.calls };
}

test("validates the staging URL, project ID and publishable key without connecting", () => {
  assert.equal(parseStagingConfig(config()), fakeKey);
  assert.throws(() => parseStagingConfig(config("sb_secret_dummy")), /clave publicable/);
  assert.throws(() => parseStagingConfig(config(fakeKey, "https://example.invalid")), /staging/);
  assert.throws(
    () =>
      parseStagingConfig(
        config().replace(
          `VITE_SUPABASE_PUBLISHABLE_KEY=${fakeKey}`,
          "VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_other",
        ),
      ),
    /misma clave/,
  );
});

test("completes all checks while OpenAPI is unavailable and never sends writes to the Data API", async () => {
  const { result, calls } = await verify();
  assert.deepEqual(result, { passed: 19, failed: 0, skipped: 3 });
  assert.equal(calls.filter(([method]) => method === "POST").length, 10);
});

test("detects cross-patient disclosure and closes all test sessions", async () => {
  const { result, logs } = await verify({ leak: true });
  assert.equal(result.failed, 1);
  assert.ok(logs.some((line) => line.startsWith("FALLO | Paciente 1")));
});

test("checks advertised writing when OpenAPI is available", async () => {
  assert.deepEqual((await verify({ metadata: true })).result, {
    passed: 22,
    failed: 0,
    skipped: 0,
  });
  const { result, logs } = await verify({ metadata: true, writableRoles: true });
  assert.equal(result.failed, 3);
  assert.ok(logs.some((line) => line.includes("anuncia escritura directa en /user_roles")));
});

test("a refresh token that still works fails the logout check", async () => {
  const { result, logs } = await verify({ refreshed: true });
  assert.equal(result.failed, 3);
  assert.ok(logs.some((line) => line.includes("No se confirmó el rechazo del refresh token")));
});

test("fails when a visitor or a staff session gains access to a protected resource", async () => {
  const { result, logs } = await verify({ visitorLeak: true, privateLeak: true });
  assert.equal(result.failed, 2);
  assert.ok(logs.some((line) => line.startsWith("FALLO | Visitante")));
  assert.ok(logs.some((line) => line.includes("Funcionario · funciones privadas")));
});
