/**
 * FoodLoop · Utilidades de evaluación compartidas por `entrenar.ts` y
 * `diagnostico.ts`: ajuste, normalización del logit, puntuadores,
 * métricas por lote, tablas y CSV. Tenerlas en un solo sitio garantiza
 * que el diagnóstico y el entrenamiento miden exactamente igual.
 */
import {
  ajustarLogistica, sigmoide, logit, auc, precisionMedia,
  resumirOrdenamiento, metricasLista, azarSemilla, ENTRADAS_APRENDIDAS,
  MODELO_V3_REFERENCIA, ALFA_MAXIMO,
} from "@foodloop/dominio";
import type { ItemLista, ResumenOrdenamiento, EntradaAprendida } from "@foodloop/dominio";
import { porLote, type Ejemplo } from "./conjunto";

export const LAMBDA = 1;

export interface Ajuste {
  entradas: readonly EntradaAprendida[];
  intercepto: number;
  coeficientes: number[];
  sinVariacion: number[];
  iteraciones: number;
  perdida: number;
  /** Percentiles 1 y 99 del logit en el entrenamiento. */
  logitMin: number;
  logitMax: number;
}

export type Puntuador = (e: Ejemplo) => number;

export const fila = (e: Ejemplo, ent: readonly EntradaAprendida[]) => ent.map((k) => e.x[k]);

export function percentil(xs: number[], q: number): number {
  const o = [...xs].sort((a, b) => a - b);
  if (!o.length) return NaN;
  const i = (o.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return o[lo] + (o[hi] - o[lo]) * (i - lo);
}

/** Ajusta la regresión logística y fija el rango de normalización. */
export function entrenar(
  es: Ejemplo[], entradas: readonly EntradaAprendida[] = ENTRADAS_APRENDIDAS,
): Ajuste {
  const X = es.map((e) => fila(e, entradas));
  const m = ajustarLogistica(X, es.map((e) => e.y), { lambda: LAMBDA });
  const zs = X.map((x) => logit(x, m.intercepto, m.coeficientes));
  return {
    entradas, intercepto: m.intercepto, coeficientes: m.coeficientes,
    sinVariacion: m.sinVariacion, iteraciones: m.iteraciones, perdida: m.perdida,
    logitMin: percentil(zs, 0.01), logitMax: percentil(zs, 0.99),
  };
}

export const logitDe = (m: Ajuste) => (e: Ejemplo) =>
  logit(fila(e, m.entradas), m.intercepto, m.coeficientes);
export const probDe = (m: Ajuste) => { const z = logitDe(m); return (e: Ejemplo) => sigmoide(z(e)); };
export const afinidadDe = (m: Ajuste) => {
  const z = logitDe(m);
  const ancho = m.logitMax - m.logitMin;
  return (e: Ejemplo) => Math.max(0, Math.min(1, (z(e) - m.logitMin) / ancho));
};

/**
 * La aptitud v4 exactamente como la calcula la etapa 4 del motor,
 * incluido el redondeo a un decimal (que puede producir empates).
 */
export const hibridoAditivo = (m: Ajuste, alfa: number): Puntuador => {
  const af = afinidadDe(m);
  return (e) => Math.round(((1 - alfa) * e.valor + alfa * 100 * af(e)) * 10) / 10;
};

/** La aptitud v3 desplegada: P × valor con los coeficientes congelados. */
export const v3Desplegado: Puntuador = (e) => {
  const M = MODELO_V3_REFERENCIA;
  let z = M.intercepto;
  for (const k of ENTRADAS_APRENDIDAS) z += (M.coeficientes[k] ?? 0) * e.x[k];
  return Math.round(sigmoide(z) * e.valor * 10) / 10;
};

/** Semilla por fila: el aleatorio no depende del orden de recorrido. */
export const aleatorio: Puntuador = (e) => azarSemilla(
  [...`${e.lote}|${e.receta}`].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7))();

export const popularidad: Puntuador = (e) => e.x.frecuenciaMenu + 1e-3 * e.x.recenciaMenu;
/** Heurística sin aprendizaje con la señal nueva: la referencia más dura. */
export const absorcionHeuristica: Puntuador = (e) =>
  e.x.absorcionHistorica + 1e-3 * e.x.frecuenciaMenu + 1e-6 * e.x.recenciaMenu;

/** Listas por lote. Con `graduada`, NDCG con ganancia y kg reaprovechables. */
export const listas = (es: Ejemplo[], s: Puntuador, graduada: boolean): ItemLista[][] =>
  porLote(es).map((g) => g.map((e) => ({
    puntuacion: s(e), relevante: e.y, clave: e.receta,
    ...(graduada
      ? { ganancia: e.ganancia, kg: e.ganancia * e.kgLote }
      : { kg: e.kg }),
  })));

export interface Fila extends ResumenOrdenamiento {
  modelo: string; auc: number; ap: number;
  /** Proporción de primeras propuestas que son recetas de aprovechamiento (APR). */
  apr1: number;
  /** Recetas distintas en primera posición: variedad de lo recomendado. */
  distintas1: number;
}

export function evaluar(
  es: Ejemplo[], puntuadores: Record<string, Puntuador>, graduada: boolean,
): Fila[] {
  const ys = es.map((e) => e.y);
  return Object.entries(puntuadores).map(([modelo, s]) => {
    const sc = es.map(s);
    const primeras = porLote(es).map((g) =>
      [...g].sort((a, b) => s(b) - s(a) || a.receta.localeCompare(b.receta))[0]);
    return {
      modelo, ...resumirOrdenamiento(listas(es, s, graduada)),
      auc: auc(sc, ys), ap: precisionMedia(sc, ys),
      apr1: primeras.filter((e) => e.receta.startsWith("APR")).length / primeras.length,
      distintas1: new Set(primeras.map((e) => e.receta)).size,
    };
  });
}

/** Métrica por lote (solo lotes evaluables), para el bootstrap pareado. */
export function metricaPorLote(
  es: Ejemplo[], s: Puntuador, k: "hr1" | "hr3" | "ndcg3", graduada: boolean,
): number[] {
  return listas(es, s, graduada).map(metricasLista)
    .filter((m): m is Extract<typeof m, { hr1: number }> => "hr1" in m).map((m) => m[k]);
}

/** Kilos por lote de la primera propuesta (todos los lotes). */
export function kgPorLote(es: Ejemplo[], s: Puntuador, graduada: boolean): number[] {
  return listas(es, s, graduada).map((l) => metricasLista(l).kgPrimera);
}

export const media = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
export const de = (xs: number[]) => { const m = media(xs); return Math.sqrt(media(xs.map((x) => (x - m) ** 2))); };
export const pearson = (a: number[], b: number[]) => {
  const ma = media(a), mb = media(b);
  let s = 0, sa = 0, sb = 0;
  for (let i = 0; i < a.length; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; }
  return sa && sb ? s / Math.sqrt(sa * sb) : NaN;
};
export const rangos = (xs: number[]) => {
  const idx = xs.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < idx.length;) {
    let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let t = i; t <= j; t++) r[idx[t][1]] = (i + j) / 2;
    i = j + 1;
  }
  return r;
};
export const spearman = (a: number[], b: number[]) => pearson(rangos(a), rangos(b));

/**
 * Correlación de rangos media, por lote, entre la aptitud y cada uno de
 * sus componentes. Dice qué componente decide de verdad el orden.
 */
export function quienDecide(
  es: Ejemplo[], aptitud: Puntuador, componentes: Record<string, Puntuador>,
): Record<string, number> {
  const acum: Record<string, number[]> = Object.fromEntries(Object.keys(componentes).map((k) => [k, []]));
  for (const g of porLote(es)) {
    if (g.length < 3) continue;
    const a = g.map(aptitud);
    const rs = Object.entries(componentes).map(([k, c]) => [k, spearman(a, g.map(c))] as const);
    if (rs.every(([, r]) => Number.isFinite(r))) for (const [k, r] of rs) acum[k].push(r);
  }
  return Object.fromEntries(Object.entries(acum).map(([k, v]) => [k, media(v)]));
}

// --- elección de α por validación temporal (compartida con la evaluación) ---

export const PASO_ALFA = 0.05;
export const GRADUADA = true;

export const rejilla = (max: number) =>
  Array.from({ length: Math.round(max / PASO_ALFA) + 1 }, (_, i) => Math.round(i * PASO_ALFA * 100) / 100);

export const mesAnterior = (dia: string) => {
  const d = new Date(`${dia}T12:00:00`);
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 10);
};

/** NDCG@3 medio (relevancia graduada) de un puntuador sobre unos ejemplos. */
export const ndcg = (es: Ejemplo[], s: Puntuador) => resumirOrdenamiento(listas(es, s, GRADUADA)).ndcg3;

/**
 * Elige α con validación temporal: entrena con lo anterior a `inicioVal`
 * y evalúa cada α en [inicioVal, finVal). Devuelve la curva completa.
 */
export function elegirAlfa(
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

// --- presentación ---------------------------------------------------------

export const A = 86;
export const salida: string[] = [];
export const log = (s = "") => { console.log(s); salida.push(s); };
export const linea = (c = "─") => log("  " + c.repeat(A));
export const tit = (s: string) => { log(`\n  ${s}`); linea("═"); };
export const f3 = (n: number) => (Number.isFinite(n) ? n.toFixed(3) : "—");
export const pct = (n: number) => (Number.isFinite(n) ? `${(100 * n).toFixed(1)} %` : "—");

export function imprimirTabla(filas: Fila[]) {
  log("  " + "Modelo".padEnd(40) + ["HR@1", "HR@3", "NDCG@3", "MRR", "AUC"]
    .map((h) => h.padStart(8)).join("") + "kg".padStart(8) + "APR@1".padStart(8));
  linea();
  for (const r of filas)
    log("  " + r.modelo.slice(0, 39).padEnd(40)
      + [r.hr1, r.hr3, r.ndcg3, r.mrr, r.auc].map((v) => f3(v).padStart(8)).join("")
      + r.kgEjecutables.toFixed(1).padStart(8) + pct(r.apr1).padStart(8));
}

export const csv = (filas: Record<string, unknown>[]) => {
  if (!filas.length) return "";
  const cab = Object.keys(filas[0]);
  return [cab.join(","), ...filas.map((f) => cab.map((c) => {
    const v = f[c];
    return typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(6))
      : `"${String(v ?? "").replace(/"/g, '""')}"`;
  }).join(","))].join("\n") + "\n";
};
