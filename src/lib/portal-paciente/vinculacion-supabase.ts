type ClienteVinculacion = {
  rpc(nombre: "estado_vinculacion_portal"): PromiseLike<{ data: unknown; error: unknown }>;
};

export function crearLectorVinculacion(cliente: ClienteVinculacion): () => Promise<unknown> {
  return async () => {
    const { data, error } = await cliente.rpc("estado_vinculacion_portal");
    if (error) throw new Error("No se pudo consultar el estado de vinculación");
    return data;
  };
}
