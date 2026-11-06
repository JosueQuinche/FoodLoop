/**
 * FoodLoop · Planificación conjunta multi-lote y multi-receta
 *
 * El motor de seis etapas responde a «¿qué hago con ESTOS lotes?»: el
 * chef elige una selección y recibe las mejores recetas para ella. Este
 * módulo responde a otra pregunta: «¿cómo reparto TODO el excedente del
 * día entre varias recetas a la vez?», respetando lo que el motor
 * respeta y además la capacidad de cada área.
 *
 * FORMULACIÓN (programación lineal entera mixta)
 *
 *   Conjuntos   L  lotes vigentes del día
 *               R  recetas candidatas (las K mejores de cada lote según
 *                  el propio motor; solo parejas que superan la etapa 2)
 *               A  áreas de cocina
 *
 *   Variables   x(l,r) ≥ 0     kg del lote l que van a la receta r
 *               s(r)   ≥ 0     escala de la receta r (veces la receta base)
 *               y(r) ∈ {0,1}   se prepara la receta r hoy
 *
 *   Objetivo    max  Σ w(l,r)·x(l,r)  −  κ · Σ y(r)
 *                    w(l,r) = aptitud(l,r)/100 · (1 + β·urgencia(l))
 *               (con objetivo «kg»: w = 1). La aptitud es la del motor v4
 *               —criterio experto + componente aprendido—, de modo que
 *               el optimizador persigue el mismo criterio que el motor,
 *               pero sobre todo el día a la vez.
 *
 *   Restricciones
 *     (1) disponibilidad   Σ_r x(l,r) ≤ cantidad(l)                ∀ l
 *     (2) receta           Σ_{l de ingrediente i} x(l,r) ≤ req(r,i)·s(r)   ∀ r, i
 *     (3) escala           s(r) ≤ ESCALA_MAX · y(r)                ∀ r
 *    (3b) refuerzo         x(l,r) ≤ min(cantidad(l), req·ESCALA_MAX) · y(r)
 *     (4) capacidad        Σ_{r del área a} minutos(r)·y(r) ≤ C(a)  ∀ a
 *     (5) bodega           Σ_r req(r,j)·s(r) ≤ inventario(j)
 *                          para los ingredientes de bodega con existencias
 *                          registradas (los que no tienen registro se
 *                          suponen comprables, igual que en el motor)
 *     (6) sanidad          x(l,r) solo existe si la pareja (l,r) supera
 *                          las seis reglas de la etapa 2. R1–R4 son reglas
 *                          por lote y R5 depende del lote más urgente, de
 *                          modo que si cada lote cumple por separado, el
 *                          conjunto también cumple: la restricción es exacta.
 *
 * Se resuelve con ramificación y acotamiento (`ramificacion.ts`) sobre
 * el símplex (`simplex.ts`). La HEURÍSTICA DE RESPALDO es doble: el plan
 * del motor actual entra como incumbente inicial, y si los límites de
 * nodos o tiempo impiden mejorarlo se devuelve ese plan. Por
 * construcción el plan óptimo nunca es peor, en el objetivo, que el del
 * motor actual, y la brecha declara cuánto podría faltar para el óptimo.
 *
 * REFERENCIAS CON LAS QUE SE COMPARA (el «motor actual»)
 *
 *   lote a lote       el chef analiza cada lote por separado, del más
 *                     urgente al menos, y toma la primera receta del
 *                     motor que cabe en la capacidad del área; si esa
 *                     receta ya se prepara hoy, añade el lote a la olla.
 *   selección conjunta el chef selecciona todo el excedente pendiente,
 *                     toma la primera propuesta del motor, la ejecuta y
 *                     repite con lo que queda.
 */
import type { Lote, ItemCatalogo } from "../../modelo/tipos";
import { dictamenDe } from "../../modelo/tipos";
import type { VectorPesos, ModeloAprendido } from "../motor/pesos";
import {
  ejecutarModelo, evaluar, horasRestantes, aplicarRestricciones, REGLAS,
  ESCALA_MAX, HORIZONTE_URGENCIA_H,
} from "../motor/index";
import type { CodigoRestriccion, SalidaModelo } from "../motor/tipos";
import { resolverMIP, type SolucionMIP } from "./ramificacion";

/** Minutos de reproceso que cada área puede dedicar al excedente en el día. */
export const CAPACIDAD_MIN_DEFECTO = 120;
/** Recetas candidatas por lote que entran en la formulación. */
export const CANDIDATAS_POR_LOTE = 6;
/** Bonificación máxima por urgencia (β): un lote a punto de vencer vale ×1,5. */
export const PESO_URGENCIA = 0.5;
/** Coste fijo de abrir una preparación (κ), en kg ponderados. */
export const COSTO_PREPARACION = 0.05;

export type MetodoPlan = "optimo" | "lote_a_lote" | "seleccion_conjunta";

export interface OpcionesPlan {
  modo?: "operacion" | "potencial";
  /** Minutos por área; un número vale para todas. `Infinity` = sin límite. */
  capacidadMin?: number | Record<number, number>;
  candidatasPorLote?: number;
  pesoUrgencia?: number;
  costoPreparacion?: number;
  /** «ponderado» (por defecto) pondera cada kg por aptitud y urgencia; «kg», solo kilos. */
  objetivo?: "ponderado" | "kg";
  maxNodos?: number;
  maxMs?: number;
  pesos?: VectorPesos;
  modelo?: ModeloAprendido;
  reloj?: () => number;
  /**
   * Criterio con que se ordenan las recetas de cada lote en los planes
   * voraces (lote a lote, selección conjunta). Por defecto, la aptitud del
   * motor. Existe para la evaluación (Punto 4): permite construir el plan
   * del día con otro método de ordenamiento —popularidad, aleatorio…—
   * con exactamente el mismo procedimiento y las mismas restricciones.
   * No cambia lo que el plan óptimo maximiza.
   */
  ordenar?: (lote: Lote, vector: SalidaModelo["traza"]["vectores"][number]) => number;
}

export interface AsignacionPlan {
  item: ItemCatalogo;
  areaId: number;
  area: string;
  minutos: number;
  /** Lotes que consume y cuántos kg de cada uno. */
  lotes: { lote: Lote; kg: number }[];
  kg: number;
  escala: number;
  porciones: number;
  costoRecuperado: number;
  /** Aptitud del motor v4 para esta receta con exactamente estos kg. */
  aptitud: number;
  /** Falso si alguna regla sanitaria quedó aplazada (modo potencial). */
  autorizable: boolean;
}

export interface PlanDia {
  metodo: MetodoPlan;
  /** Etiqueta legible del método. */
  nombre: string;
  asignaciones: AsignacionPlan[];
  kgMerma: number;
  kgAprovechados: number;
  /** Σ kg × aptitud/100 × (1 + β·urgencia): el objetivo ponderado. */
  kgPonderados: number;
  /** Kilos de lotes con 24 h o menos de vida útil que se aprovechan. */
  kgUrgentes: number;
  kgUrgentesTotal: number;
  costoRecuperado: number;
  valorEnRiesgo: number;
  lotesSinAsignar: { lote: Lote; kgRestante: number; motivo: string }[];
  minutosPorArea: { areaId: number; area: string; usados: number; capacidad: number }[];
  /** Solo en el plan óptimo. */
  solver?: {
    estado: SolucionMIP["estado"] | "respaldo";
    valor: number; cota: number; brecha: number;
    nodos: number; iteracionesLP: number;
    variables: number; restricciones: number; binarias: number;
    /** Valor del objetivo del plan del motor actual (incumbente inicial). */
    valorReferencia: number;
  };
  ms: number;
}

// ---------------------------------------------------------------------
// Contexto común: candidatas, pesos y capacidad
// ---------------------------------------------------------------------

interface Contexto {
  lotes: Lote[];
  catalogo: ItemCatalogo[];
  inventario: Map<number, number>;
  cargas: Map<number, number>;
  ahora: Date;
  o: Required<Pick<OpcionesPlan, "modo" | "candidatasPorLote" | "pesoUrgencia" | "costoPreparacion" | "objetivo" | "maxNodos" | "maxMs">> & OpcionesPlan;
  /** Aptitud del motor para cada pareja admisible (lote, receta). */
  aptitud: Map<number, Map<number, number>>;
  /** Recetas admisibles de cada lote, ordenadas por aptitud. */
  ranking: Map<number, ItemCatalogo[]>;
  porId: Map<number, ItemCatalogo>;
}

const urgenciaDe = (l: Lote, ahora: Date) =>
  Math.max(0, Math.min(1, (HORIZONTE_URGENCIA_H - horasRestantes(l, ahora)) / HORIZONTE_URGENCIA_H));

function capacidad(ctx: Contexto, areaId: number): number {
  const c = ctx.o.capacidadMin ?? CAPACIDAD_MIN_DEFECTO;
  return typeof c === "number" ? c : c[areaId] ?? CAPACIDAD_MIN_DEFECTO;
}

/** w(l,r): lo que vale cada kg del lote l en la receta r. */
function pesoKg(ctx: Contexto, l: Lote, r: number, objetivo = ctx.o.objetivo): number {
  if (objetivo === "kg") return 1;
  const apt = ctx.aptitud.get(l.id)?.get(r) ?? 0;
  return (apt / 100) * (1 + ctx.o.pesoUrgencia * urgenciaDe(l, ctx.ahora));
}

function contexto(
  lotes: Lote[], catalogo: ItemCatalogo[], inventario: Map<number, number>,
  cargas: Map<number, number>, ahora: Date, opciones: OpcionesPlan,
): Contexto {
  const o = {
    modo: "operacion" as const, candidatasPorLote: CANDIDATAS_POR_LOTE,
    pesoUrgencia: PESO_URGENCIA, costoPreparacion: COSTO_PREPARACION,
    objetivo: "ponderado" as const, maxNodos: 4000, maxMs: 3000,
    ...opciones,
  };
  const aptitud = new Map<number, Map<number, number>>();
  const ranking = new Map<number, ItemCatalogo[]>();
  const vigentes = lotes.filter((l) => l.cantidad > 1e-6 && horasRestantes(l, ahora) > 0);
  for (const l of vigentes) {
    // El propio motor decide qué parejas son admisibles y cuánto valen.
    const s = ejecutarModelo([l], catalogo, inventario, cargas, ahora, {
      topN: 100_000, modo: o.modo, pesos: o.pesos, modelo: o.modelo,
    });
    aptitud.set(l.id, new Map(s.resultados.map((r) => [r.item.id, r.aptitud])));
    let orden = s.resultados.map((r) => r.item);
    if (o.ordenar) {
      const vec = new Map(s.traza.vectores.map((v) => [v.receta, v]));
      const punt = new Map(orden.map((it) => [it.codigo, o.ordenar!(l, vec.get(it.codigo)!)]));
      orden = [...orden].sort((x, y) => punt.get(y.codigo)! - punt.get(x.codigo)! || x.codigo.localeCompare(y.codigo));
    }
    ranking.set(l.id, orden);
  }
  return {
    lotes: vigentes, catalogo, inventario, cargas, ahora, o, aptitud, ranking,
    porId: new Map(catalogo.map((c) => [c.id, c])),
  };
}

// ---------------------------------------------------------------------
// Construcción del plan a partir de una asignación
// ---------------------------------------------------------------------

type Asignacion = Map<number, Map<number, number>>;   // receta → (lote → kg)

const aplazablesDe = (modo: string): CodigoRestriccion[] => (modo === "potencial" ? ["R1", "R4"] : []);

function construirPlan(
  ctx: Contexto, metodo: MetodoPlan, asig: Asignacion, ms: number,
  solver?: PlanDia["solver"],
): PlanDia {
  const porLote = new Map(ctx.lotes.map((l) => [l.id, l]));
  const usadoLote = new Map<number, number>();
  const asignaciones: AsignacionPlan[] = [];

  for (const [rid, lotes] of asig) {
    const item = ctx.porId.get(rid)!;
    const filas = [...lotes].filter(([, kg]) => kg > 1e-4)
      .map(([lid, kg]) => ({ lote: porLote.get(lid)!, kg: Math.round(kg * 1000) / 1000 }));
    if (!filas.length) continue;
    for (const f of filas) usadoLote.set(f.lote.id, (usadoLote.get(f.lote.id) ?? 0) + f.kg);
    // escala: la que exige el ingrediente más demandado
    const porIng = new Map<number, number>();
    for (const f of filas) porIng.set(f.lote.ingredienteId, (porIng.get(f.lote.ingredienteId) ?? 0) + f.kg);
    let escala = 0;
    for (const [ing, kg] of porIng) {
      const req = item.requisitos.find((r) => r.ingredienteId === ing);
      if (req && req.cantidad > 0) escala = Math.max(escala, kg / req.cantidad);
    }
    const copias = filas.map((f) => ({ ...f.lote, cantidad: f.kg }));
    const r = evaluar(copias, item, ctx.inventario, ctx.cargas.get(item.areaId) ?? 0, ctx.ahora,
      ctx.o.pesos, ctx.o.modelo);
    const autorizable = aplicarRestricciones(copias, item, ctx.ahora).admisible;
    asignaciones.push({
      item, areaId: item.areaId, area: item.area, minutos: item.minutos,
      lotes: filas, kg: filas.reduce((a, f) => a + f.kg, 0),
      escala: Math.round(Math.min(ESCALA_MAX, escala) * 100) / 100,
      porciones: Math.round(item.porcionesBase * Math.min(ESCALA_MAX, escala)),
      costoRecuperado: Math.round(filas.reduce((a, f) => a + f.kg * f.lote.costoUnitario, 0) * 100) / 100,
      aptitud: r.aptitud, autorizable,
    });
  }
  asignaciones.sort((a, b) => b.kg - a.kg || a.item.codigo.localeCompare(b.item.codigo));

  const urgente = (l: Lote) => horasRestantes(l, ctx.ahora) <= 24;
  let kgPonderados = 0, kgUrgentes = 0;
  for (const a of asignaciones)
    for (const f of a.lotes) {
      kgPonderados += f.kg * pesoKg(ctx, f.lote, a.item.id, "ponderado");
      if (urgente(f.lote)) kgUrgentes += f.kg;
    }

  const areas = new Map<number, string>();
  for (const l of ctx.lotes) for (const r of ctx.ranking.get(l.id) ?? []) areas.set(r.areaId, r.area);
  for (const a of asignaciones) areas.set(a.areaId, a.area);

  const lotesSinAsignar = ctx.lotes
    .map((l) => ({ lote: l, kgRestante: Math.round((l.cantidad - (usadoLote.get(l.id) ?? 0)) * 1000) / 1000 }))
    .filter((x) => x.kgRestante > 0.01)
    .map((x) => ({
      ...x,
      motivo: (ctx.ranking.get(x.lote.id) ?? []).length === 0
        ? motivoSinReceta(x.lote, ctx)
        : (usadoLote.get(x.lote.id) ?? 0) > 0
          ? "excede lo que las recetas elegidas pueden absorber a su escala máxima"
          : "la capacidad de las áreas se dedicó a preparaciones de mayor valor",
    }));

  return {
    metodo, nombre: NOMBRES[metodo], asignaciones,
    kgMerma: ctx.lotes.reduce((a, l) => a + l.cantidad, 0),
    kgAprovechados: asignaciones.reduce((a, x) => a + x.kg, 0),
    kgPonderados,
    kgUrgentes,
    kgUrgentesTotal: ctx.lotes.filter(urgente).reduce((a, l) => a + l.cantidad, 0),
    costoRecuperado: asignaciones.reduce((a, x) => a + x.costoRecuperado, 0),
    valorEnRiesgo: ctx.lotes.reduce((a, l) => a + l.cantidad * l.costoUnitario, 0),
    lotesSinAsignar,
    minutosPorArea: [...areas].sort((a, b) => a[0] - b[0]).map(([areaId, area]) => ({
      areaId, area, capacidad: capacidad(ctx, areaId),
      usados: asignaciones.filter((a) => a.areaId === areaId).reduce((s, a) => s + a.minutos, 0),
    })),
    ...(solver ? { solver } : {}),
    ms,
  };
}

/** Por qué un lote no tiene ninguna receta admisible, en palabras de cocina. */
function motivoSinReceta(l: Lote, ctx: Contexto): string {
  if (ctx.o.modo === "operacion" && dictamenDe(l) === "pendiente")
    return "falta su dictamen sanitario: no se midió (el modo potencial lo muestra)";
  if (dictamenDe(l) === "no_apto") return "dictamen sanitario desfavorable";
  // La regla que más recetas descarta para este lote, según la etapa 2.
  const conteo = new Map<string, number>();
  for (const item of ctx.catalogo) {
    const v = aplicarRestricciones([l], item, ctx.ahora, aplazablesDe(ctx.o.modo));
    if (!v.admisible && v.decisiva && v.decisiva !== "R0") conteo.set(v.decisiva, (conteo.get(v.decisiva) ?? 0) + 1);
  }
  const top = [...conteo].sort((a, b) => b[1] - a[1])[0];
  return top ? `ninguna receta admisible: ${REGLAS[top[0] as CodigoRestriccion].motivo.toLowerCase()}`
    : "ninguna receta del recetario lleva este ingrediente";
}

export const NOMBRES: Record<MetodoPlan, string> = {
  optimo: "Optimización conjunta (programación entera)",
  lote_a_lote: "Motor actual · lote a lote",
  seleccion_conjunta: "Motor actual · selección conjunta",
};

/** Valor del objetivo de una asignación, con los pesos del contexto. */
function valorObjetivo(ctx: Contexto, asig: Asignacion): number {
  const porLote = new Map(ctx.lotes.map((l) => [l.id, l]));
  let v = 0;
  for (const [rid, lotes] of asig) {
    let usada = false;
    for (const [lid, kg] of lotes) if (kg > 1e-6) { v += kg * pesoKg(ctx, porLote.get(lid)!, rid); usada = true; }
    if (usada) v -= ctx.o.costoPreparacion;
  }
  return v;
}

// ---------------------------------------------------------------------
// Referencias: el motor actual
// ---------------------------------------------------------------------

function minutosUsados(ctx: Contexto, asig: Asignacion, areaId: number): number {
  let m = 0;
  for (const rid of asig.keys()) { const it = ctx.porId.get(rid)!; if (it.areaId === areaId) m += it.minutos; }
  return m;
}

/** Ingredientes de bodega con existencias registradas que no son merma hoy. */
function bodega(ctx: Contexto): Map<number, number> {
  const deMerma = new Set(ctx.lotes.map((l) => l.ingredienteId));
  return new Map([...ctx.inventario].filter(([ing, kg]) => kg > 0 && !deMerma.has(ing)));
}

/** Escala que exige lo ya asignado a la receta: la del ingrediente más demandado. */
function escalaActual(ctx: Contexto, asig: Asignacion, item: ItemCatalogo): number {
  const porLote = new Map(ctx.lotes.map((x) => [x.id, x]));
  const porIng = new Map<number, number>();
  for (const [lid, kg] of asig.get(item.id) ?? new Map<number, number>()) {
    const ing = porLote.get(lid)!.ingredienteId;
    porIng.set(ing, (porIng.get(ing) ?? 0) + kg);
  }
  let e = 0;
  for (const [ing, kg] of porIng) {
    const q = item.requisitos.find((r) => r.ingredienteId === ing);
    if (q && q.cantidad > 0) e = Math.max(e, kg / q.cantidad);
  }
  return e;
}

/**
 * Escala máxima a la que puede llegar la receta: ESCALA_MAX, o menos si
 * la bodega no alcanza para el resto de ingredientes, contando lo que
 * ya consumen las demás recetas del día.
 */
function escalaMaxima(ctx: Contexto, asig: Asignacion, item: ItemCatalogo): number {
  let e = ESCALA_MAX;
  for (const [ing, inv] of bodega(ctx)) {
    const q = item.requisitos.find((r) => r.ingredienteId === ing);
    if (!q || q.cantidad <= 0) continue;
    let usada = 0;
    for (const rid of asig.keys()) {
      if (rid === item.id) continue;
      const otra = ctx.porId.get(rid)!;
      const qo = otra.requisitos.find((r) => r.ingredienteId === ing);
      if (qo) usada += qo.cantidad * escalaActual(ctx, asig, otra);
    }
    e = Math.min(e, Math.max(0, (inv - usada) / q.cantidad));
  }
  return e;
}

/** Cuántos kg más del lote admite la receta sin pasar su escala máxima. */
function holgura(ctx: Contexto, asig: Asignacion, item: ItemCatalogo, l: Lote): number {
  const req = item.requisitos.find((r) => r.ingredienteId === l.ingredienteId);
  if (!req) return 0;
  const porLote = new Map(ctx.lotes.map((x) => [x.id, x]));
  let ya = 0;
  for (const [lid, kg] of asig.get(item.id) ?? new Map())
    if (porLote.get(lid)?.ingredienteId === l.ingredienteId) ya += kg;
  return Math.max(0, req.cantidad * escalaMaxima(ctx, asig, item) - ya);
}

function loteALote(ctx: Contexto): Asignacion {
  const asig: Asignacion = new Map();
  const orden = [...ctx.lotes].sort((a, b) =>
    horasRestantes(a, ctx.ahora) - horasRestantes(b, ctx.ahora) || a.codigo.localeCompare(b.codigo));
  for (const l of orden) {
    for (const item of ctx.ranking.get(l.id) ?? []) {
      const yaSePrepara = asig.has(item.id);
      if (!yaSePrepara && minutosUsados(ctx, asig, item.areaId) + item.minutos > capacidad(ctx, item.areaId)) continue;
      // Lo que el motor usaría de este lote, sin pasar la escala máxima de la receta.
      const kg = Math.min(l.cantidad, holgura(ctx, asig, item, l));
      if (kg <= 1e-6) continue;
      const m = asig.get(item.id) ?? new Map<number, number>();
      m.set(l.id, (m.get(l.id) ?? 0) + kg);
      asig.set(item.id, m);
      break;
    }
  }
  return asig;
}

function seleccionConjunta(ctx: Contexto): Asignacion {
  const asig: Asignacion = new Map();
  const restante = new Map(ctx.lotes.map((l) => [l.id, l.cantidad]));
  for (let vuelta = 0; vuelta < 100; vuelta++) {
    const vivos = ctx.lotes.filter((l) => (restante.get(l.id) ?? 0) > 0.01)
      .map((l) => ({ ...l, cantidad: restante.get(l.id)! }));
    if (!vivos.length) break;
    const s = ejecutarModelo(vivos, ctx.catalogo, ctx.inventario, ctx.cargas, ctx.ahora, {
      topN: 100_000, modo: ctx.o.modo, pesos: ctx.o.pesos, modelo: ctx.o.modelo,
    });
    const elegido = s.resultados.find((r) => !asig.has(r.item.id)
      && minutosUsados(ctx, asig, r.item.areaId) + r.item.minutos <= capacidad(ctx, r.item.areaId)
      && r.aportes.some((a) => a.cantidadUsada > 1e-6));
    if (!elegido) break;
    const m = new Map<number, number>();
    asig.set(elegido.item.id, m);
    for (const a of elegido.aportes) {
      // lo que propone el motor, sin pasar la escala que la bodega permite
      const kg = Math.min(a.cantidadUsada, restante.get(a.lote.id) ?? 0,
        holgura(ctx, asig, elegido.item, ctx.lotes.find((l) => l.id === a.lote.id)!));
      if (kg <= 1e-6) continue;
      m.set(a.lote.id, (m.get(a.lote.id) ?? 0) + kg);
      restante.set(a.lote.id, (restante.get(a.lote.id) ?? 0) - kg);
    }
    if (!m.size) asig.delete(elegido.item.id);
  }
  return asig;
}

export function planLoteALote(
  lotes: Lote[], catalogo: ItemCatalogo[], inventario: Map<number, number>,
  cargas: Map<number, number>, ahora: Date, opciones: OpcionesPlan = {},
): PlanDia {
  const reloj = opciones.reloj ?? (() => Date.now());
  const t0 = reloj();
  const ctx = contexto(lotes, catalogo, inventario, cargas, ahora, opciones);
  return construirPlan(ctx, "lote_a_lote", loteALote(ctx), reloj() - t0);
}

export function planSeleccionConjunta(
  lotes: Lote[], catalogo: ItemCatalogo[], inventario: Map<number, number>,
  cargas: Map<number, number>, ahora: Date, opciones: OpcionesPlan = {},
): PlanDia {
  const reloj = opciones.reloj ?? (() => Date.now());
  const t0 = reloj();
  const ctx = contexto(lotes, catalogo, inventario, cargas, ahora, opciones);
  return construirPlan(ctx, "seleccion_conjunta", seleccionConjunta(ctx), reloj() - t0);
}

// ---------------------------------------------------------------------
// Plan óptimo
// ---------------------------------------------------------------------

export function planOptimo(
  lotes: Lote[], catalogo: ItemCatalogo[], inventario: Map<number, number>,
  cargas: Map<number, number>, ahora: Date, opciones: OpcionesPlan = {},
): PlanDia {
  const reloj = opciones.reloj ?? (() => Date.now());
  const t0 = reloj();
  const ctx = contexto(lotes, catalogo, inventario, cargas, ahora, opciones);

  // --- variables ------------------------------------------------------
  // Candidatas: las K mejores recetas de cada lote según el motor, MÁS las
  // parejas que usa el plan del motor actual. Así ese plan siempre es
  // representable y entra como incumbente: el óptimo no puede ser peor.
  const ref = loteALote(ctx);
  const pares: { l: Lote; r: ItemCatalogo }[] = [];
  const recetas = new Map<number, ItemCatalogo>();
  const vistos = new Set<string>();
  const anadir = (l: Lote, r: ItemCatalogo) => {
    const k = `${l.id}|${r.id}`;
    if (vistos.has(k)) return;
    vistos.add(k); pares.push({ l, r }); recetas.set(r.id, r);
  };
  for (const l of ctx.lotes)
    for (const r of (ctx.ranking.get(l.id) ?? []).slice(0, ctx.o.candidatasPorLote)) anadir(l, r);
  const porIdLote = new Map(ctx.lotes.map((l) => [l.id, l]));
  for (const [rid, ls] of ref) for (const lid of ls.keys()) anadir(porIdLote.get(lid)!, ctx.porId.get(rid)!);
  const R = [...recetas.values()];
  // La escala s(r) solo hace falta si la receta pide algo a la bodega con
  // existencias registradas; si no, (2)+(3) equivalen a
  // Σ x ≤ req·ESCALA_MAX·y, y s se elimina para que el problema sea menor.
  const bod = bodega(ctx);
  const conBodega = R.filter((r) => r.requisitos.some((q) => bod.has(q.ingredienteId)));
  const nx = pares.length;
  const iS = new Map(conBodega.map((r, k) => [r.id, nx + k]));
  const iY = new Map(R.map((r, k) => [r.id, nx + conBodega.length + k]));
  const n = nx + conBodega.length + R.length;
  const iX = new Map(pares.map((p, k) => [`${p.l.id}|${p.r.id}`, k]));

  // --- objetivo -------------------------------------------------------
  const c = new Array<number>(n).fill(0);
  pares.forEach((p, k) => { c[k] = pesoKg(ctx, p.l, p.r.id); });
  for (const r of R) c[iY.get(r.id)!] = -ctx.o.costoPreparacion;

  // --- restricciones --------------------------------------------------
  const A: number[][] = [], b: number[] = [];
  const fila = () => new Array<number>(n).fill(0);
  // (1) disponibilidad
  for (const l of ctx.lotes) {
    const f = fila(); let hay = false;
    pares.forEach((p, k) => { if (p.l.id === l.id) { f[k] = 1; hay = true; } });
    if (hay) { A.push(f); b.push(l.cantidad); }
  }
  // (2)+(3) receta y escala, por receta e ingrediente de merma
  for (const r of R) {
    const ings = new Set(pares.filter((p) => p.r.id === r.id).map((p) => p.l.ingredienteId));
    const sr = iS.get(r.id);
    for (const ing of ings) {
      const req = r.requisitos.find((q) => q.ingredienteId === ing);
      if (!req) continue;
      const ks = pares.map((p, k) => (p.r.id === r.id && p.l.ingredienteId === ing ? k : -1)).filter((k) => k >= 0);
      // Con un solo lote y sin escala explícita, la fila la implica (3b).
      if (sr === undefined && ks.length < 2) continue;
      const f = fila();
      for (const k of ks) f[k] = 1;
      if (sr !== undefined) f[sr] = -req.cantidad;
      else f[iY.get(r.id)!] = -req.cantidad * ESCALA_MAX;
      A.push(f); b.push(0);
    }
    if (sr !== undefined) {
      const f = fila(); f[sr] = 1; f[iY.get(r.id)!] = -ESCALA_MAX;
      A.push(f); b.push(0);
    }
  }
  // (3b) refuerzo de la relajación: x(l,r) ≤ U(l,r)·y(r), con
  //      U = min(cantidad del lote, req·ESCALA_MAX). No cambia el conjunto
  //      de planes enteros (lo implican (1)–(3)), pero impide que la
  //      relajación «abra media receta» para pagar media capacidad, que es
  //      lo que la hace floja. Es la desigualdad clásica de cota variable.
  pares.forEach((p, k) => {
    const req = p.r.requisitos.find((q) => q.ingredienteId === p.l.ingredienteId);
    const U = Math.min(p.l.cantidad, (req?.cantidad ?? 0) * ESCALA_MAX);
    const f = fila(); f[k] = 1; f[iY.get(p.r.id)!] = -U;
    A.push(f); b.push(0);
  });
  // (4) capacidad por área
  for (const areaId of new Set(R.map((r) => r.areaId))) {
    const cap = capacidad(ctx, areaId);
    if (!Number.isFinite(cap)) continue;
    const f = fila();
    for (const r of R) if (r.areaId === areaId) f[iY.get(r.id)!] = r.minutos;
    A.push(f); b.push(cap);
  }
  // (5) bodega: ingredientes con existencias registradas que no son merma de hoy
  for (const [ing, inv] of bod) {
    if (!conBodega.some((r) => r.requisitos.some((q) => q.ingredienteId === ing))) continue;
    const f = fila();
    for (const r of conBodega) { const q = r.requisitos.find((x) => x.ingredienteId === ing); if (q) f[iS.get(r.id)!] = q.cantidad; }
    A.push(f); b.push(inv);
  }
  const binarias = R.map((r) => iY.get(r.id)!);

  // --- incumbente inicial: el plan del motor actual ----------------------
  const valorReferencia = valorObjetivo(ctx, ref);
  let incumbenteInicial: { x: number[]; valor: number } | undefined;
  {
    const x = new Array<number>(n).fill(0);
    let representable = true;
    for (const [rid, ls] of ref) {
      if (!iY.has(rid)) { representable = false; break; }
      x[iY.get(rid)!] = 1;
      const r = recetas.get(rid)!;
      let escala = 0;
      const porIng = new Map<number, number>();
      for (const [lid, kg] of ls) {
        const k = iX.get(`${lid}|${rid}`);
        if (k === undefined) { representable = false; break; }
        x[k] = kg;
        const ing = pares[k].l.ingredienteId;
        porIng.set(ing, (porIng.get(ing) ?? 0) + kg);
      }
      for (const [ing, kg] of porIng) {
        const q = r.requisitos.find((z) => z.ingredienteId === ing);
        if (q && q.cantidad > 0) escala = Math.max(escala, kg / q.cantidad);
      }
      if (iS.has(rid)) x[iS.get(rid)!] = Math.min(ESCALA_MAX, escala);
    }
    const factible = representable && A.every((fi, i) =>
      fi.reduce((s, a, j) => s + a * x[j], 0) <= b[i] + 1e-6);
    if (factible) incumbenteInicial = { x, valor: c.reduce((s, cj, j) => s + cj * x[j], 0) };
  }

  // --- heurística de redondeo -------------------------------------------
  const redondear = (x: readonly number[]) => {
    const puntaje = R.map((r) => {
      let v = 0;
      pares.forEach((p, k) => { if (p.r.id === r.id) v += c[k] * x[k]; });
      return { r, y: x[iY.get(r.id)!], v: v / Math.max(1, r.minutos) };
    }).filter((z) => z.y > 1e-6).sort((a, b) => b.v - a.v || a.r.codigo.localeCompare(b.r.codigo));
    const usado = new Map<number, number>();
    const f = new Map<number, 0 | 1>();
    for (const r of R) f.set(iY.get(r.id)!, 0);
    for (const z of puntaje) {
      const u = (usado.get(z.r.areaId) ?? 0) + z.r.minutos;
      if (u <= capacidad(ctx, z.r.areaId)) { usado.set(z.r.areaId, u); f.set(iY.get(z.r.id)!, 1); }
    }
    return f;
  };

  const sol = R.length
    ? resolverMIP({ c, A, b, binarias }, {
      maxNodos: ctx.o.maxNodos, maxMs: ctx.o.maxMs, redondear, incumbenteInicial, reloj: ctx.o.reloj,
    })
    : null;

  // --- respaldo -----------------------------------------------------------
  const usarRespaldo = !sol || !Number.isFinite(sol.valor) || sol.valor < valorReferencia - 1e-9;
  let asig: Asignacion;
  if (usarRespaldo) asig = ref;
  else {
    asig = new Map();
    pares.forEach((p, k) => {
      if (sol!.x[k] <= 1e-6 || sol!.x[iY.get(p.r.id)!] < 0.5) return;
      const m = asig.get(p.r.id) ?? new Map<number, number>();
      m.set(p.l.id, sol!.x[k]);
      asig.set(p.r.id, m);
    });
  }
  return construirPlan(ctx, "optimo", asig, reloj() - t0, {
    estado: usarRespaldo ? "respaldo" : sol!.estado,
    valor: usarRespaldo ? valorReferencia : sol!.valor,
    cota: sol?.cota ?? valorReferencia,
    brecha: sol?.brecha ?? 0,
    nodos: sol?.nodos ?? 0, iteracionesLP: sol?.iteracionesLP ?? 0,
    variables: n, restricciones: A.length, binarias: binarias.length,
    valorReferencia,
  });
}

// ---------------------------------------------------------------------
// Verificación independiente
// ---------------------------------------------------------------------

/**
 * Comprueba un plan contra TODAS las restricciones, sin usar nada del
 * resolvedor: si el resolvedor tuviera un error, esto lo detectaría.
 * Devuelve la lista de violaciones (vacía si el plan es válido).
 */
export function verificarPlan(
  plan: PlanDia, lotes: Lote[], ahora: Date, opciones: OpcionesPlan = {},
  inventario: Map<number, number> = new Map(),
): string[] {
  const v: string[] = [];
  const cap = (areaId: number) => {
    const c = opciones.capacidadMin ?? CAPACIDAD_MIN_DEFECTO;
    return typeof c === "number" ? c : c[areaId] ?? CAPACIDAD_MIN_DEFECTO;
  };
  const porLote = new Map(lotes.map((l) => [l.id, l]));
  const usado = new Map<number, number>();
  const recetas = new Set<number>();
  const minutos = new Map<number, number>();
  for (const a of plan.asignaciones) {
    if (recetas.has(a.item.id)) v.push(`${a.item.codigo}: receta repetida en el día`);
    recetas.add(a.item.id);
    minutos.set(a.areaId, (minutos.get(a.areaId) ?? 0) + a.item.minutos);
    const copias = a.lotes.map((f) => ({ ...porLote.get(f.lote.id)!, cantidad: f.kg }));
    const s = aplicarRestricciones(copias, a.item, ahora, aplazablesDe(opciones.modo ?? "operacion"));
    if (!s.admisible)
      v.push(`${a.item.codigo}: incumple ${s.incumplimientos.map((i) => `${i.regla} (${i.lote})`).join(", ")}`);
    const porIng = new Map<number, number>();
    for (const f of a.lotes) {
      usado.set(f.lote.id, (usado.get(f.lote.id) ?? 0) + f.kg);
      porIng.set(f.lote.ingredienteId, (porIng.get(f.lote.ingredienteId) ?? 0) + f.kg);
    }
    for (const [ing, kg] of porIng) {
      const req = a.item.requisitos.find((r) => r.ingredienteId === ing);
      if (!req) v.push(`${a.item.codigo}: usa un ingrediente que no lleva`);
      else if (kg > req.cantidad * ESCALA_MAX + 1e-3)
        v.push(`${a.item.codigo}: ${kg.toFixed(2)} kg superan la escala máxima`);
    }
  }
  for (const [lid, kg] of usado) {
    const l = porLote.get(lid);
    if (!l) v.push(`lote ${lid} desconocido`);
    else if (kg > l.cantidad + 1e-3) v.push(`${l.codigo}: se asignan ${kg.toFixed(2)} de ${l.cantidad} kg`);
  }
  for (const [areaId, m] of minutos)
    if (m > cap(areaId) + 1e-9) v.push(`área ${areaId}: ${m} de ${cap(areaId)} min`);
  // bodega: lo que piden las recetas a su escala no supera las existencias
  const deMerma = new Set(lotes.map((l) => l.ingredienteId));
  for (const [ing, inv] of inventario) {
    if (inv <= 0 || deMerma.has(ing)) continue;
    const pedido = plan.asignaciones.reduce((s, a) => {
      const q = a.item.requisitos.find((r) => r.ingredienteId === ing);
      return s + (q ? q.cantidad * a.escala : 0);
    }, 0);
    if (pedido > inv + 0.05) v.push(`bodega ${ing}: se piden ${pedido.toFixed(2)} de ${inv} kg`);
  }
  return v;
}
