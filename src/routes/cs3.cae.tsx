import { createFileRoute } from "@tanstack/react-router";
import { PortalCs3 } from "@/components/app/PortalCs3";

export const Route = createFileRoute("/cs3/cae")({
  headers: () => ({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" }),
  component: () => <PortalCs3 modulo="cae" />,
});
