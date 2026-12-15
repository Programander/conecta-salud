import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { crearServicioAuthPaciente } from "../portal-paciente/auth";
import {
  id,
  instante,
  estadoOficial,
  calidadProyeccion,
  estadoSolicitud,
  claseSolicitud,
} from "./contratos";

export const oficial = "https://portalpaciente.minsal.cl/portal";
const rest = "http://127.0.0.1:57421";
const authOrigin = "http://127.0.0.1:57425";
function conectar() {
  if (window.location.hostname !== "127.0.0.1" || window.self !== window.top)
    throw Error("Abra la demostración en el equipo local.");
  return createClient(authOrigin, "publico-laboratorio", {
    auth: { storageKey: "cs3-academica", storage: window.sessionStorage, detectSessionInUrl: false },
    global: {
      fetch(input, init) {
        const url = new URL(String(input));
        if (url.origin !== authOrigin || !url.pathname.startsWith("/auth/v1/"))
          throw Error("Destino no permitido");
        return fetch(window.location.origin + "/cs3-auth" + url.pathname.slice(8) + url.search, {
          ...init,
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
        });
      },
    },
  });
}
let conexion: ReturnType<typeof conectar> | undefined;
export function cliente() {
  return (conexion ??= conectar());
}
export function autenticacion() {
  const auth = cliente().auth;
  return crearServicioAuthPaciente(
    auth,
    () => auth,
    async () => {
      throw Error("La autorización se consulta por cita");
    },
  );
}
export async function consulta(ruta: string, cuerpo?: Record<string, unknown>) {
  const { data } = await cliente().auth.getSession();
  if (!data.session) throw Error("Inicie sesión nuevamente.");
  const r = await fetch(rest + "/" + ruta, {
    method: cuerpo ? "POST" : "GET",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: {
      Authorization: "Bearer " + data.session.access_token,
      "Content-Type": "application/json",
      "Content-Profile": "cs3_api",
      "Accept-Profile": "cs3_api",
    },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
  });
  if (!r.ok)
    throw Error(
      (
        {
          400: "Revisa los datos y las condiciones de la operación.",
          429: "Se alcanzó el límite de pruebas o dispositivos. Espera antes de volver a intentarlo.",
          401: "Sesión vencida. Vuelva a ingresar.",
          403: "Operación sin autorización o invitación no disponible.",
          409: "La cita cambió o la operación ya fue procesada. Actualice los datos.",
          500: "Operación rechazada por la base. Actualice antes de reintentar.",
        } as Record<number, string>
      )[r.status] ?? "No se pudo completar la operación local.",
    );
  const contenido = await r.text();
  return contenido ? (JSON.parse(contenido) as unknown) : null;
}
export const rpc = (nombre: string, datos: Record<string, unknown> = {}) =>
  consulta("rpc/" + nombre, datos);
export const citaSchema = z.object({
  id,
  revision: z.number().int().positive(),
  especialidad_id: id,
  estado: estadoOficial,
  calidad: calidadProyeccion,
  inicio_en: instante,
  establecimiento: z
    .string()
    .nullable()
    .transform((v) => v ?? "Lugar no informado"),
  constatada_en: instante,
});
export const solicitudSchema = z.object({
  id,
  citacion_id: id,
  revision: z.number(),
  clase: claseSolicitud,
  estado: estadoSolicitud,
  recibida_en: instante,
});
export type Cita = z.infer<typeof citaSchema>;
export type Solicitud = z.infer<typeof solicitudSchema>;
export const nombres = z.array(z.object({ id, nombre: z.string() }));
export const permisos = z.array(
  z.object({ id, nombre: z.string(), rol: z.enum(["some", "jefatura_cae"]) }),
);
export const seguimiento = z.array(
  z.object({ incorporada: z.boolean(), liberacion: id.nullable(), reasignacion: id.nullable() }),
);
export const avisos = z.array(z.object({ mensaje: z.string(), creada_en: instante }));
export function archivoIcs(
  c: Pick<Cita, "id" | "constatada_en" | "inicio_en" | "revision">,
  avisos: number[] = [24],
) {
  const fecha = (valor: string) =>
    new Date(valor)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Conecta Salud//Demo//ES",
    "BEGIN:VEVENT",
    "UID:" + c.id + "@conecta.local",
    "DTSTAMP:" + fecha(c.constatada_en),
    "DTSTART:" + fecha(c.inicio_en),
    "SEQUENCE:" + c.revision,
    "SUMMARY:Cita personal",
    "CLASS:PRIVATE",
    ...[...new Set(avisos)]
      .filter((h) => [168, 96, 72, 24, 2].includes(h))
      .map((h) =>
        [
          "BEGIN:VALARM",
          "TRIGGER:-PT" + h + "H",
          "ACTION:DISPLAY",
          "DESCRIPTION:Recordatorio de cita",
          "END:VALARM",
        ].join("\r\n"),
      ),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
