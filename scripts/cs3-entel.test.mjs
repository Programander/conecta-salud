import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const local = join(tmpdir(), "conecta-salud-academica");
const leer = (f) => JSON.parse(readFileSync(join(local, f), "utf8"));
const { cuentas } = leer("accesos-demo.json"),
  pacientes = leer("accesos-entel.json");
async function login({ email, password }) {
  const r = await fetch("http://127.0.0.1:57425/token?grant_type=password", {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200);
  return (await r.json()).access_token;
}
async function rpc(token, operacion, body = {}, estado = 200) {
  const r = await fetch("http://127.0.0.1:57421/rpc/" + operacion, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      "Content-Profile": "cs3_api",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => null);
  assert.equal(r.status, estado, operacion + " devolvió " + r.status + " " + (data?.code ?? ""));
  return data;
}
const [some, otro, jefe, a, b] = await Promise.all(
  [cuentas["some-b"], cuentas.some, cuentas.jefatura, pacientes["1-9"], pacientes["2-7"]].map(
    login,
  ),
);
const amb = (await rpc(some, "ambitos")).find((e) => e.rol === "some").id;
const fecha = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10);
const ref = "T-" + randomUUID().slice(0, 9);
const fila = {
  rut: "1-9",
  confirmacion: "Confirmada",
  referencia: ref,
  fecha,
  hora: "10:15",
  especialidad: "Traumatología",
  nombre: "Paciente ficticio Ámbar",
};
const segunda = { ...fila, referencia: ref + "B", hora: "11:00" };
const lote = {
  _especialidad: amb,
  _operacion: randomUUID(),
  _filas: [
    fila,
    segunda,
    { ...fila, rut: "1-7", referencia: ref + "M" },
    { ...fila, confirmacion: "Pendiente", referencia: ref + "N" },
    { ...fila, referencia: "" },
    { ...fila, referencia: ref + "D" },
    { ...fila, referencia: ref + "D" },
    { ...fila, referencia: ref + "F", fecha: "2027-02-30" },
  ],
  _confirmar: false,
};
const conteo = { aceptada: 2, rechazada: 6, actualizada: 0, sin_cambios: 0 };
await rpc(otro, "carga_entel", lote, 403);
await rpc(a, "carga_entel", lote, 403);
const antes = (await rpc(some, "historial_entel", { _especialidad: amb })).length;
assert.deepEqual((await rpc(some, "carga_entel", lote)).conteo, conteo);
assert.equal((await rpc(some, "historial_entel", { _especialidad: amb })).length, antes);
assert.ok(!(await rpc(a, "mis_confirmaciones_entel")).some((x) => x.referencia === ref));
lote._confirmar = true;
const par = await Promise.all([rpc(some, "carga_entel", lote), rpc(some, "carga_entel", lote)]);
assert.deepEqual(par[0], par[1]);
assert.deepEqual(par[0].conteo, conteo);
assert.equal((await rpc(some, "historial_entel", { _especialidad: amb })).length, antes + 1);
assert.deepEqual(
  (await rpc(some, "carga_entel", { ...lote, _operacion: randomUUID(), _filas: [fila, segunda] }))
    .conteo,
  { aceptada: 0, rechazada: 0, actualizada: 0, sin_cambios: 2 },
);
const otroAmbito = (await rpc(otro, "ambitos")).find((e) => e.rol === "some").id;
const repetida = await rpc(otro, "carga_entel", {
  ...lote,
  _especialidad: otroAmbito,
  _operacion: randomUUID(),
  _filas: [{ ...fila, especialidad: "Medicina interna" }],
});
assert.equal(repetida.conteo.rechazada, 1);
const cambio = await rpc(some, "carga_entel", {
  ...lote,
  _operacion: randomUUID(),
  _filas: [{ ...fila, hora: "10:30", profesional: "Equipo ficticio B" }],
});
assert.equal(cambio.conteo.actualizada, 1);
assert.equal(
  (
    await rpc(some, "carga_entel", {
      ...lote,
      _operacion: randomUUID(),
      _filas: [{ ...fila, rut: "2-7" }],
    })
  ).conteo.rechazada,
  1,
);
assert.equal(await rpc(a, "habilitar_rut", { _rut: "1-9" }), true);
assert.equal(await rpc(a, "habilitar_rut", { _rut: "2-7" }), false);
assert.equal(await rpc(some, "habilitar_rut", { _rut: "1-9" }), false);
const mis = await rpc(a, "mis_confirmaciones_entel"),
  cita = mis.find((x) => x.referencia === ref).cita;
assert.ok(mis.some((x) => x.referencia === ref + "B"));
assert.ok(!(await rpc(b, "mis_citaciones")).some((x) => x.id === cita));
const args = { _cita: cita, _revision: 2, _operacion: randomUUID() };
await rpc(a, "solicitar_cancelacion", args, 404);
for (const motivo of [null, "", "inventado"])
  await rpc(a, "solicitar_cancelacion", { ...args, _motivo: motivo }, 400);
await rpc(b, "solicitar_cancelacion", { ...args, _motivo: "transporte" }, 403);
const limites = await rpc(jefe, "periodo_santiago", { _desde: fecha, _hasta: fecha });
const rango = { _especialidad: amb, _desde: limites.desde, _hasta: limites.hasta };
const inicial = await rpc(jefe, "estadistica_avisos", rango);
const aviso = await rpc(a, "solicitar_cancelacion", { ...args, _motivo: "transporte" });
assert.equal(await rpc(a, "solicitar_cancelacion", { ...args, _motivo: "transporte" }), aviso);
const revisar = { _cita: cita, _revision: 2, _solicitud: aviso };
await rpc(some, "actualizar_solicitud", { ...revisar, _estado: "en_revision" });
const bandeja = await rpc(some, "avisos_some", { _especialidad: amb }),
  registro = bandeja.find((x) => x.id === aviso);
assert.equal(registro.responsable, cuentas["some-b"].email);
assert.ok(registro.revisada);
assert.equal(registro.motivo, "Problemas de transporte o traslado");
assert.equal(registro.referencia, ref);
assert.ok(registro.horas >= 72);
await rpc(some, "actualizar_solicitud", { ...revisar, _estado: "cerrada_sin_cancelacion" });
await rpc(a, "solicitar_cancelacion", { ...args, _operacion: randomUUID(), _motivo: "salud" }, 409);
assert.equal((await rpc(a, "mis_citaciones")).find((x) => x.id === cita).estado, "confirmada");
await rpc(a, "estadistica_avisos", rango, 403);
await rpc(jefe, "avisos_some", { _especialidad: amb }, 403);
const final = await rpc(jefe, "estadistica_avisos", rango);
assert.equal(final.total, inicial.total + 1);
assert.equal(final.oportunos, inicial.oportunos + 1);
assert.equal(
  final.motivos.find((x) => x.codigo === "transporte").n,
  inicial.motivos.find((x) => x.codigo === "transporte").n + 1,
);
assert.equal(
  final.motivos.reduce((s, m) => s + m.n, 0),
  final.total,
);
assert.equal(final.nsp, null);
assert.ok(final.horas >= 0);
console.log(
  "OK Entel: validación sin escrituras, 6 filas rechazadas, permisos, dos citas, cambio de revisión, reintentos concurrentes, RUT, aislamiento, motivo obligatorio, revisión SOME y agregados CAE.",
);
