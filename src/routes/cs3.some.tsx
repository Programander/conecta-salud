import { createFileRoute } from "@tanstack/react-router";
import { PortalCs3 } from "@/components/app/PortalCs3";

export const Route = createFileRoute("/cs3/some")({
  headers: () => ({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" }),
  component: () => <PortalCs3 modulo="some" />,
});
