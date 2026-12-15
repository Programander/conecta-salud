import { describe, expect, it } from "vitest";
import {
  citacionConfirmada, identidadPaciente, instante, invitacion, permisoInstitucional,
  reasignacionRegistrada, resolucionSolicitud,
} from "./contratos";
import {
  admiteRevisionOficial, admiteTransicionSolicitud, clasificarSolicitud,
  claveAgradecimiento, coincideRevision, formatearEnSantiago,
} from "./reglas";

const id = "24f92da4-32db-4b0b-afef-d5724916606e";
const fecha = "2026-09-08T12:00:00-03:00";

describe("contratos 3.0", () => {
  it("exige instantes con zona y precisión compatible con PostgreSQL", () => {
    expect(instante.safeParse(fecha).success).toBe(true);
    expect(instante.safeParse("2026-09-08T12:00:00").success).toBe(false);
    expect(instante.safeParse("2026-09-08T12:00:00.1234567Z").success).toBe(false);
  });

  it("excluye RUT, diagnósticos y tokens del contrato de lectura", () => {
    expect(identidadPaciente.safeParse({ id, referenciaInstitucional: "ref_sintetica", rut: "omitido" }).success).toBe(false);
    expect(citacionConfirmada.safeParse({
      id, pacienteId: id, fuente: "manual", ambito: "cae", referenciaOficial: "ref", revisionActual: 1,
      diagnostico: "omitido",
    }).success).toBe(false);
    expect(invitacion.safeParse({
      id, citacionId: id, revision: 1, emitidaEn: fecha, venceEn: fecha, estado: "emitida", token: "omitido",
    }).success).toBe(false);
  });

  it("exige especialidad para SOME y jefatura, con administración separada", () => {
    const asignacion = { id, funcionarioId: id, vigenteDesde: fecha, revocadoEn: null };
    expect(permisoInstitucional.safeParse({ ...asignacion, rol: "some", especialidadId: id }).success).toBe(true);
    expect(permisoInstitucional.safeParse({ ...asignacion, rol: "some", especialidadId: null }).success).toBe(false);
    expect(permisoInstitucional.safeParse({ ...asignacion, rol: "jefatura_cae", especialidadId: null }).success).toBe(false);
    expect(permisoInstitucional.safeParse({ ...asignacion, rol: "administracion_tecnica", especialidadId: null }).success).toBe(true);
  });

  it("distingue resolución, reasignación y atención constatada", () => {
    expect(resolucionSolicitud.safeParse({
      id, solicitudId: id, estado: "recibida", revisionResolucion: 2, resueltaEn: fecha,
    }).success).toBe(false);
    expect(reasignacionRegistrada.parse({
      id, liberacionId: id, referenciaOficial: "asignacion_sintetica", constatadaEn: fecha, atencion: "sin_constancia",
    }).atencion).toBe("sin_constancia");
  });
});

describe("reglas 3.0", () => {
  it.each([
    ["2026-09-05T14:59:59.999999Z", "oportuna"],
    ["2026-09-05T15:00:00.000000Z", "oportuna"],
    ["2026-09-05T15:00:00.000001Z", "especial"],
    ["2026-09-08T14:59:59.999999Z", "especial"],
    ["2026-09-08T15:00:00.000000Z", null],
    ["2026-09-08T15:00:00.000001Z", null],
  ])("clasifica el instante %s por reloj absoluto", (recibido, resultado) => {
    expect(clasificarSolicitud(fecha, recibido)).toBe(resultado);
  });

  it("trata el cambio de horario chileno como duración real", () => {
    expect(clasificarSolicitud(fecha, "2026-09-05T11:00:00-04:00")).toBe("oportuna");
    expect(clasificarSolicitud(fecha, "2026-09-05T12:00:00-04:00")).toBe("especial");
    expect(formatearEnSantiago("2026-09-05T15:00:00Z")).toContain("11:00");
    expect(formatearEnSantiago("2026-09-08T15:00:00Z")).toContain("12:00");
  });

  it("exige revisión vigente y transiciones explícitas", () => {
    expect(coincideRevision(2, 1)).toBe(false);
    expect(coincideRevision(2, 2)).toBe(true);
    expect(admiteTransicionSolicitud("recibida", "cancelacion_oficial_registrada")).toBe(false);
    expect(admiteTransicionSolicitud("en_revision", "cancelacion_oficial_registrada")).toBe(true);
    expect(admiteTransicionSolicitud("cerrada_sin_cancelacion", "en_revision")).toBe(false);
    expect(admiteRevisionOficial("cancelada", "confirmada")).toBe(false);
  });

  it("prepara una clave de agradecimiento estable por liberación", () => {
    expect(claveAgradecimiento(id.toUpperCase())).toBe(`agradecimiento:${id}`);
  });
});
