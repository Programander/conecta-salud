import { useState, type FormEvent, type ReactNode } from "react";
import { ClipboardList, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  tieneVinculoVerificado,
  type EstadoAuth,
  type ErrorAuth,
  type SolicitudAuth,
} from "@/lib/portal-paciente/auth";
import { useAuthPaciente } from "@/lib/portal-paciente/use-auth-paciente";
import { Logo } from "./SiteHeader";
import { PortalPacientePrivado, type SeccionPortal } from "./PortalPacientePrivado";
import { PerfilContactoPaciente } from "./PerfilContactoPaciente";
import { EstadoVisual, MensajeVisual } from "./VisualPaciente";

const mensajesError: Record<ErrorAuth, string> = {
  configuracion: "El acceso de pacientes no está habilitado en este entorno.",
  conexion:
    "No pudimos conectar con el servicio de acceso. Conéctese a Internet para consultar información actualizada.",
  vinculacion_no_disponible: "No pudimos comprobar el vínculo con su ficha.",
  correo_pendiente: "Verifique su correo con el código antes de ingresar.",
  datos_invalidos: "Revise el correo, la contraseña o el código ingresado.",
  credenciales_invalidas: "No pudimos iniciar sesión con ese correo y contraseña.",
  codigo_invalido: "El código es incorrecto o ha vencido. Puede solicitar otro.",
  contrasena_rechazada: "Elija una contraseña nueva que cumpla las reglas de seguridad.",
  limite_intentos: "Espere unos minutos antes de volver a intentarlo.",
  sesion_expirada: "Su sesión ya no es válida. Vuelva a ingresar.",
  salida_pendiente: "Su información se ocultó. Intente cerrar la sesión nuevamente.",
};

const estadosVinculo = {
  sin_vincular: [
    "Cuenta sin ficha vinculada",
    "El acceso a una ficha requiere verificar su identidad.",
  ],
  pendiente: ["Vinculación pendiente", "La verificación de identidad está pendiente."],
  verificada: ["Vinculación verificada", "Su cuenta está vinculada a una ficha."],
  revocada: ["Vinculación revocada", "El acceso a la ficha está suspendido."],
};

type Modo = "ingreso" | "registro" | "verificar" | "solicitar_recuperacion" | "recuperar";
const titulos: Record<Modo, string> = {
  ingreso: "Iniciar sesión",
  registro: "Crear cuenta",
  verificar: "Verificar correo",
  solicitar_recuperacion: "Recuperar contraseña",
  recuperar: "Cambiar contraseña",
};

export function SoloPacienteVinculado({
  estado,
  children,
}: {
  estado: EstadoAuth;
  children: ReactNode;
}) {
  return tieneVinculoVerificado(estado) ? children : null;
}

export function AccesoPaciente({ iniciarRegistro = false }: { iniciarRegistro?: boolean } = {}) {
  const auth = useAuthPaciente();
  const { estado } = auth;
  const [seleccion, setSeleccion] = useState<{ cuentaId: string; seccion: SeccionPortal } | null>(
    null,
  );
  const alcance =
    estado.estado === "autenticado" && estado.vinculacion.estado === "verificada"
      ? { cuentaId: estado.cuenta.id, vinculo: estado.vinculacion }
      : null;
  const puedeIngresar =
    estado.estado === "no_autenticado" ||
    (estado.estado === "error" && estado.motivo === "sesion_expirada");

  return (
    <div className="cs-institucional min-h-screen bg-background text-foreground">
      <a className="cs-salto" href="#portal-paciente">
        Saltar al contenido
      </a>
      <header className="border-b bg-card">
        <div className="cs-ancho flex min-h-18 items-center justify-between gap-2 py-2">
          <Logo compacta />
          <span className="hidden rounded-full bg-secondary px-3 py-1.5 text-sm font-semibold text-primary-deep sm:block">
            Portal del paciente
          </span>
        </div>
      </header>
      {alcance ? (
        <SoloPacienteVinculado estado={estado}>
          <PortalPacientePrivado
            key={alcance.cuentaId}
            alcance={alcance}
            seccion={seleccion?.cuentaId === alcance.cuentaId ? seleccion.seccion : "inicio"}
            cambiarSeccion={(seccion) => setSeleccion({ cuentaId: alcance.cuentaId, seccion })}
            actualizar={auth.actualizar}
            contactos={
              <PerfilContactoPaciente
                key={alcance.cuentaId}
                cuentaId={alcance.cuentaId}
                actualizar={auth.actualizar}
              />
            }
            cerrarSesion={() => {
              setSeleccion(null);
              void auth.cerrarSesion();
            }}
          />
        </SoloPacienteVinculado>
      ) : (
        <main
          id="portal-paciente"
          tabIndex={-1}
          className="mx-auto grid w-full max-w-5xl items-start gap-6 px-4 py-7 sm:px-6 sm:py-12 lg:grid-cols-[0.9fr_1.1fr]"
        >
          <aside className="hidden rounded-3xl bg-hero p-8 text-primary-foreground lg:block">
            <span className="mb-5 inline-grid size-12 place-items-center rounded-xl bg-white/15">
              <ClipboardList aria-hidden="true" />
            </span>
            <p className="max-w-[14ch] text-3xl font-bold leading-tight">
              Tu salud, más cerca de ti.
            </p>
            <p className="mt-4 max-w-xs leading-relaxed">
              Consulta tus citas, tu lista de espera y tus avisos en el portal del paciente.
            </p>
            <p className="mt-8 flex items-center gap-3 border-t border-white/35 pt-5 text-sm">
              <ShieldCheck aria-hidden="true" className="size-5 shrink-0" />
              El acceso a tu información requiere una ficha vinculada.
            </p>
          </aside>
          <div className="cs-tarjeta mx-auto w-full max-w-xl p-5 sm:p-8" aria-busy={auth.ocupado}>
            <LockKeyhole
              aria-hidden="true"
              className="mb-4 size-10 rounded-xl bg-secondary p-2 text-primary"
            />
            <h1 className="cs-titulo">Acceso de pacientes</h1>
            {estado.estado === "cargando" && (
              <div className="mt-3">
                <MensajeVisual tono="informacion" role="status">
                  Comprobando su sesión…
                </MensajeVisual>
              </div>
            )}
            {estado.estado === "error" && (
              <div className="mt-4 space-y-3">
                <MensajeVisual tono="error" role="alert">
                  {mensajesError[estado.motivo]}
                </MensajeVisual>
                {(estado.motivo === "conexion" ||
                  estado.motivo === "vinculacion_no_disponible") && (
                  <Button variant="outline" onClick={auth.actualizar}>
                    Reintentar
                  </Button>
                )}
                {estado.motivo === "vinculacion_no_disponible" && (
                  <Button variant="outline" onClick={auth.cerrarSesion}>
                    Cerrar sesión
                  </Button>
                )}
                {estado.motivo === "salida_pendiente" && (
                  <Button variant="outline" onClick={auth.cerrarSesion}>
                    Reintentar cierre
                  </Button>
                )}
              </div>
            )}
            {estado.estado === "no_autenticado" && estado.sesionTerminada && (
              <p role="status" className="mt-3 text-sm">
                La sesión terminó. Vuelva a ingresar.
              </p>
            )}
            {puedeIngresar && <FormularioAuth auth={auth} iniciarRegistro={iniciarRegistro} />}
            {estado.estado === "contacto_pendiente" && (
              <>
                <div className="mt-3">
                  <MensajeVisual tono="advertencia">
                    Su correo está pendiente de verificación.
                  </MensajeVisual>
                </div>
                <FormularioAuth key={estado.cuenta.id} auth={auth} soloVerificar />
              </>
            )}
            {estado.estado === "autenticado" && (
              <div className="mt-5 space-y-2">
                <h2 className="text-lg font-semibold">
                  <EstadoVisual
                    tono={
                      estado.vinculacion.estado === "sin_vincular" ? "informacion" : "advertencia"
                    }
                  >
                    {estadosVinculo[estado.vinculacion.estado][0]}
                  </EstadoVisual>
                </h2>
                <p className="text-sm text-muted-foreground">
                  {estadosVinculo[estado.vinculacion.estado][1]}
                </p>
                <Button
                  variant="link"
                  className="px-0"
                  disabled={auth.ocupado}
                  onClick={auth.actualizar}
                >
                  Actualizar vinculación
                </Button>
                <details
                  className="space-y-3 pt-3"
                  onToggle={(evento) => {
                    if (evento.currentTarget.open)
                      setSeleccion({ cuentaId: estado.cuenta.id, seccion: "perfil" });
                  }}
                >
                  <summary className="cursor-pointer font-semibold">
                    Mis datos y preferencias
                  </summary>
                  {seleccion?.cuentaId === estado.cuenta.id && seleccion.seccion === "perfil" && (
                    <PerfilContactoPaciente
                      key={estado.cuenta.id}
                      cuentaId={estado.cuenta.id}
                      actualizar={auth.actualizar}
                    />
                  )}
                </details>
              </div>
            )}
            {(estado.estado === "autenticado" || estado.estado === "contacto_pendiente") && (
              <Button
                className="mt-6 w-full"
                variant="outline"
                disabled={auth.ocupado}
                onClick={auth.cerrarSesion}
              >
                Cerrar sesión
              </Button>
            )}
          </div>
        </main>
      )}
    </div>
  );
}

function FormularioAuth({
  auth,
  soloVerificar = false,
  iniciarRegistro = false,
}: {
  auth: ReturnType<typeof useAuthPaciente>;
  soloVerificar?: boolean;
  iniciarRegistro?: boolean;
}) {
  const [modo, setModo] = useState<Modo>(
    soloVerificar ? "verificar" : iniciarRegistro ? "registro" : "ingreso",
  );
  const [correo, setCorreo] = useState("");
  const [aviso, setAviso] = useState("");
  const [error, setError] = useState("");
  const pideCodigo = modo === "verificar" || modo === "recuperar";
  const pideContrasena = modo === "ingreso" || modo === "registro" || modo === "recuperar";

  function cambiarModo(nuevo: Modo) {
    setModo(nuevo);
    setAviso("");
    setError("");
  }

  async function enviar(solicitud: SolicitudAuth) {
    setError("");
    setAviso("");
    const resultado = await auth.ejecutar(solicitud);
    if (!resultado.ok) {
      if (resultado.motivo === "correo_pendiente") setModo("verificar");
      setError(mensajesError[resultado.motivo]);
      return;
    }
    switch (solicitud.accion) {
      case "registro":
      case "reenviar_verificacion":
        setModo("verificar");
        setAviso("Si corresponde, recibirá un código para verificar su correo.");
        break;
      case "solicitar_recuperacion":
        setModo("recuperar");
        setAviso("Si corresponde, recibirá un código para cambiar su contraseña.");
        break;
      case "recuperar":
        setModo("ingreso");
        setAviso("Contraseña actualizada. Ingrese con su nueva contraseña.");
        break;
      case "verificar":
        setModo("ingreso");
        setAviso("Correo verificado.");
        break;
      case "ingreso":
        break;
    }
  }

  function enviarFormulario(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    const contrasena = String(datos.get("contrasena") ?? "");
    const codigo = String(datos.get("codigo") ?? "");
    evento.currentTarget.reset();
    switch (modo) {
      case "registro":
      case "ingreso":
        void enviar({ accion: modo, correo, contrasena });
        break;
      case "verificar":
        void enviar({ accion: modo, correo, codigo });
        break;
      case "recuperar":
        void enviar({ accion: modo, correo, codigo, contrasena });
        break;
      case "solicitar_recuperacion":
        void enviar({ accion: modo, correo });
        break;
    }
  }

  return (
    <div className="mt-5">
      <h2 className="text-lg font-semibold">{titulos[modo]}</h2>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {aviso && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {aviso}
        </p>
      )}
      <form key={modo} method="post" onSubmit={enviarFormulario} className="mt-4 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="correo-acceso">Correo electrónico</Label>
          <Input
            id="correo-acceso"
            name="correo"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={correo}
            onChange={(evento) => setCorreo(evento.target.value)}
            required
            disabled={auth.ocupado}
          />
        </div>
        {pideCodigo && (
          <div className="space-y-2">
            <Label htmlFor="codigo-acceso">Código de seis dígitos</Label>
            <Input
              id="codigo-acceso"
              name="codigo"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              disabled={auth.ocupado}
            />
          </div>
        )}
        {pideContrasena && (
          <div className="space-y-2">
            <Label htmlFor="contrasena-acceso">
              {modo === "recuperar" ? "Nueva contraseña" : "Contraseña"}
            </Label>
            <Input
              id="contrasena-acceso"
              name="contrasena"
              type="password"
              maxLength={128}
              minLength={modo === "ingreso" ? 1 : 8}
              autoComplete={modo === "ingreso" ? "current-password" : "new-password"}
              required
              disabled={auth.ocupado}
            />
            {modo !== "ingreso" && (
              <p className="text-xs text-muted-foreground">Use al menos ocho caracteres.</p>
            )}
          </div>
        )}
        <Button className="min-h-11 w-full text-base" disabled={auth.ocupado}>
          {auth.ocupado ? "Procesando…" : titulos[modo]}
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
        {modo === "verificar" && (
          <button
            type="button"
            className="text-sm text-primary underline"
            disabled={auth.ocupado || !correo}
            onClick={() => void enviar({ accion: "reenviar_verificacion", correo })}
          >
            Reenviar código
          </button>
        )}
        {modo === "ingreso" && (
          <>
            <button
              type="button"
              className="text-sm text-primary underline"
              disabled={auth.ocupado}
              onClick={() => cambiarModo("registro")}
            >
              Crear cuenta
            </button>
            <button
              type="button"
              className="text-sm text-primary underline"
              disabled={auth.ocupado}
              onClick={() => cambiarModo("verificar")}
            >
              Verificar correo
            </button>
            <button
              type="button"
              className="text-sm text-primary underline"
              disabled={auth.ocupado}
              onClick={() => cambiarModo("solicitar_recuperacion")}
            >
              Olvidé mi contraseña
            </button>
          </>
        )}
        {modo === "recuperar" && (
          <button
            type="button"
            className="text-sm text-primary underline"
            disabled={auth.ocupado}
            onClick={() => cambiarModo("solicitar_recuperacion")}
          >
            Solicitar otro código
          </button>
        )}
        {modo !== "ingreso" && !soloVerificar && (
          <button
            type="button"
            className="text-sm text-primary underline"
            disabled={auth.ocupado}
            onClick={() => cambiarModo("ingreso")}
          >
            Volver al ingreso
          </button>
        )}
      </div>
    </div>
  );
}
