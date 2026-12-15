import { describe, expect, it } from "vitest";
import {
  citaHospitalariaSchema,
  datosContactoSchema,
  instanteSchema,
  notificacionSchema,
  portalPacienteSchema,
  respuestaCitaSchema,
  solicitudEsperaSchema,
  vinculacionPacienteSchema,
} from "./contratos";
import { crearAccesoPortalFixture, cuentasFixture, relojFixture } from "./fixtures";
import { evaluarVentanaRespuesta, presentarFechaCita } from "./respuestas";

async function leerFixture(cuentaId: string = cuentasFixture.pacienteA) {
  const portal = await crearAccesoPortalFixture(cuentaId).obtenerPortal();
  if (!portal) throw new Error("Falta el portal sintético esperado");
  return portal;
}

async function leerCitaFutura() {
  const { citas } = await leerFixture();
  const cita = citas.find(({ inicioEn }) => Date.parse(inicioEn) > Date.parse(relojFixture));
  if (!cita?.ventanaRespuesta) throw new Error("Falta una cita futura con ventana de respuesta");
  return { cita, ventana: cita.ventanaRespuesta };
}

describe("Contratos del portal del paciente", () => {
  it("valida instantes ISO con zona explícita y precisión de milisegundos", () => {
    expect(instanteSchema.parse("2026-11-25T12:00:00.123-03:00")).toBe(
      "2026-11-25T12:00:00.123-03:00",
    );
    for (const valor of [
      "2026-11-25T12:00:00",
      "2026-11-25T12:00:00.1234Z",
      "2026-11-25T12:00:00-03:75",
      "2026-02-30T12:00:00Z",
      "25/11/2026",
    ]) {
      expect(instanteSchema.safeParse(valor).success).toBe(false);
    }
  });

  it("rechaza identificadores no válidos y campos clínicos o de posición", async () => {
    const portal = await leerFixture();
    expect(
      portalPacienteSchema.safeParse({
        ...portal,
        cuenta: { ...portal.cuenta, id: "cuenta-sin-uuid" },
      }).success,
    ).toBe(false);

    const [solicitud] = portal.solicitudesEspera;
    for (const campo of ["diagnostico", "prioridadClinica", "posicionEstimada"]) {
      expect(solicitudEsperaSchema.safeParse({ ...solicitud, [campo]: "ejemplo" }).success).toBe(
        false,
      );
    }
  });

  it("valida el formato y la evidencia temporal del contacto verificado", async () => {
    const { contacto } = await leerFixture();
    expect(datosContactoSchema.safeParse(contacto).success).toBe(true);
    expect(
      datosContactoSchema.safeParse({
        ...contacto,
        correo: { estado: "verificado", valor: "nombre@example.invalid" },
      }).success,
    ).toBe(false);
    expect(
      datosContactoSchema.safeParse({
        ...contacto,
        telefono: { estado: "pendiente", valor: "123" },
      }).success,
    ).toBe(false);
  });

  it("distingue vinculación verificada, pendiente y revocada", async () => {
    const { vinculacion } = await leerFixture();
    expect(vinculacionPacienteSchema.safeParse(vinculacion).success).toBe(true);
    expect(
      vinculacionPacienteSchema.safeParse({
        estado: "pendiente",
        solicitadaEn: relojFixture,
      }).success,
    ).toBe(true);
    expect(
      vinculacionPacienteSchema.safeParse({ estado: "revocada", revocadaEn: relojFixture }).success,
    ).toBe(true);
    expect(
      vinculacionPacienteSchema.safeParse({
        estado: "verificada",
        rut: "declarado-en-registro",
        verificadaEn: relojFixture,
      }).success,
    ).toBe(false);
  });

  it("mantiene separados los estados de una cita, una respuesta y un aviso", async () => {
    const { cita } = await leerCitaFutura();
    const respuesta = {
      citaId: cita.id,
      revisionCita: cita.revision,
      estado: "inasistencia_informada",
      registradaEn: relojFixture,
    };
    expect(respuestaCitaSchema.parse(respuesta).estado).toBe("inasistencia_informada");
    expect(
      citaHospitalariaSchema.safeParse({
        ...cita,
        estadoHospitalario: respuesta.estado,
      }).success,
    ).toBe(false);
    expect(respuestaCitaSchema.safeParse({ ...respuesta, estado: "cancelada" }).success).toBe(
      false,
    );
    expect(cita.estadoHospitalario).toBe("asignada");

    const { notificaciones } = await leerFixture();
    expect(
      notificacionSchema.safeParse({ ...notificaciones[0], estado: "entregada_por_sms" }).success,
    ).toBe(false);
  });

  it("rechaza citas duplicadas y respuestas ajenas, adelantadas o repetidas", async () => {
    const portal = await leerFixture();
    const [cita] = portal.citas;
    expect(
      portalPacienteSchema.safeParse({ ...portal, citas: [...portal.citas, cita] }).success,
    ).toBe(false);

    const [respuesta] = portal.respuestasCitas;
    for (const respuestasCitas of [
      [{ ...respuesta, citaId: cuentasFixture.pacienteB }],
      [{ ...respuesta, revisionCita: 2 }],
      [respuesta, respuesta],
    ]) {
      expect(portalPacienteSchema.safeParse({ ...portal, respuestasCitas }).success).toBe(false);
    }
  });

  it("acepta una respuesta histórica vinculada con una revisión anterior", async () => {
    const portal = await leerFixture();
    const citaRespondida = portal.respuestasCitas[0]?.citaId;
    const citas = portal.citas.map((cita) =>
      cita.id === citaRespondida ? { ...cita, revision: 2 } : cita,
    );
    expect(portalPacienteSchema.safeParse({ ...portal, citas }).success).toBe(true);
  });
});

describe("Ventanas de respuesta", () => {
  it("incluye la apertura y excluye el cierre, aunque se usen offsets distintos", async () => {
    const { cita, ventana } = await leerCitaFutura();
    expect(evaluarVentanaRespuesta(cita, "2026-11-24T11:59:59.999Z")).toEqual({
      permitida: false,
      motivo: "ventana_no_abierta",
    });
    expect(evaluarVentanaRespuesta(cita, ventana.abreEn)).toEqual({ permitida: true });
    expect(evaluarVentanaRespuesta(cita, relojFixture)).toEqual({ permitida: true });
    expect(evaluarVentanaRespuesta(cita, "2026-11-27T11:59:59.999Z")).toEqual({ permitida: true });
    expect(evaluarVentanaRespuesta(cita, "2026-11-27T09:00:00-03:00")).toEqual({
      permitida: false,
      motivo: "ventana_cerrada",
    });
  });

  it("rechaza citas canceladas, realizadas y sin ventana", async () => {
    const { cita } = await leerCitaFutura();
    for (const estadoHospitalario of ["cancelada", "realizada"] as const) {
      expect(evaluarVentanaRespuesta({ ...cita, estadoHospitalario }, relojFixture)).toEqual({
        permitida: false,
        motivo: "cita_no_asignada",
      });
    }
    expect(evaluarVentanaRespuesta({ ...cita, ventanaRespuesta: null }, relojFixture)).toEqual({
      permitida: false,
      motivo: "sin_ventana",
    });
    expect(evaluarVentanaRespuesta(cita, cita.inicioEn)).toEqual({
      permitida: false,
      motivo: "ventana_cerrada",
    });
  });

  it("valida el orden de la ventana y evita cierres posteriores a la cita", async () => {
    const { cita, ventana } = await leerCitaFutura();
    expect(
      citaHospitalariaSchema.safeParse({
        ...cita,
        ventanaRespuesta: { abreEn: ventana.cierraEn, cierraEn: ventana.abreEn },
      }).success,
    ).toBe(false);
    expect(
      citaHospitalariaSchema.safeParse({
        ...cita,
        ventanaRespuesta: { ...ventana, cierraEn: "2026-11-29T13:00:00Z" },
      }).success,
    ).toBe(false);
    expect(
      citaHospitalariaSchema.safeParse({
        ...cita,
        ventanaRespuesta: { ...ventana, cierraEn: cita.inicioEn },
      }).success,
    ).toBe(true);
  });

  it("presenta un mismo instante en la hora de Santiago", () => {
    const vista = presentarFechaCita("2026-11-25T02:30:00Z");
    expect(vista).toBe(presentarFechaCita("2026-11-24T23:30:00-03:00"));
    expect(vista).toContain("24");
    expect(vista).toContain("23:30");
    expect(presentarFechaCita("2026-07-15T02:30:00Z")).toContain("22:30");
  });
});

describe("Aislamiento lógico del adaptador de fixtures", () => {
  it("devuelve una sola cuenta y separa citas, espera, contacto, respuestas y avisos", async () => {
    const [a, b] = await Promise.all([
      leerFixture(cuentasFixture.pacienteA),
      leerFixture(cuentasFixture.pacienteB),
    ]);
    expect(a.cuenta.id).toBe(cuentasFixture.pacienteA);
    expect(b.cuenta.id).toBe(cuentasFixture.pacienteB);
    expect(a.citas).toHaveLength(2);
    expect(a.respuestasCitas).toHaveLength(1);
    expect(b.citas).toEqual([]);
    expect(b.respuestasCitas).toEqual([]);
    expect(b.solicitudesEspera[0]?.id).not.toBe(a.solicitudesEspera[0]?.id);
    expect(b.notificaciones[0]?.id).not.toBe(a.notificaciones[0]?.id);
    expect(b.contacto.correo?.valor).not.toBe(a.contacto.correo?.valor);
  });

  it("limita una cuenta sin vincular a sus propios datos de cuenta", async () => {
    const portal = await leerFixture(cuentasFixture.sinVincular);
    expect(portal.vinculacion.estado).toBe("sin_vincular");
    expect(portal.contacto.correo?.estado).toBe("sin_verificar");
    expect([
      portal.citas,
      portal.solicitudesEspera,
      portal.respuestasCitas,
      portal.notificaciones,
    ]).toEqual([[], [], [], []]);
    expect(await crearAccesoPortalFixture("desconocida").obtenerPortal()).toBeNull();
  });

  it("rechaza datos de seguimiento cuando la vinculación deja de estar verificada", async () => {
    const portal = await leerFixture();
    expect(
      portalPacienteSchema.safeParse({
        ...portal,
        vinculacion: { estado: "revocada", revocadaEn: relojFixture },
      }).success,
    ).toBe(false);
  });

  it("entrega copias nuevas de cada lectura conservando los identificadores", async () => {
    const acceso = crearAccesoPortalFixture(cuentasFixture.pacienteA);
    const original = await acceso.obtenerPortal();
    if (!original) throw new Error("Falta el portal sintético esperado");
    const ids = original.citas.map(({ id }) => id);
    original.citas.splice(0);
    original.preferencias.sms = true;

    const releido = await acceso.obtenerPortal();
    expect(releido?.citas.map(({ id }) => id)).toEqual(ids);
    expect(releido?.preferencias.sms).toBe(false);
  });
});
