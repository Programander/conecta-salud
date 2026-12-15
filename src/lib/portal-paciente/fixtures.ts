import type { AccesoPortalPaciente } from "./acceso-datos";
import { portalPacienteSchema, type PortalPaciente } from "./contratos";

export const relojFixture = "2026-11-25T15:00:00Z";

export const cuentasFixture = {
  pacienteA: "00000000-0000-4000-8000-000000000001",
  pacienteB: "00000000-0000-4000-8000-000000000002",
  sinVincular: "00000000-0000-4000-8000-000000000003",
} as const;

const creadaEn = "2026-11-01T12:00:00Z";
const verificadaEn = "2026-11-02T12:00:00Z";
const establecimiento = "Centro de Salud Ficticio";
const citaFuturaId = "00000000-0000-4000-8000-000000000201";
const citaPasadaId = "00000000-0000-4000-8000-000000000202";

const portales: PortalPaciente[] = [
  {
    cuenta: { id: cuentasFixture.pacienteA, creadaEn },
    vinculacion: {
      estado: "verificada",
      fichaId: "00000000-0000-4000-8000-000000000101",
      verificadaEn,
    },
    contacto: {
      correo: {
        estado: "verificado",
        valor: "paciente-a@example.invalid",
        verificadoEn: verificadaEn,
      },
      telefono: null,
    },
    solicitudesEspera: [
      {
        id: "00000000-0000-4000-8000-000000000301",
        especialidad: "Traumatología",
        establecimiento,
        estadoHospitalario: "cita_asignada",
        actualizadaEn: "2026-11-22T12:00:00Z",
      },
    ],
    citas: [
      {
        id: citaFuturaId,
        revision: 1,
        especialidad: "Traumatología",
        establecimiento,
        inicioEn: "2026-11-28T13:00:00Z",
        estadoHospitalario: "asignada",
        ventanaRespuesta: {
          abreEn: "2026-11-24T09:00:00-03:00",
          cierraEn: "2026-11-27T12:00:00Z",
        },
      },
      {
        id: citaPasadaId,
        revision: 1,
        especialidad: "Traumatología",
        establecimiento,
        inicioEn: "2026-11-17T13:00:00Z",
        estadoHospitalario: "realizada",
        ventanaRespuesta: {
          abreEn: "2026-11-13T13:00:00Z",
          cierraEn: "2026-11-16T13:00:00Z",
        },
      },
    ],
    respuestasCitas: [
      {
        citaId: citaPasadaId,
        revisionCita: 1,
        estado: "confirmada",
        registradaEn: "2026-11-15T12:00:00Z",
      },
    ],
    notificaciones: [
      {
        id: "00000000-0000-4000-8000-000000000401",
        estado: "disponible",
        tipo: "recordatorio",
        titulo: "Cita de demostración",
        mensaje: "Revise el detalle de su próxima cita en el portal de prueba.",
        publicadaEn: "2026-11-25T12:00:00Z",
      },
    ],
    preferencias: { correo: false, sms: false, push: false },
  },
  {
    cuenta: { id: cuentasFixture.pacienteB, creadaEn },
    vinculacion: {
      estado: "verificada",
      fichaId: "00000000-0000-4000-8000-000000000102",
      verificadaEn,
    },
    contacto: {
      correo: { estado: "pendiente", valor: "paciente-b@example.invalid" },
      telefono: null,
    },
    solicitudesEspera: [
      {
        id: "00000000-0000-4000-8000-000000000302",
        especialidad: "Oftalmología",
        establecimiento,
        estadoHospitalario: "en_espera",
        actualizadaEn: "2026-11-20T12:00:00Z",
      },
    ],
    citas: [],
    respuestasCitas: [],
    notificaciones: [
      {
        id: "00000000-0000-4000-8000-000000000402",
        estado: "leida",
        tipo: "aviso",
        titulo: "Solicitud de demostración",
        mensaje: "El estado de su solicitud ficticia está disponible en el portal de prueba.",
        publicadaEn: "2026-11-20T12:00:00Z",
      },
    ],
    preferencias: { correo: false, sms: false, push: false },
  },
  {
    cuenta: { id: cuentasFixture.sinVincular, creadaEn },
    vinculacion: { estado: "sin_vincular" },
    contacto: {
      correo: { estado: "sin_verificar", valor: "sin-vincular@example.invalid" },
      telefono: null,
    },
    solicitudesEspera: [],
    citas: [],
    respuestasCitas: [],
    notificaciones: [],
    preferencias: { correo: false, sms: false, push: false },
  },
];

/** Adaptador exclusivo para pruebas. Elegir un ID sintético no autentica a nadie. */
export function crearAccesoPortalFixture(cuentaId: string): AccesoPortalPaciente {
  return {
    async obtenerPortal() {
      const portal = portales.find(({ cuenta }) => cuenta.id === cuentaId);
      // Zod valida y devuelve una copia independiente del fixture.
      return portal ? portalPacienteSchema.parse(portal) : null;
    },
  };
}
