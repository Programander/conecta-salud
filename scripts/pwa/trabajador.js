/* Vite/Nitro incorpora una revisión de los recursos en la salida de producción. */
const REVISION = "desarrollo";
const cacheActual = "conecta-salud-pwa-publica-" + REVISION;
const rutasPublicas = new Map([
  ["/pwa/sin-conexion.html", "text/html"],
  ["/pwa/icono-192.png", "image/png"],
  ["/pwa/icono-512.png", "image/png"],
  ["/pwa/icono-maskable-192.png", "image/png"],
  ["/pwa/icono-maskable-512.png", "image/png"],
  ["/pwa/apple-touch-icon.png", "image/png"],
]);
const navegaciones = new Set(["/", "/acceso-paciente", "/acceso-paciente/", "/cs3/paciente", "/cs3/some", "/cs3/cae"]);

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    (async () => {
      const recursos = await Promise.all(
        [...rutasPublicas].map(async ([ruta, tipo]) => {
          const url = new URL(ruta, self.location.origin);
          const respuesta = await fetch(url, {
            credentials: "omit",
            redirect: "error",
            cache: "no-store",
          });
          if (
            !respuesta.ok ||
            !respuesta.headers.get("content-type")?.startsWith(tipo) ||
            /\bprivate\b/i.test(respuesta.headers.get("cache-control") ?? "")
          ) {
            throw new Error("Recurso público de Conecta Salud no disponible");
          }
          return [url.href, respuesta];
        }),
      );
      const cache = await caches.open(cacheActual);
      await Promise.all(recursos.map(([url, respuesta]) => cache.put(url, respuesta)));
    })(),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      const versiones = await caches.keys();
      await Promise.all(
        versiones
          .filter(
            (nombre) =>
              /^conecta-salud-pwa-publica-(?:desarrollo|[a-f0-9]{16})$/.test(nombre) &&
              nombre !== cacheActual,
          )
          .map((nombre) => caches.delete(nombre)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (evento) => {
  if (evento.data?.tipo !== "ACTUALIZAR_CONECTA_SALUD" || !evento.source?.url) return;
  const origen = new URL(evento.source.url);
  if (origen.origin === self.location.origin && origen.pathname === "/") {
    evento.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("fetch", (evento) => {
  const { request } = evento;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    request.headers.has("authorization")
  )
    return;

  if (request.mode === "navigate" && navegaciones.has(url.pathname)) {
    evento.respondWith(
      fetch(request, { cache: "no-store" }).catch(async () => {
        const respaldo = await caches.match(
          new URL("/pwa/sin-conexion.html", self.location.origin),
          { cacheName: cacheActual },
        );
        return new Response(
          respaldo ? respaldo.body : "Sin conexión. Conéctate a Internet para consultar el portal.",
          {
            status: 503,
            headers: {
              "Content-Type": respaldo ? "text/html; charset=utf-8" : "text/plain; charset=utf-8",
              "Cache-Control": "no-store",
            },
          },
        );
      }),
    );
    return;
  }

  if (!url.search && rutasPublicas.has(url.pathname)) {
    evento.respondWith(
      caches.match(url, { cacheName: cacheActual }).then((recurso) => recurso ?? fetch(request)),
    );
  }
});

// Solo el origen local de la demostración dispone de dispositivos autorizados.
self.addEventListener("push", evento => {
  if (self.location.origin !== "http://127.0.0.1:5283") return;
  evento.waitUntil(self.registration.showNotification("Conecta Salud", {
    body: "Tienes un nuevo recordatorio. Ingresa a tu portal para conocer los detalles.",
    icon: "/pwa/icono-192.png", tag: "conecta-salud-recordatorio"
  }));
});
self.addEventListener("notificationclick", evento => {
  if (self.location.origin !== "http://127.0.0.1:5283") return;
  evento.notification.close();
  evento.waitUntil(self.clients.openWindow("/cs3/paciente"));
});
