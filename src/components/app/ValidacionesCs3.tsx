import { z } from "zod";
import { Button } from "@/components/ui/button";
import { rpc } from "@/lib/conecta-salud-3.0/api";
import { formatearEnSantiago } from "@/lib/conecta-salud-3.0/reglas";
import type { Ejecutar } from "./PortalCs3";
export const validaciones = z.array(
  z.object({
    id: z.string(),
    nombre: z.string(),
    estado: z.string(),
    presentada: z.string(),
    original: z.object({
      especialidad: z.string(),
      profesional: z.string(),
      lugar: z.string(),
      inicio: z.string(),
    }),
  }),
);
export function ValidacionesCs3({
  filas,
  ejecutar,
}: {
  filas: z.infer<typeof validaciones>;
  ejecutar: Ejecutar;
}) {
  return (
    <section>
      <h2>Validaciones de citas personales</h2>
      {!filas.length && <p>Sin solicitudes en esta especialidad.</p>}
      {filas.map((v) => (
        <article className="caja3 my-3" key={v.id}>
          <h3>
            {v.nombre} · {v.original.especialidad}
          </h3>
          <p>
            {formatearEnSantiago(v.original.inicio)} · {v.original.lugar} ·{" "}
            {v.original.profesional || "Profesional sin informar"}
          </p>
          <p>Solicitud {v.estado}</p>
          {v.estado === "pendiente" && (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const decision = String(f.get("decision"));
                if (decision === "aprobada" && (!f.get("identidad") || !f.get("referencia"))) {
                  e.currentTarget.querySelector<HTMLInputElement>("[name=referencia]")?.focus();
                  void ejecutar(async () => {
                    throw Error(
                      "Para aprobar, verifica la identidad e indica la referencia oficial sintética.",
                    );
                  });
                  return;
                }
                if (!confirm("¿Registrar este resultado de revisión?")) return;
                void ejecutar(async () => {
                  await rpc("resolver_validacion", {
                    _id: v.id,
                    _decision: decision,
                    _motivo: f.get("motivo"),
                    _referencia: f.get("referencia") || null,
                    _crear: f.has("crear"),
                    _confirmada: f.get("confirmada")
                      ? new Date(String(f.get("confirmada"))).toISOString()
                      : null,
                  });
                }, "Resultado de validación registrado.");
              }}
            >
              <label>
                Resultado
                <select name="decision">
                  <option value="correccion">Solicitar corrección</option>
                  <option value="rechazada">Rechazar</option>
                  <option value="aprobada">Aprobar y vincular</option>
                </select>
              </label>
              <label>
                Observación para el paciente
                <input name="motivo" maxLength={240} required />
              </label>
              <label>
                Referencia del registro oficial simulado
                <input name="referencia" maxLength={80} />
              </label>
              <label>
                <input type="checkbox" name="identidad" /> Comprobé identidad, horario y lugar en el
                registro sintético.
              </label>
              <label>
                <input name="crear" type="checkbox" /> Crear la representación si aún no existe y
                consta la confirmación oficial.
              </label>
              <label>
                Confirmación oficial (hora local del equipo)
                <input type="datetime-local" name="confirmada" />
              </label>
              <Button>Registrar resultado</Button>
            </form>
          )}
        </article>
      ))}
    </section>
  );
}
