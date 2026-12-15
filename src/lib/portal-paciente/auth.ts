import type { SupabaseClient, User } from "@supabase/supabase-js";
import { z } from "zod";
import {
  cuentaPacienteSchema,
  vinculacionPacienteSchema,
  type CuentaPaciente,
  type VinculacionPaciente,
} from "./contratos";

type Auth = SupabaseClient["auth"];
export type PuertoAuth = Pick<
  Auth,
  | "getUser"
  | "onAuthStateChange"
  | "signUp"
  | "signInWithPassword"
  | "signOut"
  | "resetPasswordForEmail"
  | "resend"
  | "verifyOtp"
>;
export type PuertoRecuperacion = Pick<Auth, "verifyOtp" | "updateUser" | "signOut">;

export type ErrorAuth =
  | "configuracion"
  | "conexion"
  | "vinculacion_no_disponible"
  | "correo_pendiente"
  | "datos_invalidos"
  | "credenciales_invalidas"
  | "codigo_invalido"
  | "contrasena_rechazada"
  | "limite_intentos"
  | "sesion_expirada"
  | "salida_pendiente";

export type EstadoAuth =
  | { estado: "cargando" }
  | { estado: "no_autenticado"; sesionTerminada?: true }
  | { estado: "error"; motivo: ErrorAuth }
  | { estado: "contacto_pendiente"; cuenta: CuentaPaciente }
  | { estado: "autenticado"; cuenta: CuentaPaciente; vinculacion: VinculacionPaciente };

export type SolicitudAuth =
  | { accion: "registro" | "ingreso"; correo: string; contrasena: string }
  | { accion: "reenviar_verificacion" | "solicitar_recuperacion"; correo: string }
  | { accion: "verificar"; correo: string; codigo: string }
  | { accion: "recuperar"; correo: string; codigo: string; contrasena: string };

export type ResultadoAuth = { ok: true } | { ok: false; motivo: ErrorAuth };
type EventoSesion = "cambio" | "salida";
export interface ServicioAuthPaciente {
  leerSesion(): Promise<EstadoAuth>;
  suscribir(notificar: (evento: EventoSesion) => void): () => void;
  ejecutar(solicitud: SolicitudAuth): Promise<ResultadoAuth>;
  cerrarSesion(): Promise<ResultadoAuth>;
}

const correoSchema = z.string().trim().max(254).email();
const creadoSchema = z.string().datetime({ offset: true });
const codigoSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/);
export const vinculoSesionSchema = z
  .object({
    cuentaId: z.string().uuid(),
    vinculacion: vinculacionPacienteSchema,
  })
  .strict();
const exitoso = { ok: true } as const;

function fallo(motivo: ErrorAuth): ResultadoAuth {
  return { ok: false, motivo };
}

function codigoError(error: unknown): string | undefined {
  return typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : undefined;
}

function errorSesionAusente(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AuthSessionMissingError"
  );
}

function motivoError(error: unknown): ErrorAuth {
  switch (codigoError(error)) {
    case "email_not_confirmed":
      return "correo_pendiente";
    case "invalid_credentials":
      return "credenciales_invalidas";
    case "otp_expired":
    case "otp_disabled":
      return "codigo_invalido";
    case "weak_password":
    case "same_password":
      return "contrasena_rechazada";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "limite_intentos";
    case "bad_jwt":
    case "session_expired":
    case "session_not_found":
    case "refresh_token_not_found":
    case "refresh_token_already_used":
    case "user_not_found":
    case "user_banned":
      return "sesion_expirada";
    default:
      if (typeof error === "object" && error !== null && "status" in error) {
        if (error.status === 401) return "sesion_expirada";
        if (error.status === 429) return "limite_intentos";
      }
      return "conexion";
  }
}

export function cuentaDesdeUsuarioAuth(user: User): CuentaPaciente {
  const creadaEn = new Date(creadoSchema.parse(user.created_at)).toISOString();
  return cuentaPacienteSchema.parse({ id: user.id, creadaEn });
}

export function crearServicioAuthPaciente(
  auth: PuertoAuth,
  crearRecuperacion: () => PuertoRecuperacion,
  leerVinculacion: () => Promise<unknown>,
): ServicioAuthPaciente {
  async function cerrarSesion(): Promise<ResultadoAuth> {
    try {
      const { error } = await auth.signOut({ scope: "local" });
      return error ? fallo("salida_pendiente") : exitoso;
    } catch {
      return fallo("salida_pendiente");
    }
  }

  return {
    cerrarSesion,
    suscribir(notificar) {
      const { data } = auth.onAuthStateChange((evento) => {
        notificar(evento === "SIGNED_OUT" ? "salida" : "cambio");
      });
      return () => data.subscription.unsubscribe();
    },
    async leerSesion() {
      try {
        // getUser consulta Auth con la sesión actual. Ignoramos los metadatos de la cuenta.
        const { data, error } = await auth.getUser();
        if (errorSesionAusente(error)) return { estado: "no_autenticado" };
        if (error) return { estado: "error", motivo: motivoError(error) };
        if (!data.user) return { estado: "no_autenticado" };

        const cuenta = cuentaDesdeUsuarioAuth(data.user);
        if (!data.user.email || !data.user.email_confirmed_at) {
          return { estado: "contacto_pendiente", cuenta };
        }

        try {
          const vinculo = vinculoSesionSchema.parse(await leerVinculacion());
          if (vinculo.cuentaId !== cuenta.id) return { estado: "error", motivo: "sesion_expirada" };
          return { estado: "autenticado", cuenta, vinculacion: vinculo.vinculacion };
        } catch {
          return { estado: "error", motivo: "vinculacion_no_disponible" };
        }
      } catch {
        return { estado: "error", motivo: "conexion" };
      }
    },
    async ejecutar(solicitud) {
      const correo = correoSchema.safeParse(solicitud.correo);
      if (!correo.success) return fallo("datos_invalidos");
      const email = correo.data;
      if ("contrasena" in solicitud) {
        const minimo = solicitud.accion === "ingreso" ? 1 : 8;
        if (solicitud.contrasena.length < minimo || solicitud.contrasena.length > 128) {
          return fallo("datos_invalidos");
        }
      }
      const codigo = "codigo" in solicitud ? codigoSchema.safeParse(solicitud.codigo) : null;
      if (codigo && !codigo.success) return fallo("datos_invalidos");

      try {
        switch (solicitud.accion) {
          case "registro": {
            const { data, error } = await auth.signUp({ email, password: solicitud.contrasena });
            if (data.session) {
              // La confirmación de correo debe estar habilitada en el proyecto.
              const cierre = await cerrarSesion();
              return cierre.ok ? fallo("configuracion") : cierre;
            }
            return error && codigoError(error) !== "user_already_exists"
              ? fallo(motivoError(error))
              : exitoso;
          }
          case "ingreso": {
            const { error } = await auth.signInWithPassword({
              email,
              password: solicitud.contrasena,
            });
            return error ? fallo(motivoError(error)) : exitoso;
          }
          case "reenviar_verificacion": {
            const { error } = await auth.resend({ type: "signup", email });
            return error && codigoError(error) !== "user_not_found"
              ? fallo(motivoError(error))
              : exitoso;
          }
          case "solicitar_recuperacion": {
            const { error } = await auth.resetPasswordForEmail(email);
            return error && codigoError(error) !== "user_not_found"
              ? fallo(motivoError(error))
              : exitoso;
          }
          case "verificar": {
            const { error } = await auth.verifyOtp({
              type: "signup",
              email,
              token: solicitud.codigo.trim(),
            });
            return error ? fallo(motivoError(error)) : exitoso;
          }
          case "recuperar": {
            const recuperacion = crearRecuperacion();
            const { data, error } = await recuperacion.verifyOtp({
              type: "recovery",
              email,
              token: solicitud.codigo.trim(),
            });
            if (error) return fallo(motivoError(error));
            if (!data.session || !data.user) return fallo("codigo_invalido");
            try {
              const actualizacion = await recuperacion.updateUser({
                password: solicitud.contrasena,
              });
              return actualizacion.error ? fallo(motivoError(actualizacion.error)) : exitoso;
            } finally {
              // La sesión temporal solo existe en la memoria de este cliente aislado.
              await recuperacion.signOut({ scope: "local" }).catch(() => undefined);
            }
          }
        }
      } catch {
        return fallo("conexion");
      }
    },
  };
}

export function tieneVinculoVerificado(estado: EstadoAuth): boolean {
  return estado.estado === "autenticado" && estado.vinculacion.estado === "verificada";
}
