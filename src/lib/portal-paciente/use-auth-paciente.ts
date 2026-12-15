import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { EstadoAuth, ResultadoAuth, ServicioAuthPaciente, SolicitudAuth } from "./auth";
import { crearAuthPacienteEnNavegador } from "./auth-navegador";

export const claveCachePortalPrivado = ["portal-paciente", "privado"] as const;
export const intervaloVinculoVisibleMs = 60_000;

export function useAuthPaciente(crearServicio = crearAuthPacienteEnNavegador) {
  const cache = useQueryClient();
  const [estado, setEstado] = useState<EstadoAuth>({ estado: "cargando" });
  const [ocupado, setOcupado] = useState(false);
  const servicio = useRef<ServicioAuthPaciente | null>(null);
  const version = useRef(0);
  const operacion = useRef(false);
  const revalidarAlTerminar = useRef(false);
  const salidaPendiente = useRef(false);
  const suspendida = useRef(false);

  const invalidar = useCallback(() => {
    version.current++;
    const filtro = { queryKey: claveCachePortalPrivado };
    void cache.cancelQueries(filtro);
    cache.removeQueries(filtro);
  }, [cache]);

  const leerSesion = useCallback(async () => {
    const actual = servicio.current;
    const lectura = ++version.current;
    if (!actual || salidaPendiente.current || suspendida.current || !navigator.onLine) return;
    const sesion = await actual.leerSesion();
    if (version.current === lectura) setEstado(sesion);
  }, []);

  useEffect(() => {
    let desuscribir: (() => void) | undefined;
    let temporizador: number | undefined;
    try {
      servicio.current = crearServicio();
      if (servicio.current) {
        desuscribir = servicio.current.suscribir((evento) => {
          invalidar();
          window.clearTimeout(temporizador);
          if (salidaPendiente.current || suspendida.current) return;
          if (operacion.current) {
            revalidarAlTerminar.current = true;
            return;
          }
          if (evento === "salida") {
            setEstado({ estado: "no_autenticado", sesionTerminada: true });
          } else {
            setEstado({ estado: "cargando" });
            // Auth emite eventos mientras actualiza su almacenamiento de sesión.
            temporizador = window.setTimeout(() => void leerSesion(), 0);
          }
        });
        void leerSesion();
      } else {
        setEstado({ estado: "error", motivo: "configuracion" });
      }
    } catch {
      servicio.current = null;
      setEstado({ estado: "error", motivo: "configuracion" });
    }
    return () => {
      desuscribir?.();
      window.clearTimeout(temporizador);
      servicio.current = null;
      invalidar();
    };
  }, [crearServicio, invalidar, leerSesion]);

  const actualizar = useCallback(() => {
    if (!servicio.current || operacion.current || salidaPendiente.current || suspendida.current)
      return;
    invalidar();
    setEstado({ estado: "cargando" });
    void leerSesion();
  }, [invalidar, leerSesion]);

  useEffect(() => {
    const desconectar = () => {
      suspendida.current = true;
      flushSync(() => {
        invalidar();
        setEstado({
          estado: "error",
          motivo: salidaPendiente.current ? "salida_pendiente" : "conexion",
        });
      });
    };
    const reanudar = () => {
      if (!suspendida.current || !navigator.onLine || document.visibilityState !== "visible")
        return;
      suspendida.current = false;
      if (operacion.current) revalidarAlTerminar.current = true;
      else void leerSesion();
    };
    const cambiarVisibilidad = () => {
      if (document.visibilityState === "visible") {
        reanudar();
        return;
      }
      suspendida.current = true;
      flushSync(() => {
        invalidar();
        setEstado((anterior) =>
          anterior.estado === "autenticado" ? { estado: "cargando" } : anterior,
        );
      });
    };
    if (!navigator.onLine) {
      suspendida.current = true;
      invalidar();
      setEstado({ estado: "error", motivo: "conexion" });
    } else if (document.visibilityState === "hidden") {
      suspendida.current = true;
      invalidar();
    }
    window.addEventListener("offline", desconectar);
    window.addEventListener("online", reanudar);
    document.addEventListener("visibilitychange", cambiarVisibilidad);
    return () => {
      window.removeEventListener("offline", desconectar);
      window.removeEventListener("online", reanudar);
      document.removeEventListener("visibilitychange", cambiarVisibilidad);
    };
  }, [invalidar, leerSesion]);

  useEffect(() => {
    const ocultarAlSalir = (evento: PageTransitionEvent) => {
      if (!evento.persisted) return;
      flushSync(() => {
        setEstado({ estado: "cargando" });
        invalidar();
      });
    };
    const validarAlVolver = (evento: PageTransitionEvent) => {
      if (!evento.persisted) return;
      if (navigator.onLine && document.visibilityState === "visible") {
        suspendida.current = false;
        actualizar();
      } else if (!navigator.onLine) setEstado({ estado: "error", motivo: "conexion" });
    };
    window.addEventListener("pagehide", ocultarAlSalir);
    window.addEventListener("pageshow", validarAlVolver);
    return () => {
      window.removeEventListener("pagehide", ocultarAlSalir);
      window.removeEventListener("pageshow", validarAlVolver);
    };
  }, [actualizar, invalidar]);

  useEffect(() => {
    if (estado.estado !== "autenticado") return;
    window.addEventListener("focus", actualizar);
    return () => window.removeEventListener("focus", actualizar);
  }, [actualizar, estado.estado]);

  const vinculoVerificado =
    estado.estado === "autenticado" && estado.vinculacion.estado === "verificada";
  useEffect(() => {
    if (!vinculoVerificado) return;

    const revalidarSiVisible = () => {
      if (document.visibilityState === "visible") actualizar();
    };
    const intervalo = window.setInterval(revalidarSiVisible, intervaloVinculoVisibleMs);
    return () => window.clearInterval(intervalo);
  }, [actualizar, vinculoVerificado]);

  async function ejecutar(solicitud: SolicitudAuth): Promise<ResultadoAuth> {
    const actual = servicio.current;
    if (!actual) return { ok: false, motivo: "configuracion" };
    if (suspendida.current || !navigator.onLine) return { ok: false, motivo: "conexion" };
    if (salidaPendiente.current) return { ok: false, motivo: "salida_pendiente" };
    if (operacion.current) return { ok: false, motivo: "limite_intentos" };
    operacion.current = true;
    revalidarAlTerminar.current = false;
    invalidar();
    if (estado.estado === "autenticado") setEstado({ estado: "cargando" });
    setOcupado(true);
    try {
      const resultado = await actual.ejecutar(solicitud);
      if (servicio.current === actual) {
        if (!resultado.ok && resultado.motivo === "salida_pendiente") {
          salidaPendiente.current = true;
          setEstado({ estado: "error", motivo: "salida_pendiente" });
        } else {
          revalidarAlTerminar.current = false;
          await leerSesion();
        }
      }
      return resultado;
    } finally {
      operacion.current = false;
      if (servicio.current === actual) {
        setOcupado(false);
        if (revalidarAlTerminar.current) actualizar();
      }
    }
  }

  async function cerrarSesion() {
    const actual = servicio.current;
    if (!actual || operacion.current) return;
    operacion.current = true;
    salidaPendiente.current = true;
    invalidar();
    setEstado({ estado: "cargando" });
    setOcupado(true);
    try {
      const resultado = await actual.cerrarSesion();
      if (servicio.current !== actual) return;
      salidaPendiente.current = !resultado.ok;
      setEstado(
        resultado.ok
          ? { estado: "no_autenticado" }
          : { estado: "error", motivo: "salida_pendiente" },
      );
    } finally {
      operacion.current = false;
      if (servicio.current === actual) setOcupado(false);
    }
  }

  return { estado, ocupado, ejecutar, cerrarSesion, actualizar };
}
