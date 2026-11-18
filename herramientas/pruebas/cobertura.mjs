/**
 * FoodLoop · Punto 8 · Cobertura de código de las pruebas
 *
 *     npm run pruebas:cobertura
 *
 * Ejecuta las cinco baterías automáticas con la cobertura nativa de V8
 * (c8, que lee los mapas de fuente de TypeScript) y suma lo que recorren
 * entre todas:
 *
 *   modelo:probar        motor, aprendizaje, optimización, laboratorio
 *   pruebas:casos-uso    los 13 casos de uso
 *   pruebas:api          las 26 rutas HTTP
 *   seguridad:probar     el control de acceso
 *   datos:probar         esquemas, procedencia y decisiones en la base
 *
 * Informa por área (líneas, ramas y funciones) e incluye los archivos que
 * ninguna prueba carga (--all), para que no parezca cubierto lo que ni se
 * ejecutó. Termina con error si un área queda por debajo de su umbral.
 *
 * Escribe evidencias/1-requerimientos/pruebas/cobertura.txt y cobertura.json.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { EVIDENCIAS } from "../evidencias.mjs";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "foodloop-c8-"));
const SUITES = [
  ["modelo:probar", "herramientas/probar-etapas.ts"],
  ["pruebas:casos-uso", "herramientas/pruebas/casos-uso.ts"],
  ["pruebas:api", "herramientas/pruebas/api.ts"],
  ["seguridad:probar", "herramientas/seguridad/probar-seguridad.ts"],
  ["datos:probar", "herramientas/datos/probar-datos.ts"],
];
/** Áreas y umbral mínimo de líneas cubiertas. */
const AREAS = [
  { nombre: "Casos de uso (dominio/src/aplicacion)", patron: "dominio/src/aplicacion/", umbral: 95 },
  { nombre: "Motor de recomendación (E1–E6)", patron: "dominio/src/servicios/motor/", umbral: 90 },
  { nombre: "Aprendizaje, optimización y laboratorio", patron: ["dominio/src/servicios/aprendizaje/", "dominio/src/servicios/optimizacion/", "dominio/src/servicios/laboratorio/"], umbral: 85 },
  { nombre: "Política de acceso y unidades (dominio)", patron: ["dominio/src/servicios/autorizacion.ts", "dominio/src/servicios/unidades.ts"], umbral: 90 },
  { nombre: "API HTTP (adaptador de entrada)", patron: "backend/src/infraestructura/adaptadores/entrada/http/", umbral: 90 },
  { nombre: "Seguridad (token, configuración, cuentas)", patron: "backend/src/infraestructura/seguridad/", umbral: 90 },
  { nombre: "Repositorios MongoDB usados por la aplicación", patron: ["backend/src/infraestructura/adaptadores/salida/mongo/repositorios.ts", "backend/src/infraestructura/adaptadores/salida/mongo/sesiones.ts", "backend/src/infraestructura/adaptadores/salida/mongo/decisiones.ts"], umbral: 80 },
];
const INCLUIR = ["dominio/src/**/*.ts", "backend/src/infraestructura/adaptadores/entrada/http/**/*.ts",
  "backend/src/infraestructura/seguridad/**/*.ts", "backend/src/infraestructura/adaptadores/salida/mongo/repositorios.ts",
  "backend/src/infraestructura/adaptadores/salida/mongo/sesiones.ts", "backend/src/infraestructura/adaptadores/salida/mongo/decisiones.ts"];

const lineas = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };
decir("\n  FOODLOOP · PUNTO 8 · COBERTURA DE CÓDIGO DE LAS PRUEBAS");
decir("  " + "═".repeat(84));

const t0 = Date.now();
for (const [nombre, archivo] of SUITES) {
  const r = spawnSync("npx", ["c8", "--temp-directory", TMP, "--clean=false", "--reporter=none", "npx", "tsx", archivo],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const final = (r.stdout ?? "").trim().split("\n").filter((l) => /comprobaciones/.test(l)).pop()?.trim() ?? "";
  decir(`  ${r.status === 0 ? "✓" : "✗"} ${nombre.padEnd(20)} ${final}`);
  if (r.status !== 0) { console.error(r.stdout?.slice(-2000), r.stderr?.slice(-2000)); process.exit(1); }
}

const SALIDA = path.join(TMP, "informe");
const args = ["c8", "report", "--temp-directory", TMP, "--report-dir", SALIDA, "--reporter=json-summary", "--all"];
for (const i of INCLUIR) args.push("--include", i);
args.push("--exclude", "**/*.d.ts");
const rep = spawnSync("npx", args, { encoding: "utf8" });
if (rep.status !== 0) { console.error(rep.stderr); process.exit(1); }
const resumen = JSON.parse(fs.readFileSync(path.join(SALIDA, "coverage-summary.json"), "utf8"));
const raiz = process.cwd() + path.sep;
const archivos = Object.entries(resumen).filter(([k]) => k !== "total").map(([k, v]) => [k.replace(raiz, "").replace(/\\/g, "/"), v]);

const suma = (lista, clave) => {
  const t = lista.reduce((a, [, v]) => a + v[clave].total, 0), c = lista.reduce((a, [, v]) => a + v[clave].covered, 0);
  return { total: t, cubiertas: c, pct: t ? (100 * c) / t : 100 };
};
decir(`\n  ${"Área".padEnd(48)}${"líneas".padStart(9)}${"ramas".padStart(9)}${"funciones".padStart(11)}${"umbral".padStart(9)}`);
decir("  " + "─".repeat(84));
const filas = [];
let bajo = 0;
for (const a of AREAS) {
  const pats = Array.isArray(a.patron) ? a.patron : [a.patron];
  const de = archivos.filter(([k]) => pats.some((p) => k.startsWith(p)));
  const l = suma(de, "lines"), b = suma(de, "branches"), f = suma(de, "functions");
  const ok = l.pct >= a.umbral; if (!ok) bajo++;
  filas.push({ area: a.nombre, archivos: de.length, lineas: l, ramas: b, funciones: f, umbral: a.umbral });
  decir(`  ${ok ? "✓" : "✗"} ${a.nombre.padEnd(46)}${(l.pct.toFixed(1) + " %").padStart(9)}${(b.pct.toFixed(1) + " %").padStart(9)}${(f.pct.toFixed(1) + " %").padStart(11)}${("≥ " + a.umbral + " %").padStart(9)}`);
}
const todo = suma(archivos, "lines");
decir("  " + "─".repeat(84));
decir(`  ${"Total de los archivos medidos".padEnd(48)}${(todo.pct.toFixed(1) + " %").padStart(9)}   (${todo.cubiertas} de ${todo.total} líneas, ${archivos.length} archivos)`);

const flojos = archivos.map(([k, v]) => [k, v.lines.pct]).filter(([, p]) => p < 80).sort((a, b) => a[1] - b[1]);
if (flojos.length) {
  decir("\n  Archivos por debajo del 80 % de líneas (qué queda sin probar):");
  for (const [k, p] of flojos) decir(`    ${p.toFixed(1).padStart(5)} %  ${k}`);
}
decir("\n  " + "═".repeat(84));
decir(`  ${bajo === 0 ? "✓ Cobertura por encima del umbral en las " + AREAS.length + " áreas" : `✗ ${bajo} área(s) por debajo del umbral`} · ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);

fs.mkdirSync(EVIDENCIAS.pruebas, { recursive: true });
fs.writeFileSync(path.join(EVIDENCIAS.pruebas, "cobertura.txt"), lineas.join("\n").replace(/ · \d+ s\n?$/, "\n") + "\n");
fs.writeFileSync(path.join(EVIDENCIAS.pruebas, "cobertura.json"), JSON.stringify({ areas: filas,
  archivos: Object.fromEntries(archivos.map(([k, v]) => [k, { lineas: v.lines.pct, ramas: v.branches.pct, funciones: v.functions.pct }])) }, null, 2));
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(bajo === 0 ? 0 : 1);
