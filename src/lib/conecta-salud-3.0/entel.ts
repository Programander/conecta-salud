import type { Row } from "read-excel-file";
import { z } from "zod";

export const motivos = {
  transporte: "Problemas de transporte o traslado",
  laboral: "Motivos laborales",
  academico: "Motivos académicos",
  personal: "Motivos personales o familiares",
  salud: "Problemas de salud",
  horario: "Incompatibilidad de horario",
  otra_atencion: "Ya recibió atención por otra vía",
  no_requiere: "No requiere actualmente la atención",
  otro: "Otro motivo",
  reservado: "Prefiero no indicar el motivo",
} as const;
export function normalizarRut(valor: string) {
  const entrada = valor.trim().toUpperCase();
  if (!/^([1-9]\d{0,7}|[1-9]\d{0,2}(\.\d{3}){1,2})-?[0-9K]$/.test(entrada)) return null;
  const limpio = entrada.replace(/[.-]/g, ""),
    cuerpo = limpio.slice(0, -1);
  if (cuerpo.length > 8) return null;
  const suma = [...cuerpo].reverse().reduce((s, n, i) => s + Number(n) * (2 + (i % 6)), 0);
  const digito = (11 - (suma % 11)) % 11,
    verificador = digito === 10 ? "K" : String(digito);
  return limpio.endsWith(verificador) ? cuerpo + "-" + verificador : null;
}
export const campos = {
  rut: "RUT",
  nombre: "Nombre",
  telefono: "Teléfono",
  correo: "Correo",
  comuna: "Comuna",
  especialidad: "Especialidad",
  profesional: "Profesional",
  fecha: "Fecha",
  hora: "Hora",
  confirmacion: "Estado de confirmación",
  referencia: "Identificador de cita",
} as const;
export type Campo = keyof typeof campos;
export const claves = Object.keys(campos) as Campo[];
export const obligatorios: Campo[] = ["rut", "fecha", "hora", "confirmacion", "referencia"];
const simple = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
export function asociar(titulos: string[]) {
  return Object.fromEntries(
    claves.map((c) => [c, titulos.findIndex((s) => [simple(campos[c]), c].includes(simple(s)))]),
  ) as Record<Campo, number>;
}
export function proyectar(filas: Row[], mapa: Record<Campo, number>) {
  return filas.map(
    (f) =>
      Object.fromEntries(
        claves.map((c) => {
          const v = f[mapa[c]];
          if (v instanceof Date)
            return [c, c === "hora" ? v.toISOString().slice(11, 16) : v.toISOString().slice(0, 10)];
          if (c === "hora" && typeof v === "number" && v >= 0 && v < 1) {
            const mins = Math.round(v * 1440);
            return [
              c,
              [Math.floor(mins / 60), mins % 60].map((n) => String(n).padStart(2, "0")).join(":"),
            ];
          }
          const texto = String(v ?? "").trim();
          if (c === "fecha" && /^\d{2}[/-]\d{2}[/-]\d{4}$/.test(texto))
            return [c, texto.split(/[/-]/).reverse().join("-")];
          return [c, texto];
        }),
      ) as Record<Campo, string>,
  );
}
export const conteo = z.object({
  aceptada: z.number(),
  rechazada: z.number(),
  actualizada: z.number(),
  sin_cambios: z.number(),
});
export const resultadoCarga = z.object({
  conteo,
  filas: z.array(
    z.object({ fila: z.number(), estado: z.string(), detalle: z.string().nullable() }),
  ),
});
export const estadistica = z.object({
  motivos: z.array(z.object({ codigo: z.string(), etiqueta: z.string(), n: z.number() })),
  total: z.number(),
  oportunos: z.number(),
  horas: z.number().nullable(),
  nsp: z
    .object({ elegibles: z.number(), inasistencias: z.number(), fuente: z.string() })
    .nullable(),
});
