import { Navegacion } from "./AgendaCs3";
import { ValidacionesCs3, validaciones } from "./ValidacionesCs3";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { nombres, rpc, seguimiento, type Cita, type Solicitud } from "@/lib/conecta-salud-3.0/api";
import { formatearEnSantiago } from "@/lib/conecta-salud-3.0/reglas";
import type { Datos, Ejecutar } from "./PortalCs3";

import { CargaEntel } from "./CargaEntel";
import { BandejaAvisos, EstadisticasAvisos } from "./EstadisticasAvisos";
import { estadistica } from "@/lib/conecta-salud-3.0/entel";

function useOpciones(datos: Datos, rol: "some" | "jefatura_cae") {
  const opciones = datos.ambitos.filter((a) => a.rol === rol);
  const [seleccion, elegir] = useState("");
  const ambito = opciones.some((a) => a.id === seleccion) ? seleccion : (opciones[0]?.id ?? "");
  return {
    ambito,
    selector: (
      <label>
        Especialidad
        <select value={ambito} onChange={(e) => elegir(e.target.value)}>
          {opciones.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </select>
      </label>
    ),
  };
}
export function PanelSome({ datos, ejecutar }: { datos: Datos; ejecutar: Ejecutar }) {
  const { ambito, selector } = useOpciones(datos, "some");
  const [incorporados, setIncorporados] = useState<{ nombre: string; citas: number }[]>([]);
  useEffect(() => {
    let vivo = true;
    setIncorporados([]);
    if (ambito)
      rpc("incorporados", { _especialidad: ambito })
        .then((r) => {
          if (vivo)
            setIncorporados(z.array(z.object({ nombre: z.string(), citas: z.number() })).parse(r));
        })
        .catch(() => {
          if (vivo) setFallo("Registro de incorporaciones no disponible.");
        });
    return () => {
      vivo = false;
    };
  }, [ambito, datos]);
  const [personas, setPersonas] = useState<z.infer<typeof nombres>>([]),
    [fallo, setFallo] = useState("");
  useEffect(() => {
    let vivo = true;
    setPersonas([]);
    setFallo("");
    if (ambito)
      rpc("destinatarios", { _especialidad: ambito })
        .then((r) => {
          if (vivo) setPersonas(nombres.parse(r));
        })
        .catch(() => {
          if (vivo) setFallo("Directorio no disponible.");
        });
    return () => {
      vivo = false;
    };
  }, [ambito]);
  const [tab, setTab] = useState("Inicio"),
    [buscar, setBuscar] = useState(""),
    [fecha, setFecha] = useState(""),
    [estado, setEstado] = useState(""),
    [inc, setInc] = useState("");
  const [val, setVal] = useState<z.infer<typeof validaciones>>([]);
  const [lista, setLista] = useState<
    {
      id: string;
      nombre: string | null;
      incorporada: boolean;
      liberada: boolean;
      reasignada: boolean;
    }[]
  >([]);
  useEffect(() => {
    let vivo = true;
    setVal([]);
    setLista([]);
    if (ambito)
      Promise.all([
        rpc("validaciones_some", { _ambito: ambito }),
        rpc("lista_some", { _ambito: ambito }),
      ])
        .then(([v, l]) => {
          if (vivo) {
            setVal(validaciones.parse(v));
            setLista(
              z
                .array(
                  z.object({
                    id: z.string(),
                    nombre: z.string().nullable(),
                    incorporada: z.boolean(),
                    liberada: z.boolean(),
                    reasignada: z.boolean(),
                  }),
                )
                .parse(l),
            );
          }
        })
        .catch(() => {
          if (vivo) setFallo("La bandeja de esta especialidad no está disponible.");
        });
    return () => {
      vivo = false;
    };
  }, [ambito, datos]);
  const citas = datos.citas.filter((c) => c.especialidad_id === ambito);
  const solicitudes = datos.solicitudes.filter((s) => citas.some((c) => c.id === s.citacion_id));
  const numeros = {
    "Citaciones vigentes": citas.filter((c) => c.estado === "confirmada" && c.calidad === "vigente")
      .length,
    "Pacientes incorporados": incorporados.length,
    "Validaciones pendientes": val.filter((v) => v.estado === "pendiente").length,
    "Cancelaciones pendientes": solicitudes.filter((s) =>
      ["recibida", "en_revision", "requiere_conciliacion"].includes(s.estado),
    ).length,
    "Pendientes de liberar": solicitudes.filter(
      (s) =>
        s.estado === "cancelacion_oficial_registrada" &&
        lista.some((l) => l.id === s.citacion_id && !l.liberada),
    ).length,
    "Disponibles para reasignar": lista.filter((l) => l.liberada && !l.reasignada).length,
    "Cupos reasignados": lista.filter((l) => l.reasignada).length,
  };
  if (!ambito) return <p>Esta cuenta carece de asignación SOME vigente.</p>;
  return (
    <div className="layout3">
      <Navegacion
        opciones={[
          "Inicio",
          "Pacientes",
          "Carga de pacientes",
          "Citaciones",
          "Validaciones",
          "Avisos de inasistencia",
          "Recuperación de cupos",
          "Historial",
        ]}
        actual={tab}
        elegir={setTab}
      />
      <div>
        {selector}
        <p role="status">{fallo}</p>
        {tab === "Inicio" && (
          <>
            <h2>Actividad de la especialidad</h2>
            <div className="kpis3">
              {Object.entries(numeros).map(([t, n]) => (
                <article key={t}>
                  <h3>{t}</h3>
                  <strong className="text-3xl">{n}</strong>
                </article>
              ))}
            </div>
          </>
        )}
        {tab === "Carga de pacientes" && <CargaEntel key={ambito} ambito={ambito} />}
        {tab === "Avisos de inasistencia" && (
          <BandejaAvisos key={ambito} ambito={ambito} actualizacion={datos} />
        )}
        {tab === "Validaciones" && <ValidacionesCs3 filas={val} ejecutar={ejecutar} />}
        {tab === "Citaciones" && (
          <section className="cs-tarjeta p-5">
            <h2>Registro de citación confirmada</h2>
            <form
              key={ambito}
              className="grid gap-3 md:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void ejecutar(async () => {
                  await rpc("registrar_citacion", {
                    _paciente: f.get("paciente"),
                    _especialidad: ambito,
                    _referencia: f.get("referencia"),
                    _fuente: "oficial_simulado",
                    _ambito: ambito,
                    _inicio: new Date(String(f.get("inicio"))).toISOString(),
                    _confirmada: new Date(String(f.get("confirmada"))).toISOString(),
                    _establecimiento: f.get("lugar"),
                  });
                }, "Citación confirmada registrada.");
              }}
            >
              <label>
                Destinatario sintético
                <select name="paciente" required>
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Referencia oficial simulada
                <input
                  required
                  name="referencia"
                  maxLength={80}
                  pattern="[a-zA-Z0-9][a-zA-Z0-9_\-]*"
                />
              </label>
              <label>
                Inicio (hora local)
                <input required type="datetime-local" name="inicio" />
              </label>
              <label>
                Confirmación hospitalaria (hora local)
                <input required type="datetime-local" name="confirmada" />
              </label>
              <label>
                Establecimiento o sala
                <input name="lugar" required maxLength={120} />
              </label>
              <Button>Registrar citación</Button>
            </form>
          </section>
        )}
        {tab === "Pacientes" && (
          <section className="cs-tarjeta p-5 my-4">
            <label>
              Buscar paciente
              <input value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            </label>
            <h2>Pacientes incorporados de la especialidad</h2>
            {incorporados.length ? (
              incorporados
                .filter((p) => p.nombre.toLowerCase().includes(buscar.toLowerCase()))
                .map((p) => (
                  <p key={p.nombre}>
                    {p.nombre} · Citaciones: {p.citas}
                  </p>
                ))
            ) : (
              <p>Sin incorporaciones vigentes.</p>
            )}
          </section>
        )}
        {["Citaciones", "Avisos de inasistencia", "Recuperación de cupos", "Historial"].includes(
          tab,
        ) && (
          <>
            <div className="acciones3 my-4">
              <label>
                Paciente o lugar
                <input value={buscar} onChange={(e) => setBuscar(e.target.value)} />
              </label>
              <label>
                Fecha
                <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
              </label>
              <label>
                Estado
                <select value={estado} onChange={(e) => setEstado(e.target.value)}>
                  <option value="">Todos</option>
                  {["confirmada", "cancelada", "realizada"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                Incorporación
                <select value={inc} onChange={(e) => setInc(e.target.value)}>
                  <option value="">Todas</option>
                  <option value="si">Incorporada</option>
                  <option value="no">Pendiente</option>
                </select>
              </label>
            </div>
            <h2 className="mt-6">Citaciones y solicitudes</h2>
            {datos.citas
              .filter((c) => {
                const l = lista.find((x) => x.id === c.id),
                  s = solicitudes.find((x) => x.citacion_id === c.id);
                return (
                  c.especialidad_id === ambito &&
                  (!estado || c.estado === estado) &&
                  (!fecha ||
                    new Date(c.inicio_en).toLocaleDateString("sv-SE", {
                      timeZone: "America/Santiago",
                    }) === fecha) &&
                  (!inc || l?.incorporada === (inc === "si")) &&
                  (c.establecimiento + " " + (l?.nombre ?? ""))
                    .toLowerCase()
                    .includes(buscar.toLowerCase()) &&
                  (tab !== "Avisos de inasistencia" || s) &&
                  (tab !== "Recuperación de cupos" ||
                    s?.estado === "cancelacion_oficial_registrada")
                );
              })
              .map((c) => (
                <Gestion
                  key={c.id}
                  c={c}
                  s={datos.solicitudes.find((s) => s.citacion_id === c.id)}
                  ejecutar={ejecutar}
                />
              ))}
          </>
        )}
      </div>
    </div>
  );
}
function Gestion({ c, s, ejecutar }: { c: Cita; s: Solicitud | undefined; ejecutar: Ejecutar }) {
  const [info, setInfo] = useState<z.infer<typeof seguimiento>[number] | null>(null),
    [enlace, setEnlace] = useState(""),
    [hist, setHist] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    let vivo = true;
    rpc("seguimiento", { _cita: c.id })
      .then((v) => {
        if (vivo) setInfo(seguimiento.parse(v)[0] ?? null);
      })
      .catch(() => {
        if (vivo) {
          setInfo(null);
          setError("Seguimiento no disponible.");
        }
      });
    return () => {
      vivo = false;
    };
  }, [c]);
  const base = { _cita: c.id, _revision: c.revision };
  async function actualizar(estado: string, revision = c.revision) {
    if (s)
      await rpc("actualizar_solicitud", {
        ...base,
        _revision: revision,
        _solicitud: s.id,
        _estado: estado,
      });
  }
  return (
    <article id={"gestion-" + c.id} data-cita={c.id} className="cs-tarjeta p-5 my-3">
      <h3>{c.establecimiento}</h3>
      <p>
        {formatearEnSantiago(c.inicio_en)} · {c.estado} ·{" "}
        {info?.incorporada ? "Paciente incorporado" : "Pendiente de incorporación"}
      </p>
      {s && (
        <p>
          Solicitud {s.clase} · {s.estado.replaceAll("_", " ")}
        </p>
      )}
      {s && (
        <ol className="acciones3 py-2" aria-label="Progreso de recuperación">
          {[
            "Solicitud recibida",
            "Cancelación oficial registrada",
            "Liberación confirmada",
            "Reasignación registrada",
          ].map((t, i) => (
            <li key={t}>
              {[
                true,
                s.estado === "cancelacion_oficial_registrada",
                !!info?.liberacion,
                !!info?.reasignacion,
              ][i]
                ? "✓ "
                : "○ "}
              {t}
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2 mt-3">
        {info && !info.incorporada && c.estado === "confirmada" && (
          <>
            <Button
              onClick={() =>
                void ejecutar(async () => {
                  const t = z
                    .string()
                    .regex(/^[a-f0-9]{64}$/)
                    .parse(await rpc("invitacion_some", base));
                  setEnlace(location.origin + "/cs3/paciente#" + t);
                }, "Invitación disponible durante un máximo de 24 horas.")
              }
            >
              Generar invitación
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void ejecutar(async () => {
                  await rpc("invitacion_some", { ...base, _revocar: true });
                  setEnlace("");
                }, "Invitación revocada.")
              }
            >
              Revocar invitación
            </Button>
          </>
        )}
        {s && ["recibida", "requiere_conciliacion"].includes(s.estado) && (
          <Button onClick={() => void ejecutar(() => actualizar("en_revision"))}>
            Tomar solicitud
          </Button>
        )}
        {s?.estado === "en_revision" && (
          <>
            <Button
              onClick={() =>
                void ejecutar(async () => {
                  if (!confirm("¿Registrar la cancelación oficial simulada?"))
                    throw Error("Acción sin registrar.");
                  const revision =
                    c.estado === "cancelada"
                      ? c.revision
                      : z.number().parse(
                          await rpc("revisar_citacion", {
                            ...base,
                            _especialidad: c.especialidad_id,
                            _estado: "cancelada",
                            _calidad: "vigente",
                            _inicio: c.inicio_en,
                            _establecimiento:
                              c.establecimiento === "Lugar no informado" ? null : c.establecimiento,
                          }),
                        );
                  await actualizar("en_revision", revision);
                  await actualizar("cancelacion_oficial_registrada", revision);
                }, "Cancelación oficial simulada registrada.")
              }
            >
              Registrar cancelación oficial simulada
            </Button>
            {c.estado === "confirmada" && (
              <Button
                variant="outline"
                onClick={() => void ejecutar(() => actualizar("cerrada_sin_cancelacion"))}
              >
                Cerrar sin cancelación
              </Button>
            )}
          </>
        )}
        {s?.estado === "cancelacion_oficial_registrada" && info && !info.liberacion && (
          <Button
            onClick={() =>
              void ejecutar(async () => {
                if (!confirm("¿Confirmar que el cupo fue liberado?"))
                  throw Error("Acción sin registrar.");
                await rpc("registrar_liberacion", { ...base, _referencia: "lib_" + c.id });
              }, "Liberación constatada.")
            }
          >
            Confirmar liberación
          </Button>
        )}
        {info?.liberacion && !info.reasignacion && (
          <Button
            onClick={() =>
              void ejecutar(async () => {
                if (!confirm("¿Confirmar que el cupo fue reasignado?"))
                  throw Error("Acción sin registrar.");
                await rpc("registrar_reasignacion", {
                  ...base,
                  _liberacion: info.liberacion,
                  _referencia: "reas_" + c.id,
                });
              }, "Reasignación registrada.")
            }
          >
            Registrar reasignación efectiva
          </Button>
        )}
        {info?.reasignacion && (
          <>
            <span>Cupo reasignado</span>
            <Button
              variant="outline"
              onClick={() =>
                void ejecutar(async () => {
                  if (
                    !confirm("¿Registrar la constancia hospitalaria de atención efectiva simulada?")
                  )
                    throw Error("Acción sin registrar.");
                  await rpc("registrar_atencion", {
                    ...base,
                    _reasignacion: info.reasignacion,
                    _atencion: "realizada",
                  });
                }, "Atención efectiva registrada.")
              }
            >
              Registrar atención efectiva
            </Button>
          </>
        )}
        <Button
          variant="outline"
          onClick={() =>
            void ejecutar(async () => {
              const h = z
                .array(z.object({ accion: z.string(), fecha: z.string() }))
                .parse(await rpc("historial", { _cita: c.id }));
              setHist(
                h
                  .map((x) => formatearEnSantiago(x.fecha) + " · " + x.accion.replaceAll("_", " "))
                  .join("\n"),
              );
            }, "Historial actualizado.")
          }
        >
          Historial
        </Button>
      </div>
      {enlace && !info?.incorporada && (
        <label>
          Enlace individual
          <input aria-label="Enlace individual protegido" type="password" readOnly value={enlace} />
          <Button
            variant="outline"
            onClick={() =>
              void ejecutar(() => navigator.clipboard.writeText(enlace), "Enlace copiado.")
            }
          >
            Copiar enlace
          </Button>
        </label>
      )}
      {hist && <p className="whitespace-pre-line">{hist}</p>}
      {error}
    </article>
  );
}
const etiquetas: Record<string, string> = {
  citaciones: "Citaciones registradas",
  invitaciones: "Invitaciones emitidas",
  incorporados: "Pacientes incorporados",
  cancelaciones_oportunas: "Cancelaciones oportunas",
  oportunas: "Solicitudes oportunas",
  especiales: "Solicitudes especiales",
  pendientes: "Solicitudes pendientes",
  canceladas: "Cancelaciones oficiales",
  liberadas: "Cupos liberados",
  reasignadas: "Cupos reasignados",
  atenciones_constatadas: "Cupos recuperados con atención efectiva",
};
export function PanelCae({ datos }: { datos: Datos }) {
  const { ambito, selector } = useOpciones(datos, "jefatura_cae");
  const hoy = (delta: number) =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago" }).format(
      new Date(Date.now() + delta * 86400000),
    );
  const [desde, setDesde] = useState(() => hoy(-30)),
    [hasta, setHasta] = useState(() => hoy(180));
  const [cuentas, setCuentas] = useState<Record<string, number> | null>(null),
    [error, setError] = useState("");
  const [avisos, setAvisos] = useState<z.infer<typeof estadistica> | null>(null);
  const [resumen, setResumen] = useState<{
    meses: { mes: string; total: number }[];
    horas: number | null;
    validaciones: number;
  } | null>(null);
  useEffect(() => {
    let vivo = true;
    setCuentas(null);
    setResumen(null);
    setAvisos(null);
    setError("");
    if (!ambito) return;
    async function cargar() {
      if (!desde || !hasta || desde > hasta) throw Error();
      const limites = z
        .object({ desde: z.string(), hasta: z.string() })
        .parse(await rpc("periodo_santiago", { _desde: desde, _hasta: hasta }));
      const rango = { _especialidad: ambito, _desde: limites.desde, _hasta: limites.hasta };
      const [indicadores, actividad, oportunas, r, distribucion] = await Promise.all(
        [
          "indicadores",
          "actividad",
          "cancelaciones_oportunas",
          "resumen_cae",
          "estadistica_avisos",
        ].map((n) => rpc(n, rango)),
      );
      const cuentas = Object.assign(
        { cancelaciones_oportunas: z.number().parse(oportunas) },
        ...[indicadores, actividad].map((x) => z.array(z.record(z.number())).parse(x)[0]),
      );
      const resumen = z
        .object({
          meses: z.array(z.object({ mes: z.string(), total: z.number() })),
          horas: z.number().nullable(),
          validaciones: z.number(),
        })
        .parse(r);
      if (vivo) {
        setCuentas(cuentas);
        setResumen(resumen);
        setAvisos(estadistica.parse(distribucion));
      }
    }
    void cargar().catch(() => {
      if (vivo) setError("Revisa el período (máximo 366 días) y el acceso de jefatura.");
    });
    return () => {
      vivo = false;
    };
  }, [ambito, desde, hasta, datos]);
  if (!ambito) return <p>Esta cuenta carece de asignación de jefatura vigente.</p>;
  return (
    <section className="grid gap-4">
      <h2>Resumen ejecutivo</h2>
      <div className="caja3 acciones3">
        {selector}
        <label>
          Desde
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label>
          Hasta
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <Button
          variant="outline"
          onClick={() => {
            setDesde(hoy(-29));
            setHasta(hoy(0));
          }}
        >
          Últimos 30 días
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setDesde(hoy(0));
            setHasta(hoy(89));
          }}
        >
          Próximos 90 días
        </Button>
      </div>
      <p>
        Citaciones oficiales con revisión vigente, por fecha de atención en Santiago. Las
        validaciones pendientes se cuentan por fecha de presentación.
      </p>
      {error && <p role="alert">{error}</p>}
      {avisos && <EstadisticasAvisos datos={avisos} />}
      {cuentas && resumen && (
        <>
          <div className="kpis3">
            {Object.entries(etiquetas).map(([k, t]) => (
              <article key={k}>
                <h3>{t}</h3>
                <strong className="text-3xl">{cuentas[k]}</strong>
              </article>
            ))}
            <article>
              <h3>Validaciones pendientes</h3>
              <strong>{resumen.validaciones}</strong>
            </article>
            <article>
              <h3>Tasa de recuperación</h3>
              <strong>
                {(cuentas["liberadas"] ?? 0)
                  ? Math.round(
                      (100 * (cuentas["reasignadas"] ?? 0)) / (cuentas["liberadas"] ?? 0),
                    ) + "%"
                  : "Sin datos"}
              </strong>
              <p>
                {cuentas["reasignadas"] ?? 0} reasignaciones / {cuentas["liberadas"] ?? 0}{" "}
                liberaciones
              </p>
            </article>
            <article>
              <h3>Tiempo promedio de gestión</h3>
              <strong>{resumen.horas === null ? "Sin datos" : resumen.horas + " horas"}</strong>
              <p>Desde recepción hasta resolución de las solicitudes cerradas de la cohorte.</p>
            </article>
          </div>
          <div className="info3">
            <article>
              <h3>Recuperación de cupos</h3>
              {["canceladas", "liberadas", "reasignadas"].map((k) => (
                <label key={k}>
                  {etiquetas[k]} · {cuentas[k]}
                  <progress
                    value={cuentas[k]}
                    max={Math.max(
                      1,
                      cuentas["canceladas"] ?? 0,
                      cuentas["liberadas"] ?? 0,
                      cuentas["reasignadas"] ?? 0,
                    )}
                  />
                </label>
              ))}
            </article>
            <article>
              <h3>Citaciones por mes de atención</h3>
              {!resumen.meses.length && <p>Sin datos</p>}
              {resumen.meses.map((m) => (
                <label key={m.mes}>
                  {m.mes} · {m.total}
                  <progress value={m.total} max={Math.max(...resumen.meses.map((x) => x.total))} />
                </label>
              ))}
            </article>
          </div>
        </>
      )}
    </section>
  );
}
