import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { Row } from "read-excel-file";
import { Button } from "@/components/ui/button";
import { rpc } from "@/lib/conecta-salud-3.0/api";
import {
  campos,
  claves,
  obligatorios,
  asociar,
  proyectar,
  resultadoCarga,
  conteo,
} from "@/lib/conecta-salud-3.0/entel";
import { formatearEnSantiago } from "@/lib/conecta-salud-3.0/reglas";
const historialSchema = z.array(z.object({ fecha: z.string(), responsable: z.string(), conteo }));
function Totales({ datos }: { datos: z.infer<typeof conteo> }) {
  return (
    <span>
      {datos.aceptada} aceptadas · {datos.rechazada} rechazadas · {datos.actualizada} actualizadas ·{" "}
      {datos.sin_cambios} sin cambios
    </span>
  );
}
export function CargaEntel({ ambito }: { ambito: string }) {
  const [tabla, setTabla] = useState<Row[]>([]),
    [mapa, setMapa] = useState(() => asociar([]));
  const [resultado, setResultado] = useState<z.infer<typeof resultadoCarga> | null>(null),
    [confirmado, setConfirmado] = useState(false);
  const [historial, setHistorial] = useState<z.infer<typeof historialSchema>>([]),
    [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false),
    operacion = useRef("");
  const titulos = (tabla[0] ?? []).map((s, i) => String(s ?? "Columna " + (i + 1)));
  const filas = proyectar(tabla.slice(1), mapa);
  const indices = Object.values(mapa).filter((i) => i >= 0);
  const listo =
    filas.length > 0 &&
    obligatorios.every((c) => mapa[c] >= 0) &&
    new Set(indices).size === indices.length;
  useEffect(() => {
    let activo = true;
    rpc("historial_entel", { _especialidad: ambito })
      .then((v) => {
        if (activo) setHistorial(historialSchema.parse(v));
      })
      .catch(() => {
        if (activo) setError("No se pudo consultar el historial.");
      });
    return () => {
      activo = false;
    };
  }, [ambito, confirmado]);
  function reiniciar() {
    setResultado(null);
    setConfirmado(false);
    setError("");
    operacion.current = crypto.randomUUID();
  }
  async function leer(archivo?: File) {
    reiniciar();
    setTabla([]);
    if (!archivo) return;
    setOcupado(true);
    try {
      if (!/\.xlsx$/i.test(archivo.name) || archivo.size > 2_000_000) throw Error();
      const { default: leerXlsx } = await import("read-excel-file");
      const t = await leerXlsx(archivo);
      const cabecera = t[0];
      if (!cabecera || t.length < 2 || t.length > 501 || cabecera.length > 60) throw Error();
      setTabla(t);
      setMapa(asociar(cabecera.map((s) => String(s ?? ""))));
    } catch {
      setError(
        "Elija un XLSX legible con encabezados y entre 1 y 500 filas en la primera hoja (máximo 60 columnas y 2 MB).",
      );
    } finally {
      setOcupado(false);
    }
  }
  async function cargar(confirmar: boolean) {
    setOcupado(true);
    setError("");
    try {
      const r = resultadoCarga.parse(
        await rpc("carga_entel", {
          _especialidad: ambito,
          _filas: filas,
          _operacion: operacion.current,
          _confirmar: confirmar,
        }),
      );
      setResultado(r);
      setConfirmado(confirmar);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Carga no disponible.");
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section className="cs-tarjeta p-5 grid gap-4 min-w-0">
      <h2>Carga de pacientes</h2>
      <p>
        Seleccione la especialidad que corresponde al archivo. La primera hoja debe contener una
        fila de encabezados y una fila por cita.
      </p>
      <a href="/plantilla-entel-ficticia.xlsx" download>
        Descargar plantilla Excel ficticia
      </a>
      <fieldset disabled={ocupado} className="grid gap-4 min-w-0">
        <label>
          Archivo XLSX
          <input type="file" accept=".xlsx" onChange={(e) => void leer(e.target.files?.[0])} />
        </label>
        {tabla.length > 0 && (
          <>
            <h3>Asociación de columnas</h3>
            <div className="grid gap-2 sm:grid-cols-3">
              {claves.map((c) => (
                <label key={c}>
                  {campos[c]}
                  {obligatorios.includes(c) ? " *" : ""}
                  <select
                    value={mapa[c]}
                    onChange={(e) => {
                      reiniciar();
                      setMapa({ ...mapa, [c]: Number(e.target.value) });
                    }}
                  >
                    <option value={-1}>Sin asociar</option>
                    {titulos.map((s, i) => (
                      <option key={i} value={i}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <h3>Vista previa · {filas.length} filas</h3>
            <div className="overflow-auto max-h-96">
              <table className="entel-tabla">
                <thead>
                  <tr>
                    <th>Fila</th>
                    <th>Validación</th>
                    {claves
                      .filter((c) => mapa[c] >= 0)
                      .map((c) => (
                        <th key={c}>{campos[c]}</th>
                      ))}
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f, i) => (
                    <tr key={i}>
                      <td>{i + 2}</td>
                      <td>
                        {resultado?.filas[i]?.detalle ??
                          resultado?.filas[i]?.estado ??
                          "Por validar"}
                      </td>
                      {claves
                        .filter((c) => mapa[c] >= 0)
                        .map((c) => (
                          <td key={c}>{f[c] || "—"}</td>
                        ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!listo && <p>Asocie los campos obligatorios (*) a columnas distintas.</p>}
            <div className="acciones3">
              <Button disabled={!listo || confirmado} onClick={() => void cargar(false)}>
                Validar filas
              </Button>
              <Button
                disabled={!resultado || confirmado || !listo}
                onClick={() => void cargar(true)}
              >
                Confirmar importación
              </Button>
            </div>
            {resultado && (
              <p role="status">
                <strong>{confirmado ? "Importación registrada" : "Resultado de validación"}</strong>{" "}
                · <Totales datos={resultado.conteo} />
              </p>
            )}
          </>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <h3>Historial de importaciones</h3>
      {!historial.length ? (
        <p>Sin cargas registradas.</p>
      ) : (
        <ul>
          {historial.map((h) => (
            <li key={h.fecha}>
              {formatearEnSantiago(h.fecha)} · {h.responsable} · <Totales datos={h.conteo} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
