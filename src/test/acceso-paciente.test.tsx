import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccesoPaciente } from "@/components/app/AccesoPaciente";
import type { ServicioAuthPaciente } from "@/lib/portal-paciente/auth";
import { routeTree } from "@/routeTree.gen";

const crearServicio = vi.hoisted(() => vi.fn<() => ServicioAuthPaciente | null>());
vi.mock("@/lib/portal-paciente/auth-navegador", () => ({
  crearAuthPacienteEnNavegador: crearServicio,
}));

function crearVistaAcceso(iniciarRegistro = false) {
  const root = createRootRoute();
  const inicio = createRoute({ getParentRoute: () => root, path: "/", component: () => null });
  const acceso = createRoute({
    getParentRoute: () => root,
    path: "/acceso-paciente",
    component: () => <AccesoPaciente iniciarRegistro={iniciarRegistro} />,
  });
  const router = createRouter({
    routeTree: root.addChildren([inicio, acceso]),
    history: createMemoryHistory({ initialEntries: ["/acceso-paciente"] }),
  });
  const vista = (
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  return { router, vista };
}

describe("Entrada al portal del paciente", () => {
  it("abre el formulario de registro desde la acción de la portada", async () => {
    crearServicio.mockReturnValue({
      leerSesion: async () => ({ estado: "no_autenticado" }),
      ejecutar: vi.fn(),
      suscribir: () => () => undefined,
      cerrarSesion: async () => ({ ok: true }),
    });
    render(crearVistaAcceso(true).vista);
    expect(await screen.findByRole("button", { name: "Crear cuenta" })).toBeVisible();
    expect(screen.getByLabelText("Contraseña")).toHaveAttribute("autocomplete", "new-password");
  });

  it("registra rutas distintas para el acceso y la demo", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/acceso-paciente").at(-1)?.routeId).toBe("/acceso-paciente");
    expect(router.matchRoutes("/paciente").at(-1)?.routeId).toBe("/paciente");
  });

  it("muestra un error controlado sin ofrecer ingreso de demostración", async () => {
    crearServicio.mockReturnValue(null);
    render(crearVistaAcceso().vista);
    expect(await screen.findByRole("alert")).toHaveTextContent("no está habilitado");
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
    expect(screen.queryByText("Cuenta demo")).not.toBeInTheDocument();
  });

  it("renderiza carga pública en SSR sin inicializar el servicio del navegador", async () => {
    crearServicio.mockClear();
    const { router, vista } = crearVistaAcceso();
    await router.load();
    const html = renderToString(vista);
    expect(html).toContain("Comprobando su sesión");
    expect(html).not.toContain("<input");
    expect(crearServicio).not.toHaveBeenCalled();
  });

  it("envía el formulario de ingreso y muestra una cuenta sin ficha", async () => {
    const leerSesion = vi
      .fn<ServicioAuthPaciente["leerSesion"]>()
      .mockResolvedValueOnce({ estado: "no_autenticado" })
      .mockResolvedValue({
        estado: "autenticado",
        cuenta: { id: "00000000-0000-4000-8000-000000000001", creadaEn: "2026-11-25T12:00:00Z" },
        vinculacion: { estado: "sin_vincular" },
      });
    const ejecutar = vi.fn<ServicioAuthPaciente["ejecutar"]>().mockResolvedValue({ ok: true });
    crearServicio.mockReturnValue({
      leerSesion,
      ejecutar,
      suscribir: () => () => undefined,
      cerrarSesion: async () => ({ ok: true }),
    });
    render(crearVistaAcceso().vista);
    fireEvent.change(await screen.findByLabelText("Correo electrónico"), {
      target: { value: "paciente@example.invalid" },
    });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "clave-ficticia" } });
    fireEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }));
    expect(
      await screen.findByRole("heading", { name: "Cuenta sin ficha vinculada" }),
    ).toBeVisible();
    expect(ejecutar).toHaveBeenCalledWith({
      accion: "ingreso",
      correo: "paciente@example.invalid",
      contrasena: "clave-ficticia",
    });
    expect(screen.queryByText(/seguimiento de atenciones/i)).not.toBeInTheDocument();
  });
});
