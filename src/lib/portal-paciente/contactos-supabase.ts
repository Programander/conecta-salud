import type { SupabaseClient } from "@supabase/supabase-js";
import {
  correoPerfilSchema,
  normalizarTelefono,
  perfilContactoSchema,
  type CanalPreferencia,
} from "./contactos";

type Motivo = "sesion" | "conexion" | "revision" | "codigo" | "limite" | "datos";
export class ErrorContacto extends Error {
  constructor(readonly motivo: Motivo) {
    super(motivo);
    this.name = "ErrorContacto";
  }
}

export function crearAccesoContacto(
  configuracion: { url: string; clave: string },
  auth: Pick<SupabaseClient["auth"], "getSession" | "getUser">,
  cuentaId: string,
  transporte: typeof fetch = fetch,
) {
  async function operar<T>(
    signal: AbortSignal,
    accion: (
      llamar: (ruta: string, cuerpo: object, method?: "POST" | "PUT") => Promise<Response>,
    ) => Promise<T>,
  ) {
    try {
      signal.throwIfAborted();
      const sesion = await auth.getSession();
      const token = sesion.data.session?.access_token;
      if (sesion.error || !token) throw new ErrorContacto("sesion");
      signal.throwIfAborted();
      const usuario = await auth.getUser(token);
      if (usuario.error && (!usuario.error.status || usuario.error.status >= 500)) {
        throw new ErrorContacto("conexion");
      }
      if (
        usuario.error ||
        usuario.data.user?.id !== cuentaId ||
        !usuario.data.user.email_confirmed_at
      ) {
        throw new ErrorContacto("sesion");
      }
      async function llamar(ruta: string, cuerpo: object, method: "POST" | "PUT" = "POST") {
        signal.throwIfAborted();
        const response = await transporte(configuracion.url + ruta, {
          method,
          signal,
          cache: "no-store",
          redirect: "error",
          headers: {
            apikey: configuracion.clave,
            Authorization: `Bearer ${token}`,
            "Cache-Control": "no-store",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(cuerpo),
        });
        signal.throwIfAborted();
        if (response.ok) return response;
        if (response.status === 429) throw new ErrorContacto("limite");
        if (ruta === "/auth/v1/verify" && [400, 403, 422].includes(response.status)) {
          throw new ErrorContacto("codigo");
        }
        if ([401, 403].includes(response.status)) throw new ErrorContacto("sesion");
        if (response.status === 409) throw new ErrorContacto("revision");
        if ([400, 422].includes(response.status)) throw new ErrorContacto("datos");
        throw new ErrorContacto("conexion");
      }
      const resultado = await accion(llamar);
      signal.throwIfAborted();
      return resultado;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ErrorContacto) throw error;
      throw new ErrorContacto("conexion");
    }
  }

  const leer = async (llamar: Parameters<Parameters<typeof operar>[1]>[0]) => {
    const response = await llamar("/rest/v1/rpc/leer_contactos_preferencias_portal", {});
    const perfil = perfilContactoSchema.parse(await response.json());
    if (perfil.cuentaId !== cuentaId) throw new ErrorContacto("sesion");
    return perfil;
  };

  return {
    leer: (signal: AbortSignal) => operar(signal, leer),
    registrarTelefono(numero: string | null, revision: number, signal: AbortSignal) {
      return operar(signal, async (llamar) => {
        if (numero !== null && normalizarTelefono(numero) !== numero)
          throw new ErrorContacto("datos");
        await llamar("/rest/v1/rpc/registrar_telefono_portal", {
          _numero: numero,
          _revision: revision,
        });
      });
    },
    guardarPreferencia(
      canal: CanalPreferencia,
      seleccionada: boolean,
      consentimiento: boolean,
      revision: number,
      signal: AbortSignal,
    ) {
      return operar(signal, async (llamar) => {
        await llamar("/rest/v1/rpc/guardar_preferencia_portal", {
          _canal: canal,
          _seleccionada: seleccionada,
          _consentimiento: consentimiento,
          _revision: revision,
        });
      });
    },
    solicitarCorreo(valor: string, esperado: string | null, signal: AbortSignal) {
      return operar(signal, async (llamar) => {
        const correo = correoPerfilSchema.safeParse(valor);
        if (!correo.success) throw new ErrorContacto("datos");
        const perfil = await leer(llamar);
        if ((perfil.correo.cambioPendiente?.valor ?? null) !== esperado)
          throw new ErrorContacto("revision");
        if (perfil.correo.valor.toLowerCase() === correo.data.toLowerCase())
          throw new ErrorContacto("datos");
        await llamar("/auth/v1/user", { email: correo.data }, "PUT");
      });
    },
    confirmarCorreo(
      destino: "actual" | "nuevo",
      codigo: string,
      esperado: string,
      signal: AbortSignal,
    ) {
      return operar(signal, async (llamar) => {
        if (!/^\d{6}$/.test(codigo)) throw new ErrorContacto("codigo");
        const perfil = await leer(llamar);
        if (perfil.correo.cambioPendiente?.valor !== esperado) throw new ErrorContacto("revision");
        // La respuesta puede contener tokens nuevos. El portal conserva su sesión
        // validada y sólo vuelve a consultar la dirección autoritativa.
        await llamar("/auth/v1/verify", {
          email: destino === "actual" ? perfil.correo.valor : esperado,
          token: codigo,
          type: "email_change",
        });
      });
    },
  };
}
