import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/acceso-paciente")({
  validateSearch: (search: Record<string, unknown>): { modo?: "registro" } =>
    search["modo"] === "registro" ? { modo: "registro" } : {},
  beforeLoad: ({ search }) => {
    throw redirect({
      href: "/cs3/paciente" + (search.modo ? "?modo=registro" : ""),
      replace: true,
    });
  },
});
