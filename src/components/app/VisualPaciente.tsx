import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

const tonos = {
  informacion: { icono: Info, clase: "bg-secondary text-primary-deep" },
  exito: { icono: CheckCircle2, clase: "bg-accent text-accent-foreground" },
  advertencia: { icono: TriangleAlert, clase: "bg-warning/30 text-warning-foreground" },
  error: { icono: AlertCircle, clase: "bg-destructive/10 text-destructive" },
};

export type TonoPaciente = keyof typeof tonos;

export function EstadoVisual({ tono, children }: { tono: TonoPaciente; children: ReactNode }) {
  const { icono: Icono, clase } = tonos[tono];
  return (
    <span
      className={`inline-flex max-w-full items-center gap-2 rounded-lg px-2.5 py-1 text-sm font-semibold ${clase}`}
    >
      <Icono aria-hidden="true" className="size-4 shrink-0" />
      <span>{children}</span>
    </span>
  );
}

export function MensajeVisual({
  tono,
  children,
  role,
}: {
  tono: TonoPaciente;
  children: ReactNode;
  role?: "alert" | "status";
}) {
  const { icono: Icono, clase } = tonos[tono];
  return (
    <div role={role} className={`flex items-start gap-3 rounded-xl p-4 leading-relaxed ${clase}`}>
      <Icono aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
