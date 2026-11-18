/**
 * FoodLoop · Evaluación experimental unificada (Punto 4)
 *
 *     npm run evaluacion               (completa, ≈ 4–6 min)
 *     npm run evaluacion -- --rapido   (sin tiempos HTTP y con menos remuestreos)
 *
 * Una sola ejecución, reproducible, que compara los cuatro contendientes
 * que pide la propuesta —motor experto, modelo híbrido corregido,
 * referencias y motor optimizado— y mide lo que antes no se medía:
 * sensibilidad, estabilidad y tiempos de respuesta. NO reentrena ni
 * sobrescribe el modelo: evalúa exactamente el que está desplegado.
 *
 *   A · ORDENAMIENTO POR LOTE (prueba mayo–junio, que el modelo no vio)
 *       aleatorio, popularidad, absorción, experto v2, v3, v4 solo ML,
 *       v4 híbrido. HR@1, HR@3, NDCG@3, MRR, AUC, kg reaprovechables,
 *       con IC 95 % por bootstrap y diferencias pareadas frente al v4.
 *
 *   B · APROVECHAMIENTO POTENCIAL DEL DÍA (con capacidad)
 *       Cada método de ordenamiento se convierte en un plan del día con
 *       el MISMO procedimiento (lote a lote, 120 min por área, mismas
 *       reglas), y se compara con el motor optimizado (programación
 *       entera). Así los cuatro contendientes resuelven la misma tarea.
 *
 *   C · SENSIBILIDAD a los pesos: uno a uno (±5 %…±50 %) y conjunta
 *       (Monte Carlo), del orden y de las métricas; también para α.
 *
 *   D · ESTABILIDAD: temporal (origen móvil), del modelo aprendido ante
 *       remuestreo del entrenamiento (bootstrap por lote) y determinismo.
 *
 *   E · TIEMPOS DE RESPUESTA: del dominio y de extremo a extremo por HTTP.
 *
 * Todo se escribe en evidencias/4-analisis-resultados/evaluacion/, con una huella SHA-256 de
 * los datos y del modelo evaluados para que cualquiera compruebe que
 * reproduce lo mismo.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import {
  LotesMongo, CatalogoMongo, CargasMongo,
} from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import {
  ENTRADAS_APRENDIDAS, MODELO_APRENDIDO, MODELO_V3_REFERENCIA, PESOS, CARACTERISTICAS, PARAMETROS,
  VERSION_MODELO, ejecutarModelo, planOptimo, planLoteALote, planSeleccionConjunta, verificarPlan,
  analizarLaboratorio, kgAbsorbibles, diaLocal, sigmoide, azarSemilla, bootstrapDiferencia,
  ajustarLogistica, metricasLista,
} from "@foodloop/dominio";
import type {
  EntradaAprendida, Caracteristica, Lote, ItemCatalogo, PlanDia, OpcionesPlan, SalidaModelo,
} from "@foodloop/dominio";
import { construirConjunto, porLote, type Ejemplo } from "../ml/conjunto";
import {
  afinidadDe, hibridoAditivo, v3Desplegado, aleatorio, popularidad, absorcionHeuristica,
  evaluar, metricaPorLote, kgPorLote, listas, entrenar, elegirAlfa, mesAnterior, ndcg, GRADUADA,
  csv, log, linea, tit, f3, pct, salida as texto, media, de, type Ajuste, type Puntuador,
} from "../ml/evaluacion";
import { generarInforme } from "./informe-html";

const CORTE = "2026-05-01";
const CORTES_CV = ["2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01"];
const CAPACIDAD = 120;
const RAPIDO = process.argv.includes("--rapido");
const CARPETA = process.argv.find((a, i) => i >= 2 && !a.startsWith("--")) ?? "./datos";

type Vector = SalidaModelo["traza"]["vectores"][number];
const R: Record<string, unknown> = {};

// ---------------------------------------------------------------------
// utilidades
// ---------------------------------------------------------------------

const percentil = (xs: number[], q: number) => {
  const o = [...xs].sort((a, b) => a - b);
  return o.length ? o[Math.min(o.length - 1, Math.max(0, Math.floor(q * (o.length - 1) + 0.5)))] : NaN;
};

/** IC 95 % de una media por bootstrap percentil (reproducible). */
function icMedia(xs: number[], B = 2000, semilla = 11): [number, number] {
  if (!xs.length) return [NaN, NaN];
  const azar = azarSemilla(semilla);
  const ms: number[] = [];
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(azar() * xs.length)];
    ms.push(s / xs.length);
  }
  return [percentil(ms, 0.025), percentil(ms, 0.975)];
}

const veredicto = (d: { inf: number; sup: number }) =>
  d.inf > 0 ? "a favor" : d.sup < 0 ? "en contra" : "no significativa";

function kendall(a: string[], b: string[]): number | null {
  const comunes = a.filter((x) => b.includes(x));
  if (comunes.length < 2) return null;
  const pb = new Map(b.map((x, i) => [x, i]));
  let c = 0, d = 0;
  for (let i = 0; i < comunes.length; i++)
    for (let j = i + 1; j < comunes.length; j++) {
      const s = pb.get(comunes[i])! - pb.get(comunes[j])!;
      if (s < 0) c++; else if (s > 0) d++;
    }
  return (c - d) / (c + d || 1);
}

const sha = (f: string) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

/** El modelo desplegado como «Ajuste», para reutilizar los puntuadores. */
function ajusteDesplegado(): Ajuste {
  const M = MODELO_APRENDIDO;
  return {
    entradas: ENTRADAS_APRENDIDAS, intercepto: M.intercepto,
    coeficientes: ENTRADAS_APRENDIDAS.map((k) => M.coeficientes[k] ?? 0),
    sinVariacion: [], iteraciones: 0, perdida: NaN,
    logitMin: M.normalizacion.logitMin, logitMax: M.normalizacion.logitMax,
  };
}

/** Entradas que usa el modelo desplegado (las demás se descartaron o no varían). */
const ENTRADAS_DESPLEGADAS = ENTRADAS_APRENDIDAS.filter(
  (k) => (MODELO_APRENDIDO.coeficientes[k] ?? 0) !== 0 || k === "aceptacion") as EntradaAprendida[];

// ---------------------------------------------------------------------
// A · ordenamiento por lote
// ---------------------------------------------------------------------

function seccionA(test: Ejemplo[]) {
  const m = ajusteDesplegado();
  const alfa = MODELO_APRENDIDO.alfa;
  const S: Record<string, Puntuador> = {
    "Aleatorio": aleatorio,
    "Popularidad (sin ML)": popularidad,
    "Absorción histórica (sin ML)": absorcionHeuristica,
    "Motor experto (v2)": (e) => e.valor,
    "Híbrido anterior (v3)": v3Desplegado,
    "Solo ML (afinidad v4)": afinidadDe(m),
    "Híbrido corregido (v4)": hibridoAditivo(m, alfa),
  };
  const filas = evaluar(test, S, GRADUADA);
  tit(`A · CALIDAD DEL ORDENAMIENTO POR LOTE · prueba ${CORTE} a 2026-06-30 · ${filas[0].listas} lotes`);
  log("  " + "Contendiente".padEnd(30) + ["HR@1", "IC 95 %", "HR@3", "NDCG@3", "IC 95 %", "MRR", "AUC", "kg"]
    .map((h, i) => h.padStart(i === 1 || i === 4 ? 16 : 8)).join(""));
  linea();
  const tabla: Record<string, unknown>[] = [];
  for (const f of filas) {
    const s = S[f.modelo];
    const h1 = metricaPorLote(test, s, "hr1", GRADUADA), nd = metricaPorLote(test, s, "ndcg3", GRADUADA);
    const icH = icMedia(h1), icN = icMedia(nd);
    const kgL = kgPorLote(test, s, GRADUADA);
    const icK = icMedia(kgL);
    tabla.push({ contendiente: f.modelo, hr1: f.hr1, hr1_inf: icH[0], hr1_sup: icH[1], hr3: f.hr3, ndcg3: f.ndcg3,
      ndcg3_inf: icN[0], ndcg3_sup: icN[1], mrr: f.mrr, auc: f.auc, kg: f.kgEjecutables,
      kg_inf: icK[0] * kgL.length, kg_sup: icK[1] * kgL.length, primeras_apr: f.apr1, recetas_distintas_top1: f.distintas1 });
    log("  " + f.modelo.padEnd(30) + [f3(f.hr1), `[${f3(icH[0])}; ${f3(icH[1])}]`, f3(f.hr3), f3(f.ndcg3),
      `[${f3(icN[0])}; ${f3(icN[1])}]`, f3(f.mrr), f3(f.auc), f.kgEjecutables.toFixed(1)]
      .map((x, i) => x.padStart(i === 1 || i === 4 ? 16 : 8)).join(""));
  }
  log(`\n  ${filas[0].listasEvaluables} lotes con alguna receta reaprovechable. NDCG con relevancia graduada;`);
  log("  kg = kilos reaprovechables de la primera propuesta en todos los lotes. IC 95 % por bootstrap.");

  log("\n  Diferencias pareadas frente al híbrido corregido (v4), bootstrap por lote:");
  const dif: Record<string, unknown>[] = [];
  const v4 = S["Híbrido corregido (v4)"];
  for (const nombre of Object.keys(S).filter((k) => k !== "Híbrido corregido (v4)")) {
    const partes: string[] = [];
    for (const k of ["hr1", "hr3", "ndcg3"] as const) {
      const d = bootstrapDiferencia(metricaPorLote(test, S[nombre], k, GRADUADA), metricaPorLote(test, v4, k, GRADUADA));
      dif.push({ frente_a: nombre, metrica: k, v4_menos_otro: d.media, ic_inf: d.inf, ic_sup: d.sup, veredicto: veredicto(d) });
      partes.push(`${k.toUpperCase()} ${d.media >= 0 ? "+" : ""}${f3(d.media)} (${veredicto(d)})`);
    }
    const dk = bootstrapDiferencia(kgPorLote(test, S[nombre], GRADUADA), kgPorLote(test, v4, GRADUADA));
    dif.push({ frente_a: nombre, metrica: "kg_por_lote", v4_menos_otro: dk.media, ic_inf: dk.inf, ic_sup: dk.sup, veredicto: veredicto(dk) });
    partes.push(`kg/lote ${dk.media >= 0 ? "+" : ""}${f3(dk.media)} (${veredicto(dk)})`);
    log(`    v4 − ${nombre.padEnd(28)} ${partes.join(" · ")}`);
  }
  R.ordenamiento = { lotes: filas[0].listas, evaluables: filas[0].listasEvaluables, tabla, diferencias: dif };
  return { tabla, dif };
}

// ---------------------------------------------------------------------
// B · aprovechamiento potencial del día
// ---------------------------------------------------------------------

function kgVerificables(plan: PlanDia, ahora: Date): number {
  const dia = diaLocal(ahora);
  let total = 0;
  for (const a of plan.asignaciones) {
    const vence = diaLocal(new Date(Math.min(...a.lotes.map((f) => f.lote.venceEn.getTime()))));
    const merma = new Map<number, number>();
    for (const f of a.lotes) merma.set(f.lote.ingredienteId, (merma.get(f.lote.ingredienteId) ?? 0) + f.kg);
    let mejor = 0;
    for (const p of a.item.produccionesDetalle ?? [])
      if (p.fecha >= dia && p.fecha <= vence) mejor = Math.max(mejor, kgAbsorbibles(a.item, p.porciones, merma));
    total += Math.min(a.kg, mejor);
  }
  return total;
}

const hashFila = (s: string) => azarSemilla([...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7))();
const v3DesdeVector = (v: Vector) => {
  const M = MODELO_V3_REFERENCIA;
  let z = M.intercepto;
  for (const k of ENTRADAS_APRENDIDAS)
    z += (M.coeficientes[k] ?? 0) * ((v.valores as Record<string, number>)[k] ?? (v.senales as Record<string, number>)[k] ?? 0);
  return sigmoide(z) * v.valor;
};

interface Planificador { nombre: string; corto: string; plan: (l: Lote[], c: ItemCatalogo[], i: Map<number, number>, g: Map<number, number>, a: Date, o: OpcionesPlan) => PlanDia; ordenar?: OpcionesPlan["ordenar"] }

const PLANIFICADORES: Planificador[] = [
  { nombre: "Aleatorio · lote a lote", corto: "aleatorio", plan: planLoteALote, ordenar: (l, v) => hashFila(`${l.codigo}|${v.receta}`) },
  { nombre: "Popularidad · lote a lote", corto: "popularidad", plan: planLoteALote,
    ordenar: (_l, v) => v.senales.frecuenciaMenu + 1e-3 * v.senales.recenciaMenu },
  { nombre: "Motor experto (v2) · lote a lote", corto: "experto", plan: planLoteALote, ordenar: (_l, v) => v.valor },
  { nombre: "Híbrido anterior (v3) · lote a lote", corto: "v3", plan: planLoteALote, ordenar: (_l, v) => v3DesdeVector(v) },
  { nombre: "Híbrido corregido (v4) · lote a lote", corto: "v4", plan: planLoteALote },
  { nombre: "Híbrido corregido (v4) · selección conjunta", corto: "v4_conjunta", plan: planSeleccionConjunta },
  { nombre: "Motor optimizado (v4 + programación entera)", corto: "optimizado", plan: planOptimo },
];

async function seccionB(repo: LotesMongo, catalogo: ItemCatalogo[], cargas: Map<number, number>, lotes: Lote[]) {
  const dias = [...new Set(lotes.map((l) => diaLocal(l.registradoEn)))].sort();
  const filas: Record<string, number | string>[] = [];
  let violaciones = 0;
  for (const d of dias) {
    const ahora = new Date(`${d}T14:00:00`);
    const del = lotes.filter((l) => diaLocal(l.registradoEn) === d && l.venceEn > ahora);
    if (!del.length) continue;
    const inv = await repo.inventarioDisponible(ahora);
    for (const p of PLANIFICADORES) {
      const o: OpcionesPlan = { modo: "potencial", capacidadMin: CAPACIDAD, maxMs: 4000, maxNodos: 6000, ordenar: p.ordenar };
      const t0 = performance.now();
      const plan = p.plan(del, catalogo, inv, cargas, ahora, o);
      const ms = performance.now() - t0;
      violaciones += verificarPlan(plan, del, ahora, o, inv).length;
      const kgVer = kgVerificables(plan, ahora);
      filas.push({ dia: d, prueba: d >= CORTE ? 1 : 0, metodo: p.corto, kg: plan.kgAprovechados, kgMerma: plan.kgMerma,
        kgPonderados: plan.kgPonderados, kgUrgentes: plan.kgUrgentes, kgUrgentesTotal: plan.kgUrgentesTotal,
        kgVerificables: kgVer, costo: plan.costoRecuperado, recetas: plan.asignaciones.length, ms,
        estado: plan.solver?.estado ?? "—" });
    }
  }
  const resumen: Record<string, unknown>[] = [];
  for (const periodo of ["prueba", "completo"] as const) {
    const fs2 = filas.filter((f) => periodo === "completo" || f.prueba === 1);
    const ndias = new Set(fs2.map((f) => f.dia)).size;
    const kgMerma = fs2.filter((f) => f.metodo === "v4").reduce((s, f) => s + (f.kgMerma as number), 0);
    tit(`B · APROVECHAMIENTO POTENCIAL DEL DÍA · ${periodo === "prueba" ? "periodo de prueba (mayo–junio)" : "seis meses"} · ${ndias} días · ${CAPACIDAD} min/área`);
    log(`  Merma de esos días: ${kgMerma.toFixed(1)} kg. Mismo procedimiento, mismas reglas y misma capacidad para todos.\n`);
    log("  " + "Contendiente".padEnd(46) + ["kg aprov.", "% merma", "kg pond.", "kg urg.", "kg verif.", "recetas"].map((h) => h.padStart(10)).join(""));
    linea();
    for (const p of PLANIFICADORES) {
      const g = fs2.filter((f) => f.metodo === p.corto);
      const sum = (k: string) => g.reduce((s, f) => s + (f[k] as number), 0);
      const fila = { periodo, contendiente: p.nombre, metodo: p.corto, dias: g.length, kg: sum("kg"), pctMerma: sum("kg") / kgMerma,
        kgPonderados: sum("kgPonderados"), kgUrgentes: sum("kgUrgentes"), kgVerificables: sum("kgVerificables"),
        recetas: sum("recetas"), msMediana: percentil(g.map((f) => f.ms as number), 0.5), msMax: Math.max(...g.map((f) => f.ms as number)) };
      resumen.push(fila);
      log("  " + p.nombre.padEnd(46) + [fila.kg.toFixed(1), pct(fila.pctMerma), fila.kgPonderados.toFixed(1),
        fila.kgUrgentes.toFixed(1), fila.kgVerificables.toFixed(1), String(fila.recetas)].map((x) => x.padStart(10)).join(""));
    }
    log("\n  Bootstrap pareado por día (IC 95 %), motor optimizado frente a cada contendiente:");
    const opt = fs2.filter((f) => f.metodo === "optimizado");
    for (const p of PLANIFICADORES.filter((x) => x.corto !== "optimizado")) {
      const ref = fs2.filter((f) => f.metodo === p.corto);
      const partes = (["kg", "kgPonderados", "kgVerificables"] as const).map((k) => {
        const d = bootstrapDiferencia(ref.map((f) => f[k] as number), opt.map((f) => f[k] as number));
        (R.difPlan as Record<string, unknown>[] ?? (R.difPlan = [])) && (R.difPlan as Record<string, unknown>[]).push(
          { periodo, frente_a: p.corto, metrica: k, opt_menos_otro_por_dia: d.media, ic_inf: d.inf, ic_sup: d.sup, veredicto: veredicto(d) });
        return `${k} ${d.media >= 0 ? "+" : ""}${f3(d.media)}/día (${veredicto(d)})`;
      });
      log(`    optimizado − ${p.corto.padEnd(12)} ${partes.join(" · ")}`);
    }
  }
  log(`\n  Verificador independiente: ${filas.length} planes, ${violaciones} violaciones de restricciones.`);
  R.planDia = { capacidad: CAPACIDAD, resumen, violaciones, planes: filas.length };
  return { filas, resumen, violaciones };
}

// ---------------------------------------------------------------------
// C · sensibilidad a los pesos
// ---------------------------------------------------------------------

interface CandSens { receta: string; x: number[]; af: number; kg: number; ganancia: number; y: number }

function prepararSensibilidad(test: Ejemplo[]) {
  const af = afinidadDe(ajusteDesplegado());
  return porLote(test).filter((g) => g.length >= 2).map((g) => ({
    kgLote: g[0].kgLote,
    cands: g.map((e): CandSens => ({ receta: e.receta, x: CARACTERISTICAS.map((k) => e.x[k]), af: af(e), kg: e.kg, ganancia: e.ganancia, y: e.yReap })),
  }));
}

function ordenarCon(cands: CandSens[], w: number[], alfa: number): CandSens[] {
  const p = cands.map((c) => {
    let b = 0;
    for (let i = 0; i < w.length; i++) b += c.x[i] * w[i] * 100;
    const v = Math.max(0, Math.min(100, b));
    return { c, apt: Math.round(((1 - alfa) * v + alfa * 100 * c.af) * 10) / 10, val: Math.round(v * 10) / 10 };
  });
  p.sort((a, b) => b.apt - a.apt || b.val - a.val || b.c.kg - a.c.kg || a.c.receta.localeCompare(b.c.receta));
  return p.map((z) => z.c);
}

function medirOrden(lotes: ReturnType<typeof prepararSensibilidad>, base: CandSens[][], w: number[], alfa: number) {
  let cambia = 0; const taus: number[] = []; const nds: number[] = []; const hr: number[] = []; let kg = 0;
  lotes.forEach((l, i) => {
    const o = ordenarCon(l.cands, w, alfa);
    if (o[0].receta !== base[i][0].receta) cambia++;
    const t = kendall(base[i].slice(0, 10).map((c) => c.receta), o.slice(0, 10).map((c) => c.receta));
    if (t !== null) taus.push(t);
    kg += o[0].ganancia * l.kgLote;
    const m = metricasLista(o.map((c, k) => ({ puntuacion: -k, relevante: c.y as 0 | 1, kg: 0, clave: c.receta, ganancia: c.ganancia })));
    if ("hr1" in m) { nds.push(m.ndcg3); hr.push(m.hr1); }
  });
  return { cambia: cambia / lotes.length, tau: media(taus), ndcg3: media(nds), hr1: media(hr), kg };
}

function seccionC(test: Ejemplo[]) {
  const lotes = prepararSensibilidad(test);
  const w0 = CARACTERISTICAS.map((k) => PESOS[k]);
  const salida: Record<string, unknown> = { lotes: lotes.length };
  const modelos = [
    { nombre: "Híbrido corregido (v4)", alfa: MODELO_APRENDIDO.alfa },
    { nombre: "Motor experto (v2, α = 0)", alfa: 0 },
  ];
  const deltas = [0.05, 0.10, 0.25, 0.50];
  const unoAUno: Record<string, unknown>[] = [];
  const mc: Record<string, unknown>[] = [];

  tit(`C · SENSIBILIDAD DEL ORDENAMIENTO A LOS PESOS · ${lotes.length} lotes de prueba con ≥ 2 candidatas`);
  for (const mod of modelos) {
    const base = lotes.map((l) => ordenarCon(l.cands, w0, mod.alfa));
    const b = medirOrden(lotes, base, w0, mod.alfa);
    log(`\n  ${mod.nombre} · base: NDCG@3 ${f3(b.ndcg3)} · HR@1 ${f3(b.hr1)} · kg ${b.kg.toFixed(1)}`);
    log("  Uno a uno (cada peso × (1 ± δ), los demás fijos): el peso y signo que más cambia la primera");
    log("  " + "δ".padEnd(8) + ["1.ª cambia", "τ medio", "ΔNDCG@3", "ΔHR@1"].map((h) => h.padStart(14)).join(""));
    for (const d of deltas) {
      let peor = { cambia: 0, tau: 1, dN: 0, dH: 0 };
      for (let i = 0; i < w0.length; i++)
        for (const sg of [1, -1]) {
          const w = [...w0]; w[i] = w0[i] * (1 + sg * d);
          const r = medirOrden(lotes, base, w, mod.alfa);
          unoAUno.push({ modelo: mod.nombre, delta: d, peso: CARACTERISTICAS[i], signo: sg, primera_cambia: r.cambia, tau: r.tau,
            ndcg3: r.ndcg3, d_ndcg3: r.ndcg3 - b.ndcg3, hr1: r.hr1, d_hr1: r.hr1 - b.hr1, kg: r.kg });
          if (r.cambia > peor.cambia) peor = { cambia: r.cambia, tau: Math.min(peor.tau, r.tau), dN: r.ndcg3 - b.ndcg3, dH: r.hr1 - b.hr1 };
          else peor.tau = Math.min(peor.tau, r.tau);
        }
      log("  " + `±${Math.round(d * 100)} %`.padEnd(8) + [pct(peor.cambia), f3(peor.tau), (peor.dN >= 0 ? "+" : "") + f3(peor.dN),
        (peor.dH >= 0 ? "+" : "") + f3(peor.dH)].map((x) => x.padStart(14)).join(""));
    }
    // α
    if (mod.alfa > 0) {
      log("  α ± Δ (con los pesos fijos):");
      for (const da of [-0.2, -0.1, -0.05, 0.05, 0.1]) {
        const a = Math.max(0, Math.min(1, mod.alfa + da));
        const r = medirOrden(lotes, base, w0, a);
        unoAUno.push({ modelo: mod.nombre, delta: da, peso: "alfa", signo: Math.sign(da), primera_cambia: r.cambia, tau: r.tau,
          ndcg3: r.ndcg3, d_ndcg3: r.ndcg3 - b.ndcg3, hr1: r.hr1, d_hr1: r.hr1 - b.hr1, kg: r.kg });
        log(`    α = ${a.toFixed(2)}: la primera cambia en ${pct(r.cambia)} de los lotes · τ ${f3(r.tau)} · ΔNDCG@3 ${(r.ndcg3 - b.ndcg3 >= 0 ? "+" : "") + f3(r.ndcg3 - b.ndcg3)}`);
      }
    }
    // Monte Carlo conjunto
    const N = RAPIDO ? 40 : 200;
    log(`  Conjunta (Monte Carlo, ${N} sorteos: los 7 pesos × (1 + U(−δ, δ)) a la vez):`);
    log("  " + "δ".padEnd(8) + ["1.ª cambia", "τ medio", "NDCG@3 [p5; p95]", "HR@1 [p5; p95]"].map((h, i) => h.padStart(i < 2 ? 14 : 22)).join(""));
    for (const d of [0.10, 0.25, 0.50]) {
      const azar = azarSemilla(1000 + Math.round(d * 100));
      const rs: ReturnType<typeof medirOrden>[] = [];
      for (let n = 0; n < N; n++) {
        const w = w0.map((x) => x * (1 + (2 * azar() - 1) * d));
        rs.push(medirOrden(lotes, base, w, mod.alfa));
      }
      const nd = rs.map((r) => r.ndcg3), h = rs.map((r) => r.hr1);
      mc.push({ modelo: mod.nombre, delta: d, sorteos: N, primera_cambia_media: media(rs.map((r) => r.cambia)), tau_medio: media(rs.map((r) => r.tau)),
        ndcg3_media: media(nd), ndcg3_p5: percentil(nd, 0.05), ndcg3_p95: percentil(nd, 0.95),
        hr1_media: media(h), hr1_p5: percentil(h, 0.05), hr1_p95: percentil(h, 0.95), ndcg3_base: b.ndcg3, hr1_base: b.hr1 });
      log("  " + `±${Math.round(d * 100)} %`.padEnd(8) + [pct(media(rs.map((r) => r.cambia))), f3(media(rs.map((r) => r.tau))),
        `${f3(media(nd))} [${f3(percentil(nd, 0.05))}; ${f3(percentil(nd, 0.95))}]`,
        `${f3(media(h))} [${f3(percentil(h, 0.05))}; ${f3(percentil(h, 0.95))}]`].map((x, i) => x.padStart(i < 2 ? 14 : 22)).join(""));
    }
  }
  const v4mc = mc.find((r) => r.modelo === "Híbrido corregido (v4)" && r.delta === 0.25)!;
  const v2mc = mc.find((r) => r.modelo === "Motor experto (v2, α = 0)" && r.delta === 0.25)!;
  const v4mc50 = mc.find((r) => r.modelo === "Híbrido corregido (v4)" && r.delta === 0.5)!;
  const v2mc50 = mc.find((r) => r.modelo === "Motor experto (v2, α = 0)" && r.delta === 0.5)!;
  log(`\n  Lectura: con ±25 % en todos los pesos a la vez, la primera propuesta del v4 cambia en el`);
  log(`  ${pct(v4mc.primera_cambia_media as number)} de los lotes (motor solo experto: ${pct(v2mc.primera_cambia_media as number)}); con ±50 %, en el ${pct(v4mc50.primera_cambia_media as number)}`);
  log(`  (experto: ${pct(v2mc50.primera_cambia_media as number)}). El NDCG@3 del v4 se mantiene entre ${f3(v4mc.ndcg3_p5 as number)} y ${f3(v4mc.ndcg3_p95 as number)}: el desempeño no`);
  log("  depende de afinar los pesos subjetivos. El parámetro sensible es α, no los pesos.");
  log("  (Base calculada con la fórmula de E4 y desempate por aptitud, valor, kg y código; puede");
  log("  diferir en milésimas de la tabla A, que usa el valor ya redondeado del conjunto.)");
  salida.unoAUno = unoAUno; salida.montecarlo = mc;
  R.sensibilidad = salida;
  return { unoAUno, mc };
}

// ---------------------------------------------------------------------
// D · estabilidad
// ---------------------------------------------------------------------

function seccionD(es: Ejemplo[], train: Ejemplo[], test: Ejemplo[], lotes: Lote[], catalogo: ItemCatalogo[],
  inv: Map<number, number>, cargas: Map<number, number>) {
  tit("D · ESTABILIDAD");
  // D1 temporal
  log("  D1 · Temporal: validación con origen móvil, 4 cortes mensuales, α elegido dentro de cada corte");
  const cv: Record<string, unknown>[] = [];
  for (const c of CORTES_CV) {
    const fin = CORTES_CV[CORTES_CV.indexOf(c) + 1] ?? "2026-07-01";
    const tr = es.filter((e) => e.fecha < c), te = es.filter((e) => e.fecha >= c && e.fecha < fin);
    const a = elegirAlfa(tr, mesAnterior(c), c, ENTRADAS_DESPLEGADAS).alfa;
    const m = entrenar(tr, ENTRADAS_DESPLEGADAS);
    const S: Record<string, Puntuador> = {
      "Aleatorio": aleatorio, "Popularidad (sin ML)": popularidad, "Motor experto (v2)": (e) => e.valor,
      "Híbrido anterior (v3)": v3Desplegado, "Híbrido corregido (v4)": hibridoAditivo(m, a),
    };
    for (const r of evaluar(te, S, GRADUADA)) cv.push({ corte: c, alfa: a, modelo: r.modelo, hr1: r.hr1, ndcg3: r.ndcg3, kg: r.kgEjecutables });
  }
  const temporal: Record<string, unknown>[] = [];
  log("  " + "Contendiente".padEnd(28) + ["NDCG@3 media ± DE", "CV", "HR@1 media ± DE", "peor corte NDCG"].map((h) => h.padStart(19)).join(""));
  for (const mod of [...new Set(cv.map((r) => r.modelo as string))]) {
    const n = cv.filter((r) => r.modelo === mod).map((r) => r.ndcg3 as number), h = cv.filter((r) => r.modelo === mod).map((r) => r.hr1 as number);
    const mN = media(n), dN = de(n) * Math.sqrt(n.length / (n.length - 1));
    temporal.push({ modelo: mod, ndcg3_media: mN, ndcg3_de: dN, cv: dN / mN, hr1_media: media(h), hr1_de: de(h) * Math.sqrt(h.length / (h.length - 1)), peor_ndcg3: Math.min(...n) });
    log("  " + mod.padEnd(28) + [`${f3(mN)} ± ${f3(dN)}`, pct(dN / mN), `${f3(media(h))} ± ${f3(de(h) * Math.sqrt(h.length / (h.length - 1)))}`, f3(Math.min(...n))]
      .map((x) => x.padStart(19)).join(""));
  }

  // D2 bootstrap del entrenamiento
  const B = RAPIDO ? 10 : 30;
  log(`\n  D2 · Modelo aprendido: ${B} reentrenamientos sobre remuestreos de los lotes de entrenamiento (bootstrap`);
  log("       por lote), con las entradas y el α desplegados; cada uno evaluado en el mismo periodo de prueba.");
  const lotesTr = porLote(train);
  const desp = ajusteDesplegado();
  const top1Desp = new Map(porLote(test).map((g) => [g[0].lote,
    [...g].sort((a, b) => hibridoAditivo(desp, MODELO_APRENDIDO.alfa)(b) - hibridoAditivo(desp, MODELO_APRENDIDO.alfa)(a) || a.receta.localeCompare(b.receta))[0].receta]));
  const azar = azarSemilla(2026);
  const reps: { ndcg3: number; hr1: number; kg: number; acuerdo: number; coef: number[] }[] = [];
  for (let b = 0; b < B; b++) {
    const muestra: Ejemplo[] = [];
    for (let i = 0; i < lotesTr.length; i++) muestra.push(...lotesTr[Math.floor(azar() * lotesTr.length)]);
    const m = entrenar(muestra, ENTRADAS_DESPLEGADAS);
    const s = hibridoAditivo(m, MODELO_APRENDIDO.alfa);
    const [r] = evaluar(test, { x: s }, GRADUADA);
    let ac = 0, n = 0;
    for (const g of porLote(test)) {
      const t = [...g].sort((a, z) => s(z) - s(a) || a.receta.localeCompare(z.receta))[0].receta;
      n++; if (t === top1Desp.get(g[0].lote)) ac++;
    }
    reps.push({ ndcg3: r.ndcg3, hr1: r.hr1, kg: r.kgEjecutables, acuerdo: ac / n, coef: m.coeficientes });
  }
  const coefs = ENTRADAS_DESPLEGADAS.map((k, j) => {
    const v = reps.map((r) => r.coef[j]);
    const dep = MODELO_APRENDIDO.coeficientes[k] ?? 0;
    return { entrada: k, desplegado: dep, media: media(v), de: de(v), p2_5: percentil(v, 0.025), p97_5: percentil(v, 0.975),
      mismo_signo: dep === 0 ? NaN : v.filter((x) => Math.sign(x) === Math.sign(dep)).length / v.length };
  });
  const nd = reps.map((r) => r.ndcg3), hr = reps.map((r) => r.hr1), ac = reps.map((r) => r.acuerdo);
  log(`    NDCG@3 en prueba: ${f3(media(nd))} [p2,5 ${f3(percentil(nd, 0.025))}; p97,5 ${f3(percentil(nd, 0.975))}] · HR@1 ${f3(media(hr))} [${f3(percentil(hr, 0.025))}; ${f3(percentil(hr, 0.975))}]`);
  log(`    Misma primera propuesta que el modelo desplegado: ${pct(media(ac))} de los lotes de prueba (mín. ${pct(Math.min(...ac))})`);
  log("    " + "Coeficiente".padEnd(22) + ["desplegado", "media", "IC 95 %", "mismo signo"].map((h, i) => h.padStart(i === 2 ? 20 : 12)).join(""));
  for (const c of coefs)
    log("    " + c.entrada.padEnd(22) + [f3(c.desplegado), f3(c.media), `[${f3(c.p2_5)}; ${f3(c.p97_5)}]`, Number.isNaN(c.mismo_signo) ? "—" : pct(c.mismo_signo)]
      .map((x, i) => x.padStart(i === 2 ? 20 : 12)).join(""));

  // D3 determinismo
  log("\n  D3 · Determinismo: la misma entrada, dos veces");
  const muestraLotes = lotes.slice(0, 60);
  const firma = (s: SalidaModelo) => JSON.stringify(s.resultados.map((r) => [r.item.codigo, r.aptitud, r.factores.map((f) => f.contribucion)]));
  const ahora = new Date("2026-06-23T14:00:00");
  let igualesMotor = 0;
  for (const l of muestraLotes) {
    const a = ejecutarModelo([l], catalogo, inv, cargas, ahora, { modo: "potencial", topN: 50 });
    const b = ejecutarModelo([l], catalogo, inv, cargas, ahora, { modo: "potencial", topN: 50 });
    if (firma(a) === firma(b)) igualesMotor++;
  }
  const diasP = [...new Set(lotes.map((l) => diaLocal(l.registradoEn)))].sort().slice(-10);
  let igualesPlan = 0;
  for (const d of diasP) {
    const ah = new Date(`${d}T14:00:00`);
    const del = lotes.filter((l) => diaLocal(l.registradoEn) === d && l.venceEn > ah);
    const fp = (p: PlanDia) => JSON.stringify(p.asignaciones.map((x) => [x.item.codigo, x.lotes.map((f) => [f.lote.codigo, f.kg])]));
    const o: OpcionesPlan = { modo: "potencial", capacidadMin: CAPACIDAD };
    if (fp(planOptimo(del, catalogo, inv, cargas, ah, o)) === fp(planOptimo(del, catalogo, inv, cargas, ah, o))) igualesPlan++;
  }
  const X = train.map((e) => ENTRADAS_DESPLEGADAS.map((k) => e.x[k])), Y = train.map((e) => e.y);
  const f1 = ajustarLogistica(X, Y, { lambda: 1 }), f2 = ajustarLogistica(X, Y, { lambda: 1 });
  const coefIguales = f1.intercepto === f2.intercepto && f1.coeficientes.every((c, i) => c === f2.coeficientes[i]);
  const reproduceDesplegado = ENTRADAS_DESPLEGADAS.every((k, j) => Math.abs(f1.coeficientes[j] - (MODELO_APRENDIDO.coeficientes[k] ?? 0)) < 1e-5);
  log(`    Motor: ${igualesMotor} de ${muestraLotes.length} lotes con salida idéntica · Plan óptimo: ${igualesPlan} de ${diasP.length} días idénticos`);
  log(`    Entrenamiento: coeficientes idénticos en dos ajustes: ${coefIguales ? "sí" : "NO"} · reproduce los desplegados: ${reproduceDesplegado ? "sí" : "NO"}`);
  R.estabilidad = {
    temporal, cv, bootstrap: { reentrenamientos: B, ndcg3: { media: media(nd), p2_5: percentil(nd, 0.025), p97_5: percentil(nd, 0.975) },
      hr1: { media: media(hr), p2_5: percentil(hr, 0.025), p97_5: percentil(hr, 0.975) }, acuerdoTop1: media(ac), acuerdoTop1Min: Math.min(...ac), coeficientes: coefs },
    determinismo: { motor: `${igualesMotor}/${muestraLotes.length}`, plan: `${igualesPlan}/${diasP.length}`, entrenamiento: coefIguales, reproduceDesplegado },
  };
  return { temporal, coefs };
}

// ---------------------------------------------------------------------
// E · tiempos de respuesta
// ---------------------------------------------------------------------

function medir(nombre: string, n: number, fn: (i: number) => void, calentar = 5) {
  for (let i = 0; i < calentar; i++) fn(i);
  const t: number[] = [];
  for (let i = 0; i < n; i++) { const t0 = performance.now(); fn(i); t.push(performance.now() - t0); }
  return { componente: nombre, n, p50: percentil(t, 0.5), p95: percentil(t, 0.95), p99: percentil(t, 0.99), max: Math.max(...t) };
}

async function medirHttp(nombre: string, n: number, fn: (i: number) => Promise<Response>) {
  for (let i = 0; i < 3; i++) await (await fn(i)).text();
  const t: number[] = [];
  let fallos = 0;
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    const r = await fn(i);
    await r.text();
    t.push(performance.now() - t0);
    if (!r.ok) fallos++;
  }
  return { componente: nombre, n, p50: percentil(t, 0.5), p95: percentil(t, 0.95), p99: percentil(t, 0.99), max: Math.max(...t), fallos };
}

async function seccionE(lotes: Lote[], catalogo: ItemCatalogo[], inv: Map<number, number>, cargas: Map<number, number>,
  planMs: number[], train: Ejemplo[]) {
  tit("E · TIEMPOS DE RESPUESTA");
  log(`  Máquina: ${os.cpus()[0]?.model ?? "?"} · ${os.cpus().length} núcleos · Node ${process.version}`);
  const ahora = new Date("2026-06-23T14:00:00");
  const vig = lotes.filter((l) => l.registradoEn <= ahora && l.venceEn > ahora);
  const filas: Record<string, unknown>[] = [];
  filas.push(medir("Motor · 1 lote, catálogo completo (208 recetas)", 300, (i) => {
    const l = lotes[(i * 7) % lotes.length];
    ejecutarModelo([l], catalogo, inv, cargas, new Date(l.registradoEn.getTime() + 7_200_000), { modo: "potencial" });
  }));
  filas.push(medir("Motor · selección de 3 lotes", 100, (i) => {
    ejecutarModelo([vig[i % vig.length], vig[(i + 1) % vig.length], vig[(i + 2) % vig.length]], catalogo, inv, cargas, ahora, { modo: "potencial" });
  }));
  filas.push(medir("Laboratorio · análisis completo + escenario", 40, (i) => {
    analizarLaboratorio([vig[i % vig.length]], catalogo, inv, cargas, ahora, "potencial", { alfa: 0.3 });
  }));
  filas.push({ componente: "Plan óptimo del día (181 días aislados)", n: planMs.length, p50: percentil(planMs, 0.5),
    p95: percentil(planMs, 0.95), p99: percentil(planMs, 0.99), max: Math.max(...planMs) });
  filas.push(medir(`Plan óptimo · todos los lotes vigentes (${vig.length})`, 5, () => {
    planOptimo(vig, catalogo, inv, cargas, ahora, { modo: "potencial", capacidadMin: CAPACIDAD });
  }, 1));
  filas.push(medir("Entrenamiento del modelo (38 089 ejemplos)", 3, () => {
    entrenar(train, ENTRADAS_DESPLEGADAS);
  }, 1));

  if (!RAPIDO) {
    const PUERTO = 3011;
    const hijo = spawn("npx", ["tsx", "herramientas/servidor-memoria.ts", CARPETA], {
      env: { ...process.env, PORT: String(PUERTO) }, stdio: "ignore", detached: true,
    });
    const base = `http://localhost:${PUERTO}/api`;
    try {
      for (let i = 0; i < 90; i++) {
        try { if ((await fetch(`${base}/salud`)).ok) break; } catch { /* aún arrancando */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
      // Punto 7: se mide con sesión real (cookie firmada), como la usa la
      // interfaz; cada petición incluye verificar el token y la sesión.
      const acceso = await fetch(`${base}/sesion`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ correo: "m.calderon@cateringandes.ec", clave: "foodloop2026" }),
      });
      const cab = { "Content-Type": "application/json", Cookie: (acceso.headers.get("set-cookie") ?? "").split(";")[0] };
      const lst = await (await fetch(`${base}/lotes`, { headers: cab })).json() as { lote: { id: number }; horasRestantes: number }[];
      const ids = lst.filter((x) => x.horasRestantes > 0).map((x) => x.lote.id);
      filas.push(await medirHttp("HTTP · GET /api/lotes", 30, () => fetch(`${base}/lotes`, { headers: cab })));
      filas.push(await medirHttp("HTTP · POST /api/recomendaciones (1 lote)", 100, (i) =>
        fetch(`${base}/recomendaciones`, { method: "POST", headers: cab, body: JSON.stringify({ loteIds: [ids[i % ids.length]], modo: "potencial" }) })));
      filas.push(await medirHttp("HTTP · POST /api/laboratorio (con escenario)", 30, (i) =>
        fetch(`${base}/laboratorio`, { method: "POST", headers: cab, body: JSON.stringify({ loteIds: [ids[i % ids.length]], modo: "potencial", escenario: { alfa: 0.3 } }) })));
      filas.push(await medirHttp("HTTP · POST /api/plan (todos los vigentes)", 15, () =>
        fetch(`${base}/plan`, { method: "POST", headers: cab, body: JSON.stringify({ modo: "potencial", capacidadMin: CAPACIDAD }) })));
    } finally {
      try { process.kill(-hijo.pid!, "SIGTERM"); } catch { /* ya terminó */ }
    }
  }
  log("  " + "Componente".padEnd(48) + ["n", "p50 ms", "p95 ms", "p99 ms", "máx ms"].map((h) => h.padStart(9)).join(""));
  linea();
  for (const f of filas)
    log("  " + String(f.componente).padEnd(48) + [String(f.n), ...(["p50", "p95", "p99", "max"] as const).map((k) => (f[k] as number).toFixed(1))]
      .map((x) => x.padStart(9)).join("") + ((f.fallos as number) ? `  ${f.fallos} fallos` : ""));
  if (RAPIDO) log("  (--rapido: sin mediciones HTTP de extremo a extremo)");
  R.tiempos = { maquina: { cpu: os.cpus()[0]?.model, nucleos: os.cpus().length, node: process.version }, filas };
  return filas;
}

// ---------------------------------------------------------------------

async function principal() {
  const t0 = Date.now();
  const dirEv = path.resolve("evidencias/4-analisis-resultados/evaluacion");
  fs.mkdirSync(dirEv, { recursive: true });

  // huella de reproducibilidad
  const archivos = [
    ...fs.readdirSync(CARPETA).filter((f) => f.endsWith(".csv")).sort().map((f) => path.join(CARPETA, f)),
    "dominio/src/servicios/motor/modelo-aprendido.ts", "dominio/src/servicios/motor/modelo-v3-referencia.ts",
    "dominio/src/servicios/motor/pesos.ts",
  ];
  let commit = "—";
  try { commit = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { /* sin git */ }
  const huella = { fecha: new Date().toISOString(), commit, versionModelo: VERSION_MODELO, modeloAprendido: MODELO_APRENDIDO.version,
    alfa: MODELO_APRENDIDO.alfa, archivos: Object.fromEntries(archivos.map((f) => [f, sha(f)])) };
  R.huella = huella;

  tit("FOODLOOP · PUNTO 4 · EVALUACIÓN EXPERIMENTAL UNIFICADA");
  log(`  Modelo ${VERSION_MODELO} (${MODELO_APRENDIDO.version}) · α = ${MODELO_APRENDIDO.alfa} · commit ${commit}${RAPIDO ? " · modo rápido" : ""}`);
  log(`  Huella SHA-256 de datos y modelo en evidencias/4-analisis-resultados/evaluacion/huella.json. No se reentrena ni se escribe el modelo.`);

  const C = await construirConjunto(CARPETA, "reaprovechamiento");
  const es = C.ejemplos;
  const train = es.filter((e) => e.fecha < CORTE), test = es.filter((e) => e.fecha >= CORTE);
  log(`  Conjunto: ${es.length} parejas (lote, receta) · entrenamiento ${train.length} · prueba ${test.length}`);

  const db = baseEnMemoria() as never;
  const cl = console.log; console.log = () => {};
  try { await importar(CARPETA, db); } finally { console.log = cl; }
  const repo = new LotesMongo(db);
  const catalogo = await new CatalogoMongo(db).listarActivos();
  const cargas = await new CargasMongo(db).cargasPorArea();
  const lotes = await repo.listarPendientes();
  const inv = await repo.inventarioDisponible(new Date("2026-06-23T14:00:00"));

  const A = seccionA(test);
  const B = await seccionB(repo, catalogo, cargas, lotes);
  const Cs = seccionC(test);
  const D = seccionD(es, train, test, lotes, catalogo, inv, cargas);
  const planMs = B.filas.filter((f) => f.metodo === "optimizado").map((f) => f.ms as number);
  const E = await seccionE(lotes, catalogo, inv, cargas, planMs, train);

  // ------------------------------------------------------------------
  tit("SÍNTESIS");
  const t = (n: string) => A.tabla.find((r) => r.contendiente === n)! as Record<string, number>;
  const bp = (c: string) => (B.resumen.find((r) => r.periodo === "prueba" && r.metodo === c)! as Record<string, number>);
  const sintesis = [
    `Ordenamiento (A): el híbrido corregido v4 obtiene NDCG@3 ${f3(t("Híbrido corregido (v4)").ndcg3)} frente a ${f3(t("Motor experto (v2)").ndcg3)} del motor experto,`,
    `  ${f3(t("Popularidad (sin ML)").ndcg3)} de la popularidad y ${f3(t("Híbrido anterior (v3)").ndcg3)} del v3.`,
    `Aprovechamiento del día (B, prueba): el motor optimizado aprovecha ${bp("optimizado").kg.toFixed(1)} kg (${pct(bp("optimizado").pctMerma)}) frente a`,
    `  ${bp("v4").kg.toFixed(1)} kg del v4 lote a lote, ${bp("experto").kg.toFixed(1)} del experto y ${bp("popularidad").kg.toFixed(1)} de la popularidad; ${B.violaciones} violaciones.`,
    `  El experto llena recetas que el centro no produce: solo ${bp("experto").kgVerificables.toFixed(1)} de sus kg son verificables (v4: ${bp("v4").kgVerificables.toFixed(1)}).`,
    `Sensibilidad (C): con ±25 % simultáneo en los pesos, la primera propuesta del v4 cambia en el`,
    `  ${pct((Cs.mc.find((r) => r.modelo === "Híbrido corregido (v4)" && r.delta === 0.25)!.primera_cambia_media) as number)} de los lotes (experto solo: ${pct((Cs.mc.find((r) => r.modelo !== "Híbrido corregido (v4)" && r.delta === 0.25)!.primera_cambia_media) as number)}).`,
    `Estabilidad (D): coeficiente de variación temporal del NDCG@3 del v4 ${pct((D.temporal.find((r) => r.modelo === "Híbrido corregido (v4)")!.cv) as number)} (popularidad ${pct((D.temporal.find((r) => r.modelo === "Popularidad (sin ML)")!.cv) as number)}, v3 ${pct((D.temporal.find((r) => r.modelo === "Híbrido anterior (v3)")!.cv) as number)});`,
    `  el modelo reentrenado sobre remuestreos coincide en la primera propuesta en el ${pct((R.estabilidad as { bootstrap: { acuerdoTop1: number } }).bootstrap.acuerdoTop1)} de los lotes.`,
    `Tiempos (E): motor por lote p95 ${(E[0].p95 as number).toFixed(1)} ms; plan óptimo del día p95 ${(E.find((f) => String(f.componente).startsWith("Plan óptimo del día"))!.p95 as number).toFixed(0)} ms.`,
  ];
  for (const s of sintesis) log("  " + s);
  R.sintesis = sintesis;

  // ------------------------------------------------------------------
  fs.writeFileSync(path.join(dirEv, "huella.json"), JSON.stringify(huella, null, 2));
  fs.writeFileSync(path.join(dirEv, "ordenamiento.csv"), csv(A.tabla));
  fs.writeFileSync(path.join(dirEv, "ordenamiento-diferencias.csv"), csv(A.dif));
  fs.writeFileSync(path.join(dirEv, "plan-dia.csv"), csv(B.resumen));
  fs.writeFileSync(path.join(dirEv, "plan-dia-por-dia.csv"), csv(B.filas));
  fs.writeFileSync(path.join(dirEv, "plan-dia-diferencias.csv"), csv(R.difPlan as Record<string, unknown>[]));
  fs.writeFileSync(path.join(dirEv, "sensibilidad-uno-a-uno.csv"), csv(Cs.unoAUno));
  fs.writeFileSync(path.join(dirEv, "sensibilidad-montecarlo.csv"), csv(Cs.mc));
  fs.writeFileSync(path.join(dirEv, "estabilidad-temporal.csv"), csv(D.temporal));
  fs.writeFileSync(path.join(dirEv, "estabilidad-coeficientes.csv"), csv(D.coefs));
  fs.writeFileSync(path.join(dirEv, "tiempos.csv"), csv(E));
  fs.writeFileSync(path.join(dirEv, "resumen.json"), JSON.stringify(R, null, 2));
  fs.writeFileSync(path.join(dirEv, "informe.html"), generarInforme(R));
  log(`\n  Escrito en evidencias/4-analisis-resultados/evaluacion/ (informe.txt, informe.html, resumen.json, CSV) · ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
  fs.writeFileSync(path.join(dirEv, "informe.txt"), texto.join("\n") + "\n");
  void PARAMETROS; void listas; void ndcg;
}

principal().catch((e) => { console.error(e); process.exit(1); });
