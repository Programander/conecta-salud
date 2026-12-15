import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { rpc } from "@/lib/conecta-salud-3.0/api";
import type { Ejecutar } from "./PortalCs3";

export function DispositivoCs3({ ejecutar }: { ejecutar: Ejecutar }) {
  const [activo, setActivo] = useState(false),
    [permiso, setPermiso] = useState("sin comprobar");
  const compatible =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  useEffect(() => {
    let vivo = true;
    if (compatible) {
      setPermiso(Notification.permission);
      navigator.serviceWorker.ready
        .then((r) => r.pushManager.getSubscription())
        .then(async (s) => {
          const estado = s
            ? await rpc("dispositivo", { _endpoint: s.endpoint, _accion: "estado" })
            : "inactivo";
          if (vivo) setActivo(estado === "activo");
        })
        .catch(() => {
          if (vivo) setPermiso("sin acceso al dispositivo");
        });
    }
    return () => {
      vivo = false;
    };
  }, [compatible]);
  async function cambiar(accion: "activar" | "revocar" | "probar") {
    if (accion === "activar") {
      const permiso = await Notification.requestPermission();
      setPermiso(permiso);
      if (permiso !== "granted")
        throw Error("El navegador no concedió permiso para notificaciones.");
    }
    const r = await navigator.serviceWorker.ready;
    let s = await r.pushManager.getSubscription();
    if (!s && accion === "activar") {
      const key = await rpc("clave_dispositivo");
      if (typeof key !== "string") throw Error("El planificador local aún no está disponible.");
      const bytes = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
      );
      try {
        s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
      } catch (e) {
        throw Error(
          "El navegador no pudo registrar este dispositivo con su servicio push (" +
            (e instanceof DOMException ? e.name : "sin conexión") +
            ").",
        );
      }
    }
    if (!s) throw Error("Este navegador no tiene una suscripción activa.");
    await rpc("dispositivo", { _endpoint: s.endpoint, _accion: accion });
    if (accion === "revocar") {
      setActivo(false);
      await s.unsubscribe();
    }
    if (accion === "activar") setActivo(true);
  }
  return (
    <section className="caja3 my-4">
      <h3>Notificaciones en este dispositivo</h3>
      <p>
        {compatible
          ? "Permiso del navegador · " +
            ({ granted: "concedido", denied: "denegado", default: "por solicitar" }[permiso] ??
              permiso)
          : "Este navegador no ofrece Web Push en este origen."}
      </p>
      <p>
        Al activar, autorizas el envío de avisos genéricos a este dispositivo de prueba incluso con
        el portal cerrado.
      </p>
      <div className="acciones3">
        {activo ? (
          <>
            <Button
              variant="outline"
              onClick={() =>
                void ejecutar(
                  () => cambiar("revocar"),
                  "Consentimiento revocado para este dispositivo.",
                )
              }
            >
              Desactivar notificaciones
            </Button>
            <Button
              onClick={() =>
                void ejecutar(
                  () => cambiar("probar"),
                  "Prueba en cola. Comprueba la recepción en el dispositivo.",
                )
              }
            >
              Enviar notificación de prueba
            </Button>
          </>
        ) : (
          <Button
            disabled={!compatible}
            onClick={() => void ejecutar(() => cambiar("activar"), "Dispositivo autorizado.")}
          >
            Activar notificaciones
          </Button>
        )}
      </div>
    </section>
  );
}
