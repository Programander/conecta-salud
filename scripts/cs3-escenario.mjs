import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const docker = process.argv[2];
const destino = join(
  tmpdir(),
  "conecta-salud-academica",
  process.argv.includes("--agenda")
    ? "accesos-agenda.json"
    : process.argv.includes("--pruebas")
      ? "accesos-pruebas.json"
      : "accesos-demo.json",
);
const equipo = ["paciente-a", "paciente-b", "paciente-c", "some", "some-b", "jefatura"];
const engine = ["-H", "npipe:////./pipe/dockerDesktopLinuxEngine"];
const db = "conecta-salud-academica-db-1";
function orden(args, input) {
  return execFileSync(docker, [...engine, ...args], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}
function sql(input, rol = "postgres") {
  return orden(
    [
      "exec",
      "-i",
      db,
      "psql",
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      "-U",
      rol,
      "-d",
      "postgres",
      "-f",
      "-",
    ],
    input,
  );
}
if (
  orden(["inspect", "--format", "{{range .Mounts}}{{.Name}}{{end}}", db]) !==
    "conecta-salud-academica_datos_v2" ||
  orden(["port", "conecta-salud-academica-auth-1", "9999/tcp"]) !== "127.0.0.1:57425" ||
  orden(["port", "conecta-salud-academica-rest-1", "3000/tcp"]) !== "127.0.0.1:57421" ||
  sql("select count(*) from cs3_local.migraciones;") !==
    String(
      readdirSync(new URL("../supabase/conecta-salud-3.0/migrations/", import.meta.url)).filter(
        (f) => f.endsWith(".sql"),
      ).length,
    )
)
  throw Error("Laboratorio 3.0 no verificado");
function publicarRutas(cuentas) {
  if (process.argv.includes("--pruebas") || process.argv.includes("--agenda")) return;
  sql(
    "insert into cs3_private.rutas_validacion(nombre,ambito) select e.nombre,e.id from cs3_private.especialidades e join cs3_private.permisos p on p.especialidad_id=e.id join cs3_private.funcionarios f on f.id=p.funcionario_id where e.activa and p.rol='some' and p.revocado_en is null and f.cuenta_id in (" +
      uid(cuentas.some.id) +
      "," +
      uid(cuentas["some-b"].id) +
      ") on conflict(nombre) do update set ambito=excluded.ambito where cs3_private.rutas_validacion.ambito<>excluded.ambito;",
  );
}
if (process.argv[3] === "--acreditar") {
  const correo = process.argv[4] ?? "";
  if (!/^[a-z0-9][a-z0-9._-]{1,60}@example\.test$/.test(correo))
    throw Error("Use un correo sintético @example.test.");
  const { operador, cuentas: perfiles } = JSON.parse(readFileSync(destino, "utf8"));
  // El bloqueo de la cuenta mantiene una única identidad incluso con dos acreditaciones simultáneas.
  sql(
    `
    select id as usuario from auth.users
      where email='${correo}' and email_confirmed_at is not null for update \\gset
    select coalesce(v.paciente_id,gen_random_uuid()) as identidad, v.paciente_id is null as es_nueva
      from (select :'usuario'::uuid as cuenta) u left join cs3_private.vinculos v
      on v.cuenta_id=u.cuenta and v.estado='verificado' \\gset
    insert into cs3_private.identidades_paciente(id,referencia_institucional)
      select :'identidad','alta_'||:'identidad' where :'es_nueva'::boolean;
    set local role cs3_provisionador;
    select cs3_private.registrar_vinculo(${uid(operador)},:'usuario',:'identidad','verificado');
    reset role;
    insert into cs3_private.destinatarios_lab(paciente_id,especialidad_id,etiqueta)
      select :'identidad',p.especialidad_id,'Alta sintética · ${correo.split("@")[0]}'
      from cs3_private.permisos p join cs3_private.funcionarios f on f.id=p.funcionario_id
      where :'es_nueva'::boolean and f.cuenta_id in (${uid(perfiles.some.id)},${uid(perfiles["some-b"].id)})
        and p.rol='some' and p.revocado_en is null on conflict do nothing;
    insert into cs3_private.destinatarios_lab(paciente_id,especialidad_id,etiqueta)
      select distinct :'identidad'::uuid,v.ambito,'Alta sintética · ${correo.split("@")[0]}'
      from cs3_private.validaciones v join cs3_private.personales p on p.id=v.personal
      where p.cuenta=:'usuario' and v.paciente is null and v.estado='pendiente' on conflict do nothing;
  `,
    "supabase_admin",
  );
  console.log("Identidad sintética acreditada para revisión SOME o canje individual.");
  process.exit(0);
}
if (existsSync(destino) && !process.argv.includes("--nuevo")) {
  publicarRutas(JSON.parse(readFileSync(destino, "utf8")).cuentas);
  console.log("Escenario existente. Accesos locales en " + destino);
  process.exit(0);
}
const generacion = randomUUID().slice(0, 8);
const cuentas = {};
const sesiones = {};
const especialidades = [randomUUID(), randomUUID()];
const pacientes = [randomUUID(), randomUUID(), randomUUID()];
const funcionario = randomUUID(),
  segundo = randomUUID(),
  jefe = randomUUID();
function uid(valor) {
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(valor))
    throw Error("Identificador inválido");
  return "'" + valor + "'";
}
for (const rol of [...equipo, "operador"]) {
  const email = rol + "-" + generacion + "@example.test",
    password = "Demo-" + randomUUID().slice(0, 13);
  const r = await fetch("http://127.0.0.1:57425/signup", {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw Error("Alta sintética fallida " + r.status);
  const data = await r.json();
  uid(data.user.id);
  cuentas[rol] = { email, password, id: data.user.id };
  sesiones[rol] = data.access_token;
}
let setup = "";
for (const [i, e] of especialidades.entries()) {
  setup +=
    "insert into cs3_private.especialidades(id,codigo,nombre) values(" +
    uid(e) +
    ",'lab_" +
    generacion +
    i +
    "','" +
    ["Medicina interna", "Traumatología"][i] +
    "');\n";
}
for (const [i, p] of pacientes.entries()) {
  const cuenta = cuentas[equipo[i]];
  setup +=
    "insert into cs3_private.identidades_paciente values(" +
    uid(p) +
    ",'lab_" +
    generacion +
    i +
    "');\n";
  setup +=
    "insert into cs3_private.destinatarios_lab values(" +
    uid(p) +
    "," +
    uid(especialidades[i === 2 ? 1 : 0]) +
    ",'Paciente " +
    ["A", "B", "C"][i] +
    "');\n";
  // Acreditación sintética exclusiva del operador SQL del laboratorio.
  setup +=
    "insert into cs3_private.vinculos(cuenta_id,paciente_id,estado) values(" +
    uid(cuenta.id) +
    "," +
    uid(p) +
    ",'verificado');\n";
}
for (const [id, rol, ambitos] of [
  [funcionario, "some", [0]],
  [segundo, "some-b", [1]],
  [jefe, "jefatura", [0, 1]],
]) {
  setup +=
    "insert into cs3_private.funcionarios values(" + uid(id) + "," + uid(cuentas[rol].id) + ");\n";
  for (const i of ambitos)
    setup +=
      "insert into cs3_private.permisos(funcionario_id,rol,especialidad_id) values(" +
      uid(id) +
      ",'" +
      (rol === "jefatura" ? "jefatura_cae" : "some") +
      "'," +
      uid(especialidades[i]) +
      ");\n";
}
const operador = cuentas.operador.id,
  admin = randomUUID(),
  alta = randomUUID();
setup += "insert into cs3_private.funcionarios values(" + uid(admin) + "," + uid(operador) + ");\n";
setup +=
  "insert into cs3_private.permisos(funcionario_id,rol) values(" +
  uid(admin) +
  ",'administracion_tecnica');\n";
setup +=
  "insert into cs3_private.identidades_paciente values(" +
  uid(alta) +
  ",'alta_" +
  generacion +
  "');\n";
setup +=
  "insert into cs3_private.destinatarios_lab values(" +
  uid(alta) +
  "," +
  uid(especialidades[0]) +
  ",'Registro nuevo');\n";
delete cuentas.operador;
sql(setup);
async function rpc(rol, nombre, body) {
  const r = await fetch("http://127.0.0.1:57421/rpc/" + nombre, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      "Content-Profile": "cs3_api",
      Authorization: "Bearer " + sesiones[rol],
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error(nombre + " " + r.status);
  return r.json();
}
for (const [i, horas] of [120, 36, 144, 168].entries()) {
  const ix = i % 3,
    staff = ix === 2 ? "some-b" : "some";
  const cita = await rpc(staff, "registrar_citacion", {
    _paciente: pacientes[ix],
    _especialidad: especialidades[ix === 2 ? 1 : 0],
    _fuente: "lab",
    _ambito: generacion,
    _referencia: "demo" + i,
    _inicio: new Date(Date.now() + horas * 3600000).toISOString(),
    _establecimiento: "Centro de simulación · Sala " + (i + 1),
    _confirmada: new Date(Date.now() - 3600000).toISOString(),
  });
  if (i < 3) {
    const token = await rpc(staff, "invitacion_some", { _cita: cita, _revision: 1 });
    await rpc(equipo[ix], "canjear", { _token: token });
  }
}
// Una generación nueva usa cuentas y ámbitos exclusivos. Las anteriores quedan fuera del recorrido.
writeFileSync(destino, JSON.stringify({ generacion, cuentas, operador, alta }, null, 2), {
  mode: 0o600,
});
publicarRutas(cuentas);
console.log("Escenario preparado. Accesos desechables en " + destino);
