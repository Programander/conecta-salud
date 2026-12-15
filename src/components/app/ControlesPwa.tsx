import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Download, RefreshCw, Share } from "lucide-react";
import { Button } from "@/components/ui/button";

type SolicitudInstalacion = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type NavegadorApple = Navigator & { standalone?: boolean };
type EstadoPwa = {
  instalar: (() => Promise<void>) | null;
  mostrarSafari: boolean;
  actualizar: (() => void) | null;
  actualizando: boolean;
};
const ContextoPwa = createContext<EstadoPwa | null>(null);

function puedeRecargarPortada() {
  return (
    window.location.pathname === "/" &&
    !document.querySelector(
      "dialog[open], [role=dialog], [role=alertdialog], input:focus, textarea:focus, select:focus, [contenteditable=true]:focus",
    )
  );
}

export function ProveedorPwa({ children }: { children: ReactNode }) {
  const ruta = useRouterState({ select: (estado) => estado.location.pathname });
  const [solicitud, setSolicitud] = useState<SolicitudInstalacion | null>(null);
  const [independiente, setIndependiente] = useState(false);
  const [instalada, setInstalada] = useState(false);
  const [safari, setSafari] = useState(false);
  const [espera, setEspera] = useState<ServiceWorker | null>(null);
  const [actualizando, setActualizando] = useState(false);
  const actualizacionSolicitada = useRef(false);
  const temporizador = useRef<number | undefined>(undefined);

  useEffect(() => {
    const modo = window.matchMedia?.("(display-mode: standalone)");
    const medirModo = () =>
      setIndependiente(modo?.matches === true || (navigator as NavegadorApple).standalone === true);
    const agente = navigator.userAgent;
    setSafari(
      /iPhone|iPad|iPod/.test(agente) &&
        /Safari\//.test(agente) &&
        !/CriOS|FxiOS|EdgiOS|OPiOS/.test(agente),
    );
    medirModo();
    const ofrecer = (evento: Event) => {
      const instalacion = evento as SolicitudInstalacion;
      if (typeof instalacion.prompt !== "function") return;
      evento.preventDefault();
      setSolicitud(instalacion);
    };
    const confirmar = () => {
      setInstalada(true);
      setSolicitud(null);
      medirModo();
    };
    modo?.addEventListener?.("change", medirModo);
    window.addEventListener("beforeinstallprompt", ofrecer);
    window.addEventListener("appinstalled", confirmar);
    return () => {
      modo?.removeEventListener?.("change", medirModo);
      window.removeEventListener("beforeinstallprompt", ofrecer);
      window.removeEventListener("appinstalled", confirmar);
    };
  }, []);

  useEffect(() => {
    if (!window.isSecureContext || window.top !== window || !("serviceWorker" in navigator)) return;
    if (
      import.meta.env.DEV &&
      !["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
    )
      return;

    const sw = navigator.serviceWorker;
    let activo = true;
    let registro: ServiceWorkerRegistration | undefined;
    let instalando: ServiceWorker | null = null;
    const observar = () => {
      if (activo && registro) setEspera(sw.controller ? registro.waiting : null);
    };
    const detectar = () => {
      instalando?.removeEventListener("statechange", observar);
      instalando = registro?.installing ?? null;
      instalando?.addEventListener("statechange", observar);
      observar();
    };
    const verificar = () => {
      if (document.visibilityState === "visible" && navigator.onLine && registro) {
        void registro
          .update()
          .then(observar)
          .catch(() => {});
      }
    };
    const cambioControl = () => {
      window.clearTimeout(temporizador.current);
      const recargar = actualizacionSolicitada.current && puedeRecargarPortada();
      actualizacionSolicitada.current = false;
      setActualizando(false);
      observar();
      if (recargar) window.location.reload();
    };
    sw.addEventListener("controllerchange", cambioControl);
    document.addEventListener("visibilitychange", verificar);
    const intervalo = window.setInterval(verificar, 15 * 60_000);
    void sw
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((resultado) => {
        if (!activo) return;
        registro = resultado;
        registro.addEventListener("updatefound", detectar);
        detectar();
      })
      .catch(() => {});
    return () => {
      activo = false;
      registro?.removeEventListener("updatefound", detectar);
      instalando?.removeEventListener("statechange", observar);
      sw.removeEventListener("controllerchange", cambioControl);
      document.removeEventListener("visibilitychange", verificar);
      window.clearTimeout(intervalo);
      window.clearTimeout(temporizador.current);
    };
  }, []);

  async function instalar() {
    if (!solicitud) return;
    setSolicitud(null);
    try {
      await solicitud.prompt();
      await solicitud.userChoice;
    } catch {
      // El navegador puede invalidar el gesto o retirar la opción.
    }
  }

  function actualizar() {
    if (!espera || !puedeRecargarPortada() || actualizacionSolicitada.current) return;
    actualizacionSolicitada.current = true;
    setActualizando(true);
    temporizador.current = window.setTimeout(() => {
      actualizacionSolicitada.current = false;
      setActualizando(false);
    }, 8000);
    espera.postMessage({ tipo: "ACTUALIZAR_CONECTA_SALUD" });
  }

  const contexto = {
    instalar: solicitud && !safari && !independiente && !instalada ? instalar : null,
    mostrarSafari: safari && !independiente && !instalada,
    actualizar: espera ? actualizar : null,
    actualizando,
  };
  return (
    <ContextoPwa.Provider value={contexto}>
      {espera && ruta === "/acceso-paciente" && (
        <p
          role="status"
          className="border-b bg-secondary px-4 py-3 text-center text-sm text-primary-deep"
        >
          Hay una actualización. Cuando termines, puedes aplicarla desde la portada.
        </p>
      )}
      {children}
    </ContextoPwa.Provider>
  );
}

export function InstalacionPwa() {
  const pwa = useContext(ContextoPwa);
  if (!pwa) return null;
  return (
    <>
      {pwa.instalar && (
        <Button type="button" className="mt-3 min-h-11" onClick={() => void pwa.instalar?.()}>
          <Download aria-hidden="true" /> Instalar Conecta Salud
        </Button>
      )}
      {pwa.mostrarSafari && (
        <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
          <Share aria-hidden="true" className="mt-1 size-4 shrink-0" />
          En Safari, toca Compartir, elige Añadir a pantalla de inicio y activa Abrir como app web
          si aparece la opción.
        </p>
      )}
      {pwa.actualizar && (
        <div className="mt-4 border-t pt-3">
          <p role="status" className="text-sm font-semibold">
            Hay una actualización disponible.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-2 min-h-11"
            disabled={pwa.actualizando}
            onClick={pwa.actualizar}
          >
            <RefreshCw aria-hidden="true" />{" "}
            {pwa.actualizando ? "Actualizando…" : "Actualizar aplicación"}
          </Button>
        </div>
      )}
    </>
  );
}
