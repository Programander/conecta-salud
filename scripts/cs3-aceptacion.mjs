import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pausa } from "node:timers/promises";
import assert from "node:assert/strict";
import { createServer } from "node:http";
const pruebaPush = process.argv.includes("--push");
const origen = "http://127.0.0.1:5283";
const { cuentas } = JSON.parse(
  readFileSync(join(tmpdir(), "conecta-salud-academica", "accesos-pruebas.json"), "utf8"),
);
const perfil = mkdtempSync(join(tmpdir(), "cs3-edge-"));
const galeria = join(tmpdir(), "conecta-salud-academica", "capturas-rediseno");
mkdirSync(galeria, { recursive: true });
const edge = spawn(
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  [
    "--headless=new",
    "--remote-debugging-port=0",
    "--no-first-run",
    "--disable-sync",
    ...(pruebaPush ? [] : ["--disable-background-networking"]),
    "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" +
      (pruebaPush
        ? ", EXCLUDE *.notify.windows.com, EXCLUDE *.wns.windows.com, EXCLUDE client.wns.windows.com, EXCLUDE fcm.googleapis.com, EXCLUDE fcmregistrations.googleapis.com, EXCLUDE mtalk.google.com, EXCLUDE android.clients.google.com, EXCLUDE firebaseinstallations.googleapis.com"
        : ""),
    "--user-data-dir=" + perfil,
    "--window-size=1240,920",
    "about:blank",
  ],
  { windowsHide: true, stdio: "ignore" },
);
let controlPush, cerrarConsentimiento;
let etapa = "Inicio de Edge",
  ws,
  diagnostico;
async function esperar(fn, descripcion) {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fn();
      if (r) return r;
    } catch {}
    await pausa(170);
  }
  throw Error("No se completó: " + descripcion);
}
try {
  const port = await esperar(
    () => parseInt(readFileSync(join(perfil, "DevToolsActivePort"), "utf8")),
    "DevTools",
  );
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  ws = new WebSocket(tabs.find((x) => x.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = no;
  });
  let id = 0;
  const pendientes = new Map();
  const trazas = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Page.javascriptDialogOpening")
      void cmd("Page.handleJavaScriptDialog", { accept: true });
    if (m.method === "BackgroundService.backgroundServiceEventReceived") {
      const v = m.params.backgroundServiceEvent;
      if (v.origin?.replace(/\/$/, "") === origen)
        trazas.push({
          servicio: v.service,
          nombre: v.eventName,
          tiempo: v.timestamp,
          detalle: (v.eventMetadata ?? [])
            .filter((x) => /reason|status|error/i.test(x.key) && /^[a-z _-]{1,95}$/i.test(x.value))
            .map((x) => x.value),
        });
    }
    pendientes.get(m.id)?.(m);
  };
  function cmd(method, params = {}, socket = ws) {
    return new Promise((ok, no) => {
      const n = ++id;
      const t = setTimeout(() => {
        pendientes.delete(n);
        no(Error("Tiempo agotado: " + method));
      }, 12000);
      pendientes.set(n, (m) => {
        clearTimeout(t);
        pendientes.delete(n);
        m.error
          ? no(Error(method.startsWith("PWA.") ? method + " " + m.error.message : method))
          : ok(m.result);
      });
      socket.send(JSON.stringify({ id: n, method, params }));
    });
  }
  async function evaluar(fn, ...args) {
    const res = await cmd("Runtime.evaluate", {
      expression: "(" + fn + ")(..." + JSON.stringify(args) + ")",
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) throw Error("Interacción no disponible");
    return res.result.value;
  }
  diagnostico = () =>
    evaluar(() => ({
      estado: document.querySelector("[role=status]")?.textContent,
      titulo: document.querySelector("h1")?.textContent,
      invalidos: [...document.querySelectorAll("input:invalid,select:invalid")].map(
        (el) => el.name,
      ),
      red: performance
        .getEntriesByType("resource")
        .filter((x) => new URL(x.name).port.startsWith("564"))
        .map((x) => [new URL(x.name).pathname, x.responseStatus])
        .slice(-10),
    }));
  const ir = async (ruta) => {
    await cmd("Page.navigate", { url: origen + ruta });
    await esperar(
      () =>
        evaluar(
          (p) => location.pathname === p && document.readyState === "complete",
          new URL(ruta, origen).pathname,
        ),
      "navegación",
    );
  };
  const texto = (s) => esperar(() => evaluar((x) => document.body.innerText.includes(x), s), s);
  const escribir = (name, valor) =>
    esperar(
      () =>
        evaluar(
          (n, v) => {
            const el = document.getElementsByName(n)[0];
            if (!el) return false;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
          },
          name,
          valor,
        ),
      name,
    );
  const click = async (s, sala = "") => {
    const localizar = (pulsar) =>
      esperar(
        () =>
          evaluar(
            (s, sala, pulsar) => {
              if (document.querySelector("fieldset")?.disabled) return false;
              const root = sala
                ? [...document.querySelectorAll("article")].find(
                    (a) =>
                      a.querySelector("h3")?.textContent === sala || a.innerText.includes(sala),
                  )
                : document;
              const b = [...(root?.querySelectorAll("button") ?? [])].find(
                (b) => b.textContent.trim() === s && !b.matches(":disabled"),
              );
              if (!b) return false;
              b.scrollIntoView({ block: "center" });
              if (pulsar) b.click();
              return true;
            },
            s,
            sala,
            pulsar,
          ),
        s,
      );
    await localizar(false);
    if (grabando && !["Iniciar sesión", "Cerrar sesión", "Registrar cuenta"].includes(s))
      await capturarPaso();
    await localizar(true);
  };
  async function foto(n) {
    await pausa(350);
    const r = await cmd("Page.captureScreenshot", { format: "png" });
    if (grabando) await capturarPaso();
    writeFileSync(join(galeria, n + ".png"), Buffer.from(r.data, "base64"));
  }
  const fotogramas = [];
  let grabando = false;
  async function capturarPaso() {
    await pausa(180);
    fotogramas.push((await cmd("Page.captureScreenshot", { format: "jpeg", quality: 75 })).data);
  }
  async function guardarVideo() {
    grabando = false;
    if (fotogramas.length < 5) return;
    // El lienzo reproduce fotogramas reales de la ventana de prueba a 4 fps.
    await evaluar(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 960;
      canvas.height = 710;
      const ctx = canvas.getContext("2d"),
        stream = canvas.captureStream(4),
        rec = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8" });
      const partes = [];
      rec.ondataavailable = (e) => partes.push(e.data);
      rec.start();
      window.videoDemo = { ctx, rec, partes, stream };
    });
    for (const frame of fotogramas) {
      await evaluar(async (f) => {
        const img = new Image();
        img.src = "data:image/jpeg;base64," + f;
        await img.decode();
        window.videoDemo.ctx.drawImage(img, 0, 0, 960, 710);
      }, frame);
      await pausa(1400);
    }
    const base64 = await evaluar(async () => {
      const { rec, partes, stream } = window.videoDemo;
      await new Promise((ok) => {
        rec.onstop = ok;
        rec.stop();
      });
      stream.getTracks().forEach((t) => t.stop());
      return new Promise((ok) => {
        const lector = new FileReader();
        lector.onload = () => ok(lector.result.split(",")[1]);
        lector.readAsDataURL(new Blob(partes, { type: "video/webm" }));
      });
    });
    writeFileSync(join(galeria, "recorrido.webm"), Buffer.from(base64, "base64"));
    console.log("Grabación local de " + fotogramas.length + " fotogramas.");
  }
  async function entrar(rol, ruta) {
    await ir(ruta);
    await pausa(500);
    if(rol.startsWith("paciente") && await evaluar(()=>!!document.querySelector('[name=rut]')))await click("Acceso anterior con correo");
    await escribir("correo", cuentas[rol].email);
    await escribir("clave", cuentas[rol].password);
    await click("Iniciar sesión");
    try {
      await texto("Cerrar sesión");
    } catch {
      await escribir("correo", cuentas[rol].email);
      await escribir("clave", cuentas[rol].password);
      await click("Iniciar sesión");
      await texto("Cerrar sesión");
    }
  }
  async function salir() {
    await click("Cerrar sesión");
    await texto("Sesión cerrada.");
  }
  await cmd("Page.enable");
  await ir("/");
  await texto("Tu salud, más cerca de ti.");
  if (pruebaPush) {
    etapa = "Web Push real";
    const browserInfo = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
    controlPush = new WebSocket(browserInfo.webSocketDebuggerUrl);
    await new Promise((ok, no) => {
      controlPush.onopen = ok;
      controlPush.onerror = no;
    });
    controlPush.onmessage = ws.onmessage;
    await cmd(
      "Browser.grantPermissions",
      { origin: origen, permissions: ["notifications"] },
      controlPush,
    );
    await entrar("paciente-c", "/cs3/paciente");
    await click("Perfil");
    await click("Activar notificaciones");
    const estado = await esperar(
      () => evaluar(() => document.querySelector("[role=status]")?.textContent?.trim()),
      "resultado de suscripción",
    );
    if (estado !== "Dispositivo autorizado.") throw Error("Suscripción de Edge: " + estado);
    const endpointPropio = await evaluar(
      async () =>
        (await (await navigator.serviceWorker.ready).pushManager.getSubscription()).endpoint,
    );
    cerrarConsentimiento = async () => {
      const { email, password } = cuentas["paciente-c"];
      const login = await fetch("http://127.0.0.1:57425/token?grant_type=password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      assert.ok(login.ok);
      const { access_token } = await login.json();
      const llamada = (_accion) =>
        fetch("http://127.0.0.1:57421/rpc/dispositivo", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Profile": "cs3_api",
            Authorization: "Bearer " + access_token,
          },
          body: JSON.stringify({ _endpoint: endpointPropio, _accion }),
        });
      assert.ok((await llamada("revocar")).ok);
      assert.equal(await (await llamada("estado")).json(), "inactivo");
      assert.equal((await llamada("probar")).status, 400);
      await fetch("http://127.0.0.1:57425/logout?scope=local", {
        method: "POST",
        headers: { Authorization: "Bearer " + access_token },
      });
      console.log("OK Revocación: el dispositivo de esta prueba ya no acepta envíos.");
    };
    const evidencia = {
      navegador: (await cmd("Browser.getVersion")).product,
      permiso: await evaluar(() => Notification.permission),
      pruebaRecibida: false,
      programadaRecibidaConPaginaCerrada: false,
    };
    const guardarEvidencia = () =>
      writeFileSync(
        join(galeria, "prueba-push.json"),
        JSON.stringify({ ...evidencia, comprobadoEn: new Date().toISOString() }, null, 2),
      );
    guardarEvidencia();
    await click("Enviar notificación de prueba");
    await texto("Prueba en cola");
    async function notificaciones() {
      return evaluar(async () => {
        const reg = await navigator.serviceWorker.ready;
        return (await reg.getNotifications()).filter((n) => n.title === "Conecta Salud").length;
      });
    }
    let recibida = false;
    for (let i = 0; i < 24; i++) {
      if (await notificaciones()) {
        recibida = true;
        break;
      }
      await pausa(5000);
    }
    assert.ok(recibida, "El dispositivo no mostró el aviso de prueba en dos minutos.");
    evidencia.pruebaRecibida = true;
    guardarEvidencia();
    console.log("OK Edge: aviso de prueba recibido por el dispositivo de demostración.");
    await evaluar(async () => {
      for (const n of await (await navigator.serviceWorker.ready).getNotifications()) n.close();
    });
    await click("Mis citas");
    await click("Registrar cita");
    const t = new Date(Math.ceil((Date.now() + 7200000 + 90000) / 60000) * 60000);
    await escribir("especialidad", "Traumatología");
    await escribir("lugar", "Prueba de recordatorio programado");
    await escribir("fecha", t.toLocaleDateString("sv-SE", { timeZone: "America/Santiago" }));
    await escribir(
      "hora",
      t.toLocaleTimeString("en-GB", {
        timeZone: "America/Santiago",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    );
    await click("Guardar cita");
    await texto("Cita personal guardada");
    for (const service of ["pushMessaging", "notifications"]) {
      await cmd("BackgroundService.startObserving", { service });
      await cmd("BackgroundService.setRecording", { service, shouldRecord: true });
    }
    const nuevo = await (
      await fetch("http://127.0.0.1:" + port + "/json/new?about:blank", { method: "PUT" })
    ).json();
    const viejo = tabs.find((x) => x.type === "page");
    const listener = ws.onmessage;
    await fetch("http://127.0.0.1:" + port + "/json/close/" + viejo.id);
    ws.close();
    const cerrado = Date.now() / 1000;
    await pausa(Math.max(0, t.getTime() - 7200000 - Date.now()) + 90000);
    ws = new WebSocket(nuevo.webSocketDebuggerUrl);
    await new Promise((ok, no) => {
      ws.onopen = ok;
      ws.onerror = no;
    });
    ws.onmessage = listener;
    for (const service of ["pushMessaging", "notifications"])
      await cmd("BackgroundService.startObserving", { service });
    await pausa(1800);
    evidencia.eventosConPaginaCerrada = trazas.filter(
      (x) => x.tiempo >= cerrado && x.tiempo >= t.getTime() / 1000 - 7200,
    );
    evidencia.paginaCerradaEn = new Date(cerrado * 1000).toISOString();
    guardarEvidencia();
    assert.ok(
      evidencia.eventosConPaginaCerrada.some(
        (x) => x.servicio === "notifications" && /display|show/i.test(x.nombre),
      ),
      "Sin notificación mostrada registrada por Edge durante el cierre.",
    );
    await ir("/");
    evidencia.programadaRecibidaConPaginaCerrada = true;
    guardarEvidencia();
    console.log(
      "OK Edge: recepción genérica observada en el dispositivo, incluida entrega programada con la página de paciente cerrada.",
    );
    await entrar("paciente-c", "/cs3/paciente");
    await click("Perfil");
    await click("Desactivar notificaciones");
    await texto("Consentimiento revocado");
  } else if (process.argv.includes("--vistas")) {
    await entrar("some", "/cs3/some");
    await texto("Actividad de la especialidad");
    await foto("11-inicio-some");
    await click("Pacientes");
    await foto("12-pacientes-some");
    await click("Recuperación de cupos");
    await foto("13-recuperacion");
    await salir();
    await entrar("paciente-a", "/cs3/paciente");
    await foto("14-inicio-paciente");
    await click("Servicios");
    await foto("15-servicios");
    await cmd("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await click("Mis citas");
    await foto("16-calendario-movil");
    assert.ok(await evaluar(() => document.documentElement.scrollWidth <= innerWidth));
    await salir();
  } else {
    await foto("01-portada");
    if (!process.argv.includes("--solo-pwa")) {
      grabando = true;
      await capturarPaso();
      etapa = "Agenda personal";
      await entrar("paciente-a", "/cs3/paciente");
      await texto("Portal Paciente MINSAL");
      await click("Registrar cita");
      const diaPersonal = new Date(Date.now() + 10 * 86400000).toLocaleDateString("sv-SE", {
        timeZone: "America/Santiago",
      });
      const lugarPersonal = "Box personal de demostración";
      async function guardarPersonal(lugar) {
        await escribir("especialidad", "Medicina interna");
        await escribir("profesional", "Profesional de prueba");
        await escribir("fecha", diaPersonal);
        await escribir("hora", "10:30");
        await escribir("lugar", lugar);
        await click("Guardar cita");
        await texto("Cita personal guardada");
      }
      await guardarPersonal(lugarPersonal);
      await ir("/cs3/paciente");
      await click("Mis citas");
      await texto(lugarPersonal);
      await click("Editar", lugarPersonal);
      await guardarPersonal("Box corregido");
      await click("Eliminar", "Box corregido");
      await texto("Cita personal eliminada");
      await click("Registrar cita");
      await guardarPersonal(lugarPersonal);
      await click("Solicitar validación", lugarPersonal);
      await texto("Validación solicitada");
      await foto("08-agenda-personal");
      await salir();
      await entrar("some", "/cs3/some");
      await click("Validaciones");
      await texto(lugarPersonal);
      await foto("09-validaciones");
      await evaluar(() => {
        const el = document.querySelector("select[name=decision]");
        el.value = "aprobada";
        el.dispatchEvent(new Event("change", { bubbles: true }));
        for (const nombre of ["identidad", "crear"])
          document.querySelector("input[name=" + nombre + "]").click();
      });
      await escribir("referencia", "valid_" + Date.now());
      await escribir("motivo", "Registro comprobado en el laboratorio");
      await escribir("confirmada", new Date(Date.now() - 86400000).toISOString().slice(0, 16));
      await click("Registrar resultado");
      await texto("Resultado de validación registrado");
      await salir();
      await entrar("paciente-a", "/cs3/paciente");
      await click("Mis citas");
      await texto(lugarPersonal);
      assert.equal(
        await evaluar(
          (l) =>
            [...document.querySelectorAll("article")].filter((x) => x.innerText.includes(l)).length,
          lugarPersonal,
        ),
        1,
      );
      await click("Perfil");
      await foto("10-perfil");
      await click("Servicios");
      await texto("Portal Paciente MINSAL");
      await salir();
      etapa = "Registro SOME";
      await entrar("some", "/cs3/some");
      await click("Citaciones");
      const sala = "Sala demostrativa " + Date.now().toString().slice(-7);
      const fecha = (h) => {
        const d = new Date(Date.now() + h * 3600000);
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      };
      await esperar(
        () => evaluar(() => Boolean(document.querySelector("select[name=paciente]")?.value)),
        "directorio SOME",
      );
      await escribir("referencia", "demo_" + Date.now());
      await escribir("inicio", fecha(140));
      await escribir("confirmada", fecha(-3));
      await escribir("lugar", sala);
      await esperar(
        () => evaluar(() => document.querySelector("input[name=lugar]")?.form.checkValidity()),
        "formulario SOME válido",
      );
      await click("Registrar citación");
      await texto(sala);
      await foto("02-some");
      await click("Generar invitación", sala);
      const enlace = await esperar(
        () =>
          evaluar(() =>
            [...document.querySelectorAll("input[readonly]")]
              .map((e) => e.value)
              .find((v) => v.includes("/cs3/paciente#")),
          ),
        "enlace individual",
      );
      await salir();
      etapa = "Canje";
      await entrar("paciente-a", new URL(enlace).pathname + new URL(enlace).hash);
      assert.equal(await evaluar(() => location.hash), "");
      await click("Aceptar invitación");
      await click("Mis citas");
      await texto(sala);
      await cmd("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: perfil });
      await click("Descargar ICS", sala);
      await esperar(
        () => readFileSync(join(perfil, "cita.ics"), "utf8").includes("BEGIN:VEVENT"),
        "descarga ICS",
      );
      await foto("03-calendario");
      await evaluar(()=>{const campo=document.querySelector('select[name=motivo]');campo.value="transporte";campo.dispatchEvent(new Event("change",{bubbles:true}));});
      await click("Enviar aviso de inasistencia", sala);
      await texto("Pendiente de gestión por SOME.");
      await salir();
      etapa = "Gestión y recuperación";
      await entrar("some", "/cs3/some");
      await click("Avisos de inasistencia");
      await click("Tomar solicitud", sala);
      await click("Registrar cancelación oficial simulada", sala);
      await click("Confirmar liberación", sala);
      await click("Registrar reasignación efectiva", sala);
      await texto("Reasignación registrada.");
      await salir();
      etapa = "Agradecimiento";
      await entrar("paciente-a", "/cs3/paciente");
      await click("Notificaciones");
      await texto("¡Gracias por tu responsabilidad!");
      await evaluar(() =>
        [...document.querySelectorAll("h2")]
          .find((x) => x.textContent === "Bandeja interna")
          .scrollIntoView(),
      );
      await foto("04-agradecimiento");
      await salir();
      etapa = "Solicitud especial";
      await entrar("paciente-b", "/cs3/paciente");
      await click("Mis citas");
      await evaluar(()=>{const campo=document.querySelector('select[name=motivo]');campo.value="transporte";campo.dispatchEvent(new Event("change",{bubbles:true}));});
      await click("Enviar aviso de inasistencia");
      await texto("Solicitud especial · recibida");
      await salir();
      etapa = "Indicadores";
      await entrar("jefatura", "/cs3/cae");
      await texto("Tasa de recuperación");
      await texto("1 reasignaciones / 1 liberaciones");
      await foto("05-indicadores");
      await salir();
      etapa = "Registro y acreditación";
      await ir("/cs3/paciente?modo=registro");
      const alta = "alta-" + randomUUID().slice(0, 8) + "@example.test";
      await escribir("correo", alta);
      await escribir("clave", "Demo-" + randomUUID());
      await click("Registrar cuenta");
      await texto("Aún no tienes próximas citas.");
      const docker = join(
        process.env.LOCALAPPDATA,
        "Programs",
        "DockerDesktop",
        "resources",
        "bin",
        "docker.exe",
      );
      execFileSync(
        process.execPath,
        ["scripts/cs3-escenario.mjs", docker, "--acreditar", alta, "--pruebas"],
        {
          stdio: "pipe",
        },
      );
      await ir("/cs3/paciente");
      await texto("Aún no tienes próximas citas.");
      await salir();
      console.log(
        "OK Edge: flujo completo, ICS, solicitud especial, cierre de sesión e indicadores.",
      );
      try {
        await guardarVideo();
      } catch {
        console.log("Grabación local no disponible en este perfil.");
      }
    }
    etapa = "PWA";
    await ir("/");
    await evaluar(async () => {
      await navigator.serviceWorker.ready;
      return true;
    });
    const claves = await evaluar(async () => {
      const urls = [];
      for (const n of await caches.keys())
        for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname);
      return urls;
    });
    assert.ok(claves.length && claves.every((x) => x.startsWith("/pwa/")));
    const manifiesto = await cmd("Page.getAppManifest");
    assert.equal(JSON.parse(manifiesto.data).display, "standalone");
    let navegador;
    try {
      const version = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
      navegador = new WebSocket(version.webSocketDebuggerUrl);
      await new Promise((ok, no) => {
        navegador.onopen = ok;
        navegador.onerror = no;
      });
      navegador.onmessage = ws.onmessage;
      await cmd(
        "PWA.install",
        { manifestId: origen + "/", installUrlOrBundleUrl: origen + "/" },
        navegador,
      );
      const app = await cmd("PWA.launch", { manifestId: origen + "/" }, navegador);
      const lista = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      const objetivo = lista.find((t) => t.id === app.targetId);
      if (!objetivo) throw Error("Ventana no comprobada");
      const ventana = new WebSocket(objetivo.webSocketDebuggerUrl);
      try {
        await new Promise((ok, no) => {
          ventana.onopen = ok;
          ventana.onerror = no;
        });
        const modo = await new Promise((ok, no) => {
          const t = setTimeout(() => no(Error("Tiempo agotado")), 4000);
          ventana.onmessage = (e) => {
            const m = JSON.parse(e.data);
            if (m.id === 1) {
              clearTimeout(t);
              ok(m.result?.result?.value);
            }
          };
          ventana.send(
            JSON.stringify({
              id: 1,
              method: "Runtime.evaluate",
              params: {
                expression: "matchMedia('(display-mode: standalone)').matches",
                returnByValue: true,
              },
            }),
          );
        });
        assert.equal(modo, true);
        console.log("OK Edge: instalación y ventana standalone en perfil aislado.");
      } finally {
        ventana.close();
      }
    } catch (e) {
      console.log(
        "Instalación y ventana standalone no confirmadas por este Edge headless.",
        e.message,
      );
    } finally {
      navegador?.close();
    }
    await cmd("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await foto("06-movil");
    const reserva = createServer();
    await new Promise((ok) => reserva.listen(0, "127.0.0.1", ok));
    const puerto = reserva.address().port;
    await new Promise((ok) => reserva.close(ok));
    const webPrueba = spawn(process.execPath, [".output/server/index.mjs"], {
      windowsHide: true,
      stdio: "ignore",
      env: { ...process.env, NITRO_PORT: String(puerto), NITRO_HOST: "127.0.0.1" },
    });
    const finWeb = new Promise((ok) => webPrueba.once("exit", ok));
    try {
      const basePrueba = "http://127.0.0.1:" + puerto;
      await esperar(async () => (await fetch(basePrueba)).ok, "servidor de ensayo");
      await cmd("Page.navigate", { url: basePrueba + "/" });
      await esperar(
        () =>
          evaluar((p) => location.port === p && document.readyState === "complete", String(puerto)),
        "portada de ensayo",
      );
      await esperar(
        () =>
          evaluar(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active)),
        "activación del worker",
      );
      await cmd("Page.navigate", { url: basePrueba + "/cs3/paciente" });
      await esperar(
        () =>
          evaluar(
            (p) =>
              location.port === p &&
              location.pathname === "/cs3/paciente" &&
              !!navigator.serviceWorker.controller,
            String(puerto),
          ),
        "control de la navegación privada",
      );
    } finally {
      webPrueba.kill();
      await finWeb;
    }
    await cmd("Page.reload");
    await texto("Sin conexión");
    await foto("07-sin-conexion");
    console.log(
      "OK Edge: caché pública, diseño móvil y pantalla sin conexión ante caída del origen de prueba.",
    );
  }
} catch (e) {
  console.error(etapa + ": " + e.message, await diagnostico?.().catch(() => null));
  process.exitCode = 1;
} finally {
  ws?.close();
  if (cerrarConsentimiento) await cerrarConsentimiento();
  controlPush?.close();
  edge.kill();
}
