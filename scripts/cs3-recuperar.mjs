import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
const correo = process.argv[2] ?? "";
if (!/^[a-z0-9][a-z0-9._-]{1,60}@example\.test$/.test(correo))
  throw Error("Se requiere un correo sintético del laboratorio.");
const docker = join(
  process.env.LOCALAPPDATA,
  "Programs",
  "DockerDesktop",
  "resources",
  "bin",
  "docker.exe",
);
const argumentos = ["-H", "npipe:////./pipe/dockerDesktopLinuxEngine"];
const puerto = execFileSync(
  docker,
  [...argumentos, "port", "conecta-salud-academica-auth-1", "9999/tcp"],
  { encoding: "utf8" },
).trim();
if (puerto !== "127.0.0.1:57425") throw Error("Servicio Auth local no verificado");
const rutas = [
  join(tmpdir(), "conecta-salud-academica", "laboratorio.env"),
  join(process.env.LOCALAPPDATA, "ConectaSalud", "LaboratorioAcademico", "laboratorio-recuperado.env"),
];
const ruta = rutas.find(existsSync);
if (!ruta) throw Error("Configuración privada no disponible");
const clave = readFileSync(ruta, "utf8").match(/^CS3_JWT_SECRET=([a-f0-9]{64})\r?$/m)?.[1];
if (!clave) throw Error("Configuración local incompatible");
const codificar = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt =
  codificar({ alg: "HS256", typ: "JWT" }) +
  "." +
  codificar({
    role: "service_role",
    aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 30,
  });
const respuesta = await fetch("http://127.0.0.1:57425/admin/generate_link", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization:
      "Bearer " + jwt + "." + createHmac("sha256", clave).update(jwt).digest("base64url"),
  },
  redirect: "error",
  body: JSON.stringify({ type: "recovery", email: correo }),
});
if (!respuesta.ok) throw Error("Auth no emitió un código para esa cuenta sintética.");
const { email_otp } = await respuesta.json();
if (!/^\d{6,10}$/.test(email_otp)) throw Error("Auth no devolvió un código válido.");
// Destinado exclusivamente a la consola del operador que comprobó la identidad.
process.stdout.write(email_otp + "\n");
