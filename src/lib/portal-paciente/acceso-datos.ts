import type { PortalPaciente } from "./contratos";

/** Cada instancia lee en el contexto de una sola cuenta. */
export interface AccesoPortalPaciente {
  obtenerPortal(signal?: AbortSignal): Promise<PortalPaciente | null>;
}
