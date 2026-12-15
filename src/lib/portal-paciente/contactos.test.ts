import { describe, expect, it, vi } from "vitest";
import { normalizarTelefono, perfilContactoSchema, type PerfilContacto } from "./contactos";
import { crearAccesoContacto } from "./contactos-supabase";

const cuenta = "e6000000-0000-4000-8000-000000000001";
const otra = "e6000000-0000-4000-8000-000000000002";
const fecha = "2026-11-25T18:00:00Z";
const canal = {
  seleccionada: false,
  consentidaEn: null,
  revocadaEn: null,
  disponible: false,
  entregaHabilitada: false,
  actualizadaEn: null,
  revision: 0,
};
const perfil: PerfilContacto = {
  cuentaId: cuenta,
  correo: {
    valor: "actual@example.invalid",
    estado: "verificado",
    verificadoEn: fecha,
    cambioPendiente: { valor: "nuevo@example.invalid", solicitadoEn: fecha },
  },
  telefono: { valor: null, estado: "sin_registrar", revision: 0, actualizadoEn: null },
  preferencias: {
    interna: { ...canal, seleccionada: true, disponible: true, entregaHabilitada: true },
    correo: canal,
    sms: canal,
    push: canal,
  },
};
function preparar(id = cuenta) {
  const auth = {
    getSession: vi
      .fn()
      .mockResolvedValue({ data: { session: { access_token: "solo-mock" } }, error: null }),
    getUser: vi
      .fn()
      .mockResolvedValue({ data: { user: { id, email_confirmed_at: fecha } }, error: null }),
  };
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      String(url).includes("leer_contactos")
        ? Response.json(perfil)
        : new Response(null, { status: 204 }),
    );
  const acceso = crearAccesoContacto(
    { url: "http://127.0.0.1:55421", clave: "solo-mock" },
    auth,
    cuenta,
    fetchMock,
  );
  return { acceso, auth, fetchMock, signal: new AbortController().signal };
}
describe("Contactos del portal", () => {
  it("normaliza Chile y E.164 y rechaza números mal formados o extensiones", () => {
    expect(normalizarTelefono("9 0000 0000")).toBe("+56900000000");
    expect(normalizarTelefono("0056 (2) 0000-0000")).toBe("+56200000000");
    expect(normalizarTelefono("+12025550123")).toBe("+12025550123");
    for (const numero of ["+56100000000", "+5690000000", "+56 9 0000 0000 ext. 1", "12345", ""])
      expect(normalizarTelefono(numero)).toBeNull();
  });
  it("valida contrato y rechaza verificación de teléfono o campos privados inesperados", () => {
    expect(perfilContactoSchema.safeParse(perfil).success).toBe(true);
    expect(
      perfilContactoSchema.safeParse({
        ...perfil,
        telefono: { ...perfil.telefono, estado: "verificado" },
      }).success,
    ).toBe(false);
    expect(
      perfilContactoSchema.safeParse({ ...perfil, correo: { ...perfil.correo, codigo: "000000" } })
        .success,
    ).toBe(false);
  });
  it("envía el token fijado y sólo el número y su revisión", async () => {
    const { acceso, auth, fetchMock, signal } = preparar();
    await acceso.registrarTelefono("+56900000000", 0, signal);
    expect(auth.getUser).toHaveBeenCalledWith("solo-mock");
    const opciones = fetchMock.mock.calls[0]?.[1];
    expect(opciones).toMatchObject({ cache: "no-store", redirect: "error", signal });
    expect(JSON.parse(String(opciones?.body))).toEqual({ _numero: "+56900000000", _revision: 0 });
  });
  it("permite retirar un consentimiento sin borrar la preferencia del canal", async () => {
    const { acceso, fetchMock, signal } = preparar();
    await acceso.guardarPreferencia("sms", true, false, 2, signal);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      _canal: "sms",
      _seleccionada: true,
      _consentimiento: false,
      _revision: 2,
    });
  });
  it("solicita el cambio en Auth sin roles ni identificadores y detecta una solicitud reemplazada", async () => {
    const { acceso, fetchMock, signal } = preparar();
    await expect(
      acceso.solicitarCorreo("nuevo@example.invalid", null, signal),
    ).rejects.toMatchObject({ motivo: "revision" });
    await acceso.solicitarCorreo("nuevo@example.invalid", "nuevo@example.invalid", signal);
    expect(fetchMock.mock.calls[2]?.[0]).toContain("/auth/v1/user");
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe("PUT");
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      email: "nuevo@example.invalid",
    });
  });
  it("envía códigos al buzón seleccionado y normaliza vencimiento sin mostrar el detalle del proveedor", async () => {
    const { acceso, fetchMock, signal } = preparar();
    fetchMock
      .mockResolvedValueOnce(Response.json(perfil))
      .mockResolvedValueOnce(new Response("detalle interno", { status: 403 }));
    await expect(
      acceso.confirmarCorreo("actual", "012345", "nuevo@example.invalid", signal),
    ).rejects.toMatchObject({ motivo: "codigo", message: "codigo" });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      email: "actual@example.invalid",
      token: "012345",
      type: "email_change",
    });
  });
  it("bloquea una cuenta distinta antes de emitir y descarta una respuesta tardía", async () => {
    const cruzado = preparar(otra);
    await expect(cruzado.acceso.leer(cruzado.signal)).rejects.toMatchObject({ motivo: "sesion" });
    expect(cruzado.fetchMock).not.toHaveBeenCalled();
    const { acceso, fetchMock } = preparar();
    const controlador = new AbortController();
    let resolver!: (dato: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolver = resolve;
      }),
    );
    const pendiente = expect(acceso.leer(controlador.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    controlador.abort();
    resolver(Response.json(perfil));
    await pendiente;
  });
});
