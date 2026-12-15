import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InstalacionPwa, ProveedorPwa } from "@/components/app/ControlesPwa";

vi.mock("@tanstack/react-router", () => ({ useRouterState: () => "/" }));

it("usa el aviso nativo una vez y oculta la oferta al comprobar la instalación", async () => {
  render(
    <ProveedorPwa>
      <InstalacionPwa />
    </ProveedorPwa>,
  );
  expect(screen.queryByRole("button", { name: "Instalar Conecta Salud" })).toBeNull();
  const prompt = vi.fn().mockResolvedValue(undefined);
  const ofrecer = () =>
    Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
  const evento = ofrecer();
  act(() => window.dispatchEvent(evento));
  expect(evento.defaultPrevented).toBe(true);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Instalar Conecta Salud" }));
  });
  expect(prompt).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Instalar Conecta Salud" })).toBeNull();
  act(() => window.dispatchEvent(new Event("appinstalled")));
  act(() => window.dispatchEvent(ofrecer()));
  expect(screen.queryByRole("button", { name: "Instalar Conecta Salud" })).toBeNull();
});
