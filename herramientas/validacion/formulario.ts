/**
 * FoodLoop · Punto 9 · Formulario y plantilla de la evaluación con usuarios
 *
 *     npm run validacion:formulario
 *
 * Genera, a partir de `cuestionario.ts` (la única definición de los ítems):
 *
 *   validacion/cuestionario.html          el cuestionario para imprimir o
 *                                         rellenar en pantalla (A4, una
 *                                         hoja por participante con consentimiento)
 *   validacion/respuestas-plantilla.csv   la hoja donde se transcriben las
 *                                         respuestas: una fila por participante
 *
 * Si las respuestas se recogen con un formulario en línea (Google Forms,
 * Microsoft Forms), basta con escribir las preguntas con su número
 * delante («7. Las preparaciones…»): `validacion:analizar` reconoce las
 * columnas del CSV exportado por ese número.
 */
import fs from "node:fs";
import path from "node:path";
import { ABIERTAS, COLUMNAS, DIMENSIONES, ESCALA, ITEMS, PERFILES } from "./cuestionario";

const h = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function generarPlantillas(dir = "validacion") {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "respuestas-plantilla.csv"), COLUMNAS.join(",") + "\n", "utf8");

  const bloques = DIMENSIONES.map((d) => `
    <tr class="bloque"><th colspan="6">${h(d.nombre)}</th></tr>
    ${d.items.map((n) => `<tr><td class="txt"><b>${n}.</b> ${h(ITEMS[n])}</td>${[1, 2, 3, 4, 5].map(() => '<td class="c">○</td>').join("")}</tr>`).join("")}`).join("");

  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<title>FoodLoop · Cuestionario de evaluación</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font: 10.5pt/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d2a24; max-width: 190mm; margin: 0 auto; padding: 8mm 0; }
  h1 { font-size: 15pt; margin: 0 0 2mm; } h2 { font-size: 11.5pt; margin: 6mm 0 2mm; border-bottom: 1px solid #b9c7bf; padding-bottom: 1mm; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 8mm; margin: 4mm 0; }
  .campo { border-bottom: 1px solid #8a9b91; min-height: 6mm; }
  .perfiles span { margin-right: 6mm; white-space: nowrap; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th, td { border: 1px solid #ccd6d0; padding: 1.4mm 1.6mm; vertical-align: middle; }
  thead th { background: #eef3f0; font-weight: 600; font-size: 8.5pt; text-align: center; }
  tr.bloque th { background: #f6f8f7; text-align: left; font-size: 9.5pt; }
  td.c { text-align: center; width: 13mm; font-size: 12pt; color: #6b7d73; }
  td.txt { width: auto; }
  .abierta { border: 1px solid #ccd6d0; min-height: 22mm; margin: 1mm 0 4mm; }
  .nota { font-size: 9pt; color: #4a5b52; }
  .consent { border: 1px solid #ccd6d0; padding: 3mm 4mm; background: #fafcfb; }
  .salto { page-break-before: always; }
  @media screen { body { padding: 10mm; } }
</style></head><body>
<h1>FoodLoop · Evaluación con usuarios</h1>
<p class="nota">Trabajo académico · cuestionario anónimo · unos 10 minutos</p>

<div class="consent">
<b>Consentimiento informado.</b> El propósito de esta actividad es académico: evaluar un prototipo de
recomendación para reaprovechar mermas alimentarias. La participación es voluntaria y puede
interrumpirse en cualquier momento sin consecuencia. Las respuestas son anónimas y solo se reportan
agregadas. <b>No se le evalúa a usted sino al sistema</b>: no hay respuestas correctas ni incorrectas.
<div class="meta" style="margin-top:3mm"><div>Acepto participar: ☐ Sí</div><div>Firma: <span class="campo" style="display:inline-block;width:60mm"></span></div></div>
</div>

<div class="meta">
  <div>Código de participante (lo pone quien conduce la sesión):<div class="campo"></div></div>
  <div>Fecha:<div class="campo"></div></div>
  <div>Cuenta usada en FoodLoop (opcional, para contrastar con lo que hizo en la aplicación):<div class="campo"></div></div>
  <div class="perfiles">Perfil:<br>${Object.values(PERFILES).map((p) => `<span>☐ ${h(p)}</span>`).join(" ")}</div>
</div>

<h2>Cuestionario</h2>
<p class="nota">Marque una opción por fila. ${ESCALA.map(h).join(" · ")}.</p>
<table>
  <thead><tr><th style="text-align:left">Afirmación</th>${[1, 2, 3, 4, 5].map((n) => `<th>${n}</th>`).join("")}</tr></thead>
  <tbody>${bloques}</tbody>
</table>

<h2 class="salto">Preguntas abiertas</h2>
${ABIERTAS.map((a) => `<p><b>${h(a.texto)}</b></p><div class="abierta"></div>`).join("")}
<p class="nota">Gracias por su tiempo.</p>
</body></html>
`;
  fs.writeFileSync(path.join(dir, "cuestionario.html"), html, "utf8");
  return { csv: path.join(dir, "respuestas-plantilla.csv"), html: path.join(dir, "cuestionario.html") };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const r = generarPlantillas();
  console.log(`\n  Cuestionario para imprimir: ${r.html}`);
  console.log(`  Plantilla de respuestas:    ${r.csv}`);
  console.log("  Copie la plantilla a validacion/respuestas.csv y transcriba una fila por participante.\n");
}
