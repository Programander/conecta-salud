import { execFileSync } from "node:child_process";
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { request } from "node:https";
import { lookup } from "node:dns";
import { isIP, createServer } from "node:net";

const docker = join(
  process.env.LOCALAPPDATA,
  "Programs",
  "DockerDesktop",
  "resources",
  "bin",
  "docker.exe",
);
const db = "conecta-salud-academica-db-1";
function orden(args, input) {
  try {
    return execFileSync(docker, ["-H", "npipe:////./pipe/dockerDesktopLinuxEngine", ...args], {
      input,
      encoding: "utf8",
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 15000,
    }).trim();
  } catch {
    throw Error("Laboratorio local no disponible");
  }
}
function sql(s) {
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
      "postgres",
      "-d",
      "postgres",
      "-f",
      "-",
    ],
    s,
  );
}
if (
  orden(["inspect", "--format", "{{range .Mounts}}{{.Name}}{{end}}", db]) !==
  "conecta-salud-academica_datos_v2"
)
  throw Error("Volumen no autorizado");
// Un solo planificador local. La cola conserva su estado al reiniciar el proceso.
const unico = createServer((socket) => socket.end());
unico.on("error", () => process.exit(1));
await new Promise((ok) => unico.listen(5184, "127.0.0.1", ok));
const archivo = join(
  process.env.LOCALAPPDATA,
  "ConectaSalud",
  "LaboratorioAcademico",
  "Push",
  "vapid-cs3.pem",
);
let pem;
try {
  pem = readFileSync(archivo);
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  const par = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  pem = par.privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(archivo, pem, { flag: "wx", mode: 0o600 });
}
const privada = createPrivateKey(pem),
  jwk = createPublicKey(privada).export({ format: "jwk" });
const publica = Buffer.concat([
  Buffer.from([4]),
  Buffer.from(jwk.x, "base64url"),
  Buffer.from(jwk.y, "base64url"),
]).toString("base64url");
sql(
  "insert into cs3_private.vapid_publica values(true,'" +
    publica +
    "') on conflict(unica) do update set clave=excluded.clave",
);
const codificar = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function enviar(endpoint) {
  const u = new URL(endpoint);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    u.hash ||
    u.href !== endpoint ||
    endpoint.length > 1800
  )
    throw Error("Destino inválido");
  const destino =
    (u.hostname === "fcm.googleapis.com" && /^\/(?:fcm\/send|wp)\/[\w:%~=-]+$/.test(u.pathname)) ||
    (/^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname) &&
      /^\/w\/[\w%=:/+~-]*$/.test(u.pathname) &&
      (!u.search || /^\?token=[\w%=:/+~-]+$/.test(u.search))) ||
    (u.hostname === "web.push.apple.com" && /^\/[\w-]+$/.test(u.pathname)) ||
    (u.hostname === "updates.push.services.mozilla.com" &&
      /^\/wpush\/v[12]\/[\w-]+$/.test(u.pathname));
  if (!destino || (u.search && !u.hostname.endsWith(".notify.windows.com")))
    throw Error("Proveedor no autorizado");
  const jwt =
    codificar({ typ: "JWT", alg: "ES256" }) +
    "." +
    codificar({
      aud: u.origin,
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: "mailto:demo@example.test",
    });
  const firma = sign("sha256", Buffer.from(jwt), {
    key: privada,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return new Promise((ok, no) => {
    const req = request(
      u,
      {
        method: "POST",
        family: 4,
        autoSelectFamily: false,
        agent: false,
        signal: AbortSignal.timeout(9000),
        lookup(host, options, cb) {
          lookup(host, { family: 4 }, (err, ip) => {
            if (
              err ||
              !isIP(ip) ||
              /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])|198\.(18|19)|2(2[4-9]|[3-5]\d))\./.test(
                ip,
              )
            )
              return cb(Error("Resolución no permitida"));
            cb(null, ip, 4);
          });
        },
        headers: {
          Authorization: "vapid t=" + jwt + "." + firma + ", k=" + publica,
          TTL: "300",
          "Content-Length": "0",
        },
      },
      (res) => {
        res.resume();
        ok(res.statusCode);
      },
    );
    req.on("error", no);
    req.end();
  });
}
async function ciclo() {
  sql(
    "select cs3_private.programar(); update cs3_private.cola_push q set estado='invalidada' where estado in ('pendiente','en envio') and not exists(select from cs3_private.envios_vigentes v where v.id=q.id)",
  );
  for (let i = 0; i < 4; i++) {
    const id = sql(
      "with elegido as (select q.id from cs3_private.cola_push q join cs3_private.envios_vigentes v using(id) where q.estado in ('pendiente','en envio') and q.intentos<3 and q.proximo<=now() and (select count(*) from cs3_private.cola_push h where h.dispositivo=q.dispositivo and h.estado='aceptada' and h.proximo>now()-interval '1 hour')<5 order by q.creado limit 1 for update of q skip locked) update cs3_private.cola_push q set estado='en envio',intentos=intentos+1,proximo=now()+interval '2 minutes' from elegido where q.id=elegido.id returning q.id",
    );
    if (!id) break;
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Identificador inválido");
    const destino = sql("select endpoint from cs3_private.envios_vigentes where id='" + id + "'");
    if (!destino) continue;
    let status = 0;
    try {
      status = await enviar(destino);
    } catch {
      /* El endpoint nunca se registra. */
    }
    const expirada = [404, 410].includes(status),
      aceptada = status >= 200 && status < 300;
    const transitoria = !status || status === 429 || status >= 500;
    sql(
      (expirada
        ? "update cs3_private.dispositivos set activo=false where id=(select dispositivo from cs3_private.cola_push where id='" +
          id +
          "');"
        : "") +
        "update cs3_private.cola_push set estado=" +
        (aceptada
          ? "'aceptada'"
          : transitoria
            ? "case when intentos<3 then 'pendiente' else 'fallida' end"
            : "'rechazada'") +
        ",proximo=now()+" +
        (aceptada ? "interval '0 seconds'" : "intentos*interval '2 minutes'") +
        " where id='" +
        id +
        "' and estado='en envio'",
    );
  }
}
for (;;) {
  try {
    await ciclo();
  } catch {
    console.error("Ciclo local incompleto. Se reintentará.");
  }
  await esperar(30000);
}
