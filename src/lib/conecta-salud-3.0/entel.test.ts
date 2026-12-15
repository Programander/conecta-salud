import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import readExcel from "read-excel-file/node";
import { normalizarRut, asociar, proyectar, motivos } from "./entel";

describe("Identificación RUT", () => {
  it.each([
    ["1-9", "1-9"],
    [" 6-k ", "6-K"],
    ["12.345.678-5", "12345678-5"],
    ["123456785", "12345678-5"],
  ])("normaliza %s", (entrada, forma) => expect(normalizarRut(entrada!)).toBe(forma));
  it.each(["", "0-0", "1-7", "12.34.567-8", "1--9", "K", "a1-9", "0001-9"])("rechaza %s", (valor) =>
    expect(normalizarRut(valor)).toBeNull(),
  );
});
describe("Libro de confirmaciones", () => {
  it("lee la plantilla, conserva dos citas propias y campos opcionales vacíos", async () => {
    const rows = await readExcel(readFileSync("public/plantilla-entel-ficticia.xlsx"));
    const header = rows[0]!.map(String);
    const filas = proyectar(rows.slice(1), asociar(header));
    expect(filas).toHaveLength(3);
    expect(filas[0]!.rut).toBe(filas[1]!.rut);
    expect(filas[0]!.referencia).not.toBe(filas[1]!.referencia);
    expect(filas[1]!.correo).toBe("");
  });
  it("rechaza archivos inválidos", async () => {
    await expect(readExcel(Buffer.from("archivo inválido"))).rejects.toThrow();
  });
  it("permite reasociar columnas y convierte horas de Excel y fecha chilena", () => {
    const mapa = { ...asociar(["Hora", "Fecha", "Documento"]), rut: 2 };
    expect(proyectar([[0.5, "31/01/2027", "1-9"]], mapa)[0]).toMatchObject({
      rut: "1-9",
      hora: "12:00",
      fecha: "2027-01-31",
      profesional: "",
    });
  });
  it("conserva los diez motivos y la alternativa de privacidad", () => {
    expect(Object.keys(motivos)).toHaveLength(10);
    expect(motivos.reservado).toBe("Prefiero no indicar el motivo");
  });
});
