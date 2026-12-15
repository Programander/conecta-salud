import { describe, expect, it } from "vitest";
import { archivoIcs, citaSchema } from "./api";
const cita = {
  id: "3afaad57-1131-4aea-b573-7223fff997aa",
  revision: 2,
  especialidad_id: "4969741c-f53f-43a7-998b-944341273f29",
  estado: "confirmada",
  calidad: "vigente",
  inicio_en: "2026-12-07T10:00:00-03:00",
  constatada_en: "2026-12-01T12:00:00Z",
  establecimiento: "Sala sintética",
};
describe("Calendario individual 3.0", () => {
  it("exporta un evento privado UTC sin especialidad, sala, correo ni enlace", () => {
    const texto = archivoIcs(citaSchema.parse(cita));
    expect(texto).toContain("DTSTART:20261207T130000Z\r\n");
    expect(texto).toContain("CLASS:PRIVATE\r\n");
    expect(texto).not.toContain(cita.establecimiento);
    expect(texto).not.toContain(cita.especialidad_id);
    expect(texto).not.toMatch(/ATTENDEE|ORGANIZER|URL:/);
  });
  it("exporta solamente las alarmas activas y deduplica los intervalos", () => {
    const texto = archivoIcs(citaSchema.parse(cita), [2, 24, 2, 12]);
    expect(texto.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(texto).toContain("TRIGGER:-PT2H");
    expect(archivoIcs(citaSchema.parse(cita), [])).not.toContain("VALARM");
  });
  it("mantiene el UID y actualiza la secuencia de la revisión", () => {
    const uno = archivoIcs(citaSchema.parse(cita));
    const dos = archivoIcs(citaSchema.parse({ ...cita, revision: 3 }));
    expect(dos.match(/UID:.+/)?.[0]).toBe(uno.match(/UID:.+/)?.[0]);
    expect(dos).toContain("SEQUENCE:3");
  });
});
