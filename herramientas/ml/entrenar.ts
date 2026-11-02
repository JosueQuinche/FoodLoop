/**
 * FoodLoop · Entrenamiento y evaluación del componente aprendido (v4)
 *
 *     npm run ml:entrenar                 (sobre ./datos)
 *     npm run ml:entrenar -- ./otra-carpeta
 *
 * Qué hace, en orden:
 *
 *   1. Construye el conjunto supervisado con el objetivo de
 *      REAPROVECHAMIENTO VERIFICABLE (ver `conjunto.ts`).
 *   2. Lo parte por FECHA, no al azar: entrena con enero–abril y evalúa
 *      con mayo–junio. Partir al azar mezclaría días futuros en el
 *      entrenamiento y daría cifras que en operación no se repiten.
 *   3. Elige α —el peso del componente aprendido en la aptitud— por
 *      VALIDACIÓN TEMPORAL INTERNA: entrena con enero–marzo, prueba cada
 *      α ∈ {0; 0,05; …; 0,5} sobre abril y se queda con el de mayor
 *      NDCG@3 (ante empate, el menor: se prefiere el criterio experto).
 *      Mayo–junio no interviene en ninguna elección.
 *   4. Ajusta la regresión logística definitiva con enero–abril.
 *   5. Compara, sobre el MISMO periodo de prueba, siete ordenamientos:
 *        · aleatorio                     suelo de referencia
 *        · heurística de popularidad     la regla simple que igualaba a la v3
 *        · heurística de absorción       regla simple con la señal nueva
 *        · modelo 2 · experto            solo los siete pesos
 *        · modelo 3 · desplegado         P × valor, objetivo «menú», congelado
 *        · modelo 4 · solo ML            la afinidad aprendida a secas
 *        · modelo 4 · híbrido aditivo    (1−α)·valor + α·afinidad, el desplegado
 *   6. Intervalos de confianza por bootstrap pareado, validación con
 *      origen móvil (4 cortes, con α elegido dentro de cada corte),
 *      curva de sensibilidad de α y ablación de entradas.
 *   7. Escribe el modelo en el dominio
 *      (`dominio/src/servicios/motor/modelo-aprendido.ts`) y las
 *      evidencias en `evidencias/ml/`.
 *
 * El modelo que se escribe es EL MISMO que se evaluó, de modo que las
 * métricas publicadas corresponden exactamente a los coeficientes que
 * usa la aplicación.
 */
import fs from "node:fs";
import path from "node:path";
import {
  logLoss, brier, bootstrapDiferencia, ENTRADAS_APRENDIDAS, etiquetaEntrada,
  VERSION_MODELO, ALFA_MAXIMO, UMBRAL_ABSORCION, CARACTERISTICAS, resumirOrdenamiento,
} from "@foodloop/dominio";
import type { EntradaAprendida } from "@foodloop/dominio";
import { construirConjunto, fijarObjetivo, porLote, sumarDias, type Ejemplo } from "./conjunto";
import {
  entrenar, probDe, afinidadDe, hibridoAditivo, v3Desplegado, aleatorio, popularidad,
  absorcionHeuristica, evaluar, metricaPorLote, kgPorLote, listas, imprimirTabla, csv,
  log, linea, tit, f3, pct, salida as textoSalida, quienDecide, media, de, type Ajuste, type Puntuador,
} from "./evaluacion";

const CORTE = "2026-05-01";
const CORTE_INTERNO = "2026-04-01";
const CORTES_CV = ["2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01"];
const PASO_ALFA = 0.05;
const GRADUADA = true;

const rejilla = (max: number) =>
  Array.from({ length: Math.round(max / PASO_ALFA) + 1 }, (_, i) => Math.round(i * PASO_ALFA * 100) / 100);

const mesAnterior = (dia: string) => {
  const d = new Date(`${dia}T12:00:00`);
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 10);
};

/** NDCG@3 medio de un puntuador sobre unos ejemplos. */
const ndcg = (es: Ejemplo[], s: Puntuador) => resumirOrdenamiento(listas(es, s, GRADUADA)).ndcg3;

/**
 * Elige α con validación temporal: entrena con lo anterior a `inicioVal`
 * y evalúa cada α en [inicioVal, finVal). Devuelve la curva completa.
 */
function elegirAlfa(
  es: Ejemplo[], inicioVal: string, finVal: string,
  entradas: readonly EntradaAprendida[] = ENTRADAS_APRENDIDAS,
) {
  const tr = es.filter((e) => e.fecha < inicioVal);
  const va = es.filter((e) => e.fecha >= inicioVal && e.fecha < finVal);
  const m = entrenar(tr, entradas);
  const curva = rejilla(ALFA_MAXIMO).map((a) => ({ alfa: a, ndcg3: ndcg(va, hibridoAditivo(m, a)) }));
  const mejor = curva.reduce((b, c) => (c.ndcg3 > b.ndcg3 + 1e-12 ? c : b));
  return { alfa: mejor.alfa, ndcg3: mejor.ndcg3, curva, lotesValidacion: new Set(va.map((e) => e.lote)).size };
}

/**
 * Conjuntos de entradas candidatos. La señal `absorcionHistorica` es
 * nueva en la v4: que entre o no se decide en validación, igual que α,
 * para no elegirla mirando el periodo de prueba.
 */
const CANDIDATOS_ENTRADAS: [string, readonly EntradaAprendida[]][] = [
  ["10 entradas (con absorción histórica)", ENTRADAS_APRENDIDAS],
  ["9 entradas (las de la v3)", ENTRADAS_APRENDIDAS.filter((k) => k !== "absorcionHistorica")],
];

function contendientes(m: Ajuste, alfa: number): Record<string, Puntuador> {
  return {
    "Aleatorio": aleatorio,
    "Heurística de popularidad (sin ML)": popularidad,
    "Heurística de absorción (sin ML)": absorcionHeuristica,
    "Modelo 2 · experto (v2.1)": (e) => e.valor,
    "Modelo 3 · P×valor, objetivo menú (v3)": v3Desplegado,
    "Modelo 4 · solo ML (afinidad)": afinidadDe(m),
    "Modelo 4 · híbrido aditivo (v4)": hibridoAditivo(m, alfa),
  };
}

async function principal() {
  const carpeta = process.argv[2] ?? "./datos";
  const dirEv = path.resolve("evidencias/ml");
  fs.mkdirSync(dirEv, { recursive: true });

  const t0 = Date.now();
  const C = await construirConjunto(carpeta, "reaprovechamiento");
  const es = C.ejemplos;
  const train = es.filter((e) => e.fecha < CORTE);
  const test = es.filter((e) => e.fecha >= CORTE);
  const rango = (xs: Ejemplo[]) => ({
    desde: xs.reduce((a, e) => (e.fecha < a ? e.fecha : a), "9999"),
    hasta: xs.reduce((a, e) => (e.fecha > a ? e.fecha : a), ""),
  });
  const lotesTr = new Set(train.map((e) => e.lote)).size;
  const lotesTe = new Set(test.map((e) => e.lote)).size;

  tit("FOODLOOP · COMPONENTE DE APRENDIZAJE AUTOMÁTICO · MODELO 4");
  log("  Variable objetivo: REAPROVECHAMIENTO VERIFICABLE. Una producción real de la");
  log(`  receta, entre el día del lote y su vencimiento, habría absorbido ≥ ${pct(UMBRAL_ABSORCION)}`);
  log("  del excedente. Relevancia graduada = fracción del lote absorbible.");
  log();
  log(`  Ejemplos (lote × receta admisible)   ${String(es.length).padStart(7)}   de ${C.lotes.length} lotes`);
  log(`  Entrenamiento ${rango(train).desde} a ${rango(train).hasta}   ${String(train.length).padStart(7)}   ${lotesTr} lotes · ${pct(train.filter((e) => e.y).length / train.length)} positivos`);
  log(`  Prueba        ${rango(test).desde} a ${rango(test).hasta}   ${String(test.length).padStart(7)}   ${lotesTe} lotes · ${pct(test.filter((e) => e.y).length / test.length)} positivos`);
  log(`  (objetivo v3 «menú» sobre los mismos ejemplos: ${pct(es.filter((e) => e.yMenu).length / es.length)} positivos;`
    + ` coinciden en ${pct(es.filter((e) => e.yMenu === e.yReap).length / es.length)} de las filas)`);

  // --- 1 · elección de entradas y de α (solo validación) -----------------
  const candidatos = CANDIDATOS_ENTRADAS.map(([n, ent]) => ({ n, ent, ...elegirAlfa(train, CORTE_INTERNO, CORTE, ent) }));
  const elegido = candidatos.reduce((b, c) => (c.ndcg3 > b.ndcg3 + 1e-12 ? c : b));
  const entradas = elegido.ent;
  const sel = elegido;
  const alfa = sel.alfa;
  tit("SELECCIÓN DE ENTRADAS · validación interna (entrena ene–mar, valida abril)");
  for (const c of candidatos)
    log(`  ${c.n.padEnd(42)} mejor α ${c.alfa.toFixed(2)}   NDCG@3 ${f3(c.ndcg3)}${c === elegido ? "  ← elegido" : ""}`);
  tit(`ELECCIÓN DE α · entrena ${rango(train).desde} a ${sumarDias(CORTE_INTERNO, -1)}, valida abril (${sel.lotesValidacion} lotes)`);
  log("  α      NDCG@3 en validación");
  for (const c of sel.curva)
    log(`  ${c.alfa.toFixed(2)}   ${f3(c.ndcg3)}  ${"█".repeat(Math.max(0, Math.round(c.ndcg3 * 60)))}${c.alfa === alfa ? "  ← elegido" : ""}`);
  log(`\n  α = ${alfa}: el componente aprendido aporta como máximo ${Math.round(alfa * 100)} puntos de 100;`);
  log(`  el criterio experto conserva el ${Math.round((1 - alfa) * 100)} %. Cota de diseño: α ≤ ${ALFA_MAXIMO}.`);

  // --- 2 · ajuste definitivo ---------------------------------------------
  const ajuste = entrenar(train, entradas);
  const coefDe = (k: EntradaAprendida) => {
    const j = ajuste.entradas.indexOf(k);
    return j < 0 ? 0 : ajuste.coeficientes[j];
  };
  tit("COEFICIENTES APRENDIDOS · regresión logística L2 (λ = 1), IRLS");
  log(`  Convergió en ${ajuste.iteraciones} iteraciones · log-loss de entrenamiento ${f3(ajuste.perdida)}`);
  log(`  Rango fijo del logit para la afinidad: [${ajuste.logitMin.toFixed(3)}, ${ajuste.logitMax.toFixed(3)}] (percentiles 1 y 99)`);
  const sd = (k: EntradaAprendida) => {
    const v = train.map((e) => e.x[k]); const m = v.reduce((a, b) => a + b, 0) / v.length;
    return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
  };
  log(`  ${"entrada".padEnd(56)}${"coef.".padStart(9)}${"coef.×DE".padStart(10)}`);
  log(`  ${"intercepto".padEnd(56)}${ajuste.intercepto.toFixed(3).padStart(9)}`);
  ENTRADAS_APRENDIDAS.forEach((k) => {
    const j = ajuste.entradas.indexOf(k);
    const sv = j >= 0 && ajuste.sinVariacion.includes(j);
    log(`  ${etiquetaEntrada(k).etiqueta.slice(0, 55).padEnd(56)}${coefDe(k).toFixed(3).padStart(9)}`
      + (coefDe(k) * sd(k)).toFixed(3).padStart(10)
      + (j < 0 ? "   excluida en validación" : sv ? "   sin variación: no estimable" : ""));
  });
  log("  coef.×DE: efecto de una desviación típica de la entrada, comparable entre entradas.");

  // --- 3 · comparación en prueba ------------------------------------------
  const S = contendientes(ajuste, alfa);
  const filas = evaluar(test, S, GRADUADA);
  tit(`COMPARACIÓN EN PRUEBA · ${rango(test).desde} a ${rango(test).hasta} · ${lotesTe} lotes · objetivo v4`);
  imprimirTabla(filas);
  log();
  log(`  Lotes con al menos una receta reaprovechable: ${filas[0].listasEvaluables} de ${filas[0].listas}.`);
  log("  HR, NDCG (graduado), MRR se promedian sobre esos lotes. «kg» = kilos reaprovechables");
  log("  de la PRIMERA propuesta, sumados en todos los lotes. APR@1 = primeras propuestas que");
  log("  son recetas de aprovechamiento (deshidratados, polvos…), sin producción registrada.");
  const P = probDe(ajuste);
  const ps = test.map(P), ys = test.map((e) => e.y);
  const base = ys.reduce<number>((a, b) => a + b, 0) / ys.length;
  const calib = { logloss: logLoss(ps, ys), brier: brier(ps, ys),
    loglossBase: logLoss(ps.map(() => base), ys), brierBase: brier(ps.map(() => base), ys) };
  log(`\n  Calibración de la probabilidad: log-loss ${f3(calib.logloss)} · Brier ${f3(calib.brier)}`);
  log(`  (siempre la tasa base: log-loss ${f3(calib.loglossBase)} · Brier ${f3(calib.brierBase)})`);

  // ¿Quién decide el orden? Contraste directo con el diagnóstico de la v3.
  const decideV4 = quienDecide(es, S["Modelo 4 · híbrido aditivo (v4)"], {
    afinidad: afinidadDe(ajuste), valor: (e) => e.valor });
  const decideV3 = quienDecide(es, v3Desplegado, { P: (e) => v3Desplegado(e) / Math.max(e.valor, 1e-9), valor: (e) => e.valor });
  log("\n  ¿Quién decide el orden? Spearman medio por lote entre la aptitud y cada componente:");
  log(`    v3 (P × valor)        con P ${f3(decideV3.P)}   con el valor experto ${f3(decideV3.valor)}`);
  log(`    v4 (aditivo, α=${alfa})  con la afinidad ${f3(decideV4.afinidad)}   con el valor experto ${f3(decideV4.valor)}`);
  // Influencia efectiva: cuánto varía, DENTRO de cada lote, cada parte
  // de la aptitud. α es el peso nominal; esto es lo que de verdad mueve
  // el orden.
  const afV4 = afinidadDe(ajuste);
  const sdE: number[] = [], sdA: number[] = [];
  for (const g of porLote(es)) {
    if (g.length < 3) continue;
    sdE.push(de(g.map((e) => (1 - alfa) * e.valor)));
    sdA.push(de(g.map((e) => alfa * 100 * afV4(e))));
  }
  const infE = media(sdE), infA = media(sdA);
  const influencia = { pesoNominalExperto: 1 - alfa, pesoNominalAprendido: alfa,
    dispersionExperto: infE, dispersionAprendido: infA, cuotaEfectivaExperto: infE / (infE + infA) };
  log(`\n  Influencia efectiva en la v4 (desviación típica media, dentro de cada lote, de los`);
  log(`  puntos que aporta cada parte): experto ${infE.toFixed(1)} pts · aprendido ${infA.toFixed(1)} pts.`);
  log(`  Peso nominal ${Math.round((1 - alfa) * 100)} / ${Math.round(alfa * 100)}; influencia efectiva ${pct(influencia.cuotaEfectivaExperto)} / ${pct(1 - influencia.cuotaEfectivaExperto)}.`);
  log("  La v4 deja de invertir el criterio experto con la fuerza de la v3, pero el orden lo");
  log("  marca sobre todo la afinidad aprendida: entre las recetas de un mismo lote varía más que");
  log("  el valor. Que el histórico no respalde el orden experto es un hallazgo, no un error:");
  log("  el criterio experto prefiere recetas (deshidratados, polvos) que la cocina no produce.");

  // Continuidad: los mismos contendientes medidos con el objetivo v3.
  fijarObjetivo(test, "menu");
  const filasMenu = evaluar(test, S, false);
  fijarObjetivo(test, "reaprovechamiento");
  tit("LOS MISMOS MODELOS MEDIDOS CON EL OBJETIVO ANTERIOR (v3 · «la receta salió en el menú en ≤ 48 h»)");
  imprimirTabla(filasMenu);
  log("  Con el objetivo anterior gana quien imita el menú: por eso la v3 empataba con la");
  log("  popularidad. Con el objetivo v4 importa además el volumen y la vida útil del lote.");

  // --- 4 · significación ----------------------------------------------------
  const v4 = S["Modelo 4 · híbrido aditivo (v4)"];
  tit("¿LA DIFERENCIA ES REAL? · bootstrap pareado por lote, 2 000 remuestreos, IC 95 %");
  const sig: Record<string, unknown>[] = [];
  for (const [nombre, ref] of [
    ["v4 − v3 desplegado", S["Modelo 3 · P×valor, objetivo menú (v3)"]],
    ["v4 − popularidad", S["Heurística de popularidad (sin ML)"]],
    ["v4 − absorción (sin ML)", S["Heurística de absorción (sin ML)"]],
    ["v4 − experto v2", S["Modelo 2 · experto (v2.1)"]],
  ] as const) {
    for (const k of ["hr1", "hr3", "ndcg3"] as const) {
      const d = bootstrapDiferencia(metricaPorLote(test, ref, k, GRADUADA), metricaPorLote(test, v4, k, GRADUADA));
      const veredicto = d.inf > 0 ? "significativa a favor" : d.sup < 0 ? "significativa en contra" : "no significativa";
      log(`  ${nombre.padEnd(26)} ${k.toUpperCase().padEnd(6)} Δ = ${(d.media >= 0 ? "+" : "") + f3(d.media)}`
        + `   IC 95 % [${f3(d.inf)}, ${f3(d.sup)}]   ${veredicto}`);
      sig.push({ comparacion: nombre, metrica: k, diferencia: d.media, ic_inf: d.inf, ic_sup: d.sup, veredicto });
    }
    const d = bootstrapDiferencia(kgPorLote(test, ref, GRADUADA), kgPorLote(test, v4, GRADUADA));
    const veredicto = d.inf > 0 ? "significativa a favor" : d.sup < 0 ? "significativa en contra" : "no significativa";
    log(`  ${nombre.padEnd(26)} ${"kg/lote".padEnd(6)} Δ = ${(d.media >= 0 ? "+" : "") + f3(d.media)}`
      + `   IC 95 % [${f3(d.inf)}, ${f3(d.sup)}]   ${veredicto}`);
    sig.push({ comparacion: nombre, metrica: "kg_por_lote", diferencia: d.media, ic_inf: d.inf, ic_sup: d.sup, veredicto });
  }

  // --- 5 · validación con origen móvil --------------------------------------
  tit("VALIDACIÓN TEMPORAL · origen móvil, 4 cortes · α elegido dentro de cada corte");
  const cv: Record<string, unknown>[] = [];
  for (const c of CORTES_CV) {
    const fin = CORTES_CV[CORTES_CV.indexOf(c) + 1] ?? "2026-07-01";
    const tr = es.filter((e) => e.fecha < c);
    const te = es.filter((e) => e.fecha >= c && e.fecha < fin);
    const a = elegirAlfa(tr, mesAnterior(c), c, entradas).alfa;
    const m = entrenar(tr, entradas);
    for (const r of evaluar(te, contendientes(m, a), GRADUADA))
      cv.push({ corte: c, alfa: a, modelo: r.modelo, hr1: r.hr1, hr3: r.hr3, ndcg3: r.ndcg3, auc: r.auc, kg: r.kgEjecutables });
  }
  log("  α por corte: " + CORTES_CV.map((c) => `${c.slice(0, 7)} → ${cv.find((r) => r.corte === c)!.alfa}`).join(" · "));
  const modelos = [...new Set(cv.map((r) => r.modelo as string))];
  const ms = (xs: number[]) => {
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return [m, Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1))];
  };
  log("  " + "Modelo".padEnd(40) + ["HR@1", "NDCG@3", "AUC", "kg/mes"].map((h) => h.padStart(16)).join(""));
  linea();
  const cvResumen: Record<string, unknown>[] = [];
  for (const mod of modelos) {
    const rs = cv.filter((r) => r.modelo === mod);
    const cols = (["hr1", "ndcg3", "auc", "kg"] as const).map((k) => ms(rs.map((r) => r[k] as number)));
    log("  " + mod.slice(0, 39).padEnd(40) + cols.map(([m, s]) =>
      `${m.toFixed(3)} ± ${s.toFixed(3)}`.padStart(16)).join(""));
    cvResumen.push({ modelo: mod, hr1: cols[0][0], hr1_de: cols[0][1], ndcg3: cols[1][0], ndcg3_de: cols[1][1], auc: cols[2][0], auc_de: cols[2][1], kg_mes: cols[3][0], kg_mes_de: cols[3][1] });
  }
  const ganaCortes = CORTES_CV.filter((c) => {
    const n = (mod: string) => cv.find((r) => r.corte === c && r.modelo === mod)!.ndcg3 as number;
    return n("Modelo 4 · híbrido aditivo (v4)") > n("Heurística de popularidad (sin ML)");
  }).length;
  log(`\n  El híbrido v4 supera en NDCG@3 a la popularidad en ${ganaCortes} de ${CORTES_CV.length} cortes.`);

  // --- 6 · sensibilidad a α (descriptiva, sobre prueba) ---------------------
  tit("SENSIBILIDAD A α · sobre el periodo de prueba (descriptiva: α NO se elige aquí)");
  const curvaPrueba = rejilla(1).map((a) => {
    const s = hibridoAditivo(ajuste, a);
    const r = resumirOrdenamiento(listas(test, s, GRADUADA));
    const prim = porLote(test).map((g) => [...g].sort((x, y) => s(y) - s(x) || x.receta.localeCompare(y.receta))[0]);
    return { alfa: a, hr1: r.hr1, ndcg3: r.ndcg3, kg: r.kgEjecutables,
      apr1: prim.filter((e) => e.receta.startsWith("APR")).length / prim.length };
  });
  log("  α      HR@1   NDCG@3      kg   APR@1");
  for (const c of curvaPrueba)
    log(`  ${c.alfa.toFixed(2)}  ${f3(c.hr1)}   ${f3(c.ndcg3)}  ${c.kg.toFixed(1).padStart(6)}  ${pct(c.apr1).padStart(6)}`
      + (c.alfa === alfa ? "  ← desplegado" : c.alfa > ALFA_MAXIMO ? "  (fuera de la cota de diseño)" : ""));

  // --- 7 · ablación ---------------------------------------------------------
  tit("ABLACIÓN · qué aporta cada grupo de entradas (mismo α, mismo periodo de prueba)");
  const sinSenal = (q: EntradaAprendida[]) => ENTRADAS_APRENDIDAS.filter((k) => !q.includes(k));
  const variantes: [string, readonly EntradaAprendida[]][] = [
    ["Las 10 entradas (desplegado)", ENTRADAS_APRENDIDAS],
    ["Sin absorción histórica (las 9 de la v3)", sinSenal(["absorcionHistorica"])],
    ["Solo las 7 características (sin historial)", [...CARACTERISTICAS]],
    ["Solo las 3 señales de operación", ["frecuenciaMenu", "recenciaMenu", "absorcionHistorica"]],
  ];
  const ablacion: Record<string, unknown>[] = [];
  log("  " + "Entradas".padEnd(46) + "AUC (P)".padStart(10) + "NDCG@3 híbrido".padStart(16) + "kg".padStart(8));
  linea();
  for (const [n, ent] of variantes) {
    const m = entrenar(train, ent);
    const [r] = evaluar(test, { [n]: probDe(m) }, GRADUADA);
    const h = resumirOrdenamiento(listas(test, hibridoAditivo(m, alfa), GRADUADA));
    log("  " + n.padEnd(46) + f3(r.auc).padStart(10) + f3(h.ndcg3).padStart(16) + h.kgEjecutables.toFixed(1).padStart(8));
    ablacion.push({ entradas: n, auc: r.auc, ndcg3_hibrido: h.ndcg3, kg_hibrido: h.kgEjecutables });
  }

  // --- 8 · impacto ----------------------------------------------------------
  tit("IMPACTO OPERATIVO EN EL PERIODO DE PRUEBA");
  const lotesPrueba = [...new Set(test.map((e) => e.lote))];
  const kgTotal = lotesPrueba.reduce((a, l) => a + (C.kgLote.get(l) ?? 0), 0);
  const valorTotal = lotesPrueba.reduce((a, l) => a + (C.valorLote.get(l) ?? 0), 0);
  log(`  Merma generada en el periodo: ${kgTotal.toFixed(1)} kg · valor $ ${valorTotal.toFixed(2)}`);
  log("  Procedimiento actual registrado: ninguna decisión de reaprovechamiento ejecutada");
  log("  («No autorizada» en las 1 577 filas) → 0 kg.\n");
  const impacto: Record<string, unknown>[] = [{ modelo: "Procedimiento actual (registrado)", kg: 0, pctKg: 0 }];
  for (const f of filas) {
    impacto.push({ modelo: f.modelo, kg: f.kgEjecutables, pctKg: f.kgEjecutables / kgTotal });
    log(`  ${f.modelo.slice(0, 44).padEnd(45)} ${f.kgEjecutables.toFixed(1).padStart(7)} kg   ${pct(f.kgEjecutables / kgTotal).padStart(7)} de la merma`);
  }
  // Dónde se gana o se pierde frente a la popularidad, por ingrediente.
  const kgV4 = kgPorLote(test, S["Modelo 4 · híbrido aditivo (v4)"], GRADUADA);
  const kgPop = kgPorLote(test, S["Heurística de popularidad (sin ML)"], GRADUADA);
  const ingLote = porLote(test).map((g) => g[0].ingrediente);
  const porIng = new Map<string, number>();
  ingLote.forEach((ing, i) => porIng.set(ing, (porIng.get(ing) ?? 0) + kgV4[i] - kgPop[i]));
  const difIng = [...porIng].sort((a, b) => a[1] - b[1]).map(([ingrediente, dif]) => ({ ingrediente, dif }));
  log("\n  Diferencia de kg v4 − popularidad, por ingrediente del lote:");
  for (const d of difIng) if (Math.abs(d.dif) >= 0.05)
    log(`    ${d.ingrediente.padEnd(24)} ${((d.dif >= 0 ? "+" : "") + d.dif.toFixed(1)).padStart(7)} kg`);
  log(`    ${"total".padEnd(24)} ${(difIng.reduce((a, d) => a + d.dif, 0)).toFixed(1).padStart(7)} kg`);

  log("\n  Kilos reaprovechables de la primera propuesta: fracción del lote que la mayor");
  log("  producción real dentro de su vida útil habría absorbido. Cota conservadora.");

  // --- escritura ------------------------------------------------------------
  const hib = filas.find((f) => f.modelo.includes("híbrido"))!;
  const solo = filas.find((f) => f.modelo.includes("solo ML"))!;
  const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
  const r4 = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]));
  const coef = Object.fromEntries(ENTRADAS_APRENDIDAS.map((k) => [k, r6(coefDe(k))])) as Record<EntradaAprendida, number>;
  const hoy = new Date().toISOString().slice(0, 10);
  const modelo = {
    version: `${VERSION_MODELO}+${hoy}`,
    algoritmo: "Regresión logística L2 (IRLS)",
    objetivo: `una producción real de la receta, dentro de la vida útil del lote, habría absorbido ≥ ${Math.round(UMBRAL_ABSORCION * 100)} % del excedente`,
    objetivoCodigo: "reaprovechamiento",
    combinacion: "aditiva",
    alfa,
    normalizacion: { logitMin: r6(ajuste.logitMin), logitMax: r6(ajuste.logitMax) },
    entrenadoEn: hoy,
    periodoEntrenamiento: rango(train),
    periodoPrueba: rango(test),
    ejemplos: train.length,
    positivos: train.filter((e) => e.y).length,
    lambda: 1,
    intercepto: r6(ajuste.intercepto),
    coeficientes: coef,
    sinVariacion: [
      ...ajuste.sinVariacion.map((j) => ajuste.entradas[j]),
      ...ENTRADAS_APRENDIDAS.filter((k) => !ajuste.entradas.includes(k)),
    ],
    metricasPrueba: r4({
      hr1: hib.hr1, hr3: hib.hr3, ndcg3: hib.ndcg3, mrr: hib.mrr,
      aucAfinidad: solo.auc, apAfinidad: solo.ap,
      logloss: calib.logloss, brier: calib.brier, kgReaprovechables: hib.kgEjecutables,
    }),
  };
  const destino = path.resolve("dominio/src/servicios/motor/modelo-aprendido.ts");
  fs.writeFileSync(destino, `/**
 * FoodLoop · Modelo aprendido
 *
 * ARCHIVO GENERADO por \`npm run ml:entrenar\`. No editar a mano: se
 * reescribe en cada entrenamiento con los coeficientes estimados, el
 * peso α elegido por validación temporal y las métricas sobre el
 * periodo de prueba, que el modelo no vio.
 *
 * Coeficientes en log-odds por unidad de cada entrada (todas en [0,1]).
 * Positivo: acerca la propuesta a un reaprovechamiento real. Negativo:
 * la aleja. Un coeficiente en cero con la entrada en \`sinVariacion\`
 * significa que los datos no permiten estimarlo, no que no importe.
 *
 *     afinidad = recorte((logit − logitMin) / (logitMax − logitMin), 0, 1)
 *     aptitud  = (1 − alfa) · valor + alfa · 100 · afinidad
 */
import type { ModeloAprendido } from "./pesos";

export const MODELO_APRENDIDO: ModeloAprendido = ${JSON.stringify(modelo, null, 2)};
`);

  fs.writeFileSync(path.join(dirEv, "dataset.csv"), csv(es.map((e) => ({
    lote: e.lote, fecha: e.fecha, particion: e.fecha < CORTE ? "entrenamiento" : "prueba",
    ingrediente: e.ingrediente, receta: e.receta,
    ...e.x, valor: e.valor, kg: e.kg, kg_lote: e.kgLote, ganancia: e.ganancia,
    y_menu: e.yMenu, y_reap: e.yReap, y: e.y,
  }))));
  const filaCsv = (f: typeof filas[number]) => ({
    modelo: f.modelo, hr1: f.hr1, hr3: f.hr3, p3: f.p3, ndcg3: f.ndcg3, mrr: f.mrr, map: f.map,
    auc: f.auc, ap: f.ap, kg: f.kgEjecutables, primeras_apr: f.apr1, recetas_distintas_top1: f.distintas1,
  });
  fs.writeFileSync(path.join(dirEv, "comparacion.csv"), csv(filas.map(filaCsv)));
  fs.writeFileSync(path.join(dirEv, "comparacion-objetivo-menu.csv"), csv(filasMenu.map(filaCsv)));
  fs.writeFileSync(path.join(dirEv, "seleccion-alfa.csv"), csv(sel.curva));
  fs.writeFileSync(path.join(dirEv, "sensibilidad-alfa.csv"), csv(curvaPrueba));
  fs.writeFileSync(path.join(dirEv, "ablacion.csv"), csv(ablacion));
  fs.writeFileSync(path.join(dirEv, "validacion-temporal.csv"), csv(cv));
  fs.writeFileSync(path.join(dirEv, "validacion-temporal-resumen.csv"), csv(cvResumen));
  fs.writeFileSync(path.join(dirEv, "significacion.csv"), csv(sig));
  fs.writeFileSync(path.join(dirEv, "impacto.csv"), csv(impacto));
  fs.writeFileSync(path.join(dirEv, "coeficientes.csv"), csv([
    { entrada: "intercepto", etiqueta: "intercepto", coeficiente: ajuste.intercepto, coef_x_de: 0 },
    ...ENTRADAS_APRENDIDAS.map((k) => ({ entrada: k, etiqueta: etiquetaEntrada(k).etiqueta, coeficiente: coefDe(k), coef_x_de: coefDe(k) * sd(k) })),
  ]));
  fs.writeFileSync(path.join(dirEv, "resumen.json"), JSON.stringify({
    modelo,
    conjunto: { ejemplos: es.length, lotes: C.lotes.length, entrenamiento: train.length, prueba: test.length, lotesEntrenamiento: lotesTr, lotesPrueba: lotesTe, positivosPrueba: test.filter((e) => e.y).length },
    seleccionEntradas: candidatos.map((c) => ({ entradas: c.n, alfa: c.alfa, ndcg3: c.ndcg3 })),
    seleccionAlfa: { alfa: sel.alfa, curva: sel.curva, lotesValidacion: sel.lotesValidacion }, comparacion: filas, comparacionObjetivoMenu: filasMenu,
    validacionTemporal: cvResumen, significacion: sig, sensibilidadAlfa: curvaPrueba,
    ablacion, impacto, calibracion: calib, quienDecide: { v3: decideV3, v4: decideV4 }, influencia, diferenciaKgPorIngrediente: difIng,
  }, null, 2));

  tit("ESCRITO");
  log(`  ${path.relative(process.cwd(), destino)}   modelo que usa la aplicación`);
  log("  evidencias/ml/entrenamiento.txt                 esta salida, íntegra");
  log("  evidencias/ml/*.csv · resumen.json              tablas de cada sección");
  log(`\n  ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
  fs.writeFileSync(path.join(dirEv, "entrenamiento.txt"), textoSalida.join("\n") + "\n");
}

principal().catch((e) => { console.error(e); process.exit(1); });
