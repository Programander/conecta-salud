import { useLayoutEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { EstadoVisual, MensajeVisual } from "./VisualPaciente";
import { Button } from "@/components/ui/button";
import type { Notificacion } from "@/lib/portal-paciente/contratos";
import { ErrorPortal } from "@/lib/portal-paciente/portal-supabase";
import { presentarFechaCita } from "@/lib/portal-paciente/respuestas";

const etiquetas = {
  nueva_cita: "Nueva cita",
  actualizacion_cita: "Cambio de cita",
  cancelacion_cita: "Cancelación",
  actualizacion_espera: "Lista de espera",
  recordatorio_cita: "Recordatorio",
  respuesta_confirmada: "Confirmación",
  respuesta_inasistencia: "Aviso de inasistencia",
} as const;

export function ordenarAvisos(avisos: Notificacion[]) {
  return avisos
    .filter((aviso) => aviso.estado !== "archivada")
    .sort(
      (a, b) => Date.parse(b.publicadaEn) - Date.parse(a.publicadaEn) || b.id.localeCompare(a.id),
    );
}

export function FechaAviso({ fecha }: { fecha: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      <time dateTime={fecha}>{presentarFechaCita(fecha)}</time> · Hora de Chile
    </p>
  );
}

export type AccionReferencia = { etiqueta: string; abrir: () => void };

export function NotificacionesPaciente({
  avisos,
  marcar,
  referencia,
  actualizar,
}: {
  avisos: Notificacion[];
  marcar: (id: string | null, signal: AbortSignal) => Promise<void>;
  referencia: (aviso: Notificacion) => AccionReferencia | null;
  actualizar: () => void;
}) {
  const [soloSinLeer, filtrar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<{ id: string | null } | null>(null);
  const operacion = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => operacion.current?.abort(), []);

  async function leer(id: string | null) {
    if (operacion.current) return;
    const control = new AbortController();
    operacion.current = control;
    setError(null);
    setOcupado(true);
    try {
      await marcar(id, control.signal);
    } catch (fallo) {
      if (control.signal.aborted) return;
      if (fallo instanceof ErrorPortal && fallo.motivo === "autorizacion") actualizar();
      else setError({ id });
    } finally {
      if (!control.signal.aborted) {
        operacion.current = null;
        setOcupado(false);
      }
    }
  }

  const ordenados = ordenarAvisos(avisos);
  const sinLeer = ordenados.filter((aviso) => aviso.estado === "disponible");
  const visibles = soloSinLeer ? sinLeer : ordenados;

  return (
    <div className="space-y-4" aria-busy={ocupado}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filtrar notificaciones" className="flex gap-2">
          <Button
            variant={soloSinLeer ? "outline" : "secondary"}
            aria-pressed={!soloSinLeer}
            onClick={() => filtrar(false)}
          >
            Todas
          </Button>
          <Button
            variant={soloSinLeer ? "secondary" : "outline"}
            aria-pressed={soloSinLeer}
            onClick={() => filtrar(true)}
          >
            Sin leer
          </Button>
        </div>
        {sinLeer.length > 0 && (
          <Button variant="outline" disabled={ocupado} onClick={() => void leer(null)}>
            Marcar todas como leídas
          </Button>
        )}
      </div>
      {ocupado && (
        <MensajeVisual tono="informacion" role="status">
          Actualizando notificaciones…
        </MensajeVisual>
      )}
      {error && (
        <MensajeVisual tono="error" role="alert">
          <p>No pudimos actualizar la lectura.</p>
          <Button className="mt-2" variant="outline" onClick={() => void leer(error.id)}>
            Reintentar
          </Button>
        </MensajeVisual>
      )}
      {visibles.length === 0 && (
        <p className="rounded-xl border bg-card p-5 text-muted-foreground">
          {soloSinLeer
            ? "No tiene notificaciones sin leer."
            : "No tiene notificaciones para mostrar."}
        </p>
      )}
      <ul className="space-y-3">
        {visibles.map((aviso) => {
          const destino = referencia(aviso);
          const pendiente = aviso.estado === "disponible";
          return (
            <li
              key={aviso.id}
              className={`cs-tarjeta space-y-3 p-4 sm:p-5 ${pendiente ? "border-l-4 border-l-primary" : ""}`}
            >
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">
                  {aviso.evento ? etiquetas[aviso.evento] : "Aviso"}
                </Badge>
                <EstadoVisual tono={pendiente ? "informacion" : "exito"}>
                  {pendiente ? "Sin leer" : "Leída"}
                </EstadoVisual>
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-semibold text-primary-deep">{aviso.titulo}</h3>
                <p>{aviso.mensaje}</p>
                <FechaAviso fecha={aviso.publicadaEn} />
              </div>
              {(destino || pendiente) && (
                <div className="flex flex-wrap gap-2">
                  {destino && (
                    <Button variant="outline" onClick={destino.abrir}>
                      {destino.etiqueta}
                    </Button>
                  )}
                  {pendiente && (
                    <Button variant="ghost" disabled={ocupado} onClick={() => void leer(aviso.id)}>
                      Marcar como leída
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
