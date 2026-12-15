import { useEffect, useState } from "react";
import { z } from "zod";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { estadistica } from "@/lib/conecta-salud-3.0/entel";
import { rpc } from "@/lib/conecta-salud-3.0/api";
import { formatearEnSantiago } from "@/lib/conecta-salud-3.0/reglas";

const bandeja = z.array(
  z.object({
    id: z.string(),
    cita: z.string(),
    referencia: z.string(),
    paciente: z.string(),
    inicio: z.string(),
    motivo: z.string(),
    recibida: z.string(),
    horas: z.number(),
    estado: z.string(),
    revisada: z.string().nullable(),
    responsable: z.string().nullable(),
    resultado: z.string().nullable(),
  }),
);
export function BandejaAvisos({
  ambito,
  actualizacion,
}: {
  ambito: string;
  actualizacion: unknown;
}) {
  const [filas, setFilas] = useState<z.infer<typeof bandeja>>([]),
    [error, setError] = useState("");
  useEffect(() => {
    let activa = true;
    setError("");
    rpc("avisos_some", { _especialidad: ambito })
      .then((v) => {
        if (activa) setFilas(bandeja.parse(v));
      })
      .catch(() => {
        if (activa) {
          setFilas([]);
          setError("La bandeja no está disponible.");
        }
      });
    return () => {
      activa = false;
    };
  }, [ambito, actualizacion]);
  return (
    <section className="cs-tarjeta p-5">
      <h2>Avisos de inasistencia</h2>
      {error && <p role="alert">{error}</p>}
      {!filas.length && !error && <p>Sin avisos recibidos.</p>}
      {filas.map((f) => (
        <article className="py-3 border-b" key={f.id}>
          <h3>
            {f.paciente} · {f.referencia}
          </h3>
          <p>
            Cita del {formatearEnSantiago(f.inicio)} · {f.motivo}
          </p>
          <p>
            Recepción el {formatearEnSantiago(f.recibida)} · {f.horas} h de anticipación
          </p>
          <p>
            Estado · {f.estado.replaceAll("_", " ")}. Revisión ·{" "}
            {f.revisada ? formatearEnSantiago(f.revisada) : "Sin registro"} ·{" "}
            {f.responsable ?? "Sin funcionario registrado"}
          </p>
          <p>Resultado · {f.resultado?.replaceAll("_", " ") ?? "Pendiente"}</p>
          <a href={"#gestion-" + f.cita}>Ver gestión de la cita</a>
        </article>
      ))}
    </section>
  );
}
const pct = (n: number, total: number) =>
  total
    ? Intl.NumberFormat("es-CL", { style: "percent", maximumFractionDigits: 1 }).format(n / total)
    : "Sin datos";
export function EstadisticasAvisos({ datos: d }: { datos: z.infer<typeof estadistica> }) {
  let suma = 0;
  const filas = d.motivos.map((m, i) => {
    suma += m.n;
    return { ...m, orden: String(i + 1), acumulado: d.total ? (100 * suma) / d.total : 0 };
  });
  return (
    <section className="cs-tarjeta p-5 grid gap-4">
      <h2>Indicador principal · NSP institucional</h2>
      <p>
        NSP (%) = citas con inasistencia / citas programadas elegibles × 100.{" "}
        {d.nsp
          ? "Consolidado del periodo · " +
            pct(d.nsp.inasistencias, d.nsp.elegibles) +
            " · " +
            d.nsp.inasistencias +
            " / " +
            d.nsp.elegibles +
            " · " +
            d.nsp.fuente
          : "Sin base institucional para el periodo y la especialidad seleccionados."}
      </p>
      <h2>Avisos de inasistencia · simulación</h2>
      <div className="kpis3">
        <article>
          <h3>Avisos recibidos</h3>
          <strong>{d.total}</strong>
        </article>
        <article>
          <h3>Avisos oportunos</h3>
          <strong>{pct(d.oportunos, d.total)}</strong>
        </article>
        <article>
          <h3>Recepción a primera revisión</h3>
          <strong>{d.horas === null ? "Sin datos" : d.horas + " h"}</strong>
        </article>
      </div>

      {d.total > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          <figure>
            <figcaption>Frecuencia por motivo</figcaption>
            <ResponsiveContainer width="100%" height={205}>
              <BarChart data={filas}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="orden" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="n" name="Avisos" fill="#14746c" />
              </BarChart>
            </ResponsiveContainer>
          </figure>
          <figure>
            <figcaption>Pareto · avisos y porcentaje acumulado</figcaption>
            <ResponsiveContainer width="100%" height={205}>
              <ComposedChart data={filas}>
                <XAxis dataKey="orden" />
                <YAxis yAxisId="n" allowDecimals={false} />
                <YAxis yAxisId="p" orientation="right" domain={[0, 100]} unit="%" />
                <Tooltip />
                <Bar yAxisId="n" dataKey="n" name="Avisos" fill="#427393" />
                <Line
                  yAxisId="p"
                  dataKey="acumulado"
                  name="Acumulado %"
                  stroke="#a64119"
                  strokeWidth={2}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </figure>
        </div>
      )}
      <div className="overflow-auto">
        <table className="entel-tabla">
          <thead>
            <tr>
              {[
                "Nº",
                "Motivo",
                "Frecuencia absoluta",
                "Frecuencia relativa",
                "Porcentaje",
                "Acumulado",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((m) => (
              <tr key={m.codigo}>
                <td>{m.orden}</td>
                <th scope="row">{m.etiqueta}</th>
                <td>{m.n}</td>
                <td>
                  {d.total
                    ? (m.n / d.total).toLocaleString("es-CL", { maximumFractionDigits: 4 })
                    : "—"}
                </td>
                <td>{pct(m.n, d.total)}</td>
                <td>
                  {d.total
                    ? m.acumulado.toLocaleString("es-CL", { maximumFractionDigits: 1 }) + " %"
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
