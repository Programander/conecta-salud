import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const frontend = process.env.LOCAL_2B2_FRONTEND;
const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const pagina = "http://127.0.0.1:5177/acceso-paciente";
const api = "http://127.0.0.1:55421";
const bloqueos = ["https://*", "http://fonts.googleapis.com/*", "http://fonts.gstatic.com/*"];

async function hasta(operacion, descripcion, duracion = 15000) {
  const fin = Date.now() + duracion;
  do {
    try {
      const r = await operacion();
      if (r) return r;
    } catch {}
    await wait(150);
  } while (Date.now() < fin);
  throw new Error(descripcion);
}
function proceso(ejecutable, args, opts) {
  const p = spawn(ejecutable, args, { ...opts, stdio: "ignore", windowsHide: true });
  p.on("error", () => {});
  return p;
}
function check(v, desc) {
  if (v !== true) throw new Error(desc);
}

export async function verificarInterfaz({ root, key, cuentas, password }) {
  const profile = root + "/edge-" + randomBytes(4).toString("hex");
  const dev = proceso(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=*",
      "--allow-fs-write=" + frontend + "/*",
      "--allow-net",
      "--allow-addons",
      "--allow-worker",
      "--allow-child-process",
      "node_modules/vite/bin/vite.js",
      "dev",
      "--host",
      "127.0.0.1",
      "--port",
      "5177",
      "--strictPort",
    ],
    {
      cwd: frontend,
      env: { ...process.env, VITE_SUPABASE_URL: api, VITE_SUPABASE_PUBLISHABLE_KEY: key },
    },
  );
  let chrome, socket;
  try {
    const headers = await hasta(
      async () => {
        const r = await fetch(pagina, { redirect: "error", signal: AbortSignal.timeout(3000) });
        return (
          r.ok &&
          (await r.text()).includes("Comprobando su sesión") &&
          r.headers.get("cache-control")
        );
      },
      "La página SSR local no inició o no mostró la carga pública",
      45000,
    );
    if (!headers.includes("no-store"))
      throw new Error("La ruta SSR privada no devuelve Cache-Control no-store");
    chrome = proceso(
      edge,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--disable-sync",
        "--no-proxy-server",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
        "--user-data-dir=" + profile,
        "about:blank",
      ],
      {},
    );
    const debugging = await hasta(() => {
      const port = Number(readFileSync(profile + "/DevToolsActivePort", "utf8").split(/\r?\n/)[0]);
      return Number.isInteger(port) && port > 0 ? port : null;
    }, "Edge no publicó DevTools local");
    const tab = await hasta(async () => {
      const tabs = await (
        await fetch("http://127.0.0.1:" + debugging + "/json/list", { redirect: "error" })
      ).json();
      return tabs.find((t) => t.type === "page");
    }, "No se encontró la pestaña de prueba");
    const ws = new URL(tab.webSocketDebuggerUrl);
    if (ws.protocol !== "ws:" || ws.hostname !== "127.0.0.1" || Number(ws.port) !== debugging)
      throw new Error("DevTools no local");
    socket = new WebSocket(ws);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("DevTools no conectó")), {
        once: true,
      });
    });
    let secuencia = 0;
    const pendientes = new Map();
    socket.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (!pendientes.has(msg.id)) return;
      const fn = pendientes.get(msg.id);
      pendientes.delete(msg.id);
      fn(msg);
    });
    const comando = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++secuencia;
        const timeout = setTimeout(() => {
          pendientes.delete(id);
          reject(new Error("Tiempo agotado: " + method));
        }, 8000);
        pendientes.set(id, (msg) => {
          clearTimeout(timeout);
          if (msg.error) reject(new Error("DevTools rechazó: " + method));
          else resolve(msg.result);
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const evalua = async (expression) => {
      const r = await comando("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.exceptionDetails)
        throw new Error("La automatización de la interfaz no pudo evaluar la página");
      return r.result.value;
    };
    const contiene = (texto, tiempo) =>
      hasta(
        () => evalua("document.body?.innerText.includes(" + JSON.stringify(texto) + ")"),
        "La interfaz no mostró: " + texto,
        tiempo,
      );
    async function pulsar(texto) {
      await hasta(
        () =>
          evalua(
            "(()=>{const btn=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===" +
              JSON.stringify(texto) +
              ");if(!btn||btn.disabled)return false;btn.click();return true})()",
          ),
        "Botón no disponible: " + texto,
      );
    }
    async function ingresar(email, estado) {
      await hasta(
        () =>
          evalua(
            "(()=>{const a=document.querySelector('input[type=email]'),b=document.querySelector('input[type=password]');" +
              "if(!a||!b||a.disabled||b.disabled)return false;const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;" +
              "set.call(a," +
              JSON.stringify(email) +
              ");a.dispatchEvent(new Event('input',{bubbles:true}));" +
              "set.call(b," +
              JSON.stringify(password) +
              ");b.dispatchEvent(new Event('input',{bubbles:true}));return true})()",
          ),
        "Formulario de ingreso no disponible",
      );
      await wait(120);
      await pulsar("Iniciar sesión");
      await contiene(estado);
    }
    async function salir() {
      await pulsar("Cerrar sesión");
      await contiene("Iniciar sesión");
      check(
        await evalua("!Object.keys(localStorage).some(k=>k.includes('-auth-token'))"),
        "Persistió la sesión después de cerrar",
      );
    }

    async function seccion(etiqueta) {
      await hasta(
        () =>
          evalua(
            "(()=>{const b=[...document.querySelectorAll('nav button')].find(b=>b.getAttribute('aria-label')===" +
              JSON.stringify(etiqueta) +
              ");if(!b)return false;b.click();return true})()",
          ),
        "Sección no disponible: " + etiqueta,
      );
    }
    async function rellenar(id, valor) {
      check(
        await evalua(
          "(()=>{const i=document.getElementById(" +
            JSON.stringify(id) +
            ");if(!i)return false;" +
            "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i," +
            JSON.stringify(valor) +
            ");i.dispatchEvent(new Event('input',{bubbles:true}));return true})()",
        ),
        "Campo no disponible",
      );
    }
    async function foto(nombre) {
      await wait(250);
      const img = await comando("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      writeFileSync(root + "/" + nombre + ".png", Buffer.from(img.data, "base64"));
    }
    await comando("Network.enable");
    await comando("Network.setBlockedURLs", { urls: bloqueos });
    await comando("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await comando("Page.navigate", { url: pagina });
    await ingresar(cuentas.a.email, "Portal del paciente");
    await seccion("Mi perfil");
    await contiene("Datos de contacto");
    await contiene("Preferencias de comunicación");
    await rellenar("telefono-paciente-nuevo", "9 0000 0011");
    await pulsar("Guardar teléfono");
    await contiene("Teléfono registrado. La verificación sigue pendiente.");
    await contiene("+56900000011");
    await foto("contactos-etapa6-escritorio");
    let demorada;
    socket.addEventListener("message", (evento) => {
      const msg = JSON.parse(evento.data);
      if (msg.method !== "Fetch.requestPaused") return;
      const id = msg.params.requestId;
      if (!demorada) demorada = id;
      else void comando("Fetch.continueRequest", { requestId: id }).catch(() => {});
    });
    await comando("Fetch.enable", {
      patterns: [
        {
          urlPattern: "*://127.0.0.1:55421/rest/v1/rpc/leer_contactos_preferencias_portal*",
          requestStage: "Request",
        },
      ],
    });
    await seccion("Inicio");
    await seccion("Mi perfil");
    await hasta(() => demorada, "No se detuvo la lectura del perfil anterior");
    await salir();
    await comando("Fetch.continueRequest", { requestId: demorada }).catch(() => {});
    await comando("Fetch.disable");
    console.log(
      "OK Edge escritorio | teléfono, formato, recarga del perfil, GET detenido y cierre",
    );
    await comando("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await ingresar(cuentas.b.email, "Cuenta sin ficha vinculada");
    await hasta(
      () =>
        evalua(
          "(()=>{const s=[...document.querySelectorAll('summary')].find(s=>s.textContent==='Mis datos y preferencias');if(!s)return false;s.click();return true})()",
        ),
      "No abrió el perfil sin ficha",
    );
    await contiene("Todavía no hay un teléfono registrado.");
    check(
      await evalua("!document.body.innerText.includes('+56900000011')"),
      "La cuenta B recibió el teléfono anterior",
    );
    check(
      await evalua("document.documentElement.scrollWidth<=innerWidth"),
      "Desborde horizontal en móvil",
    );
    check(
      await evalua(
        "Object.keys(localStorage).every(k=>k.endsWith('-auth-token')) && Object.keys(sessionStorage).every(k=>k==='tsr-scroll-restoration-v1_3')",
      ),
      "Persistencia privada",
    );
    check(
      await evalua(
        "(async()=> (await indexedDB.databases()).length===0&&(await caches.keys()).length===0&&(await navigator.serviceWorker.getRegistrations()).length===0)()",
      ),
      "Persistencia en caché",
    );
    await foto("contactos-etapa6-movil");
    await hasta(
      () => evalua("(()=>{const label=[...document.querySelectorAll('label')].find(l=>l.textContent.trim()==='Correo electrónico');const input=label?.querySelector('input');if(!input||input.disabled)return false;input.click();return true})()"),
      "No se pudo seleccionar la preferencia de correo",
    );
    await pulsar("Registrar consentimiento · Correo electrónico");
    await contiene("Consentimiento vigente");
    await pulsar("Retirar consentimiento · Correo electrónico");
    await contiene("Consentimiento retirado");
    check(
      await evalua("(()=>{const c=document.getElementById('perfil-preferencias').parentElement;return [...c.querySelectorAll('button')].every(b=>b.getBoundingClientRect().right<=c.getBoundingClientRect().right)})()"),
      "Los controles de preferencias exceden la tarjeta móvil",
    );
    await evalua("document.getElementById('perfil-preferencias').scrollIntoView()");
    await foto("contactos-etapa6-preferencias-movil");
    console.log("OK Edge móvil | perfil sin ficha, aislamiento, consentimiento, revocación y almacenamiento");
  } finally {
    socket?.close();
    chrome?.kill();
    dev.kill();
  }
}
