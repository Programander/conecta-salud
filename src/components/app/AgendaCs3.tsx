import { useState, type ReactNode } from "react";
import {
  CalendarDays,
  Bell,
  Home,
  UserRound,
  PanelsTopLeft,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { z } from "zod";
import { archivoIcs, rpc } from "@/lib/conecta-salud-3.0/api";
import { formatearEnSantiago } from "@/lib/conecta-salud-3.0/reglas";
import { Button } from "@/components/ui/button";
import type { Datos, Ejecutar } from "./PortalCs3";
import { ServiciosCs3, TarjetaMinsal } from "./ServiciosCs3";

export const personales = z.array(
  z.object({
    id: z.string().uuid(),
    revision: z.number(),
    especialidad: z.string(),
    profesional: z.string(),
    inicio: z.string(),
    lugar: z.string(),
    avisos: z.array(z.number()),
    modificada: z.string(),
    estado: z.string(),
    motivo: z.string().nullable(),
  }),
);
type Personal = z.infer<typeof personales>[number];
export const anticipaciones = [168, 96, 72, 24, 2];
export const anticipacion = (h: number) => (h === 168 ? "7 días" : h + " horas");
const fechaLocal = (d: string | Date) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Santiago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(d));
const horaLocal = (d: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Santiago",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(d));
export function descargarIcs(texto: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "cita.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const estados: Record<string, string> = {
  personal: "Registro personal",
  pendiente: "Validación solicitada · Pendiente de revisión",
  correccion: "SOME solicita una corrección",
  rechazada: "Validación rechazada",
};
const iconos = [Home, CalendarDays, Bell, PanelsTopLeft, UserRound];
export function Navegacion({
  opciones,
  actual,
  elegir,
}: {
  opciones: string[];
  actual: string;
  elegir: (s: string) => void;
}) {
  return (
    <nav className="rail3" aria-label="Secciones del portal">
      {opciones.map((s, i) => {
        const Icon = iconos[i % iconos.length] ?? Home;
        return (
          <button
            key={s}
            type="button"
            aria-current={s === actual ? "page" : undefined}
            onClick={() => elegir(s)}
          >
            <Icon size={18} />
            <span>{s}</span>
          </button>
        );
      })}
    </nav>
  );
}
function Formulario({
  p,
  dia,
  datos,
  ejecutar,
  cerrar,
}: {
  p: Personal | undefined;
  dia: string;
  datos: Datos;
  ejecutar: Ejecutar;
  cerrar: () => void;
}) {
  const [id] = useState(() => p?.id ?? crypto.randomUUID());
  return (
    <form
      className="caja3 grid gap-3 my-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void ejecutar(async () => {
          await rpc("guardar_personal", {
            _id: id,
            _revision: p?.revision ?? 0,
            _especialidad: f.get("especialidad"),
            _profesional: f.get("profesional"),
            _fecha: f.get("fecha"),
            _hora: f.get("hora"),
            _lugar: f.get("lugar"),
            _avisos: f.getAll("avisos").map(Number),
          });
          cerrar();
        }, "Cita personal guardada en tu calendario.");
      }}
    >
      <h3>{p ? "Editar cita personal" : "Registrar cita personal"}</h3>
      <p>Hospital San Pablo de Coquimbo · Registro del paciente</p>
      <label>
        Especialidad
        <input
          list="especialidades-agenda"
          name="especialidad"
          required
          maxLength={120}
          defaultValue={p?.especialidad}
        />
      </label>
      <datalist id="especialidades-agenda">
        {datos.destinos.map((d) => (
          <option key={d.id} value={d.nombre} />
        ))}
      </datalist>
      <label>
        Profesional (opcional)
        <input name="profesional" maxLength={120} defaultValue={p?.profesional} />
      </label>
      <div className="acciones3">
        <label>
          Fecha
          <input type="date" name="fecha" required defaultValue={p ? fechaLocal(p.inicio) : dia} />
        </label>
        <label>
          Hora en Santiago
          <input
            type="time"
            name="hora"
            required
            defaultValue={p ? horaLocal(p.inicio) : undefined}
          />
        </label>
      </div>
      <label>
        Lugar de atención
        <input name="lugar" required maxLength={120} defaultValue={p?.lugar} />
      </label>
      <fieldset>
        <legend>Recordarme antes de la atención</legend>
        <div className="acciones3">
          {anticipaciones.map((h) => (
            <label key={h}>
              <input
                name="avisos"
                type="checkbox"
                value={h}
                defaultChecked={(p?.avisos ?? datos.preferencias).includes(h)}
              />{" "}
              {anticipacion(h)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="acciones3">
        <Button>Guardar cita</Button>
        <Button type="button" variant="outline" onClick={cerrar}>
          Volver
        </Button>
      </div>
    </form>
  );
}
export function AgendaCs3({
  datos,
  ejecutar,
  invitacion,
  perfil,
  ficha,
}: {
  datos: Datos;
  ejecutar: Ejecutar;
  invitacion: ReactNode;
  perfil: ReactNode;
  ficha: (id: string) => ReactNode;
}) {
  const [tab, setTab] = useState("Inicio"),
    [dia, setDia] = useState(fechaLocal(new Date())),
    [vista, setVista] = useState("Próximas"),
    [form, setForm] = useState<Personal | "nueva" | null>(null);
  const [mes, setMes] = useState(() => dia.slice(0, 7));
  const eventos = [
    ...datos.agenda.map((p) => ({
      id: p.id,
      inicio: p.inicio,
      titulo: p.especialidad,
      lugar: p.lugar,
      profesional: p.profesional,
      estado: estados[p.estado],
      p,
    })),
    ...datos.citas.map((c) => ({
      id: c.id,
      inicio: c.inicio_en,
      titulo: datos.catalogo.find((e) => e.id === c.especialidad_id)?.nombre ?? "Especialidad",
      lugar: c.establecimiento,
      profesional: "",
      estado:
        c.estado === "confirmada"
          ? "Citación vinculada por SOME"
          : c.estado === "cancelada"
            ? "Cancelación procesada"
            : c.estado === "realizada"
              ? "Atención registrada"
              : "Inasistencia constatada",
      p: null,
    })),
  ].sort((a, b) => a.inicio.localeCompare(b.inicio));
  const ahora = Date.now(),
    proxima = eventos.find(
      (e) =>
        Date.parse(e.inicio) > ahora &&
        (e.p || datos.citas.find((c) => c.id === e.id)?.estado === "confirmada"),
    );
  const avisos = eventos
    .flatMap((e) =>
      (e.p?.avisos ?? datos.preferencias).map((h) => ({
        t: Date.parse(e.inicio) - 3600000 * h,
        e,
      })),
    )
    .filter(
      (a) =>
        a.t > ahora && (a.e.p || datos.citas.find((c) => c.id === a.e.id)?.estado === "confirmada"),
    )
    .sort((a, b) => a.t - b.t);
  const agenda = (p: Personal | "nueva" | null) => {
    setTab("Mis citas");
    setForm(p);
  };
  const mover = (n: number) => {
    const d = new Date(mes + "-01T12:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + n);
    setMes(d.toISOString().slice(0, 7));
  };
  const primer = new Date(mes + "-01T12:00:00Z"),
    total = new Date(Date.UTC(primer.getUTCFullYear(), primer.getUTCMonth() + 1, 0)).getUTCDate();
  return (
    <div className="layout3 paciente3">
      <Navegacion
        opciones={["Inicio", "Mis citas", "Notificaciones", "Servicios", "Perfil"]}
        actual={tab}
        elegir={setTab}
      />
      <div className="grid gap-4 min-w-0">
        {tab === "Inicio" && (
          <>
            <section className="caja3">
              <h2>Hola, {datos.nombre}</h2>
              <h3>Tu próxima cita</h3>
              {proxima ? (
                <>
                  <strong>{proxima.titulo}</strong>
                  <p>
                    {formatearEnSantiago(proxima.inicio)} · {proxima.lugar}
                  </p>
                  <p>
                    {proxima.profesional || "Profesional por confirmar"} · {proxima.estado}
                  </p>
                  <p>Faltan {Math.ceil((Date.parse(proxima.inicio) - ahora) / 3600000)} horas.</p>
                </>
              ) : (
                <p>Aún no tienes próximas citas.</p>
              )}
              <div className="acciones3 mt-4">
                <Button onClick={() => agenda("nueva")}>Registrar cita</Button>
                <Button variant="outline" onClick={() => agenda(null)}>
                  Ver calendario
                </Button>
              </div>
            </section>
            {invitacion}
            <section className="caja3">
              <h3>Próximos recordatorios</h3>
              {avisos.slice(0, 3).map((a) => (
                <p key={a.e.id + a.t}>
                  {formatearEnSantiago(new Date(a.t).toISOString())} · {a.e.titulo}
                </p>
              ))}
              {!avisos.length && <p>Sin recordatorios futuros.</p>}
              <h3>Solicitudes pendientes</h3>
              <p>
                {datos.agenda.filter((p) => p.estado === "pendiente").length} de validación ·{" "}
                {
                  datos.solicitudes.filter((s) =>
                    ["recibida", "en_revision", "requiere_conciliacion"].includes(s.estado),
                  ).length
                }{" "}
                de cancelación
              </p>
            </section>
            <TarjetaMinsal />
          </>
        )}
        {tab === "Mis citas" && (
          <>
            <section className="caja3">
              <h2>Calendario personal</h2>
              <div className="acciones3">
                <Button variant="outline" aria-label="Mes anterior" onClick={() => mover(-1)}>
                  <ChevronLeft />
                </Button>
                <strong>
                  {new Intl.DateTimeFormat("es-CL", {
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  }).format(primer)}
                </strong>
                <Button variant="outline" aria-label="Mes siguiente" onClick={() => mover(1)}>
                  <ChevronRight />
                </Button>
              </div>
              <div className="mes3">
                {["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"].map((d) => (
                  <small key={d}>{d}</small>
                ))}
                {Array.from({ length: (primer.getUTCDay() + 6) % 7 }, (_, i) => (
                  <span key={"v" + i} />
                ))}
                {Array.from({ length: total }, (_, i) => {
                  const d = mes + "-" + String(i + 1).padStart(2, "0"),
                    n = eventos.filter((e) => fechaLocal(e.inicio) === d).length;
                  return (
                    <button
                      key={d}
                      aria-label={d + " · " + n + " citas"}
                      aria-pressed={dia === d}
                      onClick={() => {
                        setDia(d);
                        setVista("Día seleccionado");
                      }}
                    >
                      {i + 1}
                      {n > 0 && <b>•</b>}
                    </button>
                  );
                })}
              </div>
              <div className="acciones3">
                <Button onClick={() => agenda("nueva")}>Registrar cita</Button>
                <label>
                  Mostrar
                  <select value={vista} onChange={(e) => setVista(e.target.value)}>
                    {["Próximas", "Historial", "Día seleccionado"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
            </section>
            {form && (
              <Formulario
                key={form === "nueva" ? dia : form.id}
                p={form === "nueva" ? undefined : form}
                dia={dia}
                datos={datos}
                ejecutar={ejecutar}
                cerrar={() => setForm(null)}
              />
            )}
            {!eventos.some((e) =>
              vista === "Día seleccionado"
                ? fechaLocal(e.inicio) === dia
                : vista === "Historial"
                  ? Date.parse(e.inicio) < ahora
                  : Date.parse(e.inicio) >= ahora,
            ) && <p>Sin citas en esta selección.</p>}
            {eventos
              .filter((e) =>
                vista === "Día seleccionado"
                  ? fechaLocal(e.inicio) === dia
                  : vista === "Historial"
                    ? Date.parse(e.inicio) < ahora
                    : Date.parse(e.inicio) >= ahora,
              )
              .map((e) => {
                const p = e.p;
                if (!p) return <div key={e.id}>{ficha(e.id)}</div>;
                const destino = datos.destinos.find(
                  (d) => d.nombre.toLowerCase() === p.especialidad.toLowerCase(),
                );
                return (
                  <article className="caja3" key={p.id}>
                    <small>{e.estado}</small>
                    <h3>{p.especialidad}</h3>
                    <p>
                      {formatearEnSantiago(p.inicio)} · {p.lugar}
                    </p>
                    <p>{p.profesional}</p>
                    {p.motivo && <p>Respuesta de SOME · {p.motivo}</p>}
                    <div className="acciones3 mt-3">
                      <Button
                        variant="outline"
                        onClick={() =>
                          descargarIcs(
                            archivoIcs(
                              {
                                id: p.id,
                                inicio_en: p.inicio,
                                constatada_en: p.modificada,
                                revision: p.revision,
                              },
                              p.avisos,
                            ),
                          )
                        }
                      >
                        Descargar ICS
                      </Button>
                      {p.estado !== "pendiente" && (
                        <>
                          <Button variant="outline" onClick={() => agenda(p)}>
                            Editar
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => {
                              if (confirm("¿Eliminar este registro de tu calendario personal?"))
                                void ejecutar(async () => {
                                  await rpc("eliminar_personal", {
                                    _id: p.id,
                                    _revision: p.revision,
                                  });
                                }, "Cita personal eliminada.");
                            }}
                          >
                            Eliminar
                          </Button>
                        </>
                      )}
                      {destino && p.estado === "personal" && (
                        <Button
                          onClick={() =>
                            void ejecutar(async () => {
                              await rpc("solicitar_validacion", {
                                _id: p.id,
                                _revision: p.revision,
                                _ambito: destino.id,
                              });
                            }, "Validación solicitada.")
                          }
                        >
                          Solicitar validación
                        </Button>
                      )}
                    </div>
                    <small>
                      La cancelación hospitalaria requiere vinculación por SOME.
                      {!destino && " Consulta con SOME para verificar tu identidad y especialidad."}
                    </small>
                  </article>
                );
              })}
            <small>
              Importa el archivo ICS en tu calendario externo. Los cambios posteriores requieren una
              nueva importación.
            </small>
          </>
        )}
        {tab === "Notificaciones" && (
          <section className="caja3">
            <h2>Bandeja interna</h2>
            {datos.bandeja.map((n, i) => (
              <p className="py-2" key={i}>
                {n.mensaje} · {formatearEnSantiago(n.creada_en)}
              </p>
            ))}
            {!datos.bandeja.length && <p>Sin mensajes por ahora.</p>}
          </section>
        )}
        {tab === "Servicios" && <ServiciosCs3 />}
        {tab === "Perfil" && perfil}
      </div>
    </div>
  );
}
