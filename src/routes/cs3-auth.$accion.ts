import { createFileRoute } from "@tanstack/react-router";

async function autenticar({ request, params }: { request: Request; params: { accion: string } }) {
  const url = new URL(request.url);
  const cabeceras = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  const origen = request.headers.get("origin");
  if (
    url.hostname !== "127.0.0.1" ||
    (origen && origen !== url.origin) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return new Response(null, { status: 403, headers: cabeceras });
  }
  const permitidos: Record<string, string> = {
    signup: "POST",
    token: "POST",
    user: request.method === "PUT" ? "PUT" : "GET",
    verify: "POST",
    logout: "POST",
  };
  if (!Object.hasOwn(permitidos, params.accion) || permitidos[params.accion] !== request.method) {
    return new Response(null, { status: 404, headers: cabeceras });
  }
  const destino = new URL("http://127.0.0.1:57425/" + params.accion);
  if (params.accion === "token") {
    const tipo = url.searchParams.get("grant_type");
    if (tipo !== "password" && tipo !== "refresh_token")
      return new Response(null, { status: 400, headers: cabeceras });
    destino.searchParams.set("grant_type", tipo);
  }
  if (params.accion === "logout") destino.searchParams.set("scope", "local");
  const headers = new Headers({ "Content-Type": "application/json" });
  const bearer = request.headers.get("authorization");
  if (bearer && (params.accion === "user" || params.accion === "logout"))
    headers.set("Authorization", bearer);
  try {
    let cuerpo =
      request.method === "POST" || request.method === "PUT" ? await request.text() : undefined;
    if (cuerpo && cuerpo.length > 8192)
      return new Response(null, { status: 413, headers: cabeceras });
    if (params.accion === "verify" || request.method === "PUT") {
      let fields: Record<string, unknown>;
      try {
        fields = JSON.parse(cuerpo ?? "{}");
        if (!fields || typeof fields !== "object") throw Error();
      } catch {
        return new Response(null, { status: 400, headers: cabeceras });
      }
      if (params.accion === "verify") {
        if (
          fields["type"] !== "recovery" ||
          typeof fields["email"] !== "string" ||
          !/^[a-z0-9._-]+@example\.test$/i.test(fields["email"]) ||
          typeof fields["token"] !== "string" ||
          !/^\d{6,10}$/.test(fields["token"])
        )
          return new Response(null, { status: 400, headers: cabeceras });
        cuerpo = JSON.stringify({
          type: "recovery",
          email: fields["email"],
          token: fields["token"],
        });
      } else {
        const password = fields["password"];
        if (typeof password !== "string" || password.length < 12 || password.length > 128)
          return new Response(null, { status: 400, headers: cabeceras });
        cuerpo = JSON.stringify({ password });
      }
    }
    const respuesta = await fetch(destino, {
      method: request.method,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      ...(cuerpo ? { body: cuerpo } : {}),
    });
    return new Response(respuesta.body, {
      status: respuesta.status,
      headers: { ...cabeceras, "Content-Type": "application/json" },
    });
  } catch {
    return Response.json(
      { message: "Servicio local no disponible" },
      { status: 503, headers: cabeceras },
    );
  }
}
export const Route = createFileRoute("/cs3-auth/$accion")({
  server: { handlers: { GET: autenticar, POST: autenticar, PUT: autenticar } },
});
