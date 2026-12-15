import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RespuestaPacienteCita } from "@/components/app/RespuestaPacienteCita";
import type { CitaHospitalaria, RespuestaCita } from "@/lib/portal-paciente/contratos";
import { ErrorPortal, type RegistrarRespuesta } from "@/lib/portal-paciente/portal-supabase";

const ahora = Date.now();
const iso = (delta: number) => new Date(ahora + delta).toISOString();
const cita: CitaHospitalaria = {
  id: "a3000000-0000-4000-8000-000000000001",
  revision: 1,
  especialidad: "Traumatología",
  establecimiento: "Centro sintético",
  inicioEn: iso(86_400_000),
  estadoHospitalario: "asignada",
  ventanaRespuesta: { abreEn: iso(-600_000), cierraEn: iso(600_000) },
};
const recibo: RespuestaCita = {
  citaId: cita.id,
  revisionCita: cita.revision,
  estado: "confirmada",
  registradaEn: iso(0),
};

function escenario(enviar = vi.fn<RegistrarRespuesta>()) {
  const registrada = vi.fn();
  const actualizar = vi.fn();
  const vista = (c: CitaHospitalaria = cita, r: RespuestaCita | undefined = undefined) => (
    <RespuestaPacienteCita
      cita={c}
      respuesta={r}
      enviar={enviar}
      registrada={registrada}
      actualizar={actualizar}
    />
  );
  return { vista, registrada, enviar, actualizar };
}

describe("Respuesta a una cita", () => {
  it("requiere confirmación y espera el recibo del servidor", async () => {
    let resolver!: (value: RespuestaCita) => void;
    const envio = new Promise<RespuestaCita>((r) => {
      resolver = r;
    });
    const { vista, registrada, enviar } = escenario(
      vi.fn<RegistrarRespuesta>().mockReturnValue(envio),
    );
    const { rerender } = render(vista());
    fireEvent.click(screen.getByRole("button", { name: "Confirmar asistencia" }));
    expect(screen.getByRole("alertdialog")).toBeVisible();
    expect(enviar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Registrar respuesta" }));
    const procesando = screen.getByRole("button", { name: "Registrando…" });
    expect(procesando).toBeDisabled();
    fireEvent.click(procesando);
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Asistencia confirmada")).not.toBeInTheDocument();
    await act(async () => resolver(recibo));
    expect(registrada).toHaveBeenCalledWith(recibo);
    rerender(vista(cita, recibo));
    expect(screen.getByRole("status")).toHaveTextContent("Registrada en Conecta Salud");
    expect(screen.queryByRole("button", { name: "No podré asistir" })).not.toBeInTheDocument();
  });

  it("permite reintentar la misma inasistencia tras un fallo de red sin anunciar cancelación", async () => {
    const inasistencia = { ...recibo, estado: "inasistencia_informada" as const };
    const { vista, registrada, enviar } = escenario(
      vi
        .fn<RegistrarRespuesta>()
        .mockRejectedValueOnce(new ErrorPortal("conexion"))
        .mockResolvedValue(inasistencia),
    );
    const { rerender } = render(vista());
    fireEvent.click(screen.getByRole("button", { name: "No podré asistir" }));
    fireEvent.click(screen.getByRole("button", { name: "Registrar respuesta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("reintentar la misma respuesta");
    expect(registrada).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar envío" }));
    await act(async () => {});
    expect(enviar.mock.calls.map(([, estado]) => estado)).toEqual([
      "inasistencia_informada",
      "inasistencia_informada",
    ]);
    expect(registrada).toHaveBeenCalledWith(inasistencia);
    rerender(vista(cita, inasistencia));
    expect(screen.getByRole("status")).toHaveTextContent("Inasistencia informada");
    expect(screen.queryByText(/cancelada/i)).not.toBeInTheDocument();
  });

  it("aborta una respuesta tardía al desmontar el alcance anterior de sesión", async () => {
    let resolver!: (value: RespuestaCita) => void;
    const tardia = new Promise<RespuestaCita>((r) => {
      resolver = r;
    });
    const { vista, registrada, enviar } = escenario(
      vi.fn<RegistrarRespuesta>().mockReturnValue(tardia),
    );
    const { unmount } = render(vista());
    fireEvent.click(screen.getByRole("button", { name: "Confirmar asistencia" }));
    fireEvent.click(screen.getByRole("button", { name: "Registrar respuesta" }));
    const signal = enviar.mock.calls[0]?.[2];
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => resolver(recibo));
    expect(registrada).not.toHaveBeenCalled();
  });

  it("distingue ventana cerrada y cancelación hospitalaria", () => {
    const { vista } = escenario();
    const { rerender } = render(
      vista({ ...cita, ventanaRespuesta: { abreEn: iso(-2000), cierraEn: iso(-1000) } }),
    );
    expect(screen.getByText("Ventana de respuesta cerrada.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Confirmar asistencia" })).not.toBeInTheDocument();
    rerender(vista({ ...cita, revision: 2, estadoHospitalario: "cancelada" }));
    expect(screen.getByText("Cancelada por la fuente hospitalaria.")).toBeVisible();
    expect(screen.getByText("La fuente hospitalaria modificó esta cita.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "No podré asistir" })).not.toBeInTheDocument();
  });

  it("revalida el acceso al recibir un rechazo de autorización en el envío", async () => {
    const { vista, actualizar, registrada } = escenario(
      vi.fn<RegistrarRespuesta>().mockRejectedValue(new ErrorPortal("autorizacion")),
    );
    render(vista());
    fireEvent.click(screen.getByRole("button", { name: "Confirmar asistencia" }));
    fireEvent.click(screen.getByRole("button", { name: "Registrar respuesta" }));
    await act(async () => {});
    expect(actualizar).toHaveBeenCalledOnce();
    expect(registrada).not.toHaveBeenCalled();
  });
});
