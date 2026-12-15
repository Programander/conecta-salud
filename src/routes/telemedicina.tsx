import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteHeader } from "@/components/app/SiteHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

export const Route = createFileRoute("/telemedicina")({
  head: () => ({
    meta: [
      { title: "Telemedicina · Conecta Salud" },
      { name: "description", content: "Información sobre los controles remotos del CAE de Traumatología." },
      { property: "og:title", content: "Telemedicina · Conecta Salud" },
      { property: "og:description", content: "Controles de traumatología a distancia, evaluados por el profesional." },
    ],
  }),
  component: Tele,
});

function Tele() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <div className="mx-auto max-w-7xl px-4 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Módulo de telemedicina</h1>
            <p className="mt-1 max-w-2xl text-muted-foreground">El equipo clínico del CAE de Traumatología evalúa y asigna los controles que pueden realizarse a distancia.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><Link to="/paciente">Consultar mis citas</Link></Button>
            <Button asChild><Link to="/funcionarios">Ir al panel de funcionarios</Link></Button>
          </div>
        </div>
        <Card className="mt-8 max-w-2xl">
          <CardHeader>
            <h2 className="font-semibold leading-none tracking-tight">Controles asignados</h2>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Si el equipo le asigna un control por telemedicina, encontrará la información de su cita en el portal del paciente.
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
