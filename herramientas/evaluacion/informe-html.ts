/**
 * FoodLoop · Informe visual de la evaluación (Punto 4)
 *
 * Convierte el resumen de `ejecutar.ts` en una página HTML autocontenida
 * —sin bibliotecas ni recursos externos— para proyectar en la
 * sustentación. Toda cifra viene del mismo objeto que se guarda en
 * resumen.json: la página no calcula nada.
 *
 * Gráficas en SVG con estas reglas:
 *   · una sola serie destacada (azul) frente a las referencias (gris);
 *   · dos series (v4 frente a experto) en azul y naranja, el par
 *     validado para daltonismo en los dos temas;
 *   · cifras escritas junto a cada marca, leyenda cuando hay dos series
 *     y descripción al pasar el ratón (<title>).
 */

type Fila = Record<string, unknown>;
const num = (x: unknown, d = 3) =>
  typeof x === "number" && Number.isFinite(x)
    ? x.toLocaleString("es-EC", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—";
const pct = (x: unknown, d = 1) => (typeof x === "number" && Number.isFinite(x) ? `${num(x * 100, d)} %` : "—");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const DESTACADOS = /v4|optimizado|corregido/i;

/** Barras horizontales con intervalo opcional. */
function barras(items: { etiqueta: string; valor: number; inf?: number; sup?: number; texto?: string; destacado?: boolean }[],
  opciones: { max?: number; formato?: (v: number) => string; unidad?: string } = {}): string {
  const fmt = opciones.formato ?? ((v: number) => num(v));
  const max = opciones.max ?? Math.max(...items.map((i) => i.sup ?? i.valor)) * 1.08;
  const alto = 30, izq = 300, ancho = 960, util = ancho - izq - 150;
  const x = (v: number) => izq + (Math.max(0, v) / max) * util;
  const filas = items.map((it, i) => {
    const y = 10 + i * alto;
    const color = it.destacado ? "var(--serie-a)" : "var(--neutro)";
    const w = Math.max(2, x(it.valor) - izq);
    const ic = it.inf !== undefined && it.sup !== undefined
      ? `<line x1="${x(it.inf)}" x2="${x(it.sup)}" y1="${y + 11}" y2="${y + 11}" class="ic"/>
         <line x1="${x(it.inf)}" x2="${x(it.inf)}" y1="${y + 6}" y2="${y + 16}" class="ic"/>
         <line x1="${x(it.sup)}" x2="${x(it.sup)}" y1="${y + 6}" y2="${y + 16}" class="ic"/>` : "";
    const tip = `${it.etiqueta}: ${fmt(it.valor)}${it.inf !== undefined ? ` (IC 95 % ${fmt(it.inf)} – ${fmt(it.sup!)})` : ""}${it.texto ? ` · ${it.texto}` : ""}`;
    return `<g class="marca"><title>${esc(tip)}</title>
      <rect x="0" y="${y - 4}" width="${ancho}" height="${alto}" fill="transparent"/>
      <text x="${izq - 10}" y="${y + 15}" text-anchor="end" class="${it.destacado ? "fuerte" : ""}">${esc(it.etiqueta)}</text>
      <rect x="${izq}" y="${y + 3}" width="${w}" height="16" rx="3" fill="${color}"/>
      ${ic}
      <text x="${Math.max(x(it.valor), it.sup !== undefined ? x(it.sup) : 0) + 8}" y="${y + 15}" class="valor">${esc(fmt(it.valor))}${it.texto ? ` · ${esc(it.texto)}` : ""}</text></g>`;
  }).join("");
  return `<svg viewBox="0 0 ${ancho} ${items.length * alto + 16}" role="img" class="grafica">${filas}</svg>`;
}

/** Líneas con marcadores, etiqueta directa al final y eje Y en porcentaje. */
function lineas(series: { nombre: string; clase: string; puntos: [number, number][] }[],
  ejeX: { etiquetas: [number, string][]; titulo: string }, ejeY: { max: number; titulo: string }): string {
  const ancho = 960, alto = 320, izq = 64, der = 190, arr = 16, aba = 50;
  const xs = ejeX.etiquetas.map((e) => e[0]);
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  const X = (v: number) => izq + ((v - xmin) / (xmax - xmin || 1)) * (ancho - izq - der);
  const Y = (v: number) => arr + (1 - v / ejeY.max) * (alto - arr - aba);
  const paso = ejeY.max > 0.4 ? 0.1 : 0.05;
  const marcas = Array.from({ length: Math.floor(ejeY.max / paso + 1e-9) + 1 }, (_, i) => i * paso);
  const rejilla = marcas.map((v) => {
    return `<line x1="${izq}" x2="${ancho - der}" y1="${Y(v)}" y2="${Y(v)}" class="rejilla"/>
      <text x="${izq - 8}" y="${Y(v) + 4}" text-anchor="end" class="eje">${num(v * 100, 0)} %</text>`;
  }).join("");
  const ejex = ejeX.etiquetas.map(([v, t]) => `<text x="${X(v)}" y="${alto - aba + 18}" text-anchor="middle" class="eje">${esc(t)}</text>`).join("");
  // Etiquetas al final de cada línea, separadas al menos 16 px en vertical.
  const finales = series.map((s) => ({ s, y: Y(s.puntos[s.puntos.length - 1][1]) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < finales.length; i++) if (finales[i].y - finales[i - 1].y < 16) finales[i].y = finales[i - 1].y + 16;
  const yEtiqueta = new Map(finales.map((f) => [f.s.nombre, f.y]));
  const trazos = series.map((s) => {
    const d = s.puntos.map(([a, b], i) => `${i ? "L" : "M"}${X(a)},${Y(b)}`).join(" ");
    const ult = s.puntos[s.puntos.length - 1];
    const pts = s.puntos.map(([a, b]) => `<g class="marca"><title>${esc(`${s.nombre} · ${ejeX.titulo} ${a}: ${num(b * 100, 1)} %`)}</title>
      <circle cx="${X(a)}" cy="${Y(b)}" r="9" fill="transparent"/><circle cx="${X(a)}" cy="${Y(b)}" r="4.5" class="${s.clase} punto"/></g>`).join("");
    return `<path d="${d}" class="${s.clase} linea"/>${pts}
      <text x="${X(ult[0]) + 12}" y="${yEtiqueta.get(s.nombre)! + 4}" class="valor">${esc(s.nombre)} · ${num(ult[1] * 100, 1)} %</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${ancho} ${alto}" role="img" class="grafica">${rejilla}${ejex}
    <text x="${(izq + ancho - der) / 2}" y="${alto - 8}" text-anchor="middle" class="eje">${esc(ejeX.titulo)}</text>${trazos}</svg>`;
}

/** Gráfico de bosque: coeficiente con su IC 95 % y la línea del cero. */
function bosque(filas: { etiqueta: string; valor: number; inf: number; sup: number }[]): string {
  const ancho = 960, alto = 30, izq = 200, der = 60;
  const lim = Math.max(1, ...filas.flatMap((f) => [Math.abs(f.inf), Math.abs(f.sup)])) * 1.1;
  const X = (v: number) => izq + ((v + lim) / (2 * lim)) * (ancho - izq - der);
  const h = filas.length * alto + 30;
  const cuerpo = filas.map((f, i) => {
    const y = 14 + i * alto;
    return `<g class="marca"><title>${esc(`${f.etiqueta}: ${num(f.valor, 3)} (IC 95 % ${num(f.inf, 3)} – ${num(f.sup, 3)})`)}</title>
      <rect x="0" y="${y - 10}" width="${ancho}" height="${alto}" fill="transparent"/>
      <text x="${izq - 10}" y="${y + 4}" text-anchor="end">${esc(f.etiqueta)}</text>
      <line x1="${X(f.inf)}" x2="${X(f.sup)}" y1="${y}" y2="${y}" class="ic"/>
      <circle cx="${X(f.valor)}" cy="${y}" r="5" class="serie-a punto"/></g>`;
  }).join("");
  return `<svg viewBox="0 0 ${ancho} ${h}" role="img" class="grafica">
    <line x1="${X(0)}" x2="${X(0)}" y1="0" y2="${h - 24}" class="rejilla"/>
    <text x="${X(0)}" y="${h - 6}" text-anchor="middle" class="eje">0</text>
    <text x="${X(-lim * 0.9)}" y="${h - 6}" class="eje">aleja de un reaprovechamiento</text>
    <text x="${X(lim * 0.9)}" y="${h - 6}" text-anchor="end" class="eje">acerca</text>${cuerpo}</svg>`;
}

function tabla(cab: string[], filas: (string | number)[][], numericas: number[] = []): string {
  return `<div class="tabla"><table><thead><tr>${cab.map((c, i) => `<th class="${numericas.includes(i) ? "n" : ""}">${esc(c)}</th>`).join("")}</tr></thead>
    <tbody>${filas.map((f) => `<tr>${f.map((v, i) => `<td class="${numericas.includes(i) ? "n" : ""}">${typeof v === "string" && v.startsWith("<") ? v : esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

export function generarInforme(r: Record<string, unknown>): string {
  const h = r.huella as Fila & { archivos: Record<string, string> };
  const A = r.ordenamiento as { lotes: number; evaluables: number; tabla: Fila[]; diferencias: Fila[] };
  const B = r.planDia as { resumen: Fila[]; violaciones: number; planes: number; capacidad: number };
  const C = r.sensibilidad as { lotes: number; unoAUno: Fila[]; montecarlo: Fila[] };
  const D = r.estabilidad as { temporal: Fila[]; bootstrap: Fila & { coeficientes: Fila[]; ndcg3: Fila; hr1: Fila }; determinismo: Fila };
  const E = r.tiempos as { maquina: Fila; filas: Fila[] };
  const prueba = B.resumen.filter((f) => f.periodo === "prueba");
  const completo = B.resumen.filter((f) => f.periodo === "completo");
  const mcV4 = C.montecarlo.filter((f) => String(f.modelo).includes("v4"));
  const mcV2 = C.montecarlo.filter((f) => !String(f.modelo).includes("v4"));
  const alfaFilas = C.unoAUno.filter((f) => f.peso === "alfa");

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Evaluación FoodLoop</title>
<style>
:root{--fondo:#F7F7F2;--superficie:#FFFFFF;--texto:#1C1C19;--texto-2:#5A5C54;--borde:#E4E4DC;--serie-a:#2F6DB0;--serie-b:#E87722;--neutro:#A3A69C;--ok:#3F7317;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--fondo:#121410;--superficie:#1B1E19;--texto:#EAEDE6;--texto-2:#A5A89E;--borde:#2E322B;--serie-a:#3D7FC4;--serie-b:#CF7D38;--neutro:#6B6F66;--ok:#8CC63F;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--fondo);color:var(--texto);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1060px;margin:0 auto;padding:32px 16px 64px}
h1{font-size:30px;margin:0 0 6px;letter-spacing:-.01em}h2{font-size:21px;margin:42px 0 6px}h3{font-size:15px;margin:22px 0 8px}
p{color:var(--texto-2);max-width:72ch}.mono{font-family:ui-monospace,"IBM Plex Mono",monospace;font-size:12.5px}
.tarjetas{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:22px 0}
.tarjeta{background:var(--superficie);border:1px solid var(--borde);border-radius:14px;padding:14px 16px}
.tarjeta .l{font-size:12.5px;color:var(--texto-2)}.tarjeta .v{font-size:26px;font-weight:650;margin-top:4px;font-variant-numeric:tabular-nums}.tarjeta .d{font-size:12.5px;color:var(--texto-2)}
.panel{background:var(--superficie);border:1px solid var(--borde);border-radius:14px;padding:16px;margin-top:12px}
.grafica{width:100%;height:auto;display:block;font-size:12.5px}.grafica text{fill:var(--texto)}.grafica .eje{fill:var(--texto-2);font-size:11.5px}
.grafica .fuerte{font-weight:650}.grafica .valor{fill:var(--texto-2);font-family:ui-monospace,monospace;font-size:11.5px}
.grafica .ic{stroke:var(--texto);stroke-width:1.5}.grafica .rejilla{stroke:var(--borde);stroke-width:1}
.grafica .linea{fill:none;stroke-width:2}.grafica .serie-a.linea{stroke:var(--serie-a)}.grafica .serie-b.linea{stroke:var(--serie-b)}
.grafica .serie-a.punto{fill:var(--serie-a);stroke:var(--superficie);stroke-width:2}.grafica .serie-b.punto{fill:var(--serie-b);stroke:var(--superficie);stroke-width:2}
.grafica .marca:hover text{font-weight:650}
.leyenda{display:flex;gap:18px;font-size:13px;color:var(--texto-2);margin:4px 0 6px;flex-wrap:wrap}.leyenda i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.tabla{overflow-x:auto;margin-top:10px}table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:7px 9px;border-bottom:1px solid var(--borde);text-align:left;vertical-align:top}
th{font-size:12px;color:var(--texto-2);font-weight:600}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.sintesis li{margin:4px 0}.ok{color:var(--ok);font-weight:600}
footer{margin-top:48px;font-size:12.5px;color:var(--texto-2)}
</style></head><body><main>
<h1>Evaluación experimental de FoodLoop</h1>
<p>Comparación reproducible entre el motor experto, el modelo híbrido corregido, las referencias y el motor optimizado, con sensibilidad, estabilidad y tiempos de respuesta. Generado por <span class="mono">npm run evaluacion</span>; toda cifra está en <span class="mono">evidencias/4-analisis-resultados/evaluacion/resumen.json</span>.</p>
<p class="mono">Modelo ${esc(h.versionModelo)} (${esc(h.modeloAprendido)}) · α = ${esc(h.alfa)} · commit ${esc(h.commit)} · ${esc(String(h.fecha).slice(0, 16).replace("T", " "))} UTC</p>

<div class="tarjetas">
  <div class="tarjeta"><div class="l">NDCG@3 del híbrido v4 (prueba)</div><div class="v">${num(A.tabla.find((f) => f.contendiente === "Híbrido corregido (v4)")?.ndcg3)}</div><div class="d">experto ${num(A.tabla.find((f) => String(f.contendiente).includes("experto"))?.ndcg3)} · popularidad ${num(A.tabla.find((f) => String(f.contendiente).includes("Popularidad"))?.ndcg3)}</div></div>
  <div class="tarjeta"><div class="l">Merma aprovechada · motor optimizado (prueba)</div><div class="v">${pct(prueba.find((f) => f.metodo === "optimizado")?.pctMerma)}</div><div class="d">v4 lote a lote ${pct(prueba.find((f) => f.metodo === "v4")?.pctMerma)} · ${B.violaciones} violaciones en ${B.planes} planes</div></div>
  <div class="tarjeta"><div class="l">1.ª propuesta estable con ±25 % en los pesos</div><div class="v">${pct(1 - (mcV4.find((f) => f.delta === 0.25)?.primera_cambia_media as number))}</div><div class="d">de los lotes de prueba (Monte Carlo)</div></div>
  <div class="tarjeta"><div class="l">Motor · tiempo por lote (p95)</div><div class="v">${num(E.filas[0]?.p95, 1)} ms</div><div class="d">plan óptimo del día p95 ${num(E.filas.find((f) => String(f.componente).startsWith("Plan óptimo del día"))?.p95, 0)} ms</div></div>
</div>

<h2>Síntesis</h2>
<ul class="sintesis">${(r.sintesis as string[]).filter((s) => !s.startsWith("  ")).map((s, i, arr) => {
    const todas = r.sintesis as string[];
    const idx = todas.indexOf(s);
    const cont = [];
    for (let j = idx + 1; j < todas.length && todas[j].startsWith("  "); j++) cont.push(todas[j].trim());
    void arr; void i;
    // Las cifras del texto vienen del informe de consola: decimales con coma aquí.
    return `<li>${esc([s, ...cont].join(" ").replace(/(\d)\.(\d)/g, "$1,$2"))}</li>`;
  }).join("")}</ul>

<h2>A · Calidad del ordenamiento por lote</h2>
<p>Periodo de prueba (mayo–junio), que el modelo no vio: ${A.lotes} lotes, ${A.evaluables} con alguna receta reaprovechable. NDCG@3 con relevancia graduada e intervalo de confianza del 95 % por bootstrap.</p>
<div class="panel">${barras(A.tabla.map((f) => ({ etiqueta: String(f.contendiente), valor: f.ndcg3 as number, inf: f.ndcg3_inf as number, sup: f.ndcg3_sup as number, destacado: DESTACADOS.test(String(f.contendiente)) })))}</div>
${tabla(["Contendiente", "HR@1", "HR@3", "NDCG@3", "MRR", "AUC", "kg reapr.", "1.ª es APR"],
    A.tabla.map((f) => [String(f.contendiente), num(f.hr1), num(f.hr3), num(f.ndcg3), num(f.mrr), num(f.auc), num(f.kg, 1), pct(f.primeras_apr)]), [1, 2, 3, 4, 5, 6, 7])}
<h3>Diferencias pareadas frente al híbrido corregido (v4)</h3>
${tabla(["Frente a", "Métrica", "v4 − otro", "IC 95 %", "Veredicto"],
    A.diferencias.map((d) => [String(d.frente_a), String(d.metrica), num(d.v4_menos_otro), `[${num(d.ic_inf)}; ${num(d.ic_sup)}]`, String(d.veredicto)]), [2, 3])}

<h2>B · Aprovechamiento potencial del día</h2>
<p>Cada método de ordenamiento se convierte en un plan del día con el mismo procedimiento (lote a lote, ${B.capacidad} min de reproceso por área y las mismas reglas sanitarias) y se compara con el motor optimizado por programación entera. Periodo de prueba.</p>
<div class="panel">${barras(prueba.map((f) => ({ etiqueta: String(f.contendiente).replace(" (v4 + programación entera)", ""), valor: f.kg as number, texto: pct(f.pctMerma), destacado: DESTACADOS.test(String(f.metodo)) })), { formato: (v) => `${num(v, 1)} kg` })}</div>
${tabla(["Contendiente", "Periodo", "kg aprov.", "% merma", "kg pond.", "kg urgentes", "kg verificables", "recetas"],
    [...prueba, ...completo].map((f) => [String(f.contendiente), f.periodo === "prueba" ? "prueba" : "6 meses", num(f.kg, 1), pct(f.pctMerma), num(f.kgPonderados, 1), num(f.kgUrgentes, 1), num(f.kgVerificables, 1), String(f.recetas)]), [2, 3, 4, 5, 6, 7])}
<p>«kg verificables»: los kilos que una producción real de la receta, dentro de la vida útil del lote, habría absorbido. El motor experto llena recetas que el centro no produce: muchos kilos, casi ninguno verificable.</p>

<h2>C · Sensibilidad a los pesos</h2>
<p>${C.lotes} lotes de prueba. Proporción de lotes cuya primera propuesta cambia cuando los siete pesos se perturban a la vez por un factor 1 + U(−δ, δ) (Monte Carlo).</p>
<div class="panel"><div class="leyenda"><span><i style="background:var(--serie-a)"></i>Híbrido corregido (v4)</span><span><i style="background:var(--serie-b)"></i>Motor experto (v2, α = 0)</span></div>
${lineas([
    { nombre: "v4", clase: "serie-a", puntos: mcV4.map((f) => [Math.round((f.delta as number) * 100), f.primera_cambia_media as number]) },
    { nombre: "experto", clase: "serie-b", puntos: mcV2.map((f) => [Math.round((f.delta as number) * 100), f.primera_cambia_media as number]) },
  ], { etiquetas: mcV4.map((f) => [Math.round((f.delta as number) * 100), `±${Math.round((f.delta as number) * 100)} %`]), titulo: "perturbación de los pesos (δ)" },
  { max: Math.ceil(Math.max(0.1, ...C.montecarlo.map((f) => f.primera_cambia_media as number)) * 1.15 * 20) / 20, titulo: "lotes con otra primera propuesta" })}</div>
${tabla(["Modelo", "δ", "1.ª cambia", "τ de Kendall", "NDCG@3", "p5 – p95", "HR@1"],
    C.montecarlo.map((f) => [String(f.modelo), `±${num((f.delta as number) * 100, 0)} %`, pct(f.primera_cambia_media), num(f.tau_medio), num(f.ndcg3_media), `${num(f.ndcg3_p5)} – ${num(f.ndcg3_p95)}`, num(f.hr1_media)]), [2, 3, 4, 5, 6])}
<h3>El parámetro sensible es α</h3>
${tabla(["Valor de α", "1.ª cambia", "τ de Kendall", "Δ NDCG@3 frente a α = 0,5"], alfaFilas.map((f) => [num(0.5 + (f.delta as number), 2), pct(f.primera_cambia), num(f.tau), num(f.d_ndcg3)]), [0, 1, 2, 3])}

<h2>D · Estabilidad</h2>
<h3>Temporal · origen móvil, 4 cortes mensuales</h3>
${tabla(["Contendiente", "NDCG@3 media", "DE", "Coef. de variación", "HR@1 media", "Peor corte"],
    D.temporal.map((f) => [String(f.modelo), num(f.ndcg3_media), num(f.ndcg3_de), pct(f.cv), num(f.hr1_media), num(f.peor_ndcg3)]), [1, 2, 3, 4, 5])}
<h3>Modelo aprendido · ${esc(D.bootstrap.reentrenamientos)} reentrenamientos sobre remuestreos del entrenamiento</h3>
<p>NDCG@3 en prueba ${num(D.bootstrap.ndcg3.media)} (IC ${num(D.bootstrap.ndcg3.p2_5)} – ${num(D.bootstrap.ndcg3.p97_5)}); misma primera propuesta que el modelo desplegado en el ${pct(D.bootstrap.acuerdoTop1)} de los lotes. Coeficientes con su IC 95 %:</p>
<div class="panel">${bosque(D.bootstrap.coeficientes.filter((c) => c.desplegado !== 0).map((c) => ({ etiqueta: String(c.entrada), valor: c.media as number, inf: c.p2_5 as number, sup: c.p97_5 as number })))}</div>
<p>Determinismo: motor ${esc(D.determinismo.motor)} lotes idénticos · plan óptimo ${esc(D.determinismo.plan)} días idénticos · entrenamiento ${D.determinismo.entrenamiento ? '<span class="ok">idéntico</span>' : "distinto"} y ${D.determinismo.reproduceDesplegado ? '<span class="ok">reproduce el modelo desplegado</span>' : "no reproduce el desplegado"}.</p>

<h2>E · Tiempos de respuesta</h2>
<p>${esc(E.maquina.cpu)} · ${esc(E.maquina.nucleos)} núcleos · Node ${esc(E.maquina.node)}.</p>
${tabla(["Componente", "n", "p50 ms", "p95 ms", "p99 ms", "máx ms"],
    E.filas.map((f) => [String(f.componente), String(f.n), num(f.p50, 1), num(f.p95, 1), num(f.p99, 1), num(f.max, 1)]), [1, 2, 3, 4, 5])}

<footer><h3>Huella de reproducibilidad (SHA-256)</h3>
${tabla(["Archivo", "SHA-256"], Object.entries(h.archivos).map(([f, s]) => [f, `<span class="mono">${esc(s.slice(0, 16))}…</span>`]))}
<p>Para reproducir: <span class="mono">npm install</span> y <span class="mono">npm run evaluacion</span>. Si los datos o el modelo cambian, cambia la huella.</p></footer>
</main></body></html>`;
}
