/**
 * FoodLoop · Experimento del Punto 2: ¿la optimización conjunta mejora
 * el aprovechamiento frente al motor actual?
 *
 *     npm run opt:experimento               (sobre ./datos)
 *     npm run opt:experimento -- --rapido   (solo el experimento principal)
 *
 * Tres métodos, sobre los mismos datos y con las mismas reglas:
 *
 *   · Motor actual · lote a lote        el chef analiza cada lote del día,
 *                                       del más urgente al menos, y toma la
 *                                       primera receta que cabe.
 *   · Motor actual · selección conjunta el chef selecciona todo el excedente
 *                                       y ejecuta la primera propuesta, y
 *                                       repite con lo que queda.
 *   · Optimización conjunta             programación entera sobre todo el día.
 *
 * Cuatro partes:
 *
 *   A. DÍAS AISLADOS. Cada día, los lotes registrados ese día, evaluados a
 *      las 14:00 (registro + 2 h, igual que el entrenamiento). Comparación
 *      PAREADA por día con bootstrap: es la prueba estadística principal.
 *   B. SENSIBILIDAD A LA CAPACIDAD. Lo mismo con 60, 120, 240 minutos por
 *      área y sin límite: ¿cuándo aporta la optimización?
 *   C. OBJETIVO «SOLO KG». La optimización maximizando kilos sin ponderar,
 *      como cota superior de lo que se puede aprovechar.
 *   D. SIMULACIÓN CONTINUA. Seis meses día a día: lo que un método no
 *      aprovecha hoy sigue disponible mañana mientras no venza.
 *   E. ESTRÉS. Un día por semana con todos los lotes vigentes acumulados,
 *      para medir tiempos en instancias mayores que las reales.
 *
 * En todas: el verificador independiente (`verificarPlan`) revisa cada
 * plan; el número de violaciones debe ser 0.
 *
 * Métricas: kg aprovechados, kg ponderados (el objetivo: kg × aptitud ×
 * urgencia), kg urgentes (lotes con ≤ 24 h), kg verificables (los que una
 * producción real de la receta, dentro de la vida útil, habría absorbido:
 * el objetivo del Punto 1), recetas, minutos y tiempo de respuesta.
 *
 * Todo en modo potencial (el dictamen y la temperatura no se midieron en
 * el libro del centro), igual que la evaluación del Punto 1.
 */
import fs from "node:fs";
import path from "node:path";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import { LotesMongo, CatalogoMongo, CargasMongo } from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import {
  planOptimo, planLoteALote, planSeleccionConjunta, verificarPlan, diaLocal,
  kgAbsorbibles, bootstrapDiferencia, CAPACIDAD_MIN_DEFECTO,
} from "@foodloop/dominio";
import type { Lote, ItemCatalogo, PlanDia, OpcionesPlan } from "@foodloop/dominio";
import { csv, log, linea, tit, f3, pct, salida as texto, media } from "../ml/evaluacion";

type Planificador = typeof planOptimo;
const METODOS: [string, Planificador][] = [
  ["lote_a_lote", planLoteALote],
  ["seleccion_conjunta", planSeleccionConjunta],
  ["optimo", planOptimo],
];
const CORTO: Record<string, string> = { lote_a_lote: "Lote a lote", seleccion_conjunta: "Selección conjunta", optimo: "Optimización" };

/** Kilos de un plan que una producción real habría absorbido dentro de la vida útil. */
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

interface Fila {
  dia: string; metodo: string; capacidad: number; objetivo: string;
  lotes: number; kgMerma: number; kg: number; kgPonderados: number; kgUrgentes: number; kgUrgentesTotal: number;
  kgVerificables: number; costo: number; recetas: number; minutos: number; aptitudMedia: number;
  ms: number; estado: string; brecha: number; nodos: number; violaciones: number;
}

function medir(dia: string, metodo: string, plan: PlanDia, lotes: Lote[], ahora: Date, o: OpcionesPlan,
  inv: Map<number, number>, viol: string[]): Fila {
  const kgA = plan.asignaciones.reduce((s, a) => s + a.kg, 0);
  return {
    dia, metodo, capacidad: typeof o.capacidadMin === "number" ? o.capacidadMin : CAPACIDAD_MIN_DEFECTO,
    objetivo: o.objetivo ?? "ponderado",
    lotes: lotes.length, kgMerma: plan.kgMerma, kg: plan.kgAprovechados, kgPonderados: plan.kgPonderados,
    kgUrgentes: plan.kgUrgentes, kgUrgentesTotal: plan.kgUrgentesTotal,
    kgVerificables: kgVerificables(plan, ahora), costo: plan.costoRecuperado,
    recetas: plan.asignaciones.length, minutos: plan.minutosPorArea.reduce((s, m) => s + m.usados, 0),
    aptitudMedia: kgA > 0 ? plan.asignaciones.reduce((s, a) => s + a.aptitud * a.kg, 0) / kgA : 0,
    ms: plan.ms, estado: plan.solver?.estado ?? "—", brecha: plan.solver?.brecha ?? 0,
    nodos: plan.solver?.nodos ?? 0, violaciones: viol.length,
  };
}

async function principal() {
  const carpeta = process.argv.find((a, i) => i >= 2 && !a.startsWith("--")) ?? "./datos";
  const rapido = process.argv.includes("--rapido");
  const dirEv = path.resolve("evidencias/3-experimentacion/optimizacion");
  fs.mkdirSync(dirEv, { recursive: true });
  const t0 = Date.now();

  const db = baseEnMemoria() as never;
  const cl = console.log; console.log = () => {};
  try { await importar(carpeta, db); } finally { console.log = cl; }
  const repo = new LotesMongo(db);
  const catalogo: ItemCatalogo[] = await new CatalogoMongo(db).listarActivos();
  const cargas = await new CargasMongo(db).cargasPorArea();
  const todos = await repo.listarPendientes();
  const dias = [...new Set(todos.map((l) => diaLocal(l.registradoEn)))].sort();
  const ahoraDe = (d: string) => new Date(`${d}T14:00:00`);
  const violTotal: string[] = [];

  tit("FOODLOOP · PUNTO 2 · OPTIMIZACIÓN MULTI-LOTE Y MULTI-RECETA");
  log(`  ${todos.length} lotes en ${dias.length} días (${dias[0]} a ${dias.at(-1)}). Modo potencial.`);
  log(`  Capacidad por defecto: ${CAPACIDAD_MIN_DEFECTO} min de reproceso por área y día.`);

  // ---------------------------------------------------------------------
  // A y B · días aislados, varias capacidades
  // ---------------------------------------------------------------------
  const capacidades = rapido ? [CAPACIDAD_MIN_DEFECTO] : [60, CAPACIDAD_MIN_DEFECTO, 240, Infinity];
  const filas: Fila[] = [];
  for (const cap of capacidades) {
    for (const d of dias) {
      const ahora = ahoraDe(d);
      const lotes = todos.filter((l) => diaLocal(l.registradoEn) === d && l.venceEn > ahora);
      if (!lotes.length) continue;
      const inv = await repo.inventarioDisponible(ahora);
      const o: OpcionesPlan = { modo: "potencial", capacidadMin: cap, maxMs: 4000, maxNodos: 6000 };
      for (const [m, f] of METODOS) {
        const plan = f(lotes, catalogo, inv, cargas, ahora, o);
        const v = verificarPlan(plan, lotes, ahora, o, inv);
        violTotal.push(...v.map((x) => `${d} ${m} ${cap}: ${x}`));
        filas.push(medir(d, m, plan, lotes, ahora, o, inv, v));
      }
      // C · objetivo solo kg (con la capacidad por defecto)
      if (cap === CAPACIDAD_MIN_DEFECTO && !rapido) {
        const ok: OpcionesPlan = { ...o, objetivo: "kg" };
        const plan = planOptimo(lotes, catalogo, inv, cargas, ahora, ok);
        const v = verificarPlan(plan, lotes, ahora, ok, inv);
        violTotal.push(...v.map((x) => `${d} optimo_kg: ${x}`));
        filas.push(medir(d, "optimo_kg", plan, lotes, ahora, ok, inv, v));
      }
    }
  }

  const de = (m: string, cap = CAPACIDAD_MIN_DEFECTO) => filas.filter((f) => f.metodo === m && f.capacidad === cap);
  const suma = (fs2: Fila[], k: keyof Fila) => fs2.reduce((s, f) => s + (f[k] as number), 0);
  const base = de("optimo");
  const kgMermaTotal = suma(base, "kgMerma"), kgUrgTotal = suma(base, "kgUrgentesTotal");

  tit(`A · DÍAS AISLADOS · ${base.length} días · capacidad ${CAPACIDAD_MIN_DEFECTO} min/área · objetivo ponderado`);
  log(`  Merma de esos días: ${kgMermaTotal.toFixed(1)} kg (${kgUrgTotal.toFixed(1)} kg con ≤ 24 h de vida útil).\n`);
  log("  " + "Método".padEnd(22) + ["kg aprov.", "% merma", "kg pond.", "kg urg.", "kg verif.", "$ recup.", "recetas", "apt. media"]
    .map((h) => h.padStart(11)).join(""));
  linea();
  const resumenA: Record<string, unknown>[] = [];
  for (const m of ["lote_a_lote", "seleccion_conjunta", "optimo", ...(rapido ? [] : ["optimo_kg"])]) {
    const fs2 = de(m);
    const kg = suma(fs2, "kg");
    const aptMedia = kg > 0 ? fs2.reduce((s, f) => s + f.aptitudMedia * f.kg, 0) / kg : 0;
    const fila = { metodo: m, kg, pctMerma: kg / kgMermaTotal, kgPonderados: suma(fs2, "kgPonderados"),
      kgUrgentes: suma(fs2, "kgUrgentes"), kgVerificables: suma(fs2, "kgVerificables"), costo: suma(fs2, "costo"),
      recetas: suma(fs2, "recetas"), aptitudMedia: aptMedia };
    resumenA.push(fila);
    log("  " + (m === "optimo_kg" ? "Optimización (solo kg)" : CORTO[m]).padEnd(22)
      + [kg.toFixed(1), pct(fila.pctMerma), fila.kgPonderados.toFixed(1), fila.kgUrgentes.toFixed(1),
        fila.kgVerificables.toFixed(1), fila.costo.toFixed(2), String(fila.recetas), aptMedia.toFixed(1)]
        .map((x) => x.padStart(11)).join(""));
  }
  log("\n  kg pond. = Σ kg × aptitud/100 × (1 + 0,5·urgencia): el objetivo que se optimiza.");
  log("  kg verif. = kilos que una producción real de la receta, dentro de la vida útil, habría absorbido.");

  // significación pareada por día
  tit("¿LA MEJORA ES REAL? · bootstrap pareado por día, 2 000 remuestreos, IC 95 %");
  const sig: Record<string, unknown>[] = [];
  const opt = de("optimo");
  for (const ref of ["lote_a_lote", "seleccion_conjunta"]) {
    const r = de(ref);
    for (const k of ["kgPonderados", "kg", "kgUrgentes", "kgVerificables"] as const) {
      const a = r.map((f) => f[k]), b = opt.map((f) => f[k]);
      const d = bootstrapDiferencia(a, b);
      const gana = b.filter((x, i) => x > a[i] + 1e-6).length, pierde = b.filter((x, i) => x < a[i] - 1e-6).length;
      const veredicto = d.inf > 0 ? "significativa a favor" : d.sup < 0 ? "significativa en contra" : "no significativa";
      log(`  Optimización − ${CORTO[ref].padEnd(19)} ${k.padEnd(15)} Δ/día ${(d.media >= 0 ? "+" : "") + f3(d.media)}`
        + `  IC [${f3(d.inf)}, ${f3(d.sup)}]  ${veredicto.padEnd(23)} mejor ${gana} · peor ${pierde} días`);
      sig.push({ referencia: ref, metrica: k, diferencia_dia: d.media, ic_inf: d.inf, ic_sup: d.sup, veredicto, dias_mejor: gana, dias_peor: pierde, dias: a.length });
    }
  }

  // resolvedor
  tit("RESOLVEDOR · tiempos de respuesta y calidad de la solución (capacidad por defecto)");
  const ms = opt.map((f) => f.ms).sort((a, b) => a - b);
  const q = (p: number) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
  const estados = opt.reduce<Record<string, number>>((a, f) => ((a[f.estado] = (a[f.estado] ?? 0) + 1), a), {});
  log(`  Días: ${opt.length} · estados: ${Object.entries(estados).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  log(`  Óptimo demostrado (brecha 0): ${pct(opt.filter((f) => f.estado === "optimo").length / opt.length)} de los días; brecha media ${pct(media(opt.map((f) => f.brecha)))}, máxima ${pct(Math.max(...opt.map((f) => f.brecha)))}`);
  log(`  Tiempo (ms): mediana ${q(0.5)} · p90 ${q(0.9)} · p95 ${q(0.95)} · máximo ${ms.at(-1)}`);
  log(`  Nodos: mediana ${[...opt.map((f) => f.nodos)].sort((a, b) => a - b)[Math.floor(opt.length / 2)]} · máximo ${Math.max(...opt.map((f) => f.nodos))}`);
  const msRef = de("lote_a_lote").map((f) => f.ms);
  log(`  Referencia: el motor lote a lote tarda ${media(msRef).toFixed(0)} ms de media por día.`);
  const porLotes = [5, 10, 15, 100].map((hasta, i, arr) => {
    const desde = i ? arr[i - 1] : 0;
    const g = opt.filter((f) => f.lotes > desde && f.lotes <= hasta);
    return { lotes: `${desde + 1}–${hasta}`, dias: g.length, msMedio: media(g.map((f) => f.ms)), msMax: g.length ? Math.max(...g.map((f) => f.ms)) : 0 };
  }).filter((x) => x.dias);
  for (const p of porLotes) log(`    ${p.lotes.padEnd(8)} lotes: ${String(p.dias).padStart(4)} días · ${p.msMedio.toFixed(0).padStart(5)} ms de media · ${String(p.msMax).padStart(5)} ms máx.`);

  // B · sensibilidad
  let sens: Record<string, unknown>[] = [];
  if (!rapido) {
    tit("B · SENSIBILIDAD A LA CAPACIDAD · kg aprovechados (kg ponderados) en los días aislados");
    log("  " + "Capacidad".padEnd(14) + ["Lote a lote", "Selección conj.", "Optimización", "Mejora vs lote a lote"].map((h) => h.padStart(22)).join(""));
    linea();
    for (const cap of capacidades) {
      const r = (m: string) => ({ kg: suma(de(m, cap), "kg"), p: suma(de(m, cap), "kgPonderados") });
      const a = r("lote_a_lote"), b = r("seleccion_conjunta"), c = r("optimo");
      sens.push({ capacidad: Number.isFinite(cap) ? cap : "sin_limite", kg_lote_a_lote: a.kg, kg_seleccion: b.kg, kg_optimo: c.kg,
        pond_lote_a_lote: a.p, pond_seleccion: b.p, pond_optimo: c.p });
      const fmt = (x: { kg: number; p: number }) => `${x.kg.toFixed(1)} (${x.p.toFixed(1)})`;
      log("  " + (Number.isFinite(cap) ? `${cap} min` : "sin límite").padEnd(14)
        + [fmt(a), fmt(b), fmt(c), `${pct(c.kg / a.kg - 1)} (${pct(c.p / a.p - 1)})`].map((x) => x.padStart(22)).join(""));
    }
    log("\n  Con poca capacidad hay que elegir qué preparaciones abrir: ahí la optimización conjunta");
    log("  marca la diferencia. Sin límite, la ventaja que queda es la de repartir los lotes entre recetas.");
  }

  // ---------------------------------------------------------------------
  // D · simulación continua
  // ---------------------------------------------------------------------
  let sim: Record<string, unknown>[] = [];
  if (!rapido) {
    tit("D · SIMULACIÓN CONTINUA · enero a junio, lo no aprovechado sigue disponible mientras no venza");
    const o: OpcionesPlan = { modo: "potencial", capacidadMin: CAPACIDAD_MIN_DEFECTO, maxMs: 4000, maxNodos: 6000 };
    const tiemposSim: { lotes: number; ms: number; estado: string; brecha: number }[] = [];
    for (const [m, f] of METODOS) {
      const restante = new Map(todos.map((l) => [l.id, l.cantidad]));
      let kg = 0, pond = 0, verif = 0, recetas = 0;
      for (const d of dias) {
        const ahora = ahoraDe(d);
        const pend = todos.filter((l) => l.registradoEn <= ahora && l.venceEn > ahora && (restante.get(l.id) ?? 0) > 0.01)
          .map((l) => ({ ...l, cantidad: restante.get(l.id)! }));
        if (!pend.length) continue;
        const inv = await repo.inventarioDisponible(ahora);
        const plan = f(pend, catalogo, inv, cargas, ahora, o);
        if (m === "optimo") tiemposSim.push({ lotes: pend.length, ms: plan.ms, estado: plan.solver!.estado, brecha: plan.solver!.brecha });
        const v = verificarPlan(plan, pend, ahora, o, inv);
        violTotal.push(...v.map((x) => `sim ${d} ${m}: ${x}`));
        for (const a of plan.asignaciones) for (const x of a.lotes) restante.set(x.lote.id, (restante.get(x.lote.id) ?? 0) - x.kg);
        kg += plan.kgAprovechados; pond += plan.kgPonderados; verif += kgVerificables(plan, ahora); recetas += plan.asignaciones.length;
      }
      const total = todos.reduce((s, l) => s + l.cantidad, 0);
      sim.push({ metodo: m, kg, pctMerma: kg / total, kgPonderados: pond, kgVerificables: verif, recetas, kgSinAprovechar: total - kg });
    }
    const total = todos.reduce((s, l) => s + l.cantidad, 0);
    log(`  Merma total del periodo: ${total.toFixed(1)} kg\n`);
    log("  " + "Método".padEnd(22) + ["kg aprov.", "% merma", "kg pond.", "kg verif.", "recetas"].map((h) => h.padStart(11)).join(""));
    linea();
    for (const s of sim.filter((x) => x.metodo !== "tiempos_optimo"))
      log("  " + CORTO[s.metodo as string].padEnd(22) + [(s.kg as number).toFixed(1), pct(s.pctMerma as number),
        (s.kgPonderados as number).toFixed(1), (s.kgVerificables as number).toFixed(1), String(s.recetas)].map((x) => x.padStart(11)).join(""));
    const t = tiemposSim.map((x) => x.ms).sort((a, b) => a - b);
    const lotesSim = tiemposSim.map((x) => x.lotes);
    log(`\n  Resolvedor en la simulación (${tiemposSim.length} días, ${Math.min(...lotesSim)}–${Math.max(...lotesSim)} lotes pendientes por día,`
      + ` media ${media(lotesSim).toFixed(1)}):`);
    log(`  óptimo demostrado ${pct(tiemposSim.filter((x) => x.estado === "optimo").length / tiemposSim.length)} · brecha máxima ${pct(Math.max(...tiemposSim.map((x) => x.brecha)))}`
      + ` · ms mediana ${t[Math.floor(t.length / 2)]} · p95 ${t[Math.floor(0.95 * t.length)]} · máximo ${t.at(-1)}`);
    sim.push({ metodo: "tiempos_optimo", lotesMedios: media(lotesSim), lotesMax: Math.max(...lotesSim), msMediana: t[Math.floor(t.length / 2)], msP95: t[Math.floor(0.95 * t.length)], msMax: t.at(-1)!,
      pctOptimo: tiemposSim.filter((x) => x.estado === "optimo").length / tiemposSim.length, brechaMax: Math.max(...tiemposSim.map((x) => x.brecha)) });
  }

  // ---------------------------------------------------------------------
  // E · estrés: todos los lotes vigentes del día, sin descontar nada
  // ---------------------------------------------------------------------
  let estres: Record<string, unknown>[] = [];
  if (!rapido) {
    tit("E · ESTRÉS · un día de cada semana con TODOS los lotes vigentes (instancias mayores que las reales)");
    const o: OpcionesPlan = { modo: "potencial", capacidadMin: CAPACIDAD_MIN_DEFECTO, maxMs: 4000, maxNodos: 6000 };
    for (const d of dias.filter((_, i) => i % 7 === 3)) {
      const ahora = ahoraDe(d);
      const vig = todos.filter((l) => l.registradoEn <= ahora && l.venceEn > ahora);
      const inv = await repo.inventarioDisponible(ahora);
      const plan = planOptimo(vig, catalogo, inv, cargas, ahora, o);
      const v = verificarPlan(plan, vig, ahora, o, inv);
      violTotal.push(...v.map((x) => `estres ${d}: ${x}`));
      estres.push({ dia: d, lotes: vig.length, variables: plan.solver!.variables, restricciones: plan.solver!.restricciones,
        binarias: plan.solver!.binarias, nodos: plan.solver!.nodos, ms: plan.ms, estado: plan.solver!.estado, brecha: plan.solver!.brecha });
    }
    const t = estres.map((e) => e.ms as number).sort((a, b) => a - b);
    log(`  ${estres.length} días · ${Math.min(...estres.map((e) => e.lotes as number))}–${Math.max(...estres.map((e) => e.lotes as number))} lotes · `
      + `hasta ${Math.max(...estres.map((e) => e.variables as number))} variables y ${Math.max(...estres.map((e) => e.restricciones as number))} restricciones`);
    log(`  óptimo demostrado ${pct(estres.filter((e) => e.estado === "optimo").length / estres.length)} · brecha máxima ${pct(Math.max(...estres.map((e) => e.brecha as number)))}`
      + ` · ms mediana ${t[Math.floor(t.length / 2)]} · máximo ${t.at(-1)} (límite 4 000 ms)`);
  }

  // ---------------------------------------------------------------------
  tit("RESTRICCIONES · verificador independiente sobre todos los planes");
  log(`  Planes verificados: ${filas.length + (rapido ? 0 : 3 * dias.length + estres.length)} · violaciones: ${violTotal.length}`);
  for (const v of violTotal.slice(0, 20)) log("    " + v);
  log("  (sanidad R0–R5, disponibilidad de cada lote, escala máxima, capacidad por área,");
  log("   una preparación por receta y día, existencias de bodega)");

  tit("CONCLUSIÓN");
  const rA = (m: string) => resumenA.find((r) => r.metodo === m)! as Record<string, number>;
  const mejorRef = rA("lote_a_lote").kgPonderados >= rA("seleccion_conjunta").kgPonderados ? "lote_a_lote" : "seleccion_conjunta";
  const ganPond = rA("optimo").kgPonderados / rA(mejorRef).kgPonderados - 1;
  const ganKg = rA("optimo").kg / rA(mejorRef).kg - 1;
  log(`  Frente al mejor uso del motor actual (${CORTO[mejorRef].toLowerCase()}), la optimización conjunta`);
  log(`  cambia el objetivo ponderado en ${pct(ganPond)} y los kg aprovechados en ${pct(ganKg)}, con`);
  log(`  ${violTotal.length} violaciones de restricciones y una mediana de ${q(0.5)} ms por día.`);

  fs.writeFileSync(path.join(dirEv, "dias.csv"), csv(filas.map((f) => ({ ...f, capacidad: Number.isFinite(f.capacidad) ? f.capacidad : -1 }))));
  fs.writeFileSync(path.join(dirEv, "significacion.csv"), csv(sig));
  if (sens.length) fs.writeFileSync(path.join(dirEv, "sensibilidad-capacidad.csv"), csv(sens));
  if (sim.length) fs.writeFileSync(path.join(dirEv, "simulacion.csv"), csv(sim.filter((x) => x.metodo !== "tiempos_optimo")));
  if (estres.length) fs.writeFileSync(path.join(dirEv, "estres.csv"), csv(estres));
  fs.writeFileSync(path.join(dirEv, "resumen.json"), JSON.stringify({
    capacidadPorDefecto: CAPACIDAD_MIN_DEFECTO, dias: base.length, kgMerma: kgMermaTotal,
    resumen: resumenA, significacion: sig, resolvedor: { estados, msMediana: q(0.5), msP95: q(0.95), msMax: ms.at(-1), porLotes },
    sensibilidad: sens, simulacion: sim, estres, violaciones: violTotal.length,
  }, null, 2));
  log(`\n  Escrito en evidencias/3-experimentacion/optimizacion/ · ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
  fs.writeFileSync(path.join(dirEv, "experimento.txt"), texto.join("\n") + "\n");
}

principal().catch((e) => { console.error(e); process.exit(1); });
