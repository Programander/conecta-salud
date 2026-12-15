import { useLayoutEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { CitaHospitalaria, RespuestaCita } from "@/lib/portal-paciente/contratos";
import { ErrorPortal, type RegistrarRespuesta } from "@/lib/portal-paciente/portal-supabase";
import { evaluarVentanaRespuesta, presentarFechaCita } from "@/lib/portal-paciente/respuestas";

const tituloRespuesta = {
  confirmada: "Asistencia confirmada",
  inasistencia_informada: "Inasistencia informada",
};
const errorEnvio = {
  conexion: "No pudimos comprobar si se registró. Puede reintentar la misma respuesta.",
  contrato: "No pudimos comprobar el recibo. Puede reintentar la misma respuesta.",
  autorizacion: "Su acceso necesita una nueva comprobación.",
  revision_obsoleta: "La fuente hospitalaria modificó la cita. Actualice los datos.",
  cita_no_asignada: "La cita cambió de estado. Actualice los datos.",
  respuesta_existente: "Ya hay una respuesta registrada para esta cita. Actualice los datos.",
  fuera_de_ventana: "La cita está fuera de su ventana de respuesta. Actualice los datos.",
};
const estadoVentana = {
  sin_ventana: "Esta cita no tiene una ventana de respuesta habilitada.",
  ventana_no_abierta: "La ventana de respuesta aún no se abre.",
  ventana_cerrada: "Ventana de respuesta cerrada.",
  cita_no_asignada: "",
};

export function RespuestaPacienteCita({
  cita,
  respuesta,
  enviar,
  registrada,
  actualizar,
}: {
  cita: CitaHospitalaria;
  respuesta: RespuestaCita | undefined;
  enviar: RegistrarRespuesta;
  registrada: (respuesta: RespuestaCita) => void;
  actualizar: () => void;
}) {
  const [elegida, setElegida] = useState<RespuestaCita["estado"] | null>(null);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<keyof typeof errorEnvio | null>(null);
  const envio = useRef<AbortController | null>(null);
  const controlDeApertura = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => () => envio.current?.abort(), []);

  const ventana = evaluarVentanaRespuesta(cita, new Date().toISOString());
  const reintento = error === "conexion" || error === "contrato";

  function elegir(estado: RespuestaCita["estado"] | null) {
    setError(null);
    setElegida(estado);
  }

  async function confirmar() {
    if (!elegida || envio.current) return;
    const control = new AbortController();
    envio.current = control;
    setProcesando(true);
    setError(null);
    try {
      const recibo = await enviar(cita, elegida, control.signal);
      if (control.signal.aborted) return;
      elegir(null);
      registrada(recibo);
    } catch (fallo) {
      if (control.signal.aborted) return;
      if (fallo instanceof ErrorPortal && fallo.motivo === "autorizacion") {
        elegir(null);
        actualizar();
        return;
      }
      setError(fallo instanceof ErrorPortal ? fallo.motivo : "conexion");
    } finally {
      envio.current = null;
      if (!control.signal.aborted) setProcesando(false);
    }
  }

  return (
    <div className="mt-4 space-y-3 border-t pt-3">
      {cita.revision > 1 && (
        <p className="text-sm font-medium">La fuente hospitalaria modificó esta cita.</p>
      )}
      {cita.estadoHospitalario === "cancelada" && (
        <p className="text-sm font-medium">Cancelada por la fuente hospitalaria.</p>
      )}
      {respuesta ? (
        <div role="status" className="rounded-lg bg-secondary p-3">
          <p className="font-semibold text-primary-deep">{tituloRespuesta[respuesta.estado]}</p>
          <p className="text-sm">
            Registrada en Conecta Salud el{" "}
            <time dateTime={respuesta.registradaEn}>
              {presentarFechaCita(respuesta.registradaEn)}
            </time>
            .
          </p>
        </div>
      ) : (
        cita.estadoHospitalario === "asignada" && (
          <>
            <p className="font-semibold">Respuesta pendiente</p>
            {ventana.permitida ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="min-h-11"
                  onClick={(evento) => {
                    controlDeApertura.current = evento.currentTarget;
                    elegir("confirmada");
                  }}
                >
                  Confirmar asistencia
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={(evento) => {
                    controlDeApertura.current = evento.currentTarget;
                    elegir("inasistencia_informada");
                  }}
                >
                  No podré asistir
                </Button>
              </div>
            ) : (
              <p className="text-muted-foreground">{estadoVentana[ventana.motivo]}</p>
            )}
          </>
        )
      )}

      <AlertDialog
        open={elegida !== null}
        onOpenChange={(abierto) => {
          if (!abierto && !envio.current) elegir(null);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(evento) => {
            if (controlDeApertura.current?.isConnected) {
              evento.preventDefault();
              controlDeApertura.current.focus();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {elegida === "confirmada" ? "Confirmar asistencia" : "Informar que no podrá asistir"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Su respuesta quedará registrada en Conecta Salud para esta versión de la cita. La
              asignación se mantiene y el portal no permite cambiar la respuesta registrada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {errorEnvio[error]}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={procesando}>Volver</AlertDialogCancel>
            {error && !reintento ? (
              <Button
                type="button"
                onClick={() => {
                  elegir(null);
                  actualizar();
                }}
              >
                Actualizar datos
              </Button>
            ) : (
              <Button type="button" disabled={procesando} onClick={() => void confirmar()}>
                {procesando
                  ? "Registrando…"
                  : reintento
                    ? "Reintentar envío"
                    : "Registrar respuesta"}
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
