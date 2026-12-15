import { z } from "zod";

export const id = z.string().uuid();
export const instante = z.string().datetime({ offset: true }).refine(
  (valor) => !/\.\d{7,}/.test(valor) && Number.isFinite(Date.parse(valor)),
  "Use una precisión máxima de microsegundos",
);
const texto = z.string().trim().min(1).max(120);
export const referenciaOficial = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/);
const revision = z.number().int().positive();
const base = z.object({ id });
const porRevision = z.object({ citacionId: id, revision });

export const estadoVinculo = z.enum(["pendiente", "verificado", "revocado"]);
export const rolInstitucional = z.enum(["some", "jefatura_cae", "administracion_tecnica"]);
export const estadoOficial = z.enum(["confirmada", "cancelada", "realizada", "inasistencia_constatada"]);
export const calidadProyeccion = z.enum(["vigente", "por_conciliar"]);
export const claseSolicitud = z.enum(["oportuna", "especial"]);
export const estadoSolicitud = z.enum([
  "recibida", "en_revision", "requiere_conciliacion",
  "cancelacion_oficial_registrada", "cerrada_sin_cancelacion",
]);
export const atencionReasignada = z.enum(["sin_constancia", "realizada", "no_realizada"]);
export const tipoAviso = z.enum(["recordatorio", "actualizacion_citacion", "agradecimiento"]);
export const accionAuditable = z.enum([
  "vinculo_registrado", "permiso_registrado", "citacion_registrada", "revision_registrada",
  "solicitud_recibida", "solicitud_actualizada", "liberacion_registrada",
  "reasignacion_registrada", "atencion_registrada",
]);

export const especialidadCae = base.extend({
  codigo: referenciaOficial, nombre: texto, activa: z.boolean(),
}).strict();
export const identidadPaciente = base.extend({
  referenciaInstitucional: referenciaOficial,
}).strict();
export const vinculacionPaciente = base.extend({
  cuentaId: id, pacienteId: id, estado: estadoVinculo, actualizadoEn: instante,
}).strict();
export const identidadFuncionario = base.extend({ cuentaId: id }).strict();
export const permisoInstitucional = base.extend({
  funcionarioId: id, rol: rolInstitucional, especialidadId: id.nullable(),
  vigenteDesde: instante, revocadoEn: instante.nullable(),
}).strict().superRefine((permiso, ctx) => {
  if ((permiso.rol === "administracion_tecnica") !== (permiso.especialidadId === null)) {
    ctx.addIssue({ code: "custom", path: ["especialidadId"], message: "Ámbito incompatible con el rol" });
  }
});
export const citacionConfirmada = base.extend({
  pacienteId: id, fuente: referenciaOficial, ambito: referenciaOficial,
  referenciaOficial, revisionActual: revision,
}).strict();
export const revisionCitacion = porRevision.extend({
  especialidadId: id, estadoOficial, calidad: calidadProyeccion,
  inicioEn: instante, confirmadaEn: instante, constatadaEn: instante, establecimiento: texto,
}).strict();
export const invitacion = base.merge(porRevision).extend({
  emitidaEn: instante, venceEn: instante,
  estado: z.enum(["emitida", "consumida", "revocada", "vencida"]),
}).strict();
export const solicitudCancelacion = base.merge(porRevision).extend({
  operacionId: id, clase: claseSolicitud, estado: estadoSolicitud, recibidaEn: instante,
}).strict();
export const resolucionSolicitud = base.extend({
  solicitudId: id, estado: z.enum(["cancelacion_oficial_registrada", "cerrada_sin_cancelacion"]),
  revisionResolucion: revision, resueltaEn: instante,
}).strict();
export const liberacionCupo = base.merge(porRevision).extend({
  referenciaOficial, constatadaEn: instante,
}).strict();
export const reasignacionRegistrada = base.extend({
  liberacionId: id, referenciaOficial, constatadaEn: instante, atencion: atencionReasignada,
}).strict();
export const notificacion = base.extend({
  tipo: tipoAviso, creadaEn: instante, leidaEn: instante.nullable(),
}).strict();
export const preferencias = z.object({ pushAutorizado: z.boolean(), actualizadoEn: instante }).strict();
export const eventoAuditoria = base.extend({
  actorId: id, entidadId: id, especialidadId: id.nullable(),
  accion: accionAuditable, creadoEn: instante,
}).strict();

export type EstadoSolicitud = z.infer<typeof estadoSolicitud>;
export type EstadoOficial = z.infer<typeof estadoOficial>;
export type ClaseSolicitud = z.infer<typeof claseSolicitud>;
