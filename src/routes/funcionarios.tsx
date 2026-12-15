import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/funcionarios")({
  beforeLoad: () => {
    throw redirect({ to: "/cs3/some", replace: true });
  },
});
