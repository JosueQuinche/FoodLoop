/**
 * FoodLoop · Punto 5 · Informe y consulta de procedencia
 *
 *     npm run datos:procedencia                 informe completo (real + sintético)
 *     npm run datos:origen -- MER-20260620-03   de dónde viene un registro
 *     npm run datos:origen -- SIMLOT-000001
 *     npm run datos:origen -- ADIC-063          (receta)  ·  ING-0126 (ingrediente)
 *     npm run datos:origen -- 2026-07-15        (días de operación)
 *
 * El informe carga los dos conjuntos en una base en memoria —con los
 * mismos validadores que MongoDB— y recuenta cada documento por
 * colección, conjunto y clase, y cada regla de transformación por el
 * número de registros a los que se aplicó. Escribe:
 *
 *   evidencias/1-requerimientos/procedencia/procedencia.txt        el informe legible
 *   evidencias/1-requerimientos/procedencia/procedencia.json       las mismas cifras, para máquinas
 *   evidencias/1-requerimientos/procedencia/procedencia-registros.csv
 *                                           una fila por registro con su
 *                                           clase, archivo, fila y reglas
 *
 * Es reproducible: no hay azar ni fechas en las cifras.
 */
import fs from "node:fs";
import path from "node:path";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import {
  informeProcedencia, consultarProcedencia, describirClase, REGLAS_PROCEDENCIA,
} from "../../backend/src/infraestructura/adaptadores/salida/mongo/procedencia";
import type { Procedencia } from "@foodloop/dominio";

const args = process.argv.slice(2);
const bandera = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split("=").slice(1).join("=");
const REAL = bandera("datos") ?? "./datos";
const SINT = bandera("sinteticos") ?? "./datos-sinteticos";
const ORIGEN = args.includes("--origen");
const codigos = args.filter((a) => !a.startsWith("--"));

async function cargar() {
  const db = baseEnMemoria() as never;
  const cl = console.log;
  console.log = () => {};
  try {
    await importar(REAL, db, fs.existsSync(path.join(SINT, "mermas.csv")) ? { sinteticos: SINT } : {});
  } finally { console.log = cl; }
  return db as unknown as import("mongodb").Db;
}

async function origen() {
  const db = await cargar();
  if (!codigos.length) {
    console.log("\n  Indique un código: npm run datos:origen -- MER-20260620-03\n");
    process.exit(1);
  }
  for (const c of codigos) {
    const r = await consultarProcedencia(db, c);
    console.log(`\n  ${c}`);
    console.log("  " + "═".repeat(76));
    if (!r.length) { console.log("  No se encontró ningún registro con ese código.\n"); continue; }
    for (const x of r) {
      const p = x.procedencia;
      console.log(`  Colección    ${x.coleccion} · ${x.descripcion}`);
      if (!p) { console.log("  Sin procedencia registrada.\n"); continue; }
      console.log(`  Conjunto     ${p.conjunto}`);
      console.log(`  Clase        ${p.clase} — ${describirClase(p.clase)}`);
      console.log(`  Archivo      ${p.fuente}${p.fila ? `, línea ${p.fila}` : ""}`);
      if (p.origen) console.log(`  Origen       ${p.origen}`);
      if (x.reglas.length) {
        console.log("  Transformaciones");
        for (const t of x.reglas) {
          console.log(`    · ${t.campo.padEnd(20)} ${t.regla} (${t.tipo}) — ${t.titulo}`);
          console.log(`      ${t.descripcion}`);
          console.log(`      Regla escrita en ${t.donde}`);
        }
      } else console.log("  Transformaciones  ninguna: el valor se copió tal cual.");
      if (p.detalle) {
        console.log("  Rastro en el origen");
        for (const [k, v] of Object.entries(p.detalle)) console.log(`    · ${k.padEnd(26)} ${v}`);
      }
      for (const o of x.observaciones) console.log(`  ${o}`);
      console.log();
    }
  }
}

async function informe() {
  const t0 = Date.now();
  const db = await cargar();
  const inf = await informeProcedencia(db);
  const lineas: string[] = [];
  const decir = (s = "") => { console.log(s); lineas.push(s); };

  decir("\n  FOODLOOP · PUNTO 5 · PROCEDENCIA DE LOS DATOS");
  decir("  " + "═".repeat(78));
  decir(`  Conjunto real:      ${REAL}`);
  decir(`  Conjunto sintético: ${SINT}`);
  decir("  Base en memoria con los validadores $jsonSchema e índices únicos de MongoDB.");

  decir("\n  1 · REGISTROS POR COLECCIÓN, CONJUNTO Y CLASE");
  decir("  " + "─".repeat(78));
  decir(`  ${"Colección".padEnd(30)} ${"Conjunto".padEnd(11)} ${"Clase".padEnd(14)} ${"Registros".padStart(9)}`);
  for (const f of inf.filas)
    decir(`  ${f.coleccion.padEnd(30)} ${f.conjunto.padEnd(11)} ${f.clase.padEnd(14)} ${String(f.registros).padStart(9)}`);
  const total = inf.filas.reduce((a, f) => a + f.registros, 0);
  decir(`  ${"Total".padEnd(57)} ${String(total).padStart(9)}`);
  decir(inf.sinProcedencia.length
    ? `  ATENCIÓN · sin procedencia: ${inf.sinProcedencia.map((s) => `${s.coleccion} (${s.registros})`).join(", ")}`
    : "  Todos los registros tienen procedencia: ninguno queda sin origen declarado.");

  decir("\n  2 · REGLAS DE TRANSFORMACIÓN APLICADAS");
  decir("  " + "─".repeat(78));
  decir(`  ${"Regla".padEnd(26)} ${"Tipo".padEnd(13)} ${"Colección".padEnd(28)} ${"Conjunto".padEnd(10)} ${"Registros".padStart(9)}`);
  for (const r of inf.reglas)
    decir(`  ${r.regla.padEnd(26)} ${r.tipo.padEnd(13)} ${r.coleccion.padEnd(28)} ${r.conjunto.padEnd(10)} ${String(r.registros).padStart(9)}`);

  // Comprobaciones contra lo que declaran LEEME y la conversión
  const n = (regla: string, coleccion: string, conjunto: string) =>
    inf.reglas.find((r) => r.regla === regla && r.coleccion === coleccion && r.conjunto === conjunto)?.registros ?? 0;
  const mermas = await db.collection<{ procedencia: Procedencia; codigo: string }>("mermas").find().toArray();
  const solapes = mermas.filter((m) => m.procedencia.conjunto === "real" && m.codigo.startsWith("SIMLOT")).length
    + mermas.filter((m) => m.procedencia.conjunto === "sintetico" && !m.codigo.startsWith("SIMLOT")).length;
  const chequeos: [string, boolean, string][] = [
    ["Lotes reales con ingrediente supuesto = 370 (datos/LEEME.md)", n("S-INGREDIENTE-GENERICO", "mermas", "real") === 370,
      String(n("S-INGREDIENTE-GENERICO", "mermas", "real"))],
    ["Lotes sintéticos con ingrediente supuesto = 2 812 (informe de conversión)",
      n("S-INGREDIENTE-GENERICO", "mermas", "sintetico") === 2812, String(n("S-INGREDIENTE-GENERICO", "mermas", "sintetico"))],
    ["Recetas identificadas por balance de masa (la conversión declaró 112)",
      n("N-BALANCE-MASA", "recetas", "real") >= 112, String(n("N-BALANCE-MASA", "recetas", "real"))],
    ["Todo registro con procedencia", inf.sinProcedencia.length === 0, "—"],
    ["Ningún lote mezcla conjuntos (código y conjunto coherentes)", solapes === 0, String(solapes)],
    ["Lotes sintéticos con dictamen pendiente (no autorizables)",
      n("D-DICTAMEN-NO-VERIFICADO", "mermas", "sintetico") === 12000, String(n("D-DICTAMEN-NO-VERIFICADO", "mermas", "sintetico"))],
  ];
  decir("\n  3 · COMPROBACIONES");
  decir("  " + "─".repeat(78));
  for (const [q, ok, v] of chequeos) decir(`  ${ok ? "✓" : "✗"} ${q.padEnd(70)} ${v}`);

  decir("\n  4 · CATÁLOGO DE REGLAS");
  decir("  " + "─".repeat(78));
  for (const r of Object.values(REGLAS_PROCEDENCIA)) {
    decir(`  ${r.codigo} · ${r.tipo} · ${r.titulo}`);
    decir(`      ${r.descripcion}`);
    decir(`      ${r.donde}`);
  }

  decir("\n  5 · EJEMPLOS DE CONSULTA (npm run datos:origen -- <código>)");
  decir("  " + "─".repeat(78));
  for (const c of ["ING-0126", "ADIC-063", "MER-20260620-03", "MER-20260102-01", "SIMLOT-000003"]) {
    for (const x of await consultarProcedencia(db, c)) {
      const p = x.procedencia!;
      decir(`  ${c.padEnd(16)} ${x.coleccion.padEnd(13)} ${p.conjunto.padEnd(10)} ${p.clase.padEnd(13)} `
        + `${p.fuente}${p.fila ? `:${p.fila}` : ""}`);
      decir(`  ${"".padEnd(16)} reglas: ${x.reglas.map((r) => `${r.campo}←${r.regla}`).join(" · ") || "ninguna"}`);
    }
  }

  const ok = chequeos.every((c) => c[1]);
  decir(`\n  ${ok ? "Procedencia verificada" : "Procedencia CON FALLOS"}: ${chequeos.filter((c) => c[1]).length} de ${chequeos.length} comprobaciones · ${total} registros · ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);

  const dir = "evidencias/1-requerimientos/procedencia";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "procedencia.txt"), lineas.join("\n").replace(/ · \d+\.\d s\n?$/, "") + "\n");
  fs.writeFileSync(path.join(dir, "procedencia.json"), JSON.stringify({
    ...inf, comprobaciones: chequeos.map(([q, ok, v]) => ({ q, ok, v })),
  }, null, 2));

  // Una fila por registro
  const filas = ["coleccion,codigo,conjunto,clase,fuente,fila,origen,transformaciones"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  for (const coleccion of ["ingredientes", "recetas", "mermas", "operacion_diaria", "areas", "servicios"]) {
    const docs = await db.collection<{ _id: unknown; codigo?: string; nombre?: string; procedencia?: Procedencia }>(coleccion)
      .find().toArray();
    for (const d of docs) {
      const p = d.procedencia;
      filas.push([coleccion, d.codigo ?? d.nombre ?? d._id, p?.conjunto, p?.clase, p?.fuente, p?.fila, p?.origen,
        (p?.transformaciones ?? []).map((t) => `${t.campo}:${t.regla}`).join(" ")].map(esc).join(","));
    }
  }
  fs.writeFileSync(path.join(dir, "procedencia-registros.csv"), filas.join("\n") + "\n");
  if (!ok) process.exit(1);
}

(ORIGEN ? origen() : informe()).catch((e) => { console.error(e); process.exit(1); });
