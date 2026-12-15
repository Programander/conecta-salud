import { z } from "zod";

export const identificadorSchema = z.string().uuid();
export const instanteSchema = z
  .string()
  .datetime({ offset: true })
  .regex(
    /T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/,
    "Use un instante con segundos, hasta tres decimales y zona Z o ±HH:MM",
  );
const textoBreve = z.string().trim().min(1).max(160);
const revisionSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export const cuentaPacienteSchema = z
  .object({ id: identificadorSchema, creadaEn: instanteSchema })
  .strict();

export const vinculacionPacienteSchema = z.discriminatedUnion("estado", [
  z.object({ estado: z.literal("sin_vincular") }).strict(),
  z.object({ estado: z.literal("pendiente"), solicitadaEn: instanteSchema }).strict(),
  z
    .object({
      estado: z.literal("verificada"),
      fichaId: identificadorSchema,
      verificadaEn: instanteSchema,
    })
    .strict(),
  z.object({ estado: z.literal("revocada"), revocadaEn: instanteSchema }).strict(),
]);

function contactoSchema(valor: z.ZodString) {
  return z.discriminatedUnion("estado", [
    z.object({ valor, estado: z.literal("sin_verificar") }).strict(),
    z.object({ valor, estado: z.literal("pendiente") }).strict(),
    z.object({ valor, estado: z.literal("verificado"), verificadoEn: instanteSchema }).strict(),
  ]);
}

export const datosContactoSchema = z
  .object({
    correo: contactoSchema(z.string().trim().max(254).email()).nullable(),
    telefono: contactoSchema(
      z.string().regex(/^\+[1-9]\d{6,14}$/, "Use formato internacional"),
    ).nullable(),
  })
  .strict();

export const estadoHospitalarioEsperaSchema = z.enum([
  "en_espera",
  "cita_asignada",
  "atendida",
  "cerrada",
]);

export const solicitudEsperaSchema = z
  .object({
    id: identificadorSchema,
    especialidad: textoBreve,
    establecimiento: textoBreve,
    estadoHospitalario: estadoHospitalarioEsperaSchema,
    actualizadaEn: instanteSchema,
  })
  .strict();

export const estadoHospitalarioCitaSchema = z.enum(["asignada", "cancelada", "realizada"]);

export const citaHospitalariaSchema = z
  .object({
    id: identificadorSchema,
    revision: revisionSchema,
    especialidad: textoBreve,
    establecimiento: textoBreve,
    inicioEn: instanteSchema,
    estadoHospitalario: estadoHospitalarioCitaSchema,
    ventanaRespuesta: z
      .object({ abreEn: instanteSchema, cierraEn: instanteSchema })
      .strict()
      .nullable(),
  })
  .strict()
  .superRefine(({ inicioEn, ventanaRespuesta }, ctx) => {
    if (ventanaRespuesta === null) return;

    const abre = Date.parse(ventanaRespuesta.abreEn);
    const cierra = Date.parse(ventanaRespuesta.cierraEn);
    if (abre >= cierra || cierra > Date.parse(inicioEn)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ventanaRespuesta"],
        message: "La ventana debe abrir antes de cerrar y cerrar a más tardar al inicio de la cita",
      });
    }
  });

export const estadoRespuestaPacienteSchema = z.enum(["confirmada", "inasistencia_informada"]);

export const respuestaCitaSchema = z
  .object({
    citaId: identificadorSchema,
    revisionCita: revisionSchema,
    estado: estadoRespuestaPacienteSchema,
    registradaEn: instanteSchema,
  })
  .strict();

export const estadoNotificacionSchema = z.enum(["disponible", "leida", "archivada"]);
export const eventoNotificacionSchema = z.enum([
  "nueva_cita",
  "actualizacion_cita",
  "cancelacion_cita",
  "actualizacion_espera",
  "recordatorio_cita",
  "respuesta_confirmada",
  "respuesta_inasistencia",
]);

export const notificacionSchema = z
  .object({
    id: identificadorSchema,
    estado: estadoNotificacionSchema,
    tipo: z.enum(["aviso", "recordatorio"]),
    titulo: textoBreve,
    mensaje: z.string().trim().min(1).max(500),
    publicadaEn: instanteSchema,
    evento: eventoNotificacionSchema.optional(),
    leidaEn: instanteSchema.nullable().optional(),
    referencia: z
      .discriminatedUnion("tipo", [
        z
          .object({ tipo: z.literal("cita"), id: identificadorSchema, revision: revisionSchema })
          .strict(),
        z.object({ tipo: z.literal("solicitud"), id: identificadorSchema }).strict(),
      ])
      .optional(),
  })
  .strict();

export const preferenciasComunicacionSchema = z
  .object({ correo: z.boolean(), sms: z.boolean(), push: z.boolean() })
  .strict();

export const portalPacienteSchema = z
  .object({
    cuenta: cuentaPacienteSchema,
    vinculacion: vinculacionPacienteSchema,
    contacto: datosContactoSchema,
    solicitudesEspera: z.array(solicitudEsperaSchema),
    citas: z.array(citaHospitalariaSchema),
    respuestasCitas: z.array(respuestaCitaSchema),
    notificaciones: z.array(notificacionSchema),
    preferencias: preferenciasComunicacionSchema,
  })
  .strict()
  .superRefine((portal, ctx) => {
    if (
      portal.vinculacion.estado !== "verificada" &&
      (portal.citas.length ||
        portal.solicitudesEspera.length ||
        portal.respuestasCitas.length ||
        portal.notificaciones.length)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["vinculacion"],
        message: "Los datos de seguimiento requieren una ficha vinculada y verificada",
      });
    }

    const citasPorId = new Map(portal.citas.map((cita) => [cita.id, cita]));
    if (citasPorId.size !== portal.citas.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["citas"],
        message: "El identificador de cada cita debe ser único en el portal",
      });
    }

    const respuestasVistas = new Set<string>();
    portal.respuestasCitas.forEach((respuesta, index) => {
      const cita = citasPorId.get(respuesta.citaId);
      const clave = `${respuesta.citaId}:${respuesta.revisionCita}`;
      if (!cita || respuesta.revisionCita > cita.revision || respuestasVistas.has(clave)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["respuestasCitas", index],
          message:
            "La respuesta debe corresponder a una cita del portal y ser única para su revisión",
        });
      }
      respuestasVistas.add(clave);
    });
  });

export type CuentaPaciente = z.infer<typeof cuentaPacienteSchema>;
export type VinculacionPaciente = z.infer<typeof vinculacionPacienteSchema>;
export type DatosContacto = z.infer<typeof datosContactoSchema>;
export type SolicitudEspera = z.infer<typeof solicitudEsperaSchema>;
export type CitaHospitalaria = z.infer<typeof citaHospitalariaSchema>;
export type RespuestaCita = z.infer<typeof respuestaCitaSchema>;
export type Notificacion = z.infer<typeof notificacionSchema>;
export type PreferenciasComunicacion = z.infer<typeof preferenciasComunicacionSchema>;
export type PortalPaciente = z.infer<typeof portalPacienteSchema>;
