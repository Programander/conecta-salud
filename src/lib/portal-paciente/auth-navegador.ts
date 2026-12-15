import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { crearServicioAuthPaciente, type ServicioAuthPaciente } from "./auth";
import { crearLectorVinculacion } from "./vinculacion-supabase";
import { crearAccesoPortalSupabase, ErrorPortal, type AlcancePortal } from "./portal-supabase";
import { crearAccesoContacto, ErrorContacto } from "./contactos-supabase";

export function validarConfiguracionAuth(url: unknown, clave: unknown) {
  if (
    typeof url !== "string" ||
    typeof clave !== "string" ||
    !/^sb_publishable_[\w-]+$/.test(clave)
  ) {
    return null;
  }

  try {
    const endpoint = new URL(url);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
    if (
      (endpoint.protocol !== "https:" && !(loopback && endpoint.protocol === "http:")) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash ||
      endpoint.pathname !== "/"
    ) {
      return null;
    }
    return { url: endpoint.origin, clave };
  } catch {
    return null;
  }
}

function configuracionDelNavegador() {
  if (typeof window === "undefined" || window.self !== window.top) return null;
  return validarConfiguracionAuth(
    import.meta.env["VITE_SUPABASE_URL"],
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  );
}

export function crearPortalEnNavegador(alcance: AlcancePortal) {
  const configuracion = configuracionDelNavegador();
  if (!configuracion) throw new ErrorPortal("conexion");
  return crearAccesoPortalSupabase(configuracion, supabase.auth, alcance);
}

export function crearPerfilContactoEnNavegador(cuentaId: string) {
  const configuracion = configuracionDelNavegador();
  if (!configuracion) throw new ErrorContacto("conexion");
  return crearAccesoContacto(configuracion, supabase.auth, cuentaId);
}

export function portalUsaDatosLocales() {
  const configuracion = configuracionDelNavegador();
  return (
    configuracion !== null &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(configuracion.url).hostname)
  );
}

export function crearAuthPacienteEnNavegador(): ServicioAuthPaciente | null {
  const configuracion = configuracionDelNavegador();
  if (!configuracion) return null;

  // Las plantillas de este flujo usan códigos ingresados en el formulario.
  // Limpia la URL antes de que el cliente generado pueda interpretar un retorno implícito.
  if (window.location.search || window.location.hash) {
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }

  return crearServicioAuthPaciente(
    supabase.auth,
    () =>
      createClient(configuracion.url, configuracion.clave, {
        auth: {
          storageKey: "conecta-salud-recuperacion",
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: {
          fetch(input, init) {
            const headers = new Headers(init?.headers);
            if (headers.get("Authorization") === `Bearer ${configuracion.clave}`) {
              headers.delete("Authorization");
            }
            return fetch(input, { ...init, headers });
          },
        },
      }).auth,
    // Limita el puente hasta que se regeneren los tipos con el esquema aprobado.
    crearLectorVinculacion(supabase as unknown as Parameters<typeof crearLectorVinculacion>[0]),
  );
}
