import { z } from "zod";
import { identificadorSchema, instanteSchema } from "./contratos";

export const canalesPreferencia = ["interna", "correo", "sms", "push"] as const;
export type CanalPreferencia = (typeof canalesPreferencia)[number];
export const correoPerfilSchema = z.string().trim().max(254).email();
const revision = z.number().int().min(0).max(2147483647);
const fecha = instanteSchema.nullable();
const preferencia = z
  .object({
    seleccionada: z.boolean(),
    consentidaEn: fecha,
    revocadaEn: fecha,
    disponible: z.boolean(),
    entregaHabilitada: z.boolean(),
    revision,
    actualizadaEn: fecha,
  })
  .strict();

const formatoTelefono = /^\+[1-9][0-9]{6,14}$/;
const formatoChileno = /^\+56[2-9][0-9]{8}$/;
export function normalizarTelefono(entrada: string) {
  const limpio = entrada.trim().replace(/[ ().-]/g, "");
  const numero = /^[2-9][0-9]{8}$/.test(limpio) ? `+56${limpio}` : limpio.replace(/^0056/, "+56");
  if (!formatoTelefono.test(numero) || (numero.startsWith("+56") && !formatoChileno.test(numero))) {
    return null;
  }
  return numero;
}

export const perfilContactoSchema = z
  .object({
    cuentaId: identificadorSchema,
    correo: z
      .object({
        valor: correoPerfilSchema,
        estado: z.literal("verificado"),
        verificadoEn: instanteSchema,
        cambioPendiente: z
          .object({ valor: correoPerfilSchema, solicitadoEn: fecha })
          .strict()
          .nullable(),
      })
      .strict(),
    telefono: z.discriminatedUnion("estado", [
      z
        .object({
          estado: z.literal("sin_registrar"),
          valor: z.null(),
          revision,
          actualizadoEn: fecha,
        })
        .strict(),
      z
        .object({
          estado: z.literal("pendiente"),
          valor: z.string().refine((valor) => normalizarTelefono(valor) === valor),
          revision,
          actualizadoEn: instanteSchema,
        })
        .strict(),
    ]),
    preferencias: z
      .object({ interna: preferencia, correo: preferencia, sms: preferencia, push: preferencia })
      .strict(),
  })
  .strict();

export type PerfilContacto = z.infer<typeof perfilContactoSchema>;
