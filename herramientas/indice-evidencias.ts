/**
 * FoodLoop · Índice de evidencias por fase metodológica (Punto 8)
 *
 *     npm run evidencias:indice
 *
 * Escribe evidencias/LEEME.md e evidencias/indice.json a partir de la
 * tabla de herramientas/evidencias.mjs, y comprueba que cada evidencia
 * exista. Termina con error si falta alguna que no sea opcional (las
 * opcionales dependen de Playwright o de la dirección publicada), o si
 * en evidencias/ queda alguna carpeta fuera de las cuatro fases.
 */
import fs from "node:fs";
import path from "node:path";
import { FASES, INDICE, RAIZ, EVIDENCIAS } from "./evidencias.mjs";

const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} kB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const filas = INDICE.map((e) => {
  const existe = fs.existsSync(e.ruta);
  return { ...e, existe, bytes: existe ? fs.statSync(e.ruta).size : 0 };
});
const faltan = filas.filter((f) => !f.existe && !f.opcional);
const permitidas = new Set([...FASES.map((f) => f.carpeta), "LEEME.md", "indice.json", "resumen.json", "verificacion-entrega.txt"]);
const sueltas = fs.existsSync(RAIZ) ? fs.readdirSync(RAIZ).filter((n) => !permitidas.has(n)) : [];

const md: string[] = [
  "# Evidencias de FoodLoop, por fase metodológica",
  "",
  "Generado por `npm run evidencias:indice` a partir de `herramientas/evidencias.mjs`.",
  "Cada evidencia se regenera con el comando indicado; `npm run verificar:entrega` las",
  "regenera todas y comprueba su resultado.",
  "",
  "```",
  "evidencias/",
  ...FASES.map((f) => `  ${f.carpeta.padEnd(24)}Fase ${f.n} · ${f.titulo}`),
  "  resumen.json            métricas de las cuatro fases en un solo archivo",
  "  verificacion-entrega.txt  resultado de npm run verificar:entrega",
  "```",
  "",
];
for (const f of FASES) {
  md.push(`## Fase ${f.n} · ${f.titulo}`, "", f.proposito, "", "| Evidencia | Punto | Qué demuestra | Cómo se regenera |", "|---|---|---|---|");
  for (const e of filas.filter((x) => x.fase === f.n)) {
    const rel = path.relative(RAIZ, e.ruta).replace(/\\/g, "/");
    const estado = e.existe ? `[\`${rel}\`](${rel})` : `\`${rel}\` *(se genera al ejecutar el comando${e.opcional ? "; opcional" : ""})*`;
    md.push(`| ${estado} | ${e.punto} | ${e.que} | \`${e.comando}\` |`);
  }
  const otras = Object.entries(EVIDENCIAS).filter(([, d]) => d.startsWith(`${RAIZ}/${f.carpeta}/`)).map(([, d]) => path.relative(RAIZ, d));
  if (otras.length) md.push("", `Carpetas: ${otras.map((o) => `\`${o}/\``).join(", ")}.`);
  md.push("");
}
fs.mkdirSync(RAIZ, { recursive: true });
fs.writeFileSync(path.join(RAIZ, "LEEME.md"), md.join("\n"));
fs.writeFileSync(path.join(RAIZ, "indice.json"), JSON.stringify({
  fases: FASES.map((f) => ({ ...f, evidencias: filas.filter((x) => x.fase === f.n).map(({ fase: _f, ...r }) => r) })),
}, null, 2));

console.log("\n  FOODLOOP · EVIDENCIAS POR FASE METODOLÓGICA");
console.log("  " + "═".repeat(76));
for (const f of FASES) {
  const de = filas.filter((x) => x.fase === f.n);
  console.log(`\n  Fase ${f.n} · ${f.titulo}  (${f.carpeta}/)`);
  for (const e of de)
    console.log(`  ${e.existe ? "✓" : e.opcional ? "–" : "✗"} ${path.relative(RAIZ, e.ruta).padEnd(64)}${e.existe ? kb(e.bytes) : e.opcional ? "opcional" : "FALTA"}`);
}
const presentes = filas.filter((f) => f.existe).length;
console.log("\n  " + "═".repeat(76));
console.log(`  ${presentes} de ${filas.length} evidencias presentes · ${faltan.length} obligatorias faltan · ${sueltas.length} entradas fuera de las fases`);
if (sueltas.length) console.log(`  Fuera de las fases: ${sueltas.join(", ")}`);
console.log(faltan.length || sueltas.length ? "  ✗ Índice incompleto\n" : "  ✓ Evidencias organizadas por fase · índice escrito en evidencias/LEEME.md\n");
process.exit(faltan.length || sueltas.length ? 1 : 0);
