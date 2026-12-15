import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const origen = "http://127.0.0.1:5177";
const fuente = readFileSync("scripts/pwa/trabajador.js", "utf8");

function worker() {
  const eventos = new Map<string, (evento: Record<string, unknown>) => void>();
  const listado = [
    "conecta-salud-pwa-publica-desarrollo",
    "conecta-salud-pwa-publica-1234567890abcdef",
    "otra-app-v1",
    "conecta-salud-pwa-publica-de-otra-app",
  ];
  const claimear = vi.fn();
  const pasarAEstadoActivo = vi.fn();
  const insertar = vi.fn();
  const caches = {
    open: vi.fn(async () => ({ put: insertar })),
    keys: vi.fn(async () => listado),
    delete: vi.fn(),
    match: vi.fn<(url: URL, opciones: { cacheName: string }) => Promise<Response | undefined>>(),
  };
  const descargar = vi.fn(
    async (entrada: URL | Request, _opciones?: RequestInit) =>
      new Response("respuesta pública", {
        headers: {
          "content-type": new URL(
            entrada instanceof URL ? entrada.href : entrada.url,
          ).pathname.endsWith(".png")
            ? "image/png"
            : "text/html",
        },
      }),
  );
  runInNewContext(fuente, {
    self: {
      addEventListener: (nombre: string, callback: (evento: Record<string, unknown>) => void) =>
        eventos.set(nombre, callback),
      location: { origin: origen },
      skipWaiting: pasarAEstadoActivo,
      clients: { claim: claimear },
    },
    caches,
    fetch: descargar,
    URL,
    Response,
  });
  async function emitir(nombre: string, datos = {}) {
    const interceptor = vi.fn();
    const espera = vi.fn();
    eventos.get(nombre)?.({ ...datos, respondWith: interceptor, waitUntil: espera });
    await espera.mock.calls[0]?.[0];
    return { interceptor, espera, respuesta: await interceptor.mock.calls[0]?.[0] };
  }
  return { descargar, caches, insertar, claimear, pasarAEstadoActivo, emitir };
}

function solicitud(ruta: string, modo = "cors", method = "GET", headers = new Headers()) {
  return { url: new URL(ruta, origen).href, mode: modo, method, headers };
}

describe("Caché pública de la PWA", () => {
  it("declara alcance, modo e iconos PNG con las dimensiones anunciadas", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")) as {
      id: string;
      scope: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string; sizes: string; purpose: string }>;
    };
    expect(manifest).toMatchObject({ id: "/", scope: "/", start_url: "/", display: "standalone" });
    expect(manifest.icons.map((icono) => icono.purpose)).toEqual([
      "any",
      "any",
      "maskable",
      "maskable",
    ]);
    for (const icono of manifest.icons) {
      const png = readFileSync("public" + icono.src);
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icono.sizes);
    }
  });
  it("precarga únicamente cinco iconos y una página genérica sin credenciales", async () => {
    const { descargar, insertar, emitir } = worker();
    await emitir("install");
    expect(insertar).toHaveBeenCalledTimes(6);
    expect(descargar.mock.calls.map(([url]) => (url as URL).pathname).sort()).toEqual([
      "/pwa/apple-touch-icon.png",
      "/pwa/icono-192.png",
      "/pwa/icono-512.png",
      "/pwa/icono-maskable-192.png",
      "/pwa/icono-maskable-512.png",
      "/pwa/sin-conexion.html",
    ]);
    for (const [, opciones] of descargar.mock.calls)
      expect(opciones).toEqual({ cache: "no-store", credentials: "omit", redirect: "error" });
  });

  it("excluye Supabase, RPC, JavaScript, credenciales, mutaciones y parámetros de recursos", async () => {
    const { emitir, caches, descargar } = worker();
    for (const request of [
      solicitud("http://127.0.0.1:55421/rest/v1/portal_citas"),
      solicitud("/rest/v1/portal_citas"),
      solicitud("/auth/v1/token", "navigate"),
      solicitud("/assets/app.js"),
      solicitud("/pwa/icono-192.png?otro=1"),
      solicitud(
        "/pwa/icono-192.png",
        "cors",
        "GET",
        new Headers({ authorization: "Bearer simulado" }),
      ),
      solicitud("/acceso-paciente", "navigate", "POST"),
    ]) {
      expect((await emitir("fetch", { request })).interceptor).not.toHaveBeenCalled();
    }
    expect(caches.match).not.toHaveBeenCalled();
    expect(descargar).not.toHaveBeenCalled();
  });

  it("consulta el documento del portal por red y devuelve solo la página genérica si falla", async () => {
    const { emitir, caches, descargar, insertar } = worker();
    const request = solicitud("/acceso-paciente?modo=registro", "navigate");
    expect((await emitir("fetch", { request })).interceptor).toHaveBeenCalledOnce();
    expect(descargar).toHaveBeenCalledWith(request, { cache: "no-store" });
    expect(caches.match).not.toHaveBeenCalled();
    descargar.mockRejectedValueOnce(new Error("sin conexión"));
    caches.match.mockResolvedValueOnce(new Response("<h1>Sin conexión</h1>"));
    const { respuesta } = await emitir("fetch", { request });
    expect(respuesta.status).toBe(503);
    expect(respuesta.headers.get("cache-control")).toBe("no-store");
    expect(await respuesta.text()).toBe("<h1>Sin conexión</h1>");
    expect((caches.match.mock.calls[0]?.[0] as URL).pathname).toBe("/pwa/sin-conexion.html");
    expect(insertar).not.toHaveBeenCalled();
  });

  it("conserva cachés ajenas y solo activa por mensaje de la portada", async () => {
    const { emitir, caches, claimear, pasarAEstadoActivo } = worker();
    const data = { tipo: "ACTUALIZAR_CONECTA_SALUD" };
    await emitir("message", { data, source: { url: origen + "/acceso-paciente" } });
    expect(pasarAEstadoActivo).not.toHaveBeenCalled();
    await emitir("message", { data, source: { url: origen + "/" } });
    expect(pasarAEstadoActivo).toHaveBeenCalledOnce();
    await emitir("activate");
    expect(caches.delete.mock.calls).toEqual([["conecta-salud-pwa-publica-1234567890abcdef"]]);
    expect(claimear).toHaveBeenCalledOnce();
  });
});
