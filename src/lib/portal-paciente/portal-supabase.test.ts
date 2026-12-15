import { describe, expect, it, vi } from "vitest";
import { crearAccesoPortalSupabase } from "./portal-supabase";

const cuentaId = "a1000000-0000-4000-8000-000000000001";
const fichaId = "a2000000-0000-4000-8000-000000000001";
const citaId = "a3000000-0000-4000-8000-000000000001";
const solicitudId = "a4000000-0000-4000-8000-000000000001";
const fecha = "2027-06-01T12:00:00Z";
const alcance = {
  cuentaId,
  vinculo: { estado: "verificada" as const, fichaId, verificadaEn: fecha },
};
const vigente = { cuentaId, vinculacion: alcance.vinculo };
const cita = {
  id: citaId,
  revision: 1,
  especialidad: "Traumatología",
  establecimiento: "Centro sintético",
  inicio_en: "2027-07-01T13:00:00+00:00",
  estado_hospitalario: "asignada",
  abre_en: "2027-06-01T11:00:00Z",
  cierra_en: "2027-07-01T12:00:00Z",
};
const solicitud = {
  id: solicitudId,
  especialidad: "Otorrinolaringología",
  establecimiento: "Centro sintético",
  estado_hospitalario: "en_espera",
  actualizada_en: fecha,
};

function preparar() {
  type Auth = Parameters<typeof crearAccesoPortalSupabase>[1];
  const user = {
    id: cuentaId,
    created_at: fecha,
    email: "portal@example.invalid",
    email_confirmed_at: fecha,
    aud: "authenticated",
    user_metadata: {},
    app_metadata: {},
  };
  const auth = {
    getSession: vi.fn<Auth["getSession"]>().mockResolvedValue({
      data: {
        session: {
          user,
          access_token: "solo-mock",
          refresh_token: "solo-mock",
          token_type: "bearer",
          expires_in: 3600,
        },
      },
      error: null,
    }),
    getUser: vi.fn<Auth["getUser"]>().mockResolvedValue({ data: { user }, error: null }),
  };
  const transporte = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("estado_vinculacion_portal")) return Response.json(vigente);
    if (url.pathname.endsWith("portal_citas")) return Response.json([cita]);
    if (url.pathname.endsWith("portal_respuestas_citas")) return Response.json([]);
    if (url.pathname.endsWith("marcar_avisos_portal_leidos")) return Response.json(1);
    if (url.pathname.endsWith("portal_notificaciones")) return Response.json([]);
    return Response.json([solicitud]);
  });
  const acceso = crearAccesoPortalSupabase(
    { url: "http://127.0.0.1:55421", clave: "solo-mock" },
    auth,
    alcance,
    transporte,
  );
  return { acceso, auth, transporte, user };
}

describe("Adaptador Supabase del portal", () => {
  it("fija el token validado y limita las consultas a las columnas autorizadas", async () => {
    const { acceso, auth, transporte } = preparar();
    const datos = await acceso.obtenerPortal();
    expect(auth.getUser).toHaveBeenCalledWith("solo-mock");
    expect(datos?.citas[0]).toMatchObject({ id: citaId, inicioEn: cita.inicio_en });
    expect(datos?.solicitudesEspera[0]?.id).toBe(solicitudId);
    expect(datos?.contacto.correo?.valor).toBe("portal@example.invalid");
    expect(datos?.notificaciones).toEqual([]);
    const consultas = transporte.mock.calls.map(([destino, opciones]) => ({
      url: new URL(String(destino)),
      opciones,
    }));
    expect(consultas.map((c) => c.url.pathname)).toEqual([
      "/rest/v1/rpc/estado_vinculacion_portal",
      "/rest/v1/portal_citas",
      "/rest/v1/portal_solicitudes_espera",
      "/rest/v1/portal_respuestas_citas",
      "/rest/v1/portal_notificaciones",
      "/rest/v1/rpc/estado_vinculacion_portal",
    ]);
    for (const { url, opciones } of consultas) {
      expect(opciones?.cache).toBe("no-store");
      expect(new Headers(opciones?.headers).get("Authorization")).toBe("Bearer solo-mock");
      expect(new Headers(opciones?.headers).get("Cache-Control")).toBe("no-store");
      expect(url.searchParams.has("ficha_id")).toBe(false);
    }
    expect(consultas[1]?.url.searchParams.get("select")).toBe(
      "id,revision,especialidad,establecimiento,inicio_en,estado_hospitalario,abre_en,cierra_en",
    );
    expect(consultas[2]?.url.searchParams.get("select")).toBe(
      "id,especialidad,establecimiento,estado_hospitalario,actualizada_en",
    );
    expect(consultas[3]?.url.searchParams.get("select")).toBe(
      "cita_id,revision_cita,estado,registrada_en",
    );
    expect(consultas.slice(1, 5).map((c) => c.opciones?.method)).toEqual([
      "GET",
      "GET",
      "GET",
      "GET",
    ]);
  });

  it("no consulta proyecciones si cambió la cuenta o el vínculo pendiente", async () => {
    const { acceso, auth, transporte, user } = preparar();
    auth.getUser.mockResolvedValueOnce({
      data: { user: { ...user, id: fichaId } },
      error: null,
    });
    await expect(acceso.obtenerPortal()).rejects.toMatchObject({ motivo: "autorizacion" });
    expect(transporte).not.toHaveBeenCalled();

    transporte.mockResolvedValueOnce(
      Response.json({
        cuentaId,
        vinculacion: { estado: "pendiente", solicitadaEn: fecha },
      }),
    );
    await expect(acceso.obtenerPortal()).rejects.toMatchObject({ motivo: "autorizacion" });
    expect(transporte).toHaveBeenCalledTimes(1);
  });

  it("descarta las filas si se revocó el vínculo durante la lectura", async () => {
    const { acceso, transporte } = preparar();
    transporte
      .mockResolvedValueOnce(Response.json(vigente))
      .mockResolvedValueOnce(Response.json([cita]))
      .mockResolvedValueOnce(Response.json([solicitud]))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(
        Response.json({
          cuentaId,
          vinculacion: { estado: "revocada", revocadaEn: fecha },
        }),
      );
    await expect(acceso.obtenerPortal()).rejects.toMatchObject({ motivo: "autorizacion" });
  });

  it("rechaza el contrato inválido y distingue listas vacías de un error de red", async () => {
    const invalido = preparar();
    invalido.transporte
      .mockResolvedValueOnce(Response.json(vigente))
      .mockResolvedValueOnce(Response.json([{ ...cita, inicio_en: "fecha inválida" }]));
    await expect(invalido.acceso.obtenerPortal()).rejects.toMatchObject({ motivo: "contrato" });

    const vacio = preparar();
    vacio.transporte
      .mockResolvedValueOnce(Response.json(vigente))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([]));
    await expect(vacio.acceso.obtenerPortal()).resolves.toMatchObject({
      citas: [],
      solicitudesEspera: [],
    });

    const error = preparar();
    error.transporte.mockRejectedValueOnce(new Error("detalle interno de red"));
    await expect(error.acceso.obtenerPortal()).rejects.toMatchObject({
      motivo: "conexion",
      message: "conexion",
    });
  });

  it("cancela incluso si un transporte devuelve una respuesta tardía después del aborto", async () => {
    const { acceso, transporte } = preparar();
    const control = new AbortController();
    let resolver!: (value: Response) => void;
    const tardia = new Promise<Response>((resolve) => {
      resolver = resolve;
    });
    transporte.mockResolvedValueOnce(Response.json(vigente)).mockReturnValueOnce(tardia);
    const resultado = acceso.obtenerPortal(control.signal);
    const verificacion = expect(resultado).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(transporte).toHaveBeenCalledTimes(5));
    control.abort();
    resolver(Response.json([cita]));
    await verificacion;
    expect(transporte).toHaveBeenCalledTimes(5);
  });

  it("marca una notificación sin enviar identidad y comprueba el vínculo otra vez", async () => {
    const { acceso, transporte } = preparar();
    await expect(acceso.marcarAvisosLeidos(citaId, new AbortController().signal)).resolves.toBe(1);
    expect(transporte.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/rest/v1/rpc/estado_vinculacion_portal",
      "/rest/v1/rpc/marcar_avisos_portal_leidos",
      "/rest/v1/rpc/estado_vinculacion_portal",
    ]);
    expect(JSON.parse(String(transporte.mock.calls[1]?.[1]?.body))).toEqual({ _id: citaId });
  });

  it("envía solo cita, revisión y estado y verifica el recibo antes de devolverlo", async () => {
    const { acceso, transporte } = preparar();
    const recibo = { citaId, revisionCita: 1, estado: "confirmada", registradaEn: fecha };
    transporte
      .mockResolvedValueOnce(Response.json(vigente))
      .mockResolvedValueOnce(Response.json(recibo));
    await expect(
      acceso.registrarRespuesta(cita, "confirmada", new AbortController().signal),
    ).resolves.toEqual(recibo);
    expect(transporte.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/rest/v1/rpc/estado_vinculacion_portal",
      "/rest/v1/rpc/registrar_respuesta_cita_portal",
      "/rest/v1/rpc/estado_vinculacion_portal",
    ]);
    expect(JSON.parse(String(transporte.mock.calls[1]?.[1]?.body))).toEqual({
      _cita: citaId,
      _revision: 1,
      _estado: "confirmada",
    });
  });

  it("rechaza un recibo distinto y limpia el detalle del transporte", async () => {
    const invalido = preparar();
    invalido.transporte.mockResolvedValueOnce(Response.json(vigente)).mockResolvedValueOnce(
      Response.json({
        citaId,
        revisionCita: 2,
        estado: "confirmada",
        registradaEn: fecha,
      }),
    );
    await expect(
      invalido.acceso.registrarRespuesta(cita, "confirmada", new AbortController().signal),
    ).rejects.toMatchObject({ motivo: "contrato" });
    const error = preparar();
    error.transporte
      .mockResolvedValueOnce(Response.json(vigente))
      .mockRejectedValueOnce(new Error("detalle interno"));
    await expect(
      error.acceso.registrarRespuesta(cita, "confirmada", new AbortController().signal),
    ).rejects.toMatchObject({ motivo: "conexion", message: "conexion" });
  });
});
