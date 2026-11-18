/**
 * FoodLoop · Diagnóstico del modelo 3: por qué se comportaba como una
 * regla de popularidad
 *
 *     npm run ml:diagnostico
 *
 * Responde, con cifras reproducibles, a la pregunta del Punto 1: ¿por
 * qué la heurística de popularidad igualaba o superaba al modelo híbrido
 * v3? Trabaja sobre el mismo conjunto que `entrenar.ts` y con los
 * coeficientes CONGELADOS de la v3 (`modelo-v3-referencia.ts`), de modo
 * que diagnostica el modelo que estaba desplegado, no uno parecido.
 *
 * Seis comprobaciones, cada una con su tabla:
 *
 *   1. Qué premiaba el objetivo v3: tasa de positivos por familia de
 *      receta. Las recetas de aprovechamiento nunca pueden ser positivas.
 *   2. Qué entradas separan positivos de negativos (AUC univariado),
 *      con el objetivo v3 y con el v4.
 *   3. Cuánto pesa cada entrada en el logit de la v3 (coeficiente × DE y
 *      reparto de la varianza del logit).
 *   4. Por qué cobertura y aporte de merma salen con signo negativo:
 *      correlación con la frecuencia en el menú.
 *   5. Cuánto decide P y cuánto el valor en la aptitud P × valor
 *      (correlación de rangos dentro de cada lote).
 *   6. Cuánto coincide el orden de la v3 con el de la popularidad, y qué
 *      pasa si se quitan las señales de operación (ablación).
 *
 * Escribe `evidencias/2-evaluacion-modelo/ml/diagnostico-v3.txt` y `diagnostico-v3.json`.
 */
import fs from "node:fs";
import path from "node:path";
import { auc, ENTRADAS_APRENDIDAS, CARACTERISTICAS, MODELO_V3_REFERENCIA, etiquetaEntrada } from "@foodloop/dominio";
import type { EntradaAprendida } from "@foodloop/dominio";
import { construirConjunto, fijarObjetivo, porLote, type Ejemplo } from "./conjunto";
import {
  media, de, pearson, spearman,
  entrenar, probDe, popularidad, v3Desplegado, evaluar, imprimirTabla,
  log, linea, tit, f3, pct, salida as texto,
} from "./evaluacion";

const CORTE = "2026-05-01";
const M3 = MODELO_V3_REFERENCIA;
const ENTRADAS_V3 = ENTRADAS_APRENDIDAS.filter((k) => k !== "absorcionHistorica");

const logitV3 = (e: Ejemplo) => M3.intercepto + ENTRADAS_V3.reduce((z, k) => z + (M3.coeficientes[k] ?? 0) * e.x[k], 0);
const familia = (r: string) => r.replace(/[-\d].*$/, "");

async function principal() {
  const dirEv = path.resolve("evidencias/2-evaluacion-modelo/ml");
  fs.mkdirSync(dirEv, { recursive: true });
  const C = await construirConjunto(process.argv[2] ?? "./datos", "menu");
  const es = C.ejemplos;
  fijarObjetivo(es, "menu");
  const train = es.filter((e) => e.fecha < CORTE), test = es.filter((e) => e.fecha >= CORTE);
  const J: Record<string, unknown> = {};

  tit("DIAGNÓSTICO DEL MODELO 3 · ¿por qué se comportaba como una regla de popularidad?");
  log(`  ${es.length} parejas (lote, receta admisible) de ${C.lotes.length} lotes. Coeficientes: ${M3.version}.`);
  log(`  Objetivo v3: «${M3.objetivo}».`);

  // --- 1 -----------------------------------------------------------------
  tit("1 · QUÉ PREMIABA EL OBJETIVO v3 · positivos por familia de receta");
  const fams = [...new Set(es.map((e) => familia(e.receta)))].sort();
  const porFam = fams.map((f) => {
    const g = es.filter((e) => familia(e.receta) === f);
    return { familia: f, parejas: g.length, recetas: new Set(g.map((e) => e.receta)).size,
      positivosMenu: media(g.map((e) => e.yMenu)), positivosReap: media(g.map((e) => e.yReap)),
      valorMedio: media(g.map((e) => e.valor)) };
  });
  log("  Familia   parejas  recetas   positivos v3   positivos v4   valor experto medio");
  linea();
  for (const f of porFam)
    log(`  ${f.familia.padEnd(8)}${String(f.parejas).padStart(9)}${String(f.recetas).padStart(9)}`
      + `${pct(f.positivosMenu).padStart(15)}${pct(f.positivosReap).padStart(15)}${f.valorMedio.toFixed(1).padStart(22)}`);
  const apr = porFam.find((f) => f.familia === "APR");
  log("\n  APR = recetas de aprovechamiento (deshidratados, polvos, caldos). Son las que el criterio");
  log(`  experto valora más (valor medio ${apr?.valorMedio.toFixed(1)}), pero NUNCA aparecen en la producción`);
  log("  registrada: con un objetivo que mide presencia en el menú, lo mejor para la merma es por");
  log("  construcción un negativo. Ninguna variable objetivo tomada del libro de producción puede");
  log("  validarlas; es una limitación de los datos, no del algoritmo.");
  J.porFamilia = porFam;

  // --- 2 -----------------------------------------------------------------
  tit("2 · SEÑAL UNIVARIADA · AUC de cada entrada por separado (0,5 = no separa; < 0,5 = al revés)");
  log("  " + "Entrada".padEnd(56) + "AUC v3".padStart(9) + "AUC v4".padStart(9));
  linea();
  const yM = es.map((e) => e.yMenu), yR = es.map((e) => e.yReap);
  const univ = ENTRADAS_APRENDIDAS.map((k) => {
    const x = es.map((e) => e.x[k]);
    return { entrada: k, aucMenu: auc(x, yM), aucReap: auc(x, yR) };
  });
  univ.push({ entrada: "valor" as EntradaAprendida, aucMenu: auc(es.map((e) => e.valor), yM), aucReap: auc(es.map((e) => e.valor), yR) });
  for (const u of univ)
    log("  " + (u.entrada === ("valor" as string) ? "Valor experto (los 7 pesos combinados)" : etiquetaEntrada(u.entrada).etiqueta).slice(0, 55).padEnd(56)
      + f3(u.aucMenu).padStart(9) + f3(u.aucReap).padStart(9));
  log("\n  Con el objetivo v3 solo separan las señales de historial de producción (≈ 0,7). Las");
  log("  entradas que miden el aprovechamiento —cobertura, aporte de merma, valor experto— están");
  log("  por DEBAJO de 0,5: cuanto mejor es una receta para la merma, menos probable es que esté");
  log("  en el menú. El modelo aprendió exactamente eso.");
  J.univariado = univ;

  // --- 3 -----------------------------------------------------------------
  tit("3 · PESO DE CADA ENTRADA EN EL LOGIT DE LA v3 (coeficientes congelados)");
  const terminos = ENTRADAS_V3.map((k) => ({ k, t: es.map((e) => (M3.coeficientes[k] ?? 0) * e.x[k]) }));
  const varTot = terminos.reduce((a, { t }) => a + de(t) ** 2, 0);
  log("  " + "Entrada".padEnd(50) + "coef.".padStart(9) + "coef.×DE".padStart(10) + "varianza".padStart(10));
  linea();
  const pesoLogit = terminos.map(({ k, t }) => ({
    entrada: k, coef: M3.coeficientes[k], coefDE: M3.coeficientes[k] * de(es.map((e) => e.x[k])),
    cuotaVarianza: de(t) ** 2 / varTot,
  })).sort((a, b) => b.cuotaVarianza - a.cuotaVarianza);
  for (const p of pesoLogit)
    log("  " + etiquetaEntrada(p.entrada).etiqueta.slice(0, 49).padEnd(50) + p.coef.toFixed(3).padStart(9)
      + p.coefDE.toFixed(3).padStart(10) + pct(p.cuotaVarianza).padStart(10));
  const cuotaHist = pesoLogit.filter((p) => p.entrada === "frecuenciaMenu" || p.entrada === "recenciaMenu")
    .reduce((a, p) => a + p.cuotaVarianza, 0);
  log(`\n  «varianza» = parte de la variación del logit que procede de cada término (suma 100 %,`);
  log(`  ignorando covarianzas). Las dos señales de historial explican el ${pct(cuotaHist)}.`);
  const cuotaCarga = pesoLogit.find((p) => p.entrada === "cargaArea")!.cuotaVarianza;
  log(`  La carga del área (${pct(cuotaCarga)}) sale POSITIVA, al revés que en el criterio experto`);
  log("  (−0,06): el área más cargada es la que cocina el menú, de modo que también actúa como");
  log(`  indicador de «estar en el menú». Entre las tres suman el ${pct(cuotaHist + cuotaCarga)} del logit.`);
  J.cuotaCargaArea = cuotaCarga;
  J.pesoLogit = pesoLogit; J.cuotaHistorial = cuotaHist;

  // --- 4 -----------------------------------------------------------------
  tit("4 · POR QUÉ COBERTURA Y APORTE DE MERMA SALEN NEGATIVOS");
  const fM = es.map((e) => e.x.frecuenciaMenu);
  const corr = (["cobertura", "aporteMerma", "absorcion", "urgencia"] as const).map((k) => ({
    entrada: k, correlacionConFrecuencia: pearson(es.map((e) => e.x[k]), fM),
    mediaPositivos: media(es.filter((e) => e.yMenu).map((e) => e.x[k])),
    mediaNegativos: media(es.filter((e) => !e.yMenu).map((e) => e.x[k])),
  }));
  log("  " + "Entrada".padEnd(30) + "r con frecuencia".padStart(18) + "media en positivos".padStart(20) + "en negativos".padStart(14));
  linea();
  for (const c of corr)
    log("  " + c.entrada.padEnd(30) + f3(c.correlacionConFrecuencia).padStart(18) + f3(c.mediaPositivos).padStart(20) + f3(c.mediaNegativos).padStart(14));
  log("\n  Las recetas que la merma cubre bien son recetas pequeñas o específicas (aderezos,");
  log("  aprovechamientos) que casi no salen en el menú; los platos del menú (sopas, platos fuertes)");
  log("  tienen muchos ingredientes y la merma cubre poco de ellos. Con un objetivo de «estar en el");
  log("  menú», la regresión aprende a castigar justo lo que el sistema quiere premiar.");
  J.signosNegativos = corr;

  // --- 5 -----------------------------------------------------------------
  tit("5 · EN LA APTITUD P × VALOR, ¿QUIÉN DECIDE EL ORDEN?");
  const rhoP: number[] = [], rhoV: number[] = [];
  for (const g of porLote(es)) {
    if (g.length < 3) continue;
    const apt = g.map(v3Desplegado);
    // Lotes con todas las puntuaciones iguales no tienen orden que medir.
    const a = spearman(apt, g.map(logitV3)), b = spearman(apt, g.map((e) => e.valor));
    if (Number.isFinite(a) && Number.isFinite(b)) { rhoP.push(a); rhoV.push(b); }
  }
  const ps = es.map((e) => 1 / (1 + Math.exp(-logitV3(e))));
  log(`  Probabilidad media P = ${pct(media(ps))} (mediana ${pct([...ps].sort((a, b) => a - b)[Math.floor(ps.length / 2)])}); `
    + `cociente P máx/mín dentro de un lote: hasta ×${(Math.max(...porLote(es).map((g) => {
      const q = g.map((e) => 1 / (1 + Math.exp(-logitV3(e)))); return Math.max(...q) / Math.min(...q);
    }))).toFixed(0)}.`);
  log(`  El valor experto varía como mucho ×${(Math.max(...porLote(es).map((g) => {
    const v = g.map((e) => e.valor).filter((x) => x > 0); return v.length ? Math.max(...v) / Math.min(...v) : 1;
  }))).toFixed(1)} dentro de un lote.`);
  log(`\n  Correlación de rangos (Spearman, media sobre ${rhoP.length} lotes) de la aptitud v3 con:`);
  log(`    P (componente aprendido)   ρ = ${f3(media(rhoP))}`);
  log(`    valor (criterio experto)   ρ = ${f3(media(rhoV))}`);
  log("  Al multiplicar, el factor que varía en órdenes de magnitud (P) decide el orden. Y como P");
  log("  castiga lo que la merma cubre bien (sección 4), la aptitud v3 ordena en sentido CONTRARIO");
  log(`  al criterio de aprovechamiento (ρ = ${f3(media(rhoV))}). Por eso la v4 suma en lugar de`);
  log("  multiplicar, con α ≤ 0,5: el valor experto conserva siempre al menos la mitad del peso.");
  J.dominancia = { spearmanAptitudP: media(rhoP), spearmanAptitudValor: media(rhoV), pMedia: media(ps) };

  // --- 6 -----------------------------------------------------------------
  tit("6 · ¿CUÁNTO SE PARECE LA v3 A LA POPULARIDAD? · periodo de prueba");
  let mismo1 = 0, solape3 = 0, n = 0;
  for (const g of porLote(test)) {
    const top = (s: (e: Ejemplo) => number) => [...g].sort((a, b) => s(b) - s(a) || a.receta.localeCompare(b.receta)).slice(0, 3).map((e) => e.receta);
    const a = top(v3Desplegado), b = top(popularidad);
    mismo1 += a[0] === b[0] ? 1 : 0;
    solape3 += a.filter((r) => b.includes(r)).length / Math.min(3, a.length);
    n++;
  }
  log(`  Misma primera propuesta que la popularidad: ${pct(mismo1 / n)} de los ${n} lotes.`);
  log(`  Solapamiento medio del top-3:              ${pct(solape3 / n)}.`);
  J.coincidencia = { mismaPrimera: mismo1 / n, solapeTop3: solape3 / n, lotes: n };

  log("\n  Ablación con el objetivo v3 (reentrenando sobre ene–abr, AUC en may–jun):");
  const abl: Record<string, number> = {};
  for (const [nom, ent] of [
    ["las 9 entradas de la v3", ENTRADAS_V3],
    ["solo las 2 señales de historial", ["frecuenciaMenu", "recenciaMenu"]],
    ["solo las 7 características (sin historial)", [...CARACTERISTICAS]],
  ] as [string, EntradaAprendida[]][]) {
    const m = entrenar(train, ent);
    abl[nom] = auc(test.map(probDe(m)), test.map((e) => e.y));
    log(`    ${nom.padEnd(46)} AUC ${f3(abl[nom])}`);
  }
  log("  Las dos señales de historial solas rinden casi lo mismo que el modelo completo: lo demás");
  log("  no añadía capacidad predictiva para ESE objetivo.");
  J.ablacion = abl;

  log("\n  Tabla de referencia con el objetivo v3 (la que publicaba la versión anterior):");
  imprimirTabla(evaluar(test, { "Heurística de popularidad (sin ML)": popularidad, "Modelo 3 · P×valor (v3)": v3Desplegado,
    "Modelo 2 · experto (v2.1)": (e) => e.valor }, false));

  tit("CONCLUSIÓN");
  for (const l of [
    "La v3 no estaba mal entrenada: aprendió bien una pregunta que no era la del sistema.",
    "Su objetivo —«la receta salió en el menú en ≤ 48 h»— lo predice casi por completo la",
    `frecuencia con que la receta sale en el menú (${pct(cuotaHist)} de la varianza del logit), y la`,
    "multiplicación P × valor dejaba que esa probabilidad decidiera el orden, hasta el punto",
    `de ordenar en contra del criterio experto (ρ = ${f3(media(rhoV))}). El resultado es una regla de`,
    `popularidad con otro nombre (misma primera propuesta en ${pct(mismo1 / n)} de los lotes).`,
    "",
    "La v4 corrige las tres causas: (1) objetivo de reaprovechamiento —volumen suficiente",
    "dentro de la vida útil—, (2) una señal que depende del lote y no solo de la receta",
    "(absorción histórica) y (3) combinación aditiva con α ≤ 0,5. Su evaluación está en",
    "evidencias/2-evaluacion-modelo/ml/entrenamiento.txt (npm run ml:entrenar).",
  ]) log("  " + l);

  fs.writeFileSync(path.join(dirEv, "diagnostico-v3.txt"), texto.join("\n") + "\n");
  fs.writeFileSync(path.join(dirEv, "diagnostico-v3.json"), JSON.stringify(J, null, 2));
  log("\n  Escrito: evidencias/2-evaluacion-modelo/ml/diagnostico-v3.txt · diagnostico-v3.json\n");
}

principal().catch((e) => { console.error(e); process.exit(1); });
