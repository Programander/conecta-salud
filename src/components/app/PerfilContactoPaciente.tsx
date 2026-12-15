import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { crearPerfilContactoEnNavegador } from "@/lib/portal-paciente/auth-navegador";
import {
  canalesPreferencia,
  normalizarTelefono,
  type CanalPreferencia,
} from "@/lib/portal-paciente/contactos";
import { ErrorContacto } from "@/lib/portal-paciente/contactos-supabase";
import { presentarFechaCita } from "@/lib/portal-paciente/respuestas";
import { claveCachePortalPrivado } from "@/lib/portal-paciente/use-auth-paciente";
import { EstadoVisual, MensajeVisual } from "./VisualPaciente";

const etiquetas: Record<CanalPreferencia, string> = {
  interna: "Bandeja interna",
  correo: "Correo electrónico",
  sms: "SMS",
  push: "Notificaciones push",
};
const errores = {
  sesion: "La sesión dejó de estar disponible. Vuelva a comprobar su acceso.",
  conexion: "No pudimos completar la operación. Vuelva a intentarlo.",
  revision:
    "Los datos cambiaron en otra sesión. Revise el estado actualizado e inténtelo nuevamente.",
  codigo: "El código no corresponde o venció. Puede intentar otra vez o solicitar códigos nuevos.",
  limite: "Hay demasiados intentos. Espere antes de solicitar o verificar otro código.",
  datos: "Revise los datos ingresados y vuelva a intentarlo.",
};

export function PerfilContactoPaciente({
  cuentaId,
  actualizar,
}: {
  cuentaId: string;
  actualizar: () => void;
}) {
  const [nuevoCorreo, setNuevoCorreo] = useState("");
  const [codigo, setCodigo] = useState("");
  const [destino, setDestino] = useState<"actual" | "nuevo">("actual");
  const [numero, setNumero] = useState("");
  const [retirar, setRetirar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const pendiente = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      pendiente.current?.abort();
      pendiente.current = null;
    },
    [cuentaId],
  );
  const consulta = useQuery({
    queryKey: [...claveCachePortalPrivado, "contactos", cuentaId],
    queryFn: ({ signal }) => crearPerfilContactoEnNavegador(cuentaId).leer(signal),
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  async function operar(
    accion: (
      acceso: ReturnType<typeof crearPerfilContactoEnNavegador>,
      signal: AbortSignal,
    ) => Promise<void>,
    exito: string,
  ) {
    if (pendiente.current) return;
    const controlador = new AbortController();
    pendiente.current = controlador;
    setOcupado(true);
    setError("");
    setMensaje("");
    const { signal } = controlador;
    try {
      await accion(crearPerfilContactoEnNavegador(cuentaId), signal);
      signal.throwIfAborted();
      await consulta.refetch({ throwOnError: true });
      signal.throwIfAborted();
      setMensaje(exito);
    } catch (fallo) {
      if (signal.aborted) return;
      const motivo = fallo instanceof ErrorContacto ? fallo.motivo : "conexion";
      if (motivo === "sesion") actualizar();
      else {
        if (motivo === "revision") void consulta.refetch();
        setError(errores[motivo]);
      }
    } finally {
      if (pendiente.current === controlador) {
        pendiente.current = null;
        setOcupado(false);
      }
    }
  }
  if (consulta.isPending) return <p role="status">Cargando datos de contacto…</p>;
  if (consulta.isError) {
    const sesion = consulta.error instanceof ErrorContacto && consulta.error.motivo === "sesion";
    return (
      <div role="alert" className="space-y-2">
        <p>{sesion ? errores.sesion : "No pudimos consultar sus contactos y preferencias."}</p>
        <Button variant="outline" onClick={() => (sesion ? actualizar() : void consulta.refetch())}>
          Reintentar datos de contacto
        </Button>
      </div>
    );
  }
  const { correo, telefono, preferencias } = consulta.data;
  const cambio = correo.cambioPendiente;
  function enviarCorreo(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    void operar(async (acceso, signal) => {
      await acceso.solicitarCorreo(nuevoCorreo, cambio?.valor ?? null, signal);
      setNuevoCorreo("");
      setCodigo("");
    }, "Solicitud registrada. Revise el correo actual y el nuevo.");
  }
  function enviarCodigo(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!cambio) return;
    const ingresado = codigo;
    setCodigo("");
    void operar(
      (acceso, signal) => acceso.confirmarCorreo(destino, ingresado, cambio.valor, signal),
      "Código aceptado. Revise si el cambio sigue pendiente.",
    );
  }
  function guardarTelefono(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const normalizado = normalizarTelefono(numero);
    if (!normalizado) {
      setError("Ingrese un teléfono chileno de nueve dígitos o un número internacional con +.");
      return;
    }
    void operar(async (acceso, signal) => {
      await acceso.registrarTelefono(normalizado, telefono.revision, signal);
      setNumero("");
    }, "Teléfono registrado. La verificación sigue pendiente.");
  }

  return (
    <div className="space-y-5" aria-busy={ocupado}>
      {error && (
        <MensajeVisual tono="error" role="alert">
          {error}
        </MensajeVisual>
      )}
      {mensaje && (
        <MensajeVisual tono="exito" role="status">
          {mensaje}
        </MensajeVisual>
      )}
      <section aria-labelledby="perfil-contactos" className="cs-tarjeta space-y-5 p-4 sm:p-6">
        <h3 id="perfil-contactos" className="text-xl font-semibold text-primary-deep">
          Datos de contacto
        </h3>
        <p className="text-sm text-muted-foreground">
          Estos cambios se guardan en Conecta Salud. La ficha del hospital se administra por
          separado.
        </p>
        <div aria-label="Correo de la cuenta" className="space-y-2">
          <h4 className="font-semibold">Correo de la cuenta</h4>
          <p className="break-all">{correo.valor}</p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <EstadoVisual tono="exito">Correo verificado</EstadoVisual>
            <time dateTime={correo.verificadoEn}>{presentarFechaCita(correo.verificadoEn)}</time>
          </div>
          {cambio && (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="break-all font-medium">Cambio pendiente a {cambio.valor}</p>
              <p className="text-sm">
                El correo actual sigue vigente hasta confirmar ambos buzones.
              </p>
              <form onSubmit={enviarCodigo} className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={destino === "actual" ? "secondary" : "outline"}
                    aria-pressed={destino === "actual"}
                    onClick={() => {
                      setDestino("actual");
                      setCodigo("");
                    }}
                  >
                    Correo actual
                  </Button>
                  <Button
                    type="button"
                    variant={destino === "nuevo" ? "secondary" : "outline"}
                    aria-pressed={destino === "nuevo"}
                    onClick={() => {
                      setDestino("nuevo");
                      setCodigo("");
                    }}
                  >
                    Correo nuevo
                  </Button>
                </div>
                <Label htmlFor="codigo-cambio-correo">Código del correo seleccionado</Label>
                <Input
                  id="codigo-cambio-correo"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={codigo}
                  maxLength={6}
                  pattern="[0-9]{6}"
                  required
                  onChange={(e) => setCodigo(e.target.value)}
                />
                <Button type="submit" disabled={ocupado}>
                  Verificar código
                </Button>
              </form>
              <Button
                type="button"
                variant="outline"
                disabled={ocupado}
                onClick={() => {
                  setCodigo("");
                  void operar(
                    (acceso, signal) => acceso.solicitarCorreo(cambio.valor, cambio.valor, signal),
                    "Solicitud registrada. Revise los códigos nuevos en ambos buzones.",
                  );
                }}
              >
                Reenviar códigos
              </Button>
            </div>
          )}
          <form onSubmit={enviarCorreo} className="space-y-2">
            <Label htmlFor="correo-paciente-nuevo">Nuevo correo</Label>
            <Input
              id="correo-paciente-nuevo"
              type="email"
              autoComplete="email"
              value={nuevoCorreo}
              maxLength={254}
              required
              onChange={(e) => setNuevoCorreo(e.target.value)}
            />
            <p className="text-sm text-muted-foreground">
              Se usa para iniciar sesión. También será el correo de comunicación cuando ese canal
              esté disponible.
            </p>
            <Button type="submit" variant="outline" disabled={ocupado}>
              {cambio ? "Cambiar la dirección solicitada" : "Solicitar cambio de correo"}
            </Button>
          </form>
        </div>
        <div className="space-y-2 border-t pt-4">
          <h4 className="font-semibold">Teléfono</h4>
          {telefono.valor && <p>{telefono.valor}</p>}
          <p className="text-sm">
            {telefono.estado === "pendiente"
              ? "Pendiente de verificación. La verificación por SMS aún no está disponible."
              : "Todavía no hay un teléfono registrado."}
          </p>
          <form onSubmit={guardarTelefono} className="space-y-2">
            <Label htmlFor="telefono-paciente-nuevo">Número de teléfono</Label>
            <Input
              id="telefono-paciente-nuevo"
              type="tel"
              autoComplete="tel"
              value={numero}
              maxLength={26}
              required
              onChange={(e) => setNumero(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={ocupado}>
              Guardar teléfono
            </Button>
          </form>
          {telefono.valor &&
            (retirar ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={ocupado}
                  variant="outline"
                  onClick={() =>
                    void operar(async (acceso, signal) => {
                      await acceso.registrarTelefono(null, telefono.revision, signal);
                      setRetirar(false);
                    }, "Teléfono retirado.")
                  }
                >
                  Confirmar retiro
                </Button>
                <Button variant="ghost" onClick={() => setRetirar(false)}>
                  Cancelar
                </Button>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setRetirar(true)}>
                Retirar teléfono
              </Button>
            ))}
        </div>
      </section>
      <section
        aria-labelledby="perfil-preferencias"
        className="space-y-3 rounded-xl border bg-card p-4"
      >
        <h3 id="perfil-preferencias" className="text-lg font-semibold">
          Preferencias de comunicación
        </h3>
        <p className="text-sm text-muted-foreground">
          Puede elegir canales y retirar su consentimiento. Correo, SMS y push todavía no realizan
          entregas.
        </p>
        {canalesPreferencia.map((canal) => {
          const p = preferencias[canal];
          const guardar = (seleccionada: boolean, consentimiento: boolean) =>
            void operar(
              (acceso, signal) =>
                acceso.guardarPreferencia(canal, seleccionada, consentimiento, p.revision, signal),
              "Preferencia actualizada.",
            );
          return (
            <div key={canal} className="space-y-2 border-t py-2">
              <label className="flex min-h-11 items-center gap-3 font-medium">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={p.seleccionada}
                  disabled={ocupado}
                  onChange={(e) =>
                    guardar(e.target.checked, e.target.checked && p.consentidaEn !== null)
                  }
                />
                {etiquetas[canal]}
              </label>
              <p className="text-sm">
                {p.disponible ? "Disponible en el portal" : "Canal aún no disponible"} ·{" "}
                {p.entregaHabilitada ? "Recordatorios habilitados" : "Entregas deshabilitadas"}
              </p>
              <p className="text-sm">
                {p.consentidaEn
                  ? "Consentimiento vigente"
                  : p.revocadaEn
                    ? "Consentimiento retirado"
                    : "Sin consentimiento registrado"}
              </p>
              {p.seleccionada && (
                <Button
                  variant="outline"
                  className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-left"
                  disabled={ocupado}
                  onClick={() => guardar(true, !p.consentidaEn)}
                >
                  {p.consentidaEn ? "Retirar consentimiento" : "Registrar consentimiento"} ·{" "}
                  {etiquetas[canal]}
                </Button>
              )}
            </div>
          );
        })}
        <p className="text-sm text-muted-foreground">
          La preferencia de bandeja se aplica a nuevos recordatorios. Las actualizaciones de citas,
          listas de espera y recibos siguen disponibles.
        </p>
      </section>
    </div>
  );
}
