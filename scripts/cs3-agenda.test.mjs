import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as pausa } from "node:timers/promises";
const { cuentas } = JSON.parse(
  readFileSync(join(tmpdir(), "conecta-salud-academica", "accesos-agenda.json"), "utf8"),
);
const tokens = {};
for (const rol of ["paciente-a", "paciente-b", "some", "some-b", "jefatura"]) {
  const { email, password } = cuentas[rol];
  const r = await fetch("http://127.0.0.1:57425/token?grant_type=password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200);
  tokens[rol] = (await r.json()).access_token;
}
async function rpc(rol, fn, args = {}, status = 200) {
  const r = await fetch("http://127.0.0.1:57421/rpc/" + fn, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + tokens[rol],
      "Content-Type": "application/json",
      "Content-Profile": "cs3_api",
      "Accept-Profile": "cs3_api",
    },
    body: JSON.stringify(args),
  });
  assert.ok(
    status === 200 ? [200, 204].includes(r.status) : r.status === status,
    fn + " HTTP " + r.status,
  );
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const a = "paciente-a",
  b = "paciente-b",
  some = "some",
  otro = "some-b",
  s = (await rpc(a, "especialidades_validacion"))[0];
const instante = new Date(Math.ceil((Date.now() + 7200000 + 45000) / 60000) * 60000);
const local = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
  .format(instante)
  .split(" ");
const nuevo = () => ({
  _id: randomUUID(),
  _revision: 0,
  _especialidad: s.nombre,
  _profesional: "",
  _fecha: local[0],
  _hora: local[1],
  _lugar: "Sala prueba " + randomUUID().slice(0, 6),
  _avisos: [2],
});
const timer = nuevo();
await rpc(a, "guardar_personal", timer);
const fila = nuevo();
await rpc(a, "guardar_personal", fila);
const mi = () => rpc(a, "mi_agenda");
assert.ok((await mi()).some((p) => p.id === fila._id));
assert.ok(!(await rpc(b, "mi_agenda")).some((p) => p.id === fila._id));
await rpc(b, "eliminar_personal", { _id: fila._id, _revision: 1 }, 409);
await rpc(a, "guardar_personal", { ...fila, _revision: 1 });
await rpc(a, "guardar_personal", { ...fila, _revision: 1 }, 409);
await rpc(
  a,
  "solicitar_cancelacion",
  { _cita: fila._id, _revision: 1, _operacion: randomUUID(), _motivo: "otro" },
  403,
);
const solicitar = (rev) =>
  rpc(a, "solicitar_validacion", { _id: fila._id, _revision: rev, _ambito: s.id });
await solicitar(2);
await solicitar(2);
const bandeja = () => rpc(some, "validaciones_some", { _ambito: s.id });
let seleccion = (await bandeja()).filter((v) => v.original.lugar === fila._lugar);
assert.equal(seleccion.length, 1);
await rpc(otro, "validaciones_some", { _ambito: s.id }, 403);
const resolver = (id, decision, referencia = null, rol = some, status = 200) =>
  rpc(
    rol,
    "resolver_validacion",
    { _id: id, _decision: decision, _motivo: "Revisión de prueba", _referencia: referencia },
    status,
  );
await resolver(seleccion[0].id, "correccion", null, otro, 403);
await resolver(seleccion[0].id, "correccion");
await rpc(a, "guardar_personal", { ...fila, _revision: 2 });
await solicitar(3);
const pendiente = (await bandeja()).find(
  (v) => v.estado === "pendiente" && v.original.lugar === fila._lugar,
);
const dir = await rpc(some, "destinatarios", { _especialidad: s.id });
const referencia = "ref_" + randomUUID();
async function oficial(nombre, ref) {
  return rpc(some, "registrar_citacion", {
    _paciente: dir.find((p) => p.nombre === nombre).id,
    _especialidad: s.id,
    _fuente: "oficial_simulado",
    _ambito: s.id,
    _referencia: ref,
    _inicio: instante,
    _confirmada: new Date(Date.now() - 60000),
    _establecimiento: fila._lugar,
  });
}
const ajena = referencia + "_b";
await oficial("Paciente B", ajena);
await resolver(pendiente.id, "aprobada", ajena, some, 409);
const id = await oficial("Paciente A", referencia);
await resolver(pendiente.id, "aprobada", referencia);
assert.ok(!(await mi()).some((p) => p.id === fila._id));
assert.equal((await rpc(a, "mis_citaciones")).filter((c) => c.id === id).length, 1);
await resolver(pendiente.id, "aprobada", referencia, some, 409);
console.log(
  "OK Agenda persistente, revisión, separación, validación, identidad y vinculación única a citación existente.",
);
const t = nuevo();
await rpc(a, "guardar_personal", t);
await rpc(a, "solicitar_validacion", { _id: t._id, _revision: 1, _ambito: s.id });
const v = (await bandeja()).find((v) => v.original.lugar === t._lugar);
await resolver(v.id, "rechazada");
await rpc(a, "eliminar_personal", { _id: t._id, _revision: 1 });
const antes = await rpc(a, "horas_preferidas");
await rpc(a, "horas_preferidas", { _horas: [24, 2] });
assert.deepEqual(await rpc(a, "horas_preferidas"), [24, 2]);
await rpc(a, "horas_preferidas", { _horas: antes });
console.log("OK Rechazo, eliminación lógica y preferencias por cuenta.");
// El paciente no consulta el portal hasta después de la ejecución del planificador.
await pausa(Math.max(0, instante.getTime() - 7200000 - Date.now()) + 43000);
const mensajes = () => rpc(a, "bandeja_agenda");
assert.ok(
  (await mensajes()).some(
    (n) =>
      n.mensaje.includes("Recordatorio personal") &&
      Math.abs(Date.parse(n.creada_en) - (instante.getTime() - 7200000)) < 1000,
  ),
);
await rpc(a, "eliminar_personal", { _id: timer._id, _revision: 1 });
assert.ok(
  !(await mensajes()).some(
    (n) =>
      n.mensaje.includes("Recordatorio personal") &&
      Math.abs(Date.parse(n.creada_en) - (instante.getTime() - 7200000)) < 1000,
  ),
);
console.log(
  "OK Recordatorio materializado por el servidor sin abrir el portal y retirado al eliminar la cita.",
);

const docker = join(
  process.env.LOCALAPPDATA,
  "Programs",
  "DockerDesktop",
  "resources",
  "bin",
  "docker.exe",
);
const motor = ["-H", "npipe:////./pipe/dockerDesktopLinuxEngine"];
const contenedor = "conecta-salud-academica-db-1";
const volumen = execFileSync(
  docker,
  [...motor, "inspect", "--format", "{{range .Mounts}}{{.Name}}{{end}}", contenedor],
  { encoding: "utf8" },
).trim();
assert.equal(volumen, "conecta-salud-academica_datos_v2");
function sembrar(sql) {
  execFileSync(
    docker,
    [
      ...motor,
      "exec",
      "-i",
      contenedor,
      "psql",
      "-Xq",
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-f",
      "-",
    ],
    { input: sql, stdio: ["pipe", "pipe", "pipe"] },
  );
}
const ambitoAlta = randomUUID();
const especialidadAlta = "Prueba de alta " + ambitoAlta.slice(0, 8);
const cuentaSome = cuentas.some.id;
assert.match(cuentaSome, /^[0-9a-f-]{36}$/);
const correo = "alta-" + randomUUID().slice(0, 8) + "@example.test";
const alta = await fetch("http://127.0.0.1:57425/signup", {
  method: "POST",
  redirect: "error",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: correo, password: randomUUID() }),
});
assert.ok(alta.ok);
tokens.alta = (await alta.json()).access_token;
sembrar(
  "insert into cs3_private.especialidades(id,codigo,nombre) values('" +
    ambitoAlta +
    "','qa_" +
    ambitoAlta +
    "','" +
    especialidadAlta +
    "');" +
    "insert into cs3_private.permisos(funcionario_id,rol,especialidad_id) select id,'some','" +
    ambitoAlta +
    "' from cs3_private.funcionarios where cuenta_id='" +
    cuentaSome +
    "';" +
    "insert into cs3_private.rutas_validacion(nombre,ambito) values('" +
    especialidadAlta +
    "','" +
    ambitoAlta +
    "')",
);
try {
  const personal = { ...nuevo(), _especialidad: especialidadAlta, _avisos: [] };
  assert.ok((await rpc("alta", "especialidades_validacion")).some((e) => e.id === ambitoAlta));
  await rpc("alta", "guardar_personal", personal);
  await rpc("alta", "solicitar_validacion", {
    _id: personal._id,
    _revision: 1,
    _ambito: ambitoAlta,
  });
  const [recibida] = await rpc(some, "validaciones_some", { _ambito: ambitoAlta });
  assert.equal(recibida.original.lugar, personal._lugar);
  const decision = {
    _id: recibida.id,
    _decision: "aprobada",
    _motivo: "Control administrativo sintético",
    _referencia: "alta_" + randomUUID(),
    _crear: true,
    _confirmada: new Date(Date.now() - 60000),
  };
  await rpc(otro, "validaciones_some", { _ambito: ambitoAlta }, 403);
  await rpc(some, "resolver_validacion", decision, 403);
  assert.equal((await rpc("alta", "mis_citaciones")).length, 0);
  for (let i = 0; i < 2; i++)
    execFileSync(
      process.execPath,
      ["scripts/cs3-escenario.mjs", docker, "--acreditar", correo, "--agenda"],
      { stdio: "pipe" },
    );
  await rpc(some, "resolver_validacion", decision);
  assert.equal((await rpc("alta", "mis_citaciones")).length, 1);
  assert.equal((await rpc("alta", "mi_agenda")).length, 0);
  console.log(
    "OK Alta independiente: presentación previa, rechazo de aprobación sin acreditar, acreditación repetible y vinculación única posterior.",
  );
} finally {
  sembrar("update cs3_private.especialidades set activa=false where id='" + ambitoAlta + "'");
}
