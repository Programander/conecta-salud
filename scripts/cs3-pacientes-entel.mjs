import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Exclusivo del escenario local con cuentas, RUT y contactos ficticios de la plantilla.
const directorio = join(tmpdir(), "conecta-salud-academica");
const archivo = join(directorio, "accesos-entel.json");
const { operador } = JSON.parse(readFileSync(join(directorio, "accesos-demo.json"), "utf8"));
const instalado = join(
  process.env.LOCALAPPDATA,
  "Programs",
  "DockerDesktop",
  "resources",
  "bin",
  "docker.exe",
);
const docker = existsSync(instalado) ? instalado : "docker";
const engine = ["-H", "npipe:////./pipe/dockerDesktopLinuxEngine"];
const db = "conecta-salud-academica-db-1";
function verificar(args, esperado) {
  if (execFileSync(docker, [...engine, ...args], { encoding: "utf8" }).trim() !== esperado)
    throw Error("Laboratorio local no verificado");
}
verificar(
  ["inspect", "--format", "{{range .Mounts}}{{.Name}}{{end}}", db],
  "conecta-salud-academica_datos_v2",
);
verificar(["port", "conecta-salud-academica-auth-1", "9999/tcp"], "127.0.0.1:57425");
function uuid(id) {
  if (!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)) throw Error("Cuenta inválida");
  return "'" + id + "'::uuid";
}
const accesos = existsSync(archivo) ? JSON.parse(readFileSync(archivo, "utf8")) : {};
const ingreso = process.argv.slice(2);
let seleccion = ["1-9", "2-7"];
if (ingreso.length) {
  const [accion, valor] = ingreso;
  if (
    ingreso.length !== 2 ||
    accion !== "--acreditar" ||
    !/^([1-9][0-9]{0,7})-[0-9K]$/i.test(valor)
  )
    throw Error("Uso: --acreditar RUT normalizado de la identidad ficticia verificada");
  const rut = valor.toUpperCase();
  const presente = execFileSync(
    docker,
    [
      ...engine,
      "exec",
      db,
      "psql",
      "-XqAt",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-c",
      "select exists(select from cs3_private.padron_entel where rut=cs3_private.rut_normalizado('" +
        rut +
        "'))",
    ],
    { encoding: "utf8" },
  ).trim();
  if (presente !== "t")
    throw Error("Se requiere un registro válido importado antes de la acreditación.");
  seleccion = [rut];
}
for (const rut of seleccion) {
  const email = "rut-" + rut.toLowerCase() + "@example.test";
  if (!accesos[rut]) {
    const password = randomUUID() + randomUUID();
    const respuesta = await fetch("http://127.0.0.1:57425/signup", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const alta = await respuesta.json();
    if (!respuesta.ok || !alta.access_token || alta.user.email !== email)
      throw Error("Recupere los accesos privados del laboratorio antes de reutilizar el alias.");
    accesos[rut] = { email, password, id: alta.user.id };
    writeFileSync(archivo, JSON.stringify(accesos), { mode: 0o600 });
  }
  const cuenta = accesos[rut];
  const sesion = await fetch("http://127.0.0.1:57425/token?grant_type=password", {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: cuenta.password }),
  });
  if (!sesion.ok || (await sesion.json()).user.id !== cuenta.id)
    throw Error("La cuenta sintética no pudo verificarse.");
  // Una importación previa y un alta previa deben converger en la misma identidad.
  execFileSync(
    docker,
    [
      ...engine,
      "exec",
      "-i",
      db,
      "psql",
      "-XqAt",
      "--single-transaction",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-f",
      "-",
    ],
    {
      stdio: ["pipe", "ignore", "inherit"],
      input: `select pg_advisory_xact_lock(307016);
 do $$ declare identidad uuid; begin
 select paciente into identidad from cs3_private.padron_entel where rut='${rut}';
 if identidad is null then insert into cs3_private.identidades_paciente(referencia_institucional) values('entel_'||gen_random_uuid()) returning id into identidad;
 insert into cs3_private.padron_entel values('${rut}',identidad); end if;
 perform cs3_private.registrar_vinculo(${uuid(operador)},${uuid(cuenta.id)},identidad,'verificado'); end $$;`,
    },
  );
}
console.log("Cuentas de la plantilla acreditadas. Accesos disponibles únicamente en " + archivo);
