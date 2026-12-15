import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {} from "nitro/vite";
import type { Plugin } from "vite";

const fuenteWorker = "scripts/pwa/trabajador.js";
const cabeceras = {
  "Content-Type": "text/javascript; charset=utf-8",
  "Cache-Control": "no-cache",
};

function archivos(root: string, carpeta: string): string[] {
  return readdirSync(join(root, carpeta), { withFileTypes: true })
    .filter((archivo) => !archivo.name.startsWith(".") && !/\.test\.[jt]sx?$/.test(archivo.name))
    .flatMap((archivo) => {
      const ruta = carpeta + "/" + archivo.name;
      if (archivo.isDirectory()) return archivos(root, ruta);
      return archivo.isFile() ? [ruta] : [];
    });
}

function construirWorker(root: string) {
  const rutas = [
    ...archivos(root, "src"),
    ...archivos(root, "public"),
    fuenteWorker,
    "scripts/pwa/vite.ts",
    "vite.config.ts",
    "package-lock.json",
  ];
  const hash = createHash("sha256");
  for (const ruta of rutas.sort()) {
    hash
      .update(ruta + "\0")
      .update(readFileSync(join(root, ruta)))
      .update("\0");
  }
  const revision = hash.digest("hex").slice(0, 16);
  return readFileSync(join(root, fuenteWorker), "utf8").replace(
    'const REVISION = "desarrollo";',
    `const REVISION = "${revision}";`,
  );
}

export const pwaConectaSalud: Plugin = {
  name: "conecta-salud-pwa",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.method !== "GET" || req.url !== "/sw.js") return next();
      res.writeHead(200, cabeceras);
      res.end(readFileSync(join(server.config.root, fuenteWorker), "utf8"));
    });
  },
  nitro: {
    name: "conecta-salud-pwa",
    setup(nitro) {
      if (nitro.options.dev) return;
      nitro.hooks.hook("build:before", () => {
        const artefacto = join(nitro.options.buildDir, "conecta-pwa-publica");
        mkdirSync(artefacto, { recursive: true });
        writeFileSync(join(artefacto, "sw.js"), construirWorker(nitro.options.rootDir));
        nitro.options.publicAssets.push({ dir: artefacto, baseURL: "/", maxAge: 0 });
        nitro.options.routeRules["/sw.js"] = { headers: cabeceras };
      });
    },
  },
};
