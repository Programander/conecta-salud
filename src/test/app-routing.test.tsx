import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  rootRouteId,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { Route as TelemedicinaRoute } from "@/routes/telemedicina";
import { Route as InicioRoute } from "@/routes/index";

describe("App routing", () => {
  it("promueve ingreso y registro sin presentar las rutas demo en la portada", async () => {
    const component = InicioRoute.options.component;
    if (!component) throw new Error("Falta la portada.");
    const root = createRootRoute();
    const inicio = createRoute({ getParentRoute: () => root, path: "/", component });
    const acceso = createRoute({ getParentRoute: () => root, path: "/cs3/paciente" });
    const router = createRouter({
      routeTree: root.addChildren([inicio, acceso]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    const { container } = render(<RouterProvider router={router} />);
    expect(
      await screen.findByRole("heading", { name: "Tu salud, más cerca de ti." }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Iniciar sesión" })).toHaveAttribute(
      "href",
      "/cs3/paciente",
    );
    expect(screen.getByRole("link", { name: "Crear una cuenta" })).toHaveAttribute(
      "href",
      "/cs3/paciente?modo=registro",
    );
    expect(
      container.querySelector(
        'a:is([href="/paciente"],[href="/funcionarios"],[href="/telemedicina"])',
      ),
    ).toBeNull();
  });

  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("shows only general information on the public telemedicine page", async () => {
    // The minimal root avoids waiting for the app shell's stylesheets in jsdom.
    const component = TelemedicinaRoute.options.component;
    if (!component) throw new Error("The telemedicine route is missing its component.");
    const root = createRootRoute();
    const route = createRoute({
      getParentRoute: () => root,
      path: "/telemedicina",
      component,
    });
    const router = createRouter({
      routeTree: root.addChildren([route]),
      history: createMemoryHistory({ initialEntries: ["/telemedicina"] }),
    });

    render(<RouterProvider router={router} />);

    expect(await screen.findByRole("heading", { name: "Controles asignados" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Consultar mis citas" })).toHaveAttribute(
      "href",
      "/paciente",
    );
    expect(
      screen.queryByRole("heading", { name: /solicitudes|disponibilidad remota/i }),
    ).toBeNull();
    expect(screen.queryByText("Control post kinesiología")).toBeNull();
    expect(screen.queryByRole("link", { name: /solicitar/i })).toBeNull();
  });
});
