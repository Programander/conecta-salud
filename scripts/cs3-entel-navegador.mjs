import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";

const origen = "http://127.0.0.1:5297",
  dir = join(tmpdir(), "conecta-salud-academica", "evidencias");
mkdirSync(dir, { recursive: true });
const fixtures = join(tmpdir(), "conecta-salud-academica");
const { cuentas } = JSON.parse(readFileSync(join(fixtures, "accesos-demo.json"), "utf8"));
const paciente = JSON.parse(readFileSync(join(fixtures, "accesos-entel.json"), "utf8"))["1-9"];
const sufijo = randomUUID().slice(0, 6);
const ref = "SIM-ENTEL-A1-" + sufijo;
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: [
    "--disable-sync",
    "--disable-background-networking",
    "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ],
});
async function pagina(ruta) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    timezoneId: "America/Santiago",
    locale: "es-CL",
  });
  const p = await context.newPage();
  p.setDefaultTimeout(18000);
  p.on("dialog", (d) => d.accept());
  await p.goto(origen + ruta);
  return p;
}
const btn = (p, t) => p.getByRole("button", { name: t, exact: true });
async function entrar(p, cred, rut) {
  await p.locator(rut ? "input[name=rut]" : "input[name=correo]").fill(rut ?? cred.email);
  await p.locator("input[name=clave]").fill(cred.password);
  await btn(p, "Iniciar sesión").click();
  await btn(p, "Cerrar sesión").waitFor();
}
try {
  const some = await pagina("/cs3/some");
  await entrar(some, cuentas["some-b"]);
  await btn(some, "Carga de pacientes").click();
  const archivo = some.locator("input[type=file]");
  await archivo.setInputFiles({
    name: "invalido.xlsx",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("no es Excel"),
  });
  await some.getByRole("alert").filter({ hasText: "XLSX legible" }).waitFor();
  // El libro se descarga de la plataforma. Solo la copia sintética en memoria cambia para poder repetir la prueba.
  const respuesta = await some.request.get(origen + "/plantilla-entel-ficticia.xlsx");
  assert.equal(respuesta.status(), 200);
  const partes = unzipSync(await respuesta.body()),
    hoja = "xl/worksheets/sheet1.xml";
  const fecha = (delta) => new Date(Date.now() + delta * 86400000).toISOString().slice(0, 10);
  partes[hoja] = strToU8(
    strFromU8(partes[hoja])
      .replaceAll(/SIM-ENTEL-([AB][12])/g, "SIM-ENTEL-$1-" + sufijo)
      .replace("2027-01-18", fecha(10))
      .replace("2027-01-25", fecha(12))
      .replace("2027-01-20", fecha(11)),
  );
  await archivo.setInputFiles({
    name: "citas-ficticias.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(zipSync(partes)),
  });
  await btn(some, "Validar filas").click();
  await some.getByText("Resultado de validación", { exact: true }).waitFor();
  await some
    .getByRole("heading", { name: "Carga de pacientes" })
    .locator("..")
    .screenshot({ path: join(dir, "01-carga-validada.png") });
  await btn(some, "Confirmar importación").click();
  await some.getByText("Importación registrada", { exact: true }).waitFor();
  const p = await pagina("/cs3/paciente");
  await p.getByLabel("RUT del paciente").fill("1-9");
  await p.locator("form").screenshot({ path: join(dir, "02-acceso-rut.png") });
  for (const rut of ["1-9", "6-K"]) {
    await p.locator("input[name=rut]").fill(rut);
    await p.locator("input[name=clave]").fill(randomUUID());
    await btn(p, "Iniciar sesión").click();
    await p.getByText("No se pudo verificar el acceso.", { exact: true }).waitFor();
  }
  await entrar(p, paciente, "1-9");
  await btn(p, "Mis citas").click();
  const tarjeta = p
    .locator("article")
    .filter({ hasText: ref })
    .filter({ has: p.locator("select[name=motivo]") })
    .last();
  const enviar = btn(tarjeta, "Enviar aviso de inasistencia");
  assert.equal(await enviar.isDisabled(), true);
  await tarjeta.locator("select").selectOption("transporte");
  await tarjeta.screenshot({ path: join(dir, "03-seleccion-motivo.png") });
  await enviar.click();
  await p
    .getByText("Solicitud recibida. La cita sigue vigente hasta la cancelación oficial.", {
      exact: true,
    })
    .waitFor();
  const segunda = p
    .locator("article")
    .filter({ hasText: "SIM-ENTEL-A2-" + sufijo })
    .filter({ has: p.locator("select[name=motivo]") })
    .last();
  await segunda.locator("select").selectOption("laboral");
  await btn(segunda, "Enviar aviso de inasistencia").click();
  await segunda.locator("select").waitFor({ state: "detached" });
  await some.bringToFront();
  await some.reload();
  await btn(some, "Avisos de inasistencia").click();
  const aviso = some
    .locator("article")
    .filter({ has: some.getByRole("heading", { name: new RegExp(ref) }) })
    .last();
  await aviso.waitFor();
  const api = await p.evaluate(async (ref) => {
    const sesion = JSON.parse(sessionStorage.getItem("cs3-academica"));
    const r = await fetch("http://127.0.0.1:57421/rpc/mis_confirmaciones_entel", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + sesion.access_token,
        "Content-Profile": "cs3_api",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    return (await r.json()).find((x) => x.referencia === ref).cita;
  }, ref);
  const gestion = some.locator('[data-cita="' + api + '"]');
  await btn(gestion, "Tomar solicitud").click();
  await aviso.getByText(/Estado · en revision/).waitFor();
  await btn(gestion, "Cerrar sin cancelación").click();
  await aviso.getByText("Resultado · cerrada sin cancelacion").waitFor();
  await aviso.screenshot({ path: join(dir, "04-revision-some.png") });
  const cae = await pagina("/cs3/cae");
  await entrar(cae, cuentas.jefatura);
  await cae.getByRole("combobox").first().selectOption({ label: "Traumatología" });
  await cae.getByLabel("Desde", { exact: true }).fill(fecha(8));
  await cae.getByLabel("Hasta", { exact: true }).fill(fecha(12));
  const panel = cae
    .getByRole("heading", { name: "Avisos de inasistencia · simulación" })
    .locator("..");
  await panel.getByText("Pareto · avisos y porcentaje acumulado").waitFor();
  await cae.waitForTimeout(900);
  await panel.screenshot({ path: join(dir, "05-estadisticas-cae.png") });
  const portada = await pagina("/");
  await portada.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await portada.reload();
  await portada.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cache = await portada.evaluate(async () => {
    const c = await caches.open(
      (await caches.keys()).find((k) => k.startsWith("conecta-salud-pwa-publica-")),
    );
    return (await c.keys()).map((r) => new URL(r.url).pathname);
  });
  assert.ok(cache.length > 0 && cache.every((x) => x.startsWith("/pwa/")));
  await portada.context().setOffline(true);
  const offline = await portada.goto(origen + "/cs3/paciente");
  assert.equal(offline.status(), 503);
  await portada
    .getByText(/Sin conexión/i)
    .first()
    .waitFor();
  console.log(
    "OK Edge: archivo inválido, plantilla descargada, importación, acceso RUT, motivo obligatorio, revisión SOME, Pareto CAE y navegación offline sin datos privados.",
  );
} finally {
  await browser.close();
}
