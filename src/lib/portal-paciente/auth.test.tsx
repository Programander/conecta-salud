import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  AuthApiError,
  AuthSessionMissingError,
  type AuthChangeEvent,
  type Session,
  type User,
} from "@supabase/supabase-js";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { SoloPacienteVinculado } from "@/components/app/AccesoPaciente";
import {
  crearServicioAuthPaciente as crearServicio,
  tieneVinculoVerificado,
  type EstadoAuth,
  type PuertoAuth,
  type PuertoRecuperacion,
} from "./auth";
import { validarConfiguracionAuth } from "./auth-navegador";
import {
  claveCachePortalPrivado,
  intervaloVinculoVisibleMs,
  useAuthPaciente,
} from "./use-auth-paciente";
import { crearLectorVinculacion } from "./vinculacion-supabase";

const correo = "paciente@example.invalid";
const contrasena = "frase-sintetica";
const fecha = "2026-11-25T12:00:00Z";
const codigo = "123456";
const usuario: User = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  app_metadata: {},
  user_metadata: { role: "administrator", fichaId: "dato-declarado" },
  created_at: "2026-11-25T12:00:00.000123Z",
  email_confirmed_at: fecha,
  email: correo,
};
const cuenta = { id: usuario.id, creadaEn: "2026-11-25T12:00:00.000Z" };
const otroUsuario = { ...usuario, id: "00000000-0000-4000-8000-000000000002" };
const sinVinculo = (cuentaId = usuario.id) => ({
  cuentaId,
  vinculacion: { estado: "sin_vincular" },
});
function crearServicioAuthPaciente(
  auth: PuertoAuth,
  crearRecuperacion: () => PuertoRecuperacion,
  leerVinculacion: () => Promise<unknown> = async () => sinVinculo(),
) {
  return crearServicio(auth, crearRecuperacion, leerVinculacion);
}
const sesion = {
  access_token: "solo-mock",
  refresh_token: "solo-mock",
  token_type: "bearer",
  expires_in: 3600,
  user: usuario,
} satisfies Session;
const errorAuth = (code: string, status = 400) =>
  new AuthApiError("detalle sintético que no debe salir de Auth", status, code);

function crearMock() {
  const auth = {
    getUser: vi
      .fn<PuertoAuth["getUser"]>()
      .mockResolvedValue({ data: { user: null }, error: new AuthSessionMissingError() }),
    signUp: vi
      .fn<PuertoAuth["signUp"]>()
      .mockResolvedValue({ data: { user: usuario, session: null }, error: null }),
    signInWithPassword: vi
      .fn<PuertoAuth["signInWithPassword"]>()
      .mockResolvedValue({ data: { user: usuario, session: sesion }, error: null }),
    signOut: vi.fn<PuertoAuth["signOut"]>().mockResolvedValue({ error: null }),
    resetPasswordForEmail: vi
      .fn<PuertoAuth["resetPasswordForEmail"]>()
      .mockResolvedValue({ data: {}, error: null }),
    resend: vi
      .fn<PuertoAuth["resend"]>()
      .mockResolvedValue({ data: { user: null, session: null }, error: null }),
    verifyOtp: vi
      .fn<PuertoAuth["verifyOtp"]>()
      .mockResolvedValue({ data: { user: usuario, session: sesion }, error: null }),
    onAuthStateChange: vi.fn<PuertoAuth["onAuthStateChange"]>(),
  };
  let escuchar: ((evento: AuthChangeEvent, payload: Session | null) => void) | undefined;
  const desuscribir = vi.fn();
  auth.onAuthStateChange.mockImplementation((callback) => {
    escuchar = callback;
    return { data: { subscription: { id: "prueba", callback, unsubscribe: desuscribir } } };
  });
  const recuperacion = {
    verifyOtp: vi
      .fn<PuertoRecuperacion["verifyOtp"]>()
      .mockResolvedValue({ data: { user: usuario, session: sesion }, error: null }),
    updateUser: vi
      .fn<PuertoRecuperacion["updateUser"]>()
      .mockResolvedValue({ data: { user: usuario }, error: null }),
    signOut: vi.fn<PuertoRecuperacion["signOut"]>().mockResolvedValue({ error: null }),
  };
  return {
    auth,
    recuperacion,
    desuscribir,
    emitir(evento: AuthChangeEvent, payload: Session | null = null) {
      escuchar?.(evento, payload);
    },
  };
}

describe("Auth del paciente con Supabase simulado", () => {
  it("registra exclusivamente correo y contraseña y deja pendiente la confirmación", async () => {
    const { auth, recuperacion } = crearMock();
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion);
    const solicitud = {
      accion: "registro",
      correo,
      contrasena,
      rol: "administrador",
      rut: "declarado",
    } as const;
    expect(await servicio.ejecutar(solicitud)).toEqual({ ok: true });
    expect(auth.signUp).toHaveBeenCalledWith({ email: correo, password: contrasena });
    expect(await servicio.leerSesion()).toEqual({ estado: "no_autenticado" });
  });

  it("rechaza un entorno que emite una sesión al registrar y cierra esa sesión", async () => {
    const { auth, recuperacion } = crearMock();
    auth.signUp.mockResolvedValueOnce({ data: { user: usuario, session: sesion }, error: null });
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion);
    expect(await servicio.ejecutar({ accion: "registro", correo, contrasena })).toEqual({
      ok: false,
      motivo: "configuracion",
    });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("inicia sesión y usa únicamente la identidad devuelta por getUser", async () => {
    const { auth, recuperacion } = crearMock();
    auth.getUser.mockResolvedValueOnce({ data: { user: otroUsuario }, error: null });
    const servicio = crearServicioAuthPaciente(
      auth,
      () => recuperacion,
      async () => sinVinculo(otroUsuario.id),
    );
    expect(await servicio.ejecutar({ accion: "ingreso", correo, contrasena })).toEqual({
      ok: true,
    });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: correo, password: contrasena });
    expect(await servicio.leerSesion()).toEqual({
      estado: "autenticado",
      cuenta: { ...cuenta, id: otroUsuario.id },
      vinculacion: { estado: "sin_vincular" },
    });
  });

  it("distingue un correo pendiente tanto desde Auth como desde una sesión validada", async () => {
    const { auth, recuperacion } = crearMock();
    const leerVinculacion = vi.fn();
    auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: errorAuth("email_not_confirmed"),
    });
    auth.getUser.mockResolvedValueOnce({
      data: { user: { ...usuario, email_confirmed_at: "" } },
      error: null,
    });
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion, leerVinculacion);
    expect(await servicio.ejecutar({ accion: "ingreso", correo, contrasena })).toEqual({
      ok: false,
      motivo: "correo_pendiente",
    });
    expect(await servicio.leerSesion()).toEqual({ estado: "contacto_pendiente", cuenta });
    expect(leerVinculacion).not.toHaveBeenCalled();
  });

  it("reenvía la confirmación y verifica solo un código de alta", async () => {
    const { auth, recuperacion } = crearMock();
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion);
    expect(await servicio.ejecutar({ accion: "reenviar_verificacion", correo })).toEqual({
      ok: true,
    });
    expect(await servicio.ejecutar({ accion: "verificar", correo, codigo })).toEqual({ ok: true });
    expect(auth.resend).toHaveBeenCalledWith({ type: "signup", email: correo });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: "signup", email: correo, token: codigo });
    expect(recuperacion.verifyOtp).not.toHaveBeenCalled();
  });

  it("rechaza datos inválidos antes del SDK y devuelve errores sin detalles del proveedor", async () => {
    const { auth, recuperacion } = crearMock();
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion);
    expect(await servicio.ejecutar({ accion: "verificar", correo, codigo: "no-numérico" })).toEqual(
      { ok: false, motivo: "datos_invalidos" },
    );
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    auth.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: errorAuth("otp_expired"),
    });
    expect(await servicio.ejecutar({ accion: "verificar", correo, codigo })).toEqual({
      ok: false,
      motivo: "codigo_invalido",
    });
  });

  it("solicita recuperación con respuesta genérica y actualiza con un cliente separado", async () => {
    const { auth, recuperacion } = crearMock();
    auth.resetPasswordForEmail.mockResolvedValueOnce({
      data: null,
      error: errorAuth("user_not_found"),
    });
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion);
    expect(await servicio.ejecutar({ accion: "solicitar_recuperacion", correo })).toEqual({
      ok: true,
    });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(correo);
    expect(await servicio.ejecutar({ accion: "recuperar", correo, codigo, contrasena })).toEqual({
      ok: true,
    });
    expect(recuperacion.verifyOtp).toHaveBeenCalledWith({
      type: "recovery",
      email: correo,
      token: codigo,
    });
    expect(recuperacion.updateUser).toHaveBeenCalledWith({ password: contrasena });
    expect(recuperacion.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("impide actualizar sin una sesión de recuperación y limpia una sesión temporal si falla el cambio", async () => {
    const { auth, recuperacion } = crearMock();
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion);
    const solicitud = { accion: "recuperar", correo, codigo, contrasena } as const;
    recuperacion.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: null,
    });
    expect(await servicio.ejecutar(solicitud)).toEqual({ ok: false, motivo: "codigo_invalido" });
    expect(recuperacion.updateUser).not.toHaveBeenCalled();

    recuperacion.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: errorAuth("weak_password"),
    });
    expect(await servicio.ejecutar(solicitud)).toEqual({
      ok: false,
      motivo: "contrasena_rechazada",
    });
    expect(recuperacion.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("separa ausencia de sesión, expiración y fallos de conexión", async () => {
    const { auth, recuperacion } = crearMock();
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion);
    auth.getUser
      .mockResolvedValueOnce({
        data: { user: null },
        error: new AuthSessionMissingError(),
      })
      .mockResolvedValueOnce({ data: { user: null }, error: errorAuth("refresh_token_not_found") })
      .mockRejectedValueOnce(new Error("datos internos"));
    expect(await servicio.leerSesion()).toEqual({ estado: "no_autenticado" });
    expect(await servicio.leerSesion()).toEqual({ estado: "error", motivo: "sesion_expirada" });
    expect(await servicio.leerSesion()).toEqual({ estado: "error", motivo: "conexion" });
  });

  it("rechaza vínculos de una cuenta distinta y distingue los estados de un vínculo autorizado", async () => {
    const { auth, recuperacion } = crearMock();
    const leerVinculacion = vi.fn();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    const servicio = crearServicioAuthPaciente(auth, () => recuperacion, leerVinculacion);
    const verificada = {
      estado: "verificada",
      fichaId: "00000000-0000-4000-8000-000000000010",
      verificadaEn: fecha,
    };
    leerVinculacion.mockResolvedValueOnce({ cuentaId: otroUsuario.id, vinculacion: verificada });
    expect(await servicio.leerSesion()).toEqual({ estado: "error", motivo: "sesion_expirada" });
    for (const vinculacion of [
      verificada,
      { estado: "pendiente", solicitadaEn: fecha },
      { estado: "revocada", revocadaEn: fecha },
    ]) {
      leerVinculacion.mockResolvedValueOnce({ cuentaId: cuenta.id, vinculacion });
      expect(await servicio.leerSesion()).toEqual({ estado: "autenticado", cuenta, vinculacion });
    }
    expect(leerVinculacion).toHaveBeenCalledWith();
  });

  it("acepta una clave publicable y rechaza configuración ausente, privilegiada o insegura", () => {
    const clave = "sb_publishable_prueba";
    expect(validarConfiguracionAuth("http://127.0.0.1:54321", clave)).not.toBeNull();
    expect(validarConfiguracionAuth("https://pruebas.example.invalid", clave)).not.toBeNull();
    expect(validarConfiguracionAuth(undefined, undefined)).toBeNull();
    expect(
      validarConfiguracionAuth("https://pruebas.example.invalid", "sb_secret_prueba"),
    ).toBeNull();
    expect(validarConfiguracionAuth("http://pruebas.example.invalid", clave)).toBeNull();
    expect(
      validarConfiguracionAuth("https://pruebas.example.invalid/?dato=otro", clave),
    ).toBeNull();
  });

  it("consulta el vínculo sin argumentos de identidad y exige una respuesta explícita", async () => {
    const { auth, recuperacion } = crearMock();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    const rpc = vi.fn().mockResolvedValueOnce({ data: sinVinculo(), error: null });
    const servicio = crearServicio(auth, () => recuperacion, crearLectorVinculacion({ rpc }));
    expect(await servicio.leerSesion()).toEqual({
      estado: "autenticado",
      cuenta,
      vinculacion: { estado: "sin_vincular" },
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("estado_vinculacion_portal");

    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await servicio.leerSesion()).toEqual({
      estado: "error",
      motivo: "vinculacion_no_disponible",
    });
  });

  it("bloquea lecturas si la RPC falta, falla o devuelve campos fuera del contrato", async () => {
    const { auth, recuperacion } = crearMock();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
      .mockRejectedValueOnce(new Error("detalle interno"))
      .mockResolvedValueOnce({
        data: {
          cuentaId: usuario.id,
          vinculacion: { estado: "revocada", revocadaEn: fecha, fichaId: usuario.id },
        },
        error: null,
      });
    const servicio = crearServicio(auth, () => recuperacion, crearLectorVinculacion({ rpc }));
    for (let intento = 0; intento < 3; intento++) {
      const estado = await servicio.leerSesion();
      expect(estado).toEqual({ estado: "error", motivo: "vinculacion_no_disponible" });
      expect(tieneVinculoVerificado(estado)).toBe(false);
    }
  });
});

function crearCache() {
  const cache = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cache}>{children}</QueryClientProvider>
  );
  return { cache, wrapper };
}

describe("Estado y protección de sesión", () => {
  it("arranca en carga y falla de forma controlada si falta configuración", async () => {
    const { wrapper } = crearCache();
    const crearServicio = () => null;
    const { result } = renderHook(() => useAuthPaciente(crearServicio), { wrapper });
    await waitFor(() =>
      expect(result.current.estado).toEqual({ estado: "error", motivo: "configuracion" }),
    );
  });

  it("purga caché privada y vuelve a validar al cambiar de cuenta sin confiar en el evento", async () => {
    const mock = crearMock();
    const { auth } = mock;
    const { cache, wrapper } = crearCache();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    let cuentaActual = usuario.id;
    const servicio = crearServicioAuthPaciente(
      auth,
      () => mock.recuperacion,
      async () => sinVinculo(cuentaActual),
    );
    const crearServicio = () => servicio;
    const { result, unmount } = renderHook(() => useAuthPaciente(crearServicio), { wrapper });
    await waitFor(() => expect(result.current.estado).toMatchObject({ cuenta }));
    const clavePrivada = [...claveCachePortalPrivado, cuenta.id];
    cache.setQueryData(clavePrivada, "registro de prueba");
    cache.setQueryData(["publico"], "información general");

    auth.getUser.mockResolvedValue({ data: { user: otroUsuario }, error: null });
    cuentaActual = otroUsuario.id;
    act(() => mock.emitir("SIGNED_IN", sesion));
    expect(cache.getQueryData(clavePrivada)).toBeUndefined();
    expect(cache.getQueryData(["publico"])).toBe("información general");
    await waitFor(() =>
      expect(result.current.estado).toMatchObject({ cuenta: { id: otroUsuario.id } }),
    );
    unmount();
    expect(mock.desuscribir).toHaveBeenCalledOnce();
  });

  it("descarta la validación previa si termina la sesión mientras la lectura está pendiente", async () => {
    const mock = crearMock();
    const { wrapper } = crearCache();
    let responder: ((valor: Awaited<ReturnType<PuertoAuth["getUser"]>>) => void) | undefined;
    mock.auth.getUser.mockReturnValue(
      new Promise((resolve) => {
        responder = resolve;
      }),
    );
    const servicio = crearServicioAuthPaciente(mock.auth, () => mock.recuperacion);
    const crearServicio = () => servicio;
    const { result } = renderHook(() => useAuthPaciente(crearServicio), { wrapper });
    expect(result.current.estado).toEqual({ estado: "cargando" });
    act(() => mock.emitir("SIGNED_OUT"));
    await act(async () => responder?.({ data: { user: usuario }, error: null }));
    expect(result.current.estado).toEqual({ estado: "no_autenticado", sesionTerminada: true });
  });

  it("revalida al volver a la pestaña y limpia el contenido privado si el vínculo fue revocado", async () => {
    const { auth, recuperacion } = crearMock();
    const { cache, wrapper } = crearCache();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          cuentaId: usuario.id,
          vinculacion: { estado: "verificada", fichaId: otroUsuario.id, verificadaEn: fecha },
        },
        error: null,
      })
      .mockResolvedValue({
        data: { cuentaId: usuario.id, vinculacion: { estado: "revocada", revocadaEn: fecha } },
        error: null,
      });
    const servicio = crearServicio(auth, () => recuperacion, crearLectorVinculacion({ rpc }));
    const fabrica = () => servicio;
    const { result } = renderHook(() => useAuthPaciente(fabrica), { wrapper });
    await waitFor(() => expect(tieneVinculoVerificado(result.current.estado)).toBe(true));
    const clave = [...claveCachePortalPrivado, cuenta.id];
    cache.setQueryData(clave, "dato sintético");

    act(() => window.dispatchEvent(new Event("focus")));
    expect(cache.getQueryData(clave)).toBeUndefined();
    await waitFor(() =>
      expect(result.current.estado).toMatchObject({
        estado: "autenticado",
        vinculacion: { estado: "revocada" },
      }),
    );
    expect(tieneVinculoVerificado(result.current.estado)).toBe(false);
  });

  it("revalida periódicamente solo el vínculo verificado de una pestaña visible", async () => {
    const { auth, recuperacion } = crearMock();
    const { cache, wrapper } = crearCache();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    const leerVinculo = vi.fn().mockResolvedValue({
      cuentaId: usuario.id,
      vinculacion: { estado: "verificada", fichaId: otroUsuario.id, verificadaEn: fecha },
    });
    const servicio = crearServicio(auth, () => recuperacion, leerVinculo);
    const fabrica = () => servicio;
    const visibilidad = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    vi.useFakeTimers();
    try {
      const { result, unmount } = renderHook(() => useAuthPaciente(fabrica), { wrapper });
      await act(async () => {});
      expect(tieneVinculoVerificado(result.current.estado)).toBe(true);
      const clave = [...claveCachePortalPrivado, cuenta.id];
      cache.setQueryData(clave, "dato sintético");

      visibilidad.mockReturnValue("hidden");
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      await act(() => vi.advanceTimersByTimeAsync(intervaloVinculoVisibleMs));
      expect(leerVinculo).toHaveBeenCalledTimes(1);
      expect(cache.getQueryData(clave)).toBeUndefined();
      expect(result.current.estado).toEqual({ estado: "cargando" });

      leerVinculo.mockResolvedValue({
        cuentaId: usuario.id,
        vinculacion: { estado: "revocada", revocadaEn: fecha },
      });
      visibilidad.mockReturnValue("visible");
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      await act(() => vi.advanceTimersByTimeAsync(intervaloVinculoVisibleMs));
      expect(cache.getQueryData(clave)).toBeUndefined();
      expect(result.current.estado).toMatchObject({
        estado: "autenticado",
        vinculacion: { estado: "revocada" },
      });
      unmount();
      await act(() => vi.advanceTimersByTimeAsync(intervaloVinculoVisibleMs));
      expect(leerVinculo).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      visibilidad.mockRestore();
    }
  });

  it("retira el contenido privado sin conexión y revalida la ficha al reconectar", async () => {
    const { auth, recuperacion } = crearMock();
    const { cache, wrapper } = crearCache();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    const consultar = vi.fn().mockResolvedValue({
      cuentaId: usuario.id,
      vinculacion: { estado: "verificada", fichaId: otroUsuario.id, verificadaEn: fecha },
    });
    const servicio = crearServicio(auth, () => recuperacion, consultar);
    const fabrica = () => servicio;
    const red = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      const { result, unmount } = renderHook(() => useAuthPaciente(fabrica), { wrapper });
      await waitFor(() => expect(tieneVinculoVerificado(result.current.estado)).toBe(true));
      const clave = [...claveCachePortalPrivado, usuario.id];
      cache.setQueryData(clave, "dato sintético");
      red.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      expect(cache.getQueryData(clave)).toBeUndefined();
      expect(result.current.estado).toEqual({ estado: "error", motivo: "conexion" });
      consultar.mockResolvedValue(sinVinculo());
      red.mockReturnValue(true);
      act(() => window.dispatchEvent(new Event("online")));
      await waitFor(() =>
        expect(result.current.estado).toMatchObject({
          estado: "autenticado",
          vinculacion: { estado: "sin_vincular" },
        }),
      );
      unmount();
    } finally {
      red.mockRestore();
    }
  });

  it("oculta y elimina los datos antes de conservar la página y revalida al volver", async () => {
    const { auth, recuperacion } = crearMock();
    const { cache, wrapper } = crearCache();
    auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    const consultar = vi
      .fn()
      .mockResolvedValueOnce({
        cuentaId: usuario.id,
        vinculacion: { estado: "verificada", fichaId: otroUsuario.id, verificadaEn: fecha },
      })
      .mockResolvedValue(sinVinculo());
    const servicio = crearServicio(auth, () => recuperacion, consultar);
    const fabrica = () => servicio;
    const { result } = renderHook(() => useAuthPaciente(fabrica), { wrapper });
    await waitFor(() => expect(tieneVinculoVerificado(result.current.estado)).toBe(true));
    const clave = [...claveCachePortalPrivado, usuario.id];
    cache.setQueryData(clave, "dato sintético");
    act(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    expect(result.current.estado).toEqual({ estado: "cargando" });
    expect(cache.getQueryData(clave)).toBeUndefined();
    act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await waitFor(() =>
      expect(result.current.estado).toMatchObject({
        estado: "autenticado",
        vinculacion: { estado: "sin_vincular" },
      }),
    );
  });

  it("bloquea el acceso ante un fallo de cierre, vacía caché y permite reintentar", async () => {
    const mock = crearMock();
    mock.auth.getUser.mockResolvedValue({ data: { user: usuario }, error: null });
    mock.auth.signOut.mockResolvedValueOnce({ error: errorAuth("unexpected_failure", 503) });
    const { cache, wrapper } = crearCache();
    const servicio = crearServicioAuthPaciente(mock.auth, () => mock.recuperacion);
    const crearServicio = () => servicio;
    const { result } = renderHook(() => useAuthPaciente(crearServicio), { wrapper });
    await waitFor(() => expect(result.current.estado.estado).toBe("autenticado"));
    cache.setQueryData(claveCachePortalPrivado, "registro de prueba");
    await act(() => result.current.cerrarSesion());
    expect(cache.getQueryData(claveCachePortalPrivado)).toBeUndefined();
    expect(result.current.estado).toEqual({ estado: "error", motivo: "salida_pendiente" });
    act(() => mock.emitir("TOKEN_REFRESHED", sesion));
    expect(result.current.estado).toEqual({ estado: "error", motivo: "salida_pendiente" });
    await act(() => result.current.cerrarSesion());
    expect(result.current.estado).toEqual({ estado: "no_autenticado" });
    expect(mock.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("solo muestra contenido protegido con una cuenta validada y un vínculo verificado", () => {
    const bloqueados: EstadoAuth[] = [
      { estado: "cargando" },
      { estado: "no_autenticado" },
      { estado: "error", motivo: "sesion_expirada" },
      { estado: "contacto_pendiente", cuenta },
      { estado: "autenticado", cuenta, vinculacion: { estado: "sin_vincular" } },
      { estado: "autenticado", cuenta, vinculacion: { estado: "pendiente", solicitadaEn: fecha } },
      { estado: "autenticado", cuenta, vinculacion: { estado: "revocada", revocadaEn: fecha } },
    ];
    const contenido = (estado: EstadoAuth) => (
      <SoloPacienteVinculado estado={estado}>Zona privada de prueba</SoloPacienteVinculado>
    );
    const { rerender } = render(<div />);
    for (const estado of bloqueados) {
      rerender(contenido(estado));
      expect(screen.queryByText("Zona privada de prueba")).not.toBeInTheDocument();
    }
    rerender(
      contenido({
        estado: "autenticado",
        cuenta,
        vinculacion: { estado: "verificada", fichaId: cuenta.id, verificadaEn: fecha },
      }),
    );
    expect(screen.getByText("Zona privada de prueba")).toBeVisible();
  });
});
