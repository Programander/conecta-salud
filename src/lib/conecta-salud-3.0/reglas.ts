import { id, instante, type ClaseSolicitud, type EstadoOficial, type EstadoSolicitud } from "./contratos";

function microsegundos(valor: string) {
  const iso = instante.parse(valor);
  const fraccion = /\.(\d+)/.exec(iso)?.[1] ?? "";
  return BigInt(Date.parse(iso)) * 1000n + BigInt(fraccion.padEnd(6, "0").slice(3));
}

export function clasificarSolicitud(inicio: string, recibido: string): ClaseSolicitud | null {
  const margen = microsegundos(inicio) - microsegundos(recibido);
  if (margen <= 0n) return null;
  return margen >= 259_200_000_000n ? "oportuna" : "especial";
}

export const formatearEnSantiago = (valor: string) => new Intl.DateTimeFormat("es-CL", {
  timeZone: "America/Santiago",
  dateStyle: "medium",
  timeStyle: "short",
}).format(new Date(instante.parse(valor)));

const transiciones: Record<EstadoSolicitud, readonly EstadoSolicitud[]> = {
  recibida: ["en_revision", "requiere_conciliacion"],
  en_revision: ["requiere_conciliacion", "cancelacion_oficial_registrada", "cerrada_sin_cancelacion"],
  requiere_conciliacion: ["en_revision"],
  cancelacion_oficial_registrada: [],
  cerrada_sin_cancelacion: [],
};

export function admiteTransicionSolicitud(desde: EstadoSolicitud, hacia: EstadoSolicitud) {
  return transiciones[desde].includes(hacia);
}

export function admiteRevisionOficial(desde: EstadoOficial, hacia: EstadoOficial) {
  return desde === "confirmada" || desde === hacia;
}

export function coincideRevision(actual: number, esperada: number) {
  return Number.isSafeInteger(actual) && actual > 0 && actual === esperada;
}

export const claveAgradecimiento = (liberacionId: string) => `agradecimiento:${id.parse(liberacionId).toLowerCase()}`;
