import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  PortalPacientePrivado,
  separarCitas,
  type SeccionPortal,
} from "@/components/app/PortalPacientePrivado";
import { ErrorPortal } from "@/lib/portal-paciente/portal-supabase";
import { crearAccesoPortalFixture, cuentasFixture } from "@/lib/portal-paciente/fixtures";
import { claveCachePortalPrivado } from "@/lib/portal-paciente/use-auth-paciente";

const { leer, marcar } = vi.hoisted(() => ({ leer: vi.fn(), marcar: vi.fn() }));
vi.mock("@/lib/portal-paciente/auth-navegador", () => ({
  crearPortalEnNavegador: () => ({ obtenerPortal: leer, marcarAvisosLeidos: marcar }),
  portalUsaDatosLocales: () => true,
}));

async function datosDe(cuentaId: string) {
  const datos = await crearAccesoPortalFixture(cuentaId).obtenerPortal();
  if (!datos || datos.vinculacion.estado !== "verificada")
    throw new Error("Fixture de prueba no válido");
  return { datos, alcance: { cuentaId, vinculo: datos.vinculacion } };
}

function vista(
  alcance: Awaited<ReturnType<typeof datosDe>>["alcance"],
  seccion: SeccionPortal,
  cache: QueryClient,
  cambiarSeccion = vi.fn(),
) {
  return (
    <QueryClientProvider client={cache}>
      <PortalPacientePrivado
        alcance={alcance}
        seccion={seccion}
        cambiarSeccion={cambiarSeccion}
        actualizar={vi.fn()}
        cerrarSesion={vi.fn()}
      />
    </QueryClientProvider>
  );
}

describe("Interfaz del portal privado", () => {
  it("muestra la cita en horario chileno y navega con controles etiquetados", async () => {
    const { datos, alcance } = await datosDe(cuentasFixture.pacienteA);
    const cache = new QueryClient();
    const navegar = vi.fn();
    leer.mockReset().mockResolvedValue(datos);
    render(vista(alcance, "citas", cache, navegar));
    expect((await screen.findAllByText(/10:00/))[0]).toBeVisible();
    expect(screen.getByRole("heading", { name: "Historial y citas canceladas" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /notificaciones/i }));
    expect(navegar).toHaveBeenCalledWith("avisos");
    expect(screen.getByText(/datos sintéticos/i)).toBeVisible();
  });

  it("distingue una bandeja vacía de un fallo de consulta", async () => {
    const { datos, alcance } = await datosDe(cuentasFixture.pacienteA);
    leer.mockReset().mockResolvedValue({ ...datos, notificaciones: [] });
    const cache = new QueryClient();
    const { rerender } = render(vista(alcance, "avisos", cache));
    expect(await screen.findByText("No tiene notificaciones para mostrar.")).toBeVisible();
    expect(screen.queryByText(/revise el detalle de su próxima cita/i)).not.toBeInTheDocument();
    leer.mockRejectedValue(new ErrorPortal("contrato"));
    await act(async () => {
      await cache.refetchQueries({ queryKey: claveCachePortalPrivado });
    });
    rerender(vista(alcance, "citas", cache));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no pudimos comprobar el formato/i);
    expect(screen.queryByText("Traumatología")).not.toBeInTheDocument();
  });

  it("filtra los avisos, marca una lectura y actualiza el contador", async () => {
    const { datos, alcance } = await datosDe(cuentasFixture.pacienteA);
    const cita = datos.citas[0]!;
    const aviso = {
      ...datos.notificaciones[0]!,
      titulo: "Nueva asignación sintética",
      estado: "disponible" as const,
      referencia: { tipo: "cita" as const, id: cita.id, revision: cita.revision },
    };
    leer.mockReset().mockResolvedValueOnce({ ...datos, notificaciones: [aviso] });
    leer.mockResolvedValue({ ...datos, notificaciones: [{ ...aviso, estado: "leida" }] });
    marcar.mockReset().mockResolvedValue(1);
    render(vista(alcance, "avisos", new QueryClient()));
    expect(await screen.findByText(aviso.titulo)).toBeVisible();
    expect(screen.getByRole("button", { name: "Ver cita" })).toBeVisible();
    const nav = screen.getByRole("button", { name: "Notificaciones" });
    expect(nav).toHaveAttribute("aria-description", "1 sin leer");
    fireEvent.click(screen.getByRole("button", { name: "Sin leer" }));
    fireEvent.click(screen.getByRole("button", { name: "Marcar como leída" }));
    expect(await screen.findByText("No tiene notificaciones sin leer.")).toBeVisible();
    expect(marcar).toHaveBeenCalledWith(aviso.id, expect.any(AbortSignal));
    expect(nav).not.toHaveAttribute("aria-description");
  });

  it("ignora el resultado tardío de A tras cancelar la consulta y mostrar B", async () => {
    const a = await datosDe(cuentasFixture.pacienteA);
    const b = await datosDe(cuentasFixture.pacienteB);
    const cache = new QueryClient();
    let resolver!: (datos: typeof a.datos) => void;
    const tardia = new Promise<typeof a.datos>((resolve) => {
      resolver = resolve;
    });
    leer.mockReset().mockReturnValueOnce(tardia).mockResolvedValue(b.datos);
    const { rerender } = render(vista(a.alcance, "perfil", cache));
    await waitFor(() => expect(leer).toHaveBeenCalledTimes(1));
    const signal = leer.mock.calls[0]?.[0] as AbortSignal;
    await act(async () => {
      await cache.cancelQueries({ queryKey: claveCachePortalPrivado });
      cache.removeQueries({ queryKey: claveCachePortalPrivado });
      rerender(vista(b.alcance, "perfil", cache));
    });
    expect(signal.aborted).toBe(true);
    expect(await screen.findByText(b.datos.contacto.correo!.valor)).toBeVisible();
    await act(async () => {
      resolver(a.datos);
      await tardia;
    });
    expect(screen.queryByText(a.datos.contacto.correo!.valor)).not.toBeInTheDocument();
    expect(
      cache.getQueriesData({ queryKey: [...claveCachePortalPrivado, a.alcance.cuentaId] }),
    ).toEqual([]);
  });

  it("separa próximas asignaciones, citas pasadas y cancelaciones", async () => {
    const { datos } = await datosDe(cuentasFixture.pacienteA);
    const futura = datos.citas.find((c) => c.estadoHospitalario === "asignada")!;
    const cancelada = { ...futura, estadoHospitalario: "cancelada" as const };
    const resultado = separarCitas([...datos.citas, cancelada], Date.parse("2026-11-25T15:00:00Z"));
    expect(resultado.futuras).toEqual([futura]);
    expect(resultado.historicas).toContain(cancelada);
    expect(resultado.historicas).toHaveLength(2);
  });
});
