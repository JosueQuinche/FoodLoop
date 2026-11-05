/**
 * FoodLoop · Laboratorio del modelo (Punto 3)
 *
 * La explicación de una recomendación responde «¿por qué esta receta?».
 * El laboratorio responde a las preguntas que hace quien tiene que
 * JUZGAR el modelo:
 *
 *   1. ¿Qué descartó y con qué regla?          agruparDescartes
 *   2. ¿Por qué esta y no la siguiente?         compararAlternativas
 *   3. ¿Dónde interviene el aprendizaje y cuánto?   intervencionAprendida
 *   4. ¿Cuánto tendría que cambiar un parámetro para que cambie la
 *      decisión?                                puntosDeQuiebre
 *   5. ¿Qué pasa si cambio un peso o una condición?  simular + compararEscenarios
 *
 * Nada de esto es un modelo aparte: todo se calcula ejecutando el mismo
 * motor (`ejecutarModelo`) o, para los puntos de quiebre, con la misma
 * fórmula de la etapa 4 aplicada a los vectores que la etapa 3 ya midió.
 * Por eso lo que el laboratorio enseña es lo que el sistema hace.
 *
 * Sin dependencias, como el resto del dominio.
 */
import type { Lote, ItemCatalogo, Resultado, Dictamen, EstadoProducto, Factor } from "../../modelo/tipos";
import { dictamenDe } from "../../modelo/tipos";
import {
  ejecutarModelo, REGLAS, APLAZABLES, PESOS, CARACTERISTICAS, PARAMETROS,
  MODELO_APRENDIDO, ALFA_MAXIMO, horasRestantes,
} from "../motor/index";
import type {
  VectorPesos, Caracteristica, SalidaModelo, CodigoRestriccion, ModeloAprendido, ModoModelo,
} from "../motor/index";

// =====================================================================
// Escenarios: qué se puede alterar
// =====================================================================

/** Cambio de condición sobre un lote concreto. Lo que no se indica, no cambia. */
export interface CondicionLote {
  loteId: number;
  temperaturaC?: number;
  /** Horas de vida útil que le quedan desde el instante de evaluación. */
  horasVidaUtil?: number;
  dictamen?: Dictamen;
  cantidad?: number;
  estadoProducto?: EstadoProducto;
}

export interface Escenario {
  /** Pesos expertos alterados; los no indicados conservan su valor. */
  pesos?: Partial<Record<Caracteristica, number>>;
  /** Peso del componente aprendido. Puede llevarse fuera de la cota de diseño para estudiarlo. */
  alfa?: number;
  condiciones?: CondicionLote[];
}

/** Aplica las condiciones a COPIAS de los lotes: nunca altera los originales. */
export function aplicarCondiciones(lotes: Lote[], condiciones: CondicionLote[] = [], ahora: Date): Lote[] {
  const porId = new Map(condiciones.map((c) => [c.loteId, c]));
  return lotes.map((l) => {
    const c = porId.get(l.id);
    if (!c) return l;
    const copia: Lote = { ...l };
    if (c.temperaturaC !== undefined) copia.temperaturaC = c.temperaturaC;
    if (c.cantidad !== undefined && c.cantidad > 0) copia.cantidad = c.cantidad;
    if (c.estadoProducto) copia.estadoProducto = c.estadoProducto;
    if (c.horasVidaUtil !== undefined)
      copia.venceEn = new Date(ahora.getTime() + c.horasVidaUtil * 3_600_000);
    if (c.dictamen) { copia.dictamen = c.dictamen; copia.aptoReproceso = c.dictamen === "apto"; }
    return copia;
  });
}

export function pesosDe(parciales: Escenario["pesos"] = {}): VectorPesos {
  return { ...PESOS, ...Object.fromEntries(Object.entries(parciales).filter(([, v]) => Number.isFinite(v))) } as VectorPesos;
}

export function modeloConAlfa(alfa?: number, base: ModeloAprendido = MODELO_APRENDIDO): ModeloAprendido {
  return alfa === undefined || !Number.isFinite(alfa) ? base : { ...base, alfa: Math.max(0, Math.min(1, alfa)) };
}

/** Ejecuta el motor completo bajo un escenario. */
export function ejecutarEscenario(
  lotes: Lote[], catalogo: ItemCatalogo[], inventario: Map<number, number>,
  cargas: Map<number, number>, ahora: Date, modo: ModoModelo, esc: Escenario = {}, topN = 100_000,
): { salida: SalidaModelo; lotes: Lote[]; pesos: VectorPesos; modelo: ModeloAprendido } {
  const ls = aplicarCondiciones(lotes, esc.condiciones, ahora);
  const pesos = pesosDe(esc.pesos);
  const modelo = modeloConAlfa(esc.alfa);
  const salida = ejecutarModelo(ls, catalogo, inventario, cargas, ahora, { topN, modo, pesos, modelo });
  return { salida, lotes: ls, pesos, modelo };
}

// =====================================================================
// 1 · Qué se descartó y por qué
// =====================================================================

export interface GrupoDescarte {
  regla: CodigoRestriccion;
  titulo: string;
  motivo: string;
  fundamento: string;
  recetas: { codigo: string; nombre: string; lote: string; observado: string }[];
}

export interface Descartes {
  /** Recetas del catálogo evaluadas. */
  total: number;
  admisibles: number;
  /** Recetas que no comparten ningún ingrediente (R0): no se listan una a una. */
  sinCoincidencia: number;
  grupos: GrupoDescarte[];
  /** En modo potencial: admisibles cuya autorización depende de medir algo. */
  aplazadas: { regla: string; motivo: string; recetas: number }[];
}

export function agruparDescartes(salida: SalidaModelo, catalogo: ItemCatalogo[]): Descartes {
  const nombre = new Map(catalogo.map((c) => [c.codigo, c.nombre]));
  const grupos = new Map<CodigoRestriccion, GrupoDescarte>();
  let sinCoincidencia = 0;
  for (const d of salida.traza.descartesDetallados) {
    if (!d.decisiva || d.decisiva === "R0") { sinCoincidencia++; continue; }
    const r = REGLAS[d.decisiva];
    const g = grupos.get(d.decisiva) ?? { regla: d.decisiva, titulo: r.titulo, motivo: r.motivo, fundamento: r.fundamento, recetas: [] };
    const inc = d.incumplimientos.find((i) => i.regla === d.decisiva) ?? d.incumplimientos[0];
    g.recetas.push({ codigo: d.receta, nombre: nombre.get(d.receta) ?? d.receta, lote: inc?.lote ?? "", observado: inc?.observado ?? "" });
    grupos.set(d.decisiva, g);
  }
  const aplazadas = new Map<string, number>();
  for (const r of salida.resultados)
    for (const f of r.faltaMedir ?? []) {
      const regla = Object.entries(APLAZABLES).find(([, m]) => f.includes(m))?.[0] ?? "—";
      aplazadas.set(regla, (aplazadas.get(regla) ?? 0) + 1);
    }
  const total = salida.traza.vectores.length + salida.traza.descartesDetallados.length;
  return {
    total, admisibles: salida.traza.vectores.length, sinCoincidencia,
    grupos: [...grupos.values()].sort((a, b) => a.regla.localeCompare(b.regla)),
    aplazadas: [...aplazadas].map(([regla, recetas]) => ({
      regla, recetas, motivo: APLAZABLES[regla as "R1" | "R4"] ?? "",
    })),
  };
}

// =====================================================================
// 2 · Por qué esta y no la siguiente
// =====================================================================

export interface FilaComparacion {
  factor: string;
  /** Peso con que entra en la aptitud (ya multiplicado por 1 − α si es experto). */
  peso: number;
  observadoA: string;
  observadoB: string;
  aporteA: number;
  aporteB: number;
  /** aporteA − aporteB: positivo, a favor de A. */
  diferencia: number;
  aprendido: boolean;
}

export interface ComparacionAlternativas {
  a: { codigo: string; nombre: string; aptitud: number };
  b: { codigo: string; nombre: string; aptitud: number };
  diferencia: number;
  filas: FilaComparacion[];
  /** Factores que más empujan a favor de A, en orden. */
  aFavor: FilaComparacion[];
  /** Factores en los que B es mejor. */
  enContra: FilaComparacion[];
  resumen: string;
}

const signo = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}`;

export function compararAlternativas(a: Resultado, b: Resultado): ComparacionAlternativas {
  const filas: FilaComparacion[] = a.factores.map((fa: Factor, i: number) => {
    const fb = b.factores[i];
    return {
      factor: fa.nombre, peso: fa.peso,
      observadoA: fa.valorObservado, observadoB: fb?.valorObservado ?? "—",
      aporteA: fa.contribucion, aporteB: fb?.contribucion ?? 0,
      diferencia: fa.contribucion - (fb?.contribucion ?? 0),
      aprendido: i >= CARACTERISTICAS.length,
    };
  });
  const relevantes = filas.filter((f) => Math.abs(f.diferencia) >= 0.05);
  const aFavor = relevantes.filter((f) => f.diferencia > 0).sort((x, y) => y.diferencia - x.diferencia);
  const enContra = relevantes.filter((f) => f.diferencia < 0).sort((x, y) => x.diferencia - y.diferencia);
  const diferencia = Math.round((a.aptitud - b.aptitud) * 10) / 10;
  const nombres = (fs: FilaComparacion[]) => fs.slice(0, 2)
    .map((f) => `${f.factor.charAt(0).toLowerCase()}${f.factor.slice(1)} (${signo(f.diferencia)})`).join(" y ");
  const resumen = diferencia === 0
    ? `«${a.item.nombre}» y «${b.item.nombre}» empatan en aptitud; decide el desempate declarado de la etapa 5.`
    : `«${a.item.nombre}» supera a «${b.item.nombre}» por ${diferencia.toFixed(1)} puntos. `
      + (aFavor.length ? `La diferencia la hacen sobre todo ${nombres(aFavor)}` : "")
      + (enContra.length ? `; «${b.item.nombre}» es mejor en ${nombres(enContra)}, pero no le alcanza.` : ".");
  return {
    a: { codigo: a.item.codigo, nombre: a.item.nombre, aptitud: a.aptitud },
    b: { codigo: b.item.codigo, nombre: b.item.nombre, aptitud: b.aptitud },
    diferencia, filas, aFavor, enContra, resumen,
  };
}

// =====================================================================
// 3 · Dónde interviene el aprendizaje
// =====================================================================

type Vector = SalidaModelo["traza"]["vectores"][number];

/**
 * Aptitud y valor de un vector con otros pesos y otro α, con la fórmula
 * de la etapa 4, incluido el redondeo a un decimal que usa el motor.
 */
export function aptitudCon(v: Vector, pesos: VectorPesos, alfa: number): { aptitud: number; valor: number } {
  let bruto = 0;
  for (const k of CARACTERISTICAS) bruto += v.valores[k] * pesos[k] * 100;
  const recortado = Math.max(0, Math.min(100, bruto));
  return {
    aptitud: Math.round(((1 - alfa) * recortado + alfa * 100 * v.afinidad) * 10) / 10,
    valor: Math.round(recortado * 10) / 10,
  };
}

/**
 * La primera receta con unos parámetros dados, con los MISMOS criterios
 * que la etapa 5: aptitud, valor, kilos de merma, ventana más corta y
 * código. Coincide con el motor en todos los lotes del histórico (lo
 * comprueba `npm run lab:demo`).
 */
export function primeraCon(vectores: Vector[], pesos: VectorPesos, alfa: number): string | null {
  let mejor: { v: Vector; a: number; val: number } | null = null;
  for (const v of vectores) {
    const { aptitud, valor } = aptitudCon(v, pesos, alfa);
    const gana = !mejor
      || aptitud > mejor.a
      || (aptitud === mejor.a && (valor > mejor.val
        || (valor === mejor.val && (v.kgUsados > mejor.v.kgUsados
          || (v.kgUsados === mejor.v.kgUsados && (v.horasConjunto < mejor.v.horasConjunto
            || (v.horasConjunto === mejor.v.horasConjunto && v.receta.localeCompare(mejor.v.receta) < 0)))))));
    if (gana) mejor = { v, a: aptitud, val: valor };
  }
  return mejor?.v.receta ?? null;
}

export interface IntervencionAprendida {
  alfa: number;
  /** Puntos de cada parte para las primeras candidatas. */
  candidatas: { codigo: string; nombre: string; aptitud: number; experto: number; aprendido: number; afinidad: number; probabilidad: number }[];
  /** Parte de la aptitud de la primera que viene del componente aprendido. */
  cuotaPrimera: number;
  /** Qué propondría el sistema sin aprendizaje (α = 0) y solo con él (α = 1). */
  primeraSinAprendizaje: { codigo: string; nombre: string } | null;
  primeraSoloAprendizaje: { codigo: string; nombre: string } | null;
  /** Verdadero si quitar el componente aprendido cambia la primera propuesta. */
  decide: boolean;
  resumen: string;
}

export function intervencionAprendida(
  salida: SalidaModelo, catalogo: ItemCatalogo[], pesos: VectorPesos, alfa: number, n = 8,
): IntervencionAprendida {
  const nombre = new Map(catalogo.map((c) => [c.codigo, c.nombre]));
  const res = salida.resultados.slice(0, n);
  const candidatas = res.map((r) => ({
    codigo: r.item.codigo, nombre: r.item.nombre, aptitud: r.aptitud,
    experto: r.aporteExperto ?? r.aptitud, aprendido: r.aporteAprendido ?? 0,
    afinidad: r.afinidadAprendida ?? 0, probabilidad: r.probabilidadEjecucion ?? 0,
  }));
  const v = salida.traza.vectores;
  const conNombre = (c: string | null) => (c ? { codigo: c, nombre: nombre.get(c) ?? c } : null);
  const sin = conNombre(primeraCon(v, pesos, 0));
  const solo = conNombre(primeraCon(v, pesos, 1));
  const p = candidatas[0];
  const cuotaPrimera = p && p.aptitud > 0 ? p.aprendido / p.aptitud : 0;
  const decide = !!p && !!sin && sin.codigo !== p.codigo;
  const resumen = !p ? "No hay candidatas admisibles."
    : `En «${p.nombre}», ${p.aprendido.toFixed(1)} de sus ${p.aptitud.toFixed(1)} puntos vienen del componente aprendido `
      + `(${Math.round(cuotaPrimera * 100)} %). `
      + (decide
        ? `Sin él (α = 0), el criterio experto propondría «${sin!.nombre}»: aquí el aprendizaje CAMBIA la decisión.`
        : "Sin él (α = 0), la primera propuesta sería la misma: aquí el aprendizaje refuerza la decisión, no la cambia.");
  return { alfa, candidatas, cuotaPrimera, primeraSinAprendizaje: sin, primeraSoloAprendizaje: solo, decide, resumen };
}

// =====================================================================
// 4 · Puntos de quiebre: cuánto aguanta la decisión
// =====================================================================

export interface PuntoQuiebre {
  parametro: Caracteristica | "alfa";
  etiqueta: string;
  actual: number;
  /** Valor a partir del cual cambia la primera propuesta, subiendo el parámetro. */
  subiendo: { valor: number; nuevaPrimera: string } | null;
  bajando: { valor: number; nuevaPrimera: string } | null;
  /** Menor cambio absoluto que altera la decisión (Infinity si ninguno en el rango). */
  margen: number;
}

/**
 * Para cada uno de los ocho parámetros (siete pesos y α), el valor más
 * cercano al actual en que la primera propuesta deja de ser la misma.
 * Los demás parámetros quedan fijos. Se recorre en pasos de 0,005 dentro
 * de [−0,5; 1] para los pesos y [0; 1] para α, aplicando a los vectores
 * ya medidos la fórmula exacta de la etapa 4: no se aproxima nada.
 */
export function puntosDeQuiebre(
  salida: SalidaModelo, catalogo: ItemCatalogo[], pesos: VectorPesos, alfa: number,
): PuntoQuiebre[] {
  const v = salida.traza.vectores;
  const nombre = new Map(catalogo.map((c) => [c.codigo, c.nombre]));
  const base = primeraCon(v, pesos, alfa);
  const PASO = 0.005;
  const buscar = (aplicar: (x: number) => string | null, actual: number, min: number, max: number, dir: 1 | -1) => {
    for (let x = actual + dir * PASO; dir > 0 ? x <= max + 1e-9 : x >= min - 1e-9; x += dir * PASO) {
      const p = aplicar(Math.round(x * 1000) / 1000);
      if (p !== base && p !== null)
        return { valor: Math.round(x * 1000) / 1000, nuevaPrimera: nombre.get(p) ?? p };
    }
    return null;
  };
  const filas: PuntoQuiebre[] = [];
  for (const k of CARACTERISTICAS) {
    const aplicar = (x: number) => primeraCon(v, { ...pesos, [k]: x }, alfa);
    const subiendo = buscar(aplicar, pesos[k], -0.5, 1, 1);
    const bajando = buscar(aplicar, pesos[k], -0.5, 1, -1);
    filas.push({ parametro: k, etiqueta: PARAMETROS[k].etiqueta, actual: pesos[k], subiendo, bajando,
      margen: Math.min(subiendo ? subiendo.valor - pesos[k] : Infinity, bajando ? pesos[k] - bajando.valor : Infinity) });
  }
  const aplicarA = (x: number) => primeraCon(v, pesos, x);
  const subiendo = buscar(aplicarA, alfa, 0, 1, 1);
  const bajando = buscar(aplicarA, alfa, 0, 1, -1);
  filas.push({ parametro: "alfa", etiqueta: "Peso del componente aprendido (α)", actual: alfa, subiendo, bajando,
    margen: Math.min(subiendo ? subiendo.valor - alfa : Infinity, bajando ? alfa - bajando.valor : Infinity) });
  return filas;
}

// =====================================================================
// 5 · Simulador: base frente a escenario
// =====================================================================

export interface CambioRanking {
  filas: { codigo: string; nombre: string; posBase: number | null; posSim: number | null; aptBase: number | null; aptSim: number | null }[];
  primeraBase: string | null;
  primeraSim: string | null;
  primeraCambia: boolean;
  /** Recetas que eran admisibles y el escenario hace descartar, con la regla. */
  nuevasDescartadas: { codigo: string; nombre: string; regla: string; observado: string }[];
  /** Recetas descartadas en la base que el escenario vuelve admisibles. */
  rescatadas: { codigo: string; nombre: string }[];
  admisiblesBase: number;
  admisiblesSim: number;
  /** τ de Kendall entre los dos órdenes, sobre las recetas comunes del top. 1 = mismo orden. */
  kendall: number | null;
  resumen: string;
}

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

export function compararEscenarios(base: SalidaModelo, sim: SalidaModelo, catalogo: ItemCatalogo[], top = 10): CambioRanking {
  const nombre = new Map(catalogo.map((c) => [c.codigo, c.nombre]));
  const rb = base.resultados.slice(0, top), rs = sim.resultados.slice(0, top);
  const codigos = [...new Set([...rb, ...rs].map((r) => r.item.codigo))];
  const pos = (rr: Resultado[], c: string) => { const i = rr.findIndex((r) => r.item.codigo === c); return i < 0 ? null : i + 1; };
  const apt = (rr: Resultado[], c: string) => rr.find((r) => r.item.codigo === c)?.aptitud ?? null;
  const filas = codigos.map((c) => ({ codigo: c, nombre: nombre.get(c) ?? c,
    posBase: pos(rb, c), posSim: pos(rs, c), aptBase: apt(rb, c), aptSim: apt(rs, c) }))
    .sort((x, y) => (x.posSim ?? 99) - (y.posSim ?? 99) || (x.posBase ?? 99) - (y.posBase ?? 99));
  const admB = new Set(base.traza.vectores.map((v) => v.receta));
  const admS = new Set(sim.traza.vectores.map((v) => v.receta));
  const nuevasDescartadas = sim.traza.descartesDetallados
    .filter((d) => admB.has(d.receta) && d.decisiva && d.decisiva !== "R0")
    .map((d) => {
      const inc = d.incumplimientos.find((i) => i.regla === d.decisiva);
      return { codigo: d.receta, nombre: nombre.get(d.receta) ?? d.receta,
        regla: `${d.decisiva} · ${REGLAS[d.decisiva!].titulo}`, observado: inc?.observado ?? "" };
    });
  const rescatadas = [...admS].filter((c) => !admB.has(c)).map((c) => ({ codigo: c, nombre: nombre.get(c) ?? c }));
  const primeraBase = rb[0]?.item.codigo ?? null, primeraSim = rs[0]?.item.codigo ?? null;
  const primeraCambia = primeraBase !== primeraSim;
  const k = kendall(rb.map((r) => r.item.codigo), rs.map((r) => r.item.codigo));
  const partes: string[] = [];
  partes.push(primeraCambia
    ? (primeraSim ? `La primera propuesta pasa de «${nombre.get(primeraBase ?? "") ?? "ninguna"}» a «${nombre.get(primeraSim)}».`
      : "Con estas condiciones no queda ninguna receta admisible.")
    : `La primera propuesta se mantiene: «${nombre.get(primeraBase ?? "") ?? "ninguna"}».`);
  if (nuevasDescartadas.length) partes.push(`${nuevasDescartadas.length} recetas que eran admisibles quedan descartadas por las reglas.`);
  if (rescatadas.length) partes.push(`${rescatadas.length} recetas antes descartadas pasan a ser admisibles.`);
  if (k !== null && !primeraCambia) partes.push(`Concordancia del orden (τ de Kendall): ${k.toFixed(2)}.`);
  return { filas, primeraBase, primeraSim, primeraCambia, nuevasDescartadas, rescatadas,
    admisiblesBase: admB.size, admisiblesSim: admS.size, kendall: k, resumen: partes.join(" ") };
}

// =====================================================================
// Todo junto: lo que necesita la pantalla
// =====================================================================

/** Una candidata como la ve el laboratorio: sin el catálogo entero. */
export interface CandidataLab {
  posicion: number;
  codigo: string; nombre: string; area: string; tipoProceso: string;
  aptitud: number; valor: number; afinidad: number; probabilidad: number;
  aporteExperto: number; aporteAprendido: number;
  kg: number; autorizable: boolean;
  factores: Factor[]; factoresEjecucion: Factor[]; interceptoEjecucion: number;
  resumen: string; contrafactual: string;
}

export interface AnalisisLaboratorio {
  ahora: string;
  modo: ModoModelo;
  version: string;
  parametros: {
    pesos: VectorPesos; pesosOriginales: VectorPesos;
    alfa: number; alfaOriginal: number; alfaMaximo: number;
    etiquetas: Record<Caracteristica, string>;
  };
  lotes: { id: number; codigo: string; ingrediente: string; cantidad: number; estadoProducto: string;
    temperaturaC: number; horasRestantes: number; dictamen: string; derivados: string[] }[];
  etapas: { codigo: string; nombre: string; entra: string; sale: string; ms: number }[];
  descartes: Descartes;
  /** Vectores de las primeras candidatas: la matriz de la etapa 3. */
  matriz: { codigo: string; nombre: string; valores: Record<string, number>; senales: Record<string, number> }[];
  candidatas: CandidataLab[];
  comparacion: ComparacionAlternativas | null;
  intervencion: IntervencionAprendida;
  quiebres: PuntoQuiebre[];
  /** Solo si se pidió un escenario. */
  simulacion?: { candidatas: CandidataLab[]; cambios: CambioRanking; descartes: Descartes; escenario: Escenario };
  ms: number;
}

function aCandidata(r: Resultado, i: number): CandidataLab {
  return {
    posicion: i + 1, codigo: r.item.codigo, nombre: r.item.nombre, area: r.item.area, tipoProceso: r.item.tipoProceso,
    aptitud: r.aptitud, valor: r.valorAprovechamiento ?? r.aptitud,
    afinidad: r.afinidadAprendida ?? 0, probabilidad: r.probabilidadEjecucion ?? 0,
    aporteExperto: r.aporteExperto ?? r.aptitud, aporteAprendido: r.aporteAprendido ?? 0,
    kg: r.kgAprovechados, autorizable: r.autorizable !== false,
    factores: r.factores, factoresEjecucion: r.factoresEjecucion ?? [], interceptoEjecucion: r.interceptoEjecucion ?? 0,
    resumen: r.resumen, contrafactual: r.contrafactuales[0] ?? "",
  };
}

/**
 * Analiza una selección de lotes para el laboratorio. Si se da un
 * escenario, ejecuta además el motor bajo ese escenario y compara.
 */
export function analizarLaboratorio(
  lotes: Lote[], catalogo: ItemCatalogo[], inventario: Map<number, number>,
  cargas: Map<number, number>, ahora: Date, modo: ModoModelo, escenario?: Escenario,
  reloj: () => number = () => Date.now(), n = 8,
): AnalisisLaboratorio {
  const t0 = reloj();
  const base = ejecutarEscenario(lotes, catalogo, inventario, cargas, ahora, modo, {});
  const s = base.salida;
  const alfa = MODELO_APRENDIDO.alfa;
  const res = s.resultados;
  const matrizCod = res.slice(0, 12).map((r) => r.item.codigo);
  const nombre = new Map(catalogo.map((c) => [c.codigo, c.nombre]));
  const analisis: AnalisisLaboratorio = {
    ahora: ahora.toISOString(), modo, version: s.traza.version,
    parametros: {
      pesos: base.pesos, pesosOriginales: { ...PESOS }, alfa, alfaOriginal: alfa, alfaMaximo: ALFA_MAXIMO,
      etiquetas: Object.fromEntries(CARACTERISTICAS.map((k) => [k, PARAMETROS[k].etiqueta])) as Record<Caracteristica, string>,
    },
    lotes: base.lotes.map((l) => ({
      id: l.id, codigo: l.codigo, ingrediente: l.ingrediente, cantidad: l.cantidad, estadoProducto: l.estadoProducto,
      temperaturaC: l.temperaturaC, horasRestantes: Math.round(horasRestantes(l, ahora) * 10) / 10,
      dictamen: dictamenDe(l), derivados: l.camposDerivados ?? [],
    })),
    etapas: s.traza.etapas.map((e) => ({ codigo: e.codigo, nombre: e.nombre, entra: e.entra, sale: e.sale, ms: e.ms })),
    descartes: agruparDescartes(s, catalogo),
    matriz: matrizCod.map((c) => {
      const v = s.traza.vectores.find((x) => x.receta === c)!;
      return { codigo: c, nombre: nombre.get(c) ?? c, valores: { ...v.valores }, senales: { ...v.senales } };
    }),
    candidatas: res.slice(0, n).map(aCandidata),
    comparacion: res.length >= 2 ? compararAlternativas(res[0], res[1]) : null,
    intervencion: intervencionAprendida(s, catalogo, base.pesos, alfa),
    quiebres: puntosDeQuiebre(s, catalogo, base.pesos, alfa),
    ms: 0,
  };
  if (escenario && (escenario.alfa !== undefined || Object.keys(escenario.pesos ?? {}).length || (escenario.condiciones ?? []).length)) {
    const sim = ejecutarEscenario(lotes, catalogo, inventario, cargas, ahora, modo, escenario);
    analisis.simulacion = {
      candidatas: sim.salida.resultados.slice(0, n).map(aCandidata),
      cambios: compararEscenarios(s, sim.salida, catalogo),
      descartes: agruparDescartes(sim.salida, catalogo),
      escenario,
    };
    analisis.parametros.pesos = sim.pesos;
    analisis.parametros.alfa = sim.modelo.alfa;
  }
  analisis.ms = reloj() - t0;
  return analisis;
}
