import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  ClipboardList,
  House,
  LogOut,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  crearPortalEnNavegador,
  portalUsaDatosLocales,
} from "@/lib/portal-paciente/auth-navegador";
import type {
  CitaHospitalaria,
  Notificacion,
  PortalPaciente,
  RespuestaCita,
  SolicitudEspera,
} from "@/lib/portal-paciente/contratos";
import {
  ErrorPortal,
  type AlcancePortal,
  type RegistrarRespuesta,
} from "@/lib/portal-paciente/portal-supabase";
import { presentarFechaCita } from "@/lib/portal-paciente/respuestas";
import { claveCachePortalPrivado } from "@/lib/portal-paciente/use-auth-paciente";
import { RespuestaPacienteCita } from "./RespuestaPacienteCita";
import { FechaAviso, NotificacionesPaciente, ordenarAvisos } from "./NotificacionesPaciente";
import { EstadoVisual, MensajeVisual, type TonoPaciente } from "./VisualPaciente";

const secciones = [
  { id: "inicio", etiqueta: "Inicio", icono: House },
  { id: "espera", etiqueta: "Mi lista de espera", corta: "Lista de espera", icono: ClipboardList },
  { id: "citas", etiqueta: "Mis citas", corta: "Citas", icono: CalendarDays },
  { id: "avisos", etiqueta: "Notificaciones", corta: "Avisos", icono: Bell },
  { id: "perfil", etiqueta: "Mi perfil", corta: "Perfil", icono: UserRound },
] as const;

export type SeccionPortal = (typeof secciones)[number]["id"];

const estadoCita = { asignada: "Asignada", cancelada: "Cancelada", realizada: "Realizada" };
const estadoEspera = {
  en_espera: "En espera",
  cita_asignada: "Cita asignada",
  atendida: "Atendida",
  cerrada: "Cerrada",
};

export function separarCitas(citas: CitaHospitalaria[], ahora: number) {
  const futuras: CitaHospitalaria[] = [];
  const historicas: CitaHospitalaria[] = [];
  for (const cita of citas) {
    const destino =
      cita.estadoHospitalario === "asignada" && Date.parse(cita.inicioEn) >= ahora
        ? futuras
        : historicas;
    destino.push(cita);
  }
  const comparar = (a: CitaHospitalaria, b: CitaHospitalaria) =>
    Date.parse(a.inicioEn) - Date.parse(b.inicioEn);
  return { futuras: futuras.sort(comparar), historicas: historicas.sort((a, b) => comparar(b, a)) };
}

export function PortalPacientePrivado({
  alcance,
  seccion,
  cambiarSeccion,
  actualizar,
  cerrarSesion,
  contactos,
}: {
  alcance: AlcancePortal;
  seccion: SeccionPortal;
  cambiarSeccion: (seccion: SeccionPortal) => void;
  actualizar: () => void;
  cerrarSesion: () => void;
  contactos?: ReactNode;
}) {
  const cache = useQueryClient();
  const seccionAnterior = useRef(seccion);
  const tituloSeccion = useRef<HTMLHeadingElement>(null);
  const [destino, setDestino] = useState<{ seccion: SeccionPortal; id: string } | null>(null);
  const queryKey = [
    ...claveCachePortalPrivado,
    alcance.cuentaId,
    alcance.vinculo.fichaId,
    alcance.vinculo.verificadaEn,
  ] as const;
  const consulta = useQuery({
    queryKey,
    queryFn: ({ signal }) => crearPortalEnNavegador(alcance).obtenerPortal(signal),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchInterval: seccion === "inicio" || seccion === "avisos" ? 30_000 : false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const datos = consulta.isSuccess ? consulta.data : null;
  const tit = secciones.find((item) => item.id === seccion)?.etiqueta;
  const sinLeer =
    datos?.notificaciones.filter((aviso) => aviso.estado === "disponible").length ?? 0;

  useEffect(() => {
    if (seccionAnterior.current !== seccion) {
      seccionAnterior.current = seccion;
      if (!destino) tituloSeccion.current?.focus();
    }
    if (!destino || seccion !== destino.seccion) return;
    const tarjeta = document.getElementById(destino.id);
    tarjeta?.focus();
    tarjeta?.scrollIntoView?.({ block: "center" });
    setDestino(null);
  }, [destino, seccion]);

  function referenciaAviso(aviso: Notificacion) {
    const referencia = aviso.referencia;
    if (!referencia || !datos) return null;
    const esCita = referencia.tipo === "cita";
    const existe = esCita
      ? datos.citas.some(
          (cita) => cita.id === referencia.id && cita.revision >= referencia.revision,
        )
      : datos.solicitudesEspera.some((solicitud) => solicitud.id === referencia.id);
    if (!existe) return null;
    const seccionDestino = esCita ? "citas" : "espera";
    return {
      etiqueta: esCita ? "Ver cita" : "Ver solicitud",
      abrir: () => {
        setDestino({ seccion: seccionDestino, id: `portal-${referencia.tipo}-${referencia.id}` });
        cambiarSeccion(seccionDestino);
      },
    };
  }

  return (
    <main
      id="portal-paciente"
      tabIndex={-1}
      className="cs-ancho pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 lg:pb-14"
    >
      {portalUsaDatosLocales() && (
        <p className="mb-5 w-fit rounded-md bg-secondary px-3 py-1.5 text-sm font-semibold text-primary-deep">
          Entorno de prueba · Datos sintéticos
        </p>
      )}
      <div className="mb-6 border-b pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-primary-deep sm:text-4xl">
          Portal del paciente
        </h1>
        <p className="mt-1 text-base text-muted-foreground">
          Consulte el estado de sus atenciones.
        </p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[15.75rem_minmax(0,1fr)] lg:gap-8">
        <nav
          aria-label="Secciones del portal"
          className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-card px-1 pb-[env(safe-area-inset-bottom)] pt-1 shadow-lg lg:sticky lg:top-6 lg:grid-cols-1 lg:gap-1 lg:rounded-2xl lg:border lg:p-2 lg:shadow-soft"
        >
          {secciones.map(({ id, etiqueta, icono: Icono, ...opcion }) => (
            <Button
              key={id}
              type="button"
              onClick={() => {
                cambiarSeccion(id);
                if (id === "avisos" || id === "inicio") void consulta.refetch();
              }}
              aria-label={etiqueta}
              aria-description={id === "avisos" && sinLeer ? `${sinLeer} sin leer` : undefined}
              aria-current={seccion === id ? "page" : undefined}
              variant={seccion === id ? "secondary" : "ghost"}
              className="h-auto min-h-15 min-w-0 flex-col gap-0.5 whitespace-normal rounded-xl px-0.5 py-2 text-xs leading-tight aria-[current=page]:font-bold aria-[current=page]:text-primary-deep lg:min-h-12 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-base"
            >
              <Icono aria-hidden="true" className="size-5 shrink-0" />
              <span className="lg:hidden">{"corta" in opcion ? opcion.corta : etiqueta}</span>
              <span className="hidden lg:inline">{etiqueta}</span>
              {id === "avisos" && sinLeer > 0 && (
                <span
                  aria-hidden="true"
                  className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground lg:ml-auto"
                >
                  {sinLeer > 99 ? "99+" : sinLeer}
                </span>
              )}
            </Button>
          ))}
        </nav>
        <section aria-labelledby="titulo-seccion" className="min-w-0 space-y-5">
          <h2 id="titulo-seccion" ref={tituloSeccion} tabIndex={-1} className="cs-titulo w-fit">
            {tit}
          </h2>
          {consulta.isPending && (
            <MensajeVisual tono="informacion" role="status">
              Cargando sus datos…
            </MensajeVisual>
          )}
          {consulta.isError && (
            <MensajeVisual tono="error" role="alert">
              <p>
                {consulta.error instanceof ErrorPortal && consulta.error.motivo === "contrato"
                  ? "No pudimos comprobar el formato de sus datos."
                  : "No pudimos consultar sus datos. Puede volver a intentarlo."}
              </p>
              <Button className="mt-3" variant="outline" onClick={actualizar}>
                Reintentar
              </Button>
            </MensajeVisual>
          )}
          {datos && seccion === "inicio" && (
            <Inicio datos={datos} cambiarSeccion={cambiarSeccion} />
          )}
          {datos && seccion === "espera" && <Solicitudes solicitudes={datos.solicitudesEspera} />}
          {datos && seccion === "citas" && (
            <Citas
              citas={datos.citas}
              acciones={{
                respuestas: datos.respuestasCitas,
                actualizar,
                enviar: (cita, estado, signal) =>
                  crearPortalEnNavegador(alcance).registrarRespuesta(cita, estado, signal),
                registrada: (recibo) => {
                  cache.setQueryData<PortalPaciente>(queryKey, (actual) => {
                    if (!actual) return undefined;
                    const otras = actual.respuestasCitas.filter(
                      (r) => r.citaId !== recibo.citaId || r.revisionCita !== recibo.revisionCita,
                    );
                    return { ...actual, respuestasCitas: [...otras, recibo] };
                  });
                  void consulta.refetch();
                },
              }}
            />
          )}
          {datos && seccion === "avisos" && (
            <NotificacionesPaciente
              avisos={datos.notificaciones}
              actualizar={actualizar}
              referencia={referenciaAviso}
              marcar={async (id, signal) => {
                await crearPortalEnNavegador(alcance).marcarAvisosLeidos(id, signal);
                signal.throwIfAborted();
                await consulta.refetch({ throwOnError: true });
              }}
            />
          )}
          {seccion === "perfil" && (
            <div className="space-y-5">
              {datos && (
                <dl className="cs-tarjeta space-y-3 p-4 sm:p-5">
                  {!contactos && (
                    <div>
                      <dt className="text-muted-foreground">Correo de la cuenta</dt>
                      <dd className="break-all font-semibold">{datos.contacto.correo?.valor}</dd>
                    </div>
                  )}
                  {!contactos && (
                    <div>
                      <dt className="text-muted-foreground">Verificación del correo</dt>
                      <dd className="font-semibold">Correo verificado</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-muted-foreground">Estado de vinculación</dt>
                    <dd className="mt-1">
                      <EstadoVisual tono="exito">Vinculación verificada</EstadoVisual>
                    </dd>
                  </div>
                </dl>
              )}
              {contactos}
              <div className="cs-tarjeta flex flex-wrap gap-3 p-4">
                <Button variant="outline" onClick={actualizar}>
                  Actualizar vinculación
                </Button>
                <Button variant="outline" onClick={cerrarSesion}>
                  <LogOut aria-hidden="true" /> Cerrar sesión
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function Mensaje({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border bg-card p-5 text-base text-muted-foreground">{children}</p>
  );
}

function Tarjeta({
  id,
  titulo,
  estado,
  tono = "informacion",
  nivel: Titulo = "h3",
  children,
}: {
  id?: string;
  titulo: string;
  estado: string;
  tono?: TonoPaciente;
  nivel?: "h3" | "h4";
  children: ReactNode;
}) {
  return (
    <li id={id} tabIndex={id ? -1 : undefined} className="cs-tarjeta space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Titulo className="break-words text-lg font-semibold text-primary-deep">{titulo}</Titulo>
        <EstadoVisual tono={tono}>{estado}</EstadoVisual>
      </div>
      {children}
    </li>
  );
}

function Solicitudes({ solicitudes }: { solicitudes: SolicitudEspera[] }) {
  if (!solicitudes.length)
    return <Mensaje>No tiene solicitudes de lista de espera para mostrar.</Mensaje>;
  return (
    <ul aria-label="Solicitudes de lista de espera" className="space-y-3">
      {[...solicitudes]
        .sort((a, b) => Date.parse(b.actualizadaEn) - Date.parse(a.actualizadaEn))
        .map((s) => (
          <Tarjeta
            key={s.id}
            id={`portal-solicitud-${s.id}`}
            titulo={s.especialidad}
            estado={estadoEspera[s.estadoHospitalario]}
            tono={
              s.estadoHospitalario === "en_espera"
                ? "advertencia"
                : s.estadoHospitalario === "cerrada"
                  ? "informacion"
                  : "exito"
            }
          >
            <p className="text-muted-foreground">{s.establecimiento}</p>
            <p className="text-sm text-muted-foreground">
              Última actualización{" "}
              <time dateTime={s.actualizadaEn}>{presentarFechaCita(s.actualizadaEn)}</time>
            </p>
          </Tarjeta>
        ))}
    </ul>
  );
}

type AccionesCitas = {
  respuestas: RespuestaCita[];
  actualizar: () => void;
  enviar: RegistrarRespuesta;
  registrada: (respuesta: RespuestaCita) => void;
};

function ListaCitas({ citas, acciones }: { citas: CitaHospitalaria[]; acciones?: AccionesCitas }) {
  return (
    <ul className="space-y-3">
      {citas.map((c) => (
        <Tarjeta
          key={c.id}
          id={`portal-cita-${c.id}`}
          titulo={c.especialidad}
          estado={estadoCita[c.estadoHospitalario]}
          nivel="h4"
          tono={
            c.estadoHospitalario === "cancelada"
              ? "advertencia"
              : c.estadoHospitalario === "realizada"
                ? "exito"
                : "informacion"
          }
        >
          <div className="flex items-start gap-3 rounded-xl bg-secondary/60 p-3 text-primary-deep">
            <CalendarDays aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            <p>
              <time className="block text-lg font-bold" dateTime={c.inicioEn}>
                {presentarFechaCita(c.inicioEn)}
              </time>
              <span className="text-sm font-normal text-muted-foreground">Hora de Chile</span>
            </p>
          </div>
          <p>{c.establecimiento}</p>
          {acciones && (
            <RespuestaPacienteCita
              key={c.revision}
              cita={c}
              respuesta={acciones.respuestas.find(
                (r) => r.citaId === c.id && r.revisionCita === c.revision,
              )}
              enviar={acciones.enviar}
              registrada={acciones.registrada}
              actualizar={acciones.actualizar}
            />
          )}
        </Tarjeta>
      ))}
    </ul>
  );
}

function Citas({ citas, acciones }: { citas: CitaHospitalaria[]; acciones: AccionesCitas }) {
  const { futuras, historicas } = separarCitas(citas, Date.now());
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-lg font-semibold">Próximas citas</h3>
        {futuras.length ? (
          <ListaCitas citas={futuras} acciones={acciones} />
        ) : (
          <Mensaje>No tiene próximas citas asignadas.</Mensaje>
        )}
      </section>
      <section className="space-y-3">
        <h3 className="text-lg font-semibold">Historial y citas canceladas</h3>
        {historicas.length ? (
          <ListaCitas citas={historicas} acciones={acciones} />
        ) : (
          <Mensaje>No tiene citas en el historial.</Mensaje>
        )}
      </section>
    </div>
  );
}

function Inicio({
  datos,
  cambiarSeccion,
}: {
  datos: PortalPaciente;
  cambiarSeccion: (seccion: SeccionPortal) => void;
}) {
  const { futuras } = separarCitas(datos.citas, Date.now());
  const recientes = ordenarAvisos(datos.notificaciones).slice(0, 3);
  const activas = datos.solicitudesEspera.filter(
    (s) => s.estadoHospitalario === "en_espera" || s.estadoHospitalario === "cita_asignada",
  );
  return (
    <>
      <section className="space-y-3 rounded-2xl border bg-secondary/60 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-xl font-bold text-primary-deep">
            <CalendarDays aria-hidden="true" className="size-5" /> Su próxima cita
          </h3>
          <Button variant="outline" onClick={() => cambiarSeccion("citas")}>
            Ver mis citas <ArrowRight aria-hidden="true" />
          </Button>
        </div>
        {futuras.length ? (
          <ListaCitas citas={futuras.slice(0, 1)} />
        ) : (
          <Mensaje>No tiene próximas citas asignadas.</Mensaje>
        )}
      </section>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <section className="cs-tarjeta space-y-3 p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-xl font-bold text-primary-deep">
            <ClipboardList aria-hidden="true" className="size-5" /> Lista de espera
          </h3>
          {activas.length ? (
            <ul className="divide-y">
              {activas.slice(0, 3).map((solicitud) => (
                <li
                  key={solicitud.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span className="font-medium">{solicitud.especialidad}</span>
                  <EstadoVisual
                    tono={solicitud.estadoHospitalario === "en_espera" ? "advertencia" : "exito"}
                  >
                    {estadoEspera[solicitud.estadoHospitalario]}
                  </EstadoVisual>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No tiene solicitudes activas.</p>
          )}
          <Button variant="outline" onClick={() => cambiarSeccion("espera")}>
            Ver lista de espera <ArrowRight aria-hidden="true" />
          </Button>
        </section>
        <section className="cs-tarjeta space-y-3 p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-xl font-bold text-primary-deep">
            <Bell aria-hidden="true" className="size-5" /> Avisos recientes
          </h3>
          {recientes.length ? (
            <ul className="divide-y">
              {recientes.map((aviso) => (
                <li key={aviso.id} className="py-2">
                  <p className="font-semibold text-primary-deep">{aviso.titulo}</p>
                  <FechaAviso fecha={aviso.publicadaEn} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No tiene notificaciones para mostrar.</p>
          )}
          <Button variant="outline" onClick={() => cambiarSeccion("avisos")}>
            Ir a notificaciones <ArrowRight aria-hidden="true" />
          </Button>
        </section>
      </div>
    </>
  );
}
