import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { MarcaCs3 } from "./ServiciosCs3";
import { AgendaCs3, personales, anticipaciones, anticipacion } from "./AgendaCs3";
import { DispositivoCs3 } from "./DispositivoCs3";
import { Button } from "@/components/ui/button";
import { InstalacionPwa } from "./ControlesPwa";
import {
  autenticacion,
  cliente,
  consulta,
  rpc,
  citaSchema,
  solicitudSchema,
  nombres,
  permisos,
  avisos,
  oficial,
  archivoIcs,
  type Cita,
} from "@/lib/conecta-salud-3.0/api";
import { clasificarSolicitud, formatearEnSantiago } from "@/lib/conecta-salud-3.0/reglas";
import { motivos, normalizarRut } from "@/lib/conecta-salud-3.0/entel";
import { PanelSome, PanelCae } from "./PanelesCs3";

export type Modulo = "paciente" | "some" | "cae";
export type Ejecutar = (tarea: () => Promise<void>, mensaje?: string) => Promise<void>;
export async function cargar(modulo: Modulo) {
  const ambitos = permisos.parse(await rpc("ambitos"));
  const catalogo = nombres.parse(await consulta("especialidades"));
  const citas =
    modulo === "cae"
      ? []
      : citaSchema
          .array()
          .parse(
            modulo === "paciente"
              ? await rpc("mis_citaciones")
              : await consulta("citaciones?order=inicio_en"),
          );
  const solicitudes =
    modulo === "cae"
      ? []
      : solicitudSchema
          .array()
          .parse(
            modulo === "paciente"
              ? await rpc("mis_solicitudes")
              : await consulta("solicitudes?order=recibida_en.desc"),
          );
  const confirmaciones =
    modulo === "paciente"
      ? z
          .array(
            z.object({
              cita: z.string(),
              referencia: z.string(),
              profesional: z.string().nullable(),
            }),
          )
          .parse(await rpc("mis_confirmaciones_entel"))
      : [];
  const bandeja = modulo === "paciente" ? avisos.parse(await rpc("bandeja_agenda")) : [];
  const push = modulo === "paciente" ? z.boolean().parse(await rpc("preferencia")) : false;
  const agenda = modulo === "paciente" ? personales.parse(await rpc("mi_agenda")) : [];
  const destinos =
    modulo === "paciente" ? nombres.parse(await rpc("especialidades_validacion")) : [];
  const preferencias =
    modulo === "paciente" ? z.array(z.number()).parse(await rpc("horas_preferidas")) : [];
  const reloj = z.string().parse(await rpc("reloj"));
  const nombre = modulo === "paciente" ? z.string().parse(await rpc("nombre_mostrado")) : "";
  return {
    nombre,
    reloj,
    confirmaciones,
    ambitos,
    catalogo,
    citas,
    solicitudes,
    bandeja,
    push,
    agenda,
    destinos,
    preferencias,
  };
}
export type Datos = Awaited<ReturnType<typeof cargar>>;
export function PortalCs3({ modulo }: { modulo: Modulo }) {
  const [correo, setCorreo] = useState(""),
    [datos, setDatos] = useState<Datos | null>(null),
    [mensaje, setMensaje] = useState(""),
    [ocupado, setOcupado] = useState(false);
  const [accesoAnterior, setAccesoAnterior] = useState(false);
  const porRut = modulo === "paciente" && !accesoAnterior;
  const [token, setToken] = useState(""),
    [registro, setRegistro] = useState(false),
    [recuperar, setRecuperar] = useState(false);
  const secuencia = useRef(0),
    enCurso = useRef(false);
  async function refrescar() {
    const n = ++secuencia.current;
    if (document.hidden || !navigator.onLine) {
      setDatos(null);
      return;
    }
    try {
      const {
        data: { session },
      } = await cliente().auth.getSession();
      const info = session ? await cliente().auth.getUser() : null;
      if (info?.error) throw Error("La sesión requiere una nueva verificación.");
      const email = info?.data.user?.email ?? "";
      if (modulo === "paciente" && /^rut-/.test(email)) {
        const rut = email.slice(4).split("@")[0];
        if ((await rpc("habilitar_rut", { _rut: rut })) !== true) {
          await cliente().auth.signOut({ scope: "local" });
          throw Error("No se pudo verificar el acceso.");
        }
      }
      const nuevo = info?.data.user ? await cargar(modulo) : null;
      if (n === secuencia.current) {
        setDatos(nuevo);
        setCorreo(info?.data.user?.email ?? "");
      }
    } catch (e) {
      if (n === secuencia.current) {
        setDatos(null);
        setMensaje(e instanceof Error ? e.message : "Sin conexión al laboratorio.");
      }
    }
  }
  useEffect(() => {
    setRegistro(new URLSearchParams(location.search).get("modo") === "registro");
    setRecuperar(new URLSearchParams(location.search).get("modo") === "recuperar");
    const fragmento = location.hash.slice(1);
    if (fragmento) {
      if (/^[a-f0-9]{64}$/.test(fragmento)) setToken(fragmento);
      history.replaceState(history.state, "", location.pathname);
    }
    void refrescar();
    const cambio = () => {
      setDatos(null);
      void refrescar();
    };
    const sub = cliente().auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_OUT") {
        ++secuencia.current;
        setDatos(null);
        setCorreo("");
      }
    });
    const timer = setInterval(() => void refrescar(), 30000);
    document.addEventListener("visibilitychange", cambio);
    window.addEventListener("offline", cambio);
    window.addEventListener("online", cambio);
    return () => {
      ++secuencia.current;
      sub.data.subscription.unsubscribe();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", cambio);
      window.removeEventListener("offline", cambio);
      window.removeEventListener("online", cambio);
    };
  }, [modulo]);
  const ejecutar: Ejecutar = async (tarea, confirmacion) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(true);
    setMensaje("");
    try {
      await tarea();
      setMensaje(confirmacion ?? "Operación registrada.");
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : "Operación no disponible.");
    } finally {
      await refrescar();
      setOcupado(false);
      enCurso.current = false;
    }
  };
  const titulo = {
    paciente: "Mi portal de salud",
    some: "Gestión de citaciones",
    cae: "Indicadores CAE",
  }[modulo];
  return (
    <div className="cs-institucional cs3 min-h-screen bg-background">
      <header className="bg-card border-b">
        <div className="cs-ancho flex items-center justify-between py-4">
          <MarcaCs3 />
          <a href="/">Inicio</a>
        </div>
      </header>
      <main className="cs-ancho py-8">
        <p className="text-sm text-muted-foreground">
          Conecta Salud 3.0 · Prototipo académico con datos sintéticos
        </p>
        <h1 className="cs-titulo my-3">{titulo}</h1>
        {correo && (
          <div className="flex flex-wrap gap-4 items-center">
            <span>{correo}</span>
            <Button
              variant="outline"
              disabled={ocupado}
              onClick={() =>
                void ejecutar(async () => {
                  const r = await autenticacion().cerrarSesion();
                  if (!r.ok) throw Error("No se pudo cerrar la sesión.");
                  setToken("");
                }, "Sesión cerrada.")
              }
            >
              Cerrar sesión
            </Button>
          </div>
        )}
        <p role="status" aria-live="polite" className="my-3 font-semibold text-primary-deep">
          {mensaje}
        </p>
        <fieldset disabled={ocupado} className="min-w-0">
          {!correo ? (
            <form
              className="cs-tarjeta max-w-lg p-6 grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void ejecutar(
                  async () => {
                    const usarRut = porRut && !registro && !recuperar;
                    const rut = usarRut ? normalizarRut(String(f.get("rut"))) : null;
                    if (usarRut && !rut)
                      throw Error("Revise el formato y el dígito verificador del RUT.");
                    const correo = rut
                      ? "rut-" + rut.toLowerCase() + "@example.test"
                      : String(f.get("correo"));
                    if (!correo.toLowerCase().endsWith("@example.test"))
                      throw Error("Use una cuenta sintética @example.test.");
                    const contrasena = String(f.get("clave"));
                    if (recuperar) {
                      const v = await cliente().auth.verifyOtp({
                        type: "recovery",
                        email: correo,
                        token: String(f.get("codigo")),
                      });
                      if (v.error) throw Error("Código inválido o vencido.");
                      const u = await cliente().auth.updateUser({ password: contrasena });
                      if (u.error) throw Error("Auth no pudo actualizar la contraseña.");
                      setRecuperar(false);
                    } else if (registro) {
                      const { error } = await cliente().auth.signUp({
                        email: correo,
                        password: contrasena,
                      });
                      if (error) throw Error("No se pudo crear la cuenta sintética.");
                    } else {
                      const r = await autenticacion().ejecutar({
                        accion: "ingreso",
                        correo,
                        contrasena,
                      });
                      if (!r.ok) throw Error("No se pudo verificar el acceso.");
                      if (rut && (await rpc("habilitar_rut", { _rut: rut })) !== true) {
                        await cliente().auth.signOut({ scope: "local" });
                        throw Error("No se pudo verificar el acceso.");
                      }
                    }
                  },
                  recuperar
                    ? "Contraseña actualizada."
                    : registro
                      ? "Cuenta creada. La identidad requiere verificación del operador del laboratorio."
                      : "Sesión iniciada.",
                );
              }}
            >
              <h2>
                {recuperar
                  ? "Recuperar contraseña"
                  : registro
                    ? "Crear una cuenta"
                    : "Acceso " +
                      { some: "SOME", cae: "jefatura", paciente: "de pacientes" }[modulo]}
              </h2>
              {porRut && !recuperar && !registro ? (
                <label>
                  RUT del paciente
                  <input
                    name="rut"
                    autoComplete="username"
                    placeholder="RUT con dígito verificador"
                    required
                    maxLength={14}
                  />
                </label>
              ) : (
                <label>
                  Correo de demostración
                  <input name="correo" type="email" autoComplete="username" required />
                </label>
              )}
              {modulo === "paciente" && !registro && !recuperar && (
                <button type="button" onClick={() => setAccesoAnterior(!accesoAnterior)}>
                  {accesoAnterior ? "Ingresar con RUT" : "Acceso anterior con correo"}
                </button>
              )}
              <label>
                {recuperar ? "Nueva contraseña (12 caracteres o más)" : "Contraseña"}
                <input
                  minLength={recuperar ? 12 : undefined}
                  name="clave"
                  type="password"
                  autoComplete={registro || recuperar ? "new-password" : "current-password"}
                  required
                />
              </label>
              <>
                {recuperar && (
                  <label>
                    Código de recuperación del operador
                    <input
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      name="codigo"
                      required
                      pattern="[0-9]{6,10}"
                    />
                  </label>
                )}
              </>
              <Button>
                {recuperar
                  ? "Guardar nueva contraseña"
                  : registro
                    ? "Registrar cuenta"
                    : "Iniciar sesión"}
              </Button>
              {!registro && (
                <button type="button" onClick={() => setRecuperar(!recuperar)}>
                  {recuperar ? "Volver al ingreso" : "Recuperar contraseña"}
                </button>
              )}
              {recuperar && (
                <p>
                  Solicita al operador un código temporal tras verificar tu identidad sintética.
                  Ingrésalo junto con tu nueva contraseña.
                </p>
              )}
              {modulo === "paciente" && (
                <button
                  type="button"
                  onClick={() => {
                    setRecuperar(false);
                    setRegistro(!registro);
                  }}
                >
                  {registro ? "Ya tengo cuenta" : "Crear una cuenta"}
                </button>
              )}
            </form>
          ) : !datos ? (
            <Button onClick={() => void refrescar()}>Volver a comprobar acceso</Button>
          ) : modulo === "paciente" ? (
            <AgendaCs3
              datos={datos}
              ejecutar={ejecutar}
              invitacion={
                <section className="cs-tarjeta p-5">
                  <h2>Incorporación</h2>
                  {token ? (
                    <Button
                      onClick={() =>
                        void ejecutar(async () => {
                          await rpc("canjear", { _token: token });
                          setToken("");
                        }, "Citación incorporada.")
                      }
                    >
                      Aceptar invitación
                    </Button>
                  ) : (
                    <p>
                      Abre el enlace individual que te entregó SOME para incorporar una citación.
                    </p>
                  )}
                </section>
              }
              perfil={
                <section className="cs-tarjeta p-5 mt-4">
                  <h2>Perfil y preferencias</h2>
                  <p>
                    {datos.nombre} · {correo}
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      checked={datos.push}
                      onChange={(e) => {
                        const valor = e.target.checked;
                        void ejecutar(async () => {
                          await rpc("preferencia", { _push: valor });
                        }, "Preferencia guardada.");
                      }}
                    />{" "}
                    Mostrar vista previa de recordatorios simulados
                  </label>
                  <a href={oficial} rel="noreferrer" target="_blank">
                    Portal Paciente del MINSAL
                  </a>
                  <form
                    className="my-4"
                    key={datos.preferencias.join(",")}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void ejecutar(async () => {
                        await rpc("horas_preferidas", { _horas: f.getAll("horas").map(Number) });
                      }, "Preferencias guardadas.");
                    }}
                  >
                    <fieldset>
                      <legend>
                        Recordatorios para citaciones vinculadas y nuevas citas personales
                      </legend>
                      {anticipaciones.map((h) => (
                        <label key={h}>
                          <input
                            type="checkbox"
                            name="horas"
                            value={h}
                            defaultChecked={datos.preferencias.includes(h)}
                          />{" "}
                          {anticipacion(h)}
                        </label>
                      ))}
                    </fieldset>
                    <Button>Guardar preferencias</Button>
                  </form>
                  <DispositivoCs3 ejecutar={ejecutar} />
                  <InstalacionPwa />
                  <p>
                    Privacidad · Al cerrar sesión se retira el acceso a tus atenciones. Para
                    recuperar tu contraseña, cierra sesión y selecciona Recuperar contraseña. El
                    operador verifica tu identidad sintética y emite un código de un solo uso.
                  </p>
                </section>
              }
              ficha={(id) => (
                <Ficha
                  cita={datos.citas.find((c) => c.id === id)!}
                  datos={datos}
                  ejecutar={ejecutar}
                />
              )}
            />
          ) : modulo === "some" ? (
            <PanelSome datos={datos} ejecutar={ejecutar} />
          ) : (
            <PanelCae datos={datos} />
          )}
        </fieldset>
      </main>
    </div>
  );
}
function Ficha({ cita: c, datos, ejecutar }: { cita: Cita; datos: Datos; ejecutar: Ejecutar }) {
  const clave = useRef(crypto.randomUUID());
  const entel = datos.confirmaciones.find((e) => e.cita === c.id);
  const [motivo, setMotivo] = useState("");
  const s = datos.solicitudes.find(
    (s) =>
      s.citacion_id === c.id &&
      (s.revision === c.revision ||
        ["recibida", "en_revision", "requiere_conciliacion"].includes(s.estado)),
  );
  const clase = clasificarSolicitud(c.inicio_en, datos.reloj);
  const activa = c.estado === "confirmada" && c.calidad === "vigente" && clase !== null;
  const inicio = Date.parse(c.inicio_en),
    limite = inicio - 72 * 3600000;
  const aviso = [
    { hora: limite - 24 * 3600000, tipo: "Antes del cierre del plazo oportuno" },
    { hora: inicio - 24 * 3600000, tipo: "Antes de la atención" },
  ].find((a) => a.hora > Date.now());
  return (
    <article className="cs-tarjeta p-5 my-3">
      <h3>{datos.catalogo.find((e) => e.id === c.especialidad_id)?.nombre}</h3>
      <p>
        {formatearEnSantiago(c.inicio_en)} · {c.establecimiento}
      </p>
      <p>
        {entel
          ? "Asistencia prevista confirmada por Entel · " +
            entel.referencia +
            (entel.profesional ? " · " + entel.profesional : "")
          : "Citación vinculada por SOME"}{" "}
        ·{" "}
        {c.estado === "cancelada"
          ? "Cancelación procesada"
          : c.estado === "realizada"
            ? "Atención registrada"
            : c.estado}
      </p>
      {activa && (
        <>
          <p>
            Faltan {Math.max(0, Math.ceil((inicio - Date.parse(datos.reloj)) / 3600000))} horas para
            la atención. Plazo oportuno hasta {formatearEnSantiago(new Date(limite).toISOString())}{" "}
            (Santiago).
          </p>
          {aviso && datos.push && (
            <p>
              {datos.push ? "Vista previa push simulada" : "Recordatorio previsto"} · {aviso.tipo}:{" "}
              {formatearEnSantiago(new Date(aviso.hora).toISOString())}
            </p>
          )}
          <Button
            variant="outline"
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([archivoIcs(c, datos.preferencias)], { type: "text/calendar" }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "cita.ics";
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Descargar ICS
          </Button>
        </>
      )}
      {s && (
        <p>
          Solicitud {s.clase} · {s.estado.replaceAll("_", " ")}
          {["recibida", "en_revision", "requiere_conciliacion"].includes(s.estado) &&
            ". Pendiente de gestión por SOME."}
        </p>
      )}
      {s && (
        <details className="my-3">
          <summary>Historial de solicitudes</summary>
          {datos.solicitudes
            .filter((x) => x.citacion_id === c.id)
            .map((x) => (
              <p key={x.id}>
                {formatearEnSantiago(x.recibida_en)} · Solicitud {x.clase} ·{" "}
                {x.estado.replaceAll("_", " ")}
              </p>
            ))}
        </details>
      )}
      {activa && !s && (
        <div className="grid gap-3 my-4">
          <label>
            Motivo del aviso
            <select
              name="motivo"
              value={motivo}
              required
              onChange={(e) => setMotivo(e.target.value)}
            >
              <option value="">Seleccione un motivo</option>
              {Object.entries(motivos).map(([id, etiqueta]) => (
                <option value={id} key={id}>
                  {etiqueta}
                </option>
              ))}
            </select>
          </label>
          <p>
            SOME revisará tu aviso. Tu cita sigue vigente hasta que el hospital registre una
            decisión.
          </p>
          <Button
            disabled={!Object.hasOwn(motivos, motivo)}
            onClick={() =>
              void ejecutar(async () => {
                if (
                  !confirm(
                    "¿Enviar este aviso a SOME? La cita sigue vigente hasta que el hospital registre una decisión.",
                  )
                )
                  throw Error("Solicitud sin enviar.");
                await rpc("solicitar_cancelacion", {
                  _cita: c.id,
                  _revision: c.revision,
                  _operacion: clave.current,
                  _motivo: motivo,
                });
              }, "Solicitud recibida. La cita sigue vigente hasta la cancelación oficial.")
            }
          >
            Enviar aviso de inasistencia
          </Button>
        </div>
      )}
      {!activa && c.estado === "confirmada" && (
        <p>
          Consulta los <a href="/#hospital">canales oficiales del establecimiento</a>.
        </p>
      )}
    </article>
  );
}
