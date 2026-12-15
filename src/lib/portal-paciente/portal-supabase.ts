import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { AccesoPortalPaciente } from "./acceso-datos";
import { cuentaDesdeUsuarioAuth, vinculoSesionSchema } from "./auth";
import {
  citaHospitalariaSchema,
  eventoNotificacionSchema,
  notificacionSchema,
  portalPacienteSchema,
  respuestaCitaSchema,
  solicitudEsperaSchema,
  type CitaHospitalaria,
  type RespuestaCita,
  type VinculacionPaciente,
} from "./contratos";

export type AlcancePortal = {
  cuentaId: string;
  vinculo: Extract<VinculacionPaciente, { estado: "verificada" }>;
};

const rechazosRespuesta = z.enum([
  "revision_obsoleta",
  "cita_no_asignada",
  "respuesta_existente",
  "fuera_de_ventana",
]);

export class ErrorPortal extends Error {
  constructor(
    readonly motivo: "autorizacion" | "conexion" | "contrato" | z.infer<typeof rechazosRespuesta>,
  ) {
    super(motivo);
    this.name = "ErrorPortal";
  }
}

export type RegistrarRespuesta = (
  cita: Pick<CitaHospitalaria, "id" | "revision">,
  estado: RespuestaCita["estado"],
  signal: AbortSignal,
) => Promise<RespuestaCita>;

const columnasCitas =
  "id,revision,especialidad,establecimiento,inicio_en,estado_hospitalario,abre_en,cierra_en";
const columnasEspera = "id,especialidad,establecimiento,estado_hospitalario,actualizada_en";
const columnasRespuestas = "cita_id,revision_cita,estado,registrada_en";
const columnasAvisos =
  "id,tipo_evento,titulo,mensaje,cita_id,revision_cita,solicitud_id,creada_en,leida_en,estado";
const filas = z.array(z.record(z.unknown()));
const tamanoPagina = 100;
const fechaAuth = z.string().datetime({ offset: true });

export function crearAccesoPortalSupabase(
  configuracion: { url: string; clave: string },
  auth: Pick<SupabaseClient["auth"], "getSession" | "getUser">,
  alcance: AlcancePortal,
  transporte: typeof fetch = fetch,
): AccesoPortalPaciente & {
  registrarRespuesta: RegistrarRespuesta;
  marcarAvisosLeidos: (id: string | null, signal: AbortSignal) => Promise<number>;
} {
  async function preparar(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const { data: sesion, error: errorSesion } = await auth.getSession();
    signal?.throwIfAborted();
    const token = sesion.session?.access_token;
    if (errorSesion || !token) throw new ErrorPortal("autorizacion");

    const { data, error } = await auth.getUser(token);
    signal?.throwIfAborted();
    if (error && (error.status === undefined || error.status === 0 || error.status >= 500)) {
      throw new ErrorPortal("conexion");
    }
    if (error || !data.user || !data.user.email || !data.user.email_confirmed_at) {
      throw new ErrorPortal("autorizacion");
    }
    const cuenta = cuentaDesdeUsuarioAuth(data.user);
    if (cuenta.id !== alcance.cuentaId) throw new ErrorPortal("autorizacion");

    // Fija el mismo token validado en todas las solicitudes de la operación.
    async function consultar(recurso: string, cuerpo?: Record<string, unknown>): Promise<unknown> {
      signal?.throwIfAborted();
      const response = await transporte(`${configuracion.url}/rest/v1/${recurso}`, {
        method: cuerpo ? "POST" : "GET",
        signal: signal ?? null,
        cache: "no-store",
        redirect: "error",
        headers: {
          apikey: configuracion.clave,
          Authorization: `Bearer ${token}`,
          "Cache-Control": "no-store",
          ...(cuerpo ? { "Content-Type": "application/json" } : {}),
        },
        ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
      });
      signal?.throwIfAborted();
      if (response.status === 401 || response.status === 403) throw new ErrorPortal("autorizacion");
      if (!response.ok) {
        if (response.status === 409 || response.status === 422) {
          const detalle: unknown = await response.json().catch(() => null);
          const rechazo = z.object({ message: rechazosRespuesta }).safeParse(detalle);
          if (rechazo.success) throw new ErrorPortal(rechazo.data.message);
        }
        throw new ErrorPortal("conexion");
      }
      return response.json().catch(() => {
        throw new ErrorPortal("contrato");
      });
    }

    async function comprobarVinculo() {
      const { cuentaId, vinculacion } = vinculoSesionSchema.parse(
        await consultar("rpc/estado_vinculacion_portal", {}),
      );
      if (
        cuentaId !== cuenta.id ||
        vinculacion.estado !== "verificada" ||
        vinculacion.fichaId !== alcance.vinculo.fichaId ||
        vinculacion.verificadaEn !== alcance.vinculo.verificadaEn
      ) {
        throw new ErrorPortal("autorizacion");
      }
      return vinculacion;
    }

    async function leerTodas<T>(
      tabla:
        | "portal_citas"
        | "portal_solicitudes_espera"
        | "portal_respuestas_citas"
        | "portal_notificaciones",
      columnas: string,
      convertir: (fila: Record<string, unknown>) => T,
      order = "id.asc",
    ) {
      const registros: T[] = [];
      const permitidas = new Set(columnas.split(","));
      for (let offset = 0; ; offset += tamanoPagina) {
        const query = new URLSearchParams({
          select: columnas,
          order,
          limit: String(tamanoPagina),
          offset: String(offset),
        });
        const pagina = filas.parse(await consultar(`${tabla}?${query}`));
        if (pagina.some((fila) => Object.keys(fila).some((clave) => !permitidas.has(clave)))) {
          throw new ErrorPortal("contrato");
        }
        registros.push(...pagina.map(convertir));
        if (pagina.length < tamanoPagina) return registros;
      }
    }

    return {
      cuenta,
      consultar,
      comprobarVinculo,
      leerTodas,
      email: data.user.email,
      emailConfirmadoEn: data.user.email_confirmed_at,
    };
  }

  async function operar<T>(
    signal: AbortSignal | undefined,
    ejecutar: (contexto: Awaited<ReturnType<typeof preparar>>) => Promise<T>,
  ): Promise<T> {
    try {
      return await ejecutar(await preparar(signal));
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof ErrorPortal) throw error;
      throw new ErrorPortal(error instanceof z.ZodError ? "contrato" : "conexion");
    }
  }

  return {
    obtenerPortal(signal) {
      return operar(
        signal,
        async ({ cuenta, email, emailConfirmadoEn, comprobarVinculo, leerTodas }) => {
          await comprobarVinculo();
          const [citas, solicitudesEspera, respuestasCitas, notificaciones] = await Promise.all([
            leerTodas("portal_citas", columnasCitas, (fila) =>
              citaHospitalariaSchema.parse({
                id: fila["id"],
                revision: fila["revision"],
                especialidad: fila["especialidad"],
                establecimiento: fila["establecimiento"],
                inicioEn: fila["inicio_en"],
                estadoHospitalario: fila["estado_hospitalario"],
                ventanaRespuesta:
                  fila["abre_en"] === null && fila["cierra_en"] === null
                    ? null
                    : { abreEn: fila["abre_en"], cierraEn: fila["cierra_en"] },
              }),
            ),
            leerTodas("portal_solicitudes_espera", columnasEspera, (fila) =>
              solicitudEsperaSchema.parse({
                id: fila["id"],
                especialidad: fila["especialidad"],
                establecimiento: fila["establecimiento"],
                estadoHospitalario: fila["estado_hospitalario"],
                actualizadaEn: fila["actualizada_en"],
              }),
            ),
            leerTodas(
              "portal_respuestas_citas",
              columnasRespuestas,
              (fila) =>
                respuestaCitaSchema.parse({
                  citaId: fila["cita_id"],
                  revisionCita: fila["revision_cita"],
                  estado: fila["estado"],
                  registradaEn: fila["registrada_en"],
                }),
              "cita_id.asc,revision_cita.asc",
            ),
            leerTodas(
              "portal_notificaciones",
              columnasAvisos,
              (fila) => {
                const evento = eventoNotificacionSchema.parse(fila["tipo_evento"]);
                const estado = z.enum(["disponible", "leida"]).parse(fila["estado"]);
                const leidaEn = fila["leida_en"];
                const esEspera = evento === "actualizacion_espera";
                if (
                  (estado === "disponible") !== (leidaEn === null) ||
                  (esEspera && (fila["cita_id"] !== null || fila["revision_cita"] !== null)) ||
                  (!esEspera && fila["solicitud_id"] !== null)
                ) {
                  throw new ErrorPortal("contrato");
                }
                return notificacionSchema.parse({
                  id: fila["id"],
                  estado,
                  evento,
                  tipo: evento === "recordatorio_cita" ? "recordatorio" : "aviso",
                  titulo: fila["titulo"],
                  mensaje: fila["mensaje"],
                  publicadaEn: fila["creada_en"],
                  leidaEn,
                  referencia: esEspera
                    ? { tipo: "solicitud", id: fila["solicitud_id"] }
                    : { tipo: "cita", id: fila["cita_id"], revision: fila["revision_cita"] },
                });
              },
              "creada_en.desc,id.desc",
            ),
          ]);
          const vinculacion = await comprobarVinculo();
          signal?.throwIfAborted();
          return portalPacienteSchema.parse({
            cuenta,
            vinculacion,
            citas,
            solicitudesEspera,
            respuestasCitas,
            contacto: {
              correo: {
                valor: email,
                estado: "verificado",
                verificadoEn: new Date(fechaAuth.parse(emailConfirmadoEn)).toISOString(),
              },
              telefono: null,
            },
            notificaciones,
            preferencias: { correo: false, sms: false, push: false },
          });
        },
      );
    },
    marcarAvisosLeidos(id, signal) {
      return operar(signal, async ({ consultar, comprobarVinculo }) => {
        await comprobarVinculo();
        const total = z
          .number()
          .int()
          .nonnegative()
          .parse(await consultar("rpc/marcar_avisos_portal_leidos", { _id: id }));
        await comprobarVinculo();
        signal.throwIfAborted();
        return total;
      });
    },
    registrarRespuesta(cita, estado, signal) {
      return operar(signal, async ({ consultar, comprobarVinculo }) => {
        await comprobarVinculo();
        const recibo = respuestaCitaSchema.parse(
          await consultar("rpc/registrar_respuesta_cita_portal", {
            _cita: cita.id,
            _revision: cita.revision,
            _estado: estado,
          }),
        );
        if (
          recibo.citaId !== cita.id ||
          recibo.revisionCita !== cita.revision ||
          recibo.estado !== estado
        ) {
          throw new ErrorPortal("contrato");
        }
        await comprobarVinculo();
        signal.throwIfAborted();
        return recibo;
      });
    },
  };
}
