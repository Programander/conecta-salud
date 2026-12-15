import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EstadisticasAvisos } from "@/components/app/EstadisticasAvisos";

const vacio = { motivos: [], total: 0, oportunos: 0, horas: null, nsp: null };
describe("NSP y cohorte de avisos", () => {
  it("calcula el indicador con el consolidado aun cuando no hubo avisos", () => {
    render(<EstadisticasAvisos datos={{ ...vacio, nsp: { elegibles: 40, inasistencias: 5, fuente: "Ensayo sintético" } }} />);
    expect(screen.getByText(/Consolidado del periodo/)).toHaveTextContent(/12,5\s*%/);
  });
  it("distingue un denominador cero de una tasa cero", () => {
    render(<EstadisticasAvisos datos={{ ...vacio, nsp: { elegibles: 0, inasistencias: 0, fuente: "Ensayo sintético" } }} />);
    expect(screen.getByText(/Consolidado del periodo/)).toHaveTextContent("Sin datos");
  });
  it("identifica el periodo sin base institucional", () => {
    render(<EstadisticasAvisos datos={vacio} />);
    expect(screen.getByText(/Sin base institucional/)).toBeVisible();
  });
});
