import { instanteSchema, type CitaHospitalaria } from "./contratos";

export const zonaHorariaPortal = "America/Santiago";

const formatoCita = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: zonaHorariaPortal,
  hourCycle: "h23",
});

export function presentarFechaCita(instante: string): string {
  return formatoCita.format(new Date(instanteSchema.parse(instante)));
}

export type DisponibilidadRespuesta =
  | { permitida: true }
  | {
      permitida: false;
      motivo: "cita_no_asignada" | "sin_ventana" | "ventana_no_abierta" | "ventana_cerrada";
    };

export function evaluarVentanaRespuesta(
  cita: CitaHospitalaria,
  ahora: string,
): DisponibilidadRespuesta {
  const tiempo = Date.parse(instanteSchema.parse(ahora));
  if (cita.estadoHospitalario !== "asignada") {
    return { permitida: false, motivo: "cita_no_asignada" };
  }

  const ventana = cita.ventanaRespuesta;
  if (!ventana) return { permitida: false, motivo: "sin_ventana" };
  if (tiempo >= Date.parse(ventana.cierraEn)) {
    return { permitida: false, motivo: "ventana_cerrada" };
  }
  if (tiempo < Date.parse(ventana.abreEn)) {
    return { permitida: false, motivo: "ventana_no_abierta" };
  }

  return { permitida: true };
}
