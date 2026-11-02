/**
 * FoodLoop · Programación entera por ramificación y acotamiento
 *
 * Resuelve el problema lineal de `simplex.ts` añadiendo que algunas
 * variables solo pueden valer 0 o 1 (en la planificación: «se prepara
 * la receta r hoy, sí o no»).
 *
 * CÓMO FUNCIONA
 *
 *   1. Se resuelve la RELAJACIÓN LINEAL (las binarias pueden valer
 *      cualquier cosa entre 0 y 1). Su valor es una COTA SUPERIOR: ningún
 *      plan entero puede ser mejor.
 *   2. Si alguna binaria sale fraccionaria, se RAMIFICA: un nodo hijo la
 *      fija a 1 y otro a 0. Fijar se hace por sustitución (la columna
 *      pasa al lado derecho), de modo que cada nodo es otro problema
 *      lineal del mismo tamaño o menor.
 *   3. Se PODA todo nodo cuya cota no supera al mejor plan entero
 *      encontrado (el INCUMBENTE): ahí no puede haber nada mejor.
 *   4. La HEURÍSTICA de redondeo convierte cada relajación en un plan
 *      entero factible, que mejora pronto el incumbente y acelera la poda.
 *
 * Si se alcanza el límite de nodos o de tiempo, se devuelve el
 * incumbente junto con la cota superior global, y la BRECHA
 * (cota − incumbente) / cota dice cuánto podría faltar como máximo para
 * el óptimo. Con brecha 0 el plan es óptimo demostrado.
 *
 * La exploración es por MEJOR COTA: siempre se abre el nodo con la cota
 * más alta. Así la cota global baja de forma monótona y, si se agota el
 * límite, la brecha declarada es la real. El incumbente inicial (el plan
 * del motor actual) y la heurística aportan los planes enteros.
 */
import { resolverLP, type ProblemaLP } from "./simplex";

export interface ProblemaMIP extends ProblemaLP {
  /** Índices de las variables binarias. */
  binarias: readonly number[];
  /** Constante que se suma al objetivo (por sustituciones previas). */
  constante?: number;
}

export interface OpcionesMIP {
  maxNodos?: number;
  maxMs?: number;
  /** Diferencia relativa por debajo de la cual se considera óptimo. */
  tolerancia?: number;
  /**
   * Heurística: a partir de una solución relajada, propone un valor 0/1
   * para TODAS las binarias. Se completa con un problema lineal.
   */
  redondear?: (x: readonly number[]) => Map<number, 0 | 1> | null;
  /** Solución entera conocida de antemano (por ejemplo, la del voraz). */
  incumbenteInicial?: { x: number[]; valor: number };
  /** Reloj inyectable (el dominio no depende del sistema). */
  reloj?: () => number;
}

export interface SolucionMIP {
  estado: "optimo" | "limite" | "infactible";
  x: number[];
  valor: number;
  /** Mejor cota superior demostrada. */
  cota: number;
  /** (cota − valor) / |cota|. 0 = óptimo demostrado. */
  brecha: number;
  nodos: number;
  iteracionesLP: number;
  /** Cuántas veces la heurística mejoró el incumbente. */
  mejorasHeuristica: number;
  ms: number;
}

const ENTERO = 1e-6;

/** Sustituye las binarias fijadas: su columna pasa al lado derecho. */
function fijar(p: ProblemaMIP, fijas: Map<number, 0 | 1>): { lp: ProblemaLP; constante: number } {
  const b = [...p.b];
  const c = [...p.c];
  let constante = p.constante ?? 0;
  const A = p.A.map((fila) => [...fila]);
  for (const [j, v] of fijas) {
    if (v === 1) {
      for (let i = 0; i < A.length; i++) b[i] -= A[i][j];
      constante += c[j];
    }
    for (let i = 0; i < A.length; i++) A[i][j] = 0;
    c[j] = 0;
  }
  // x_j ≤ 1 para las binarias libres. Es imprescindible: sin esta fila
  // la relajación puede dar a una binaria el valor 2, que es «entero» y
  // pasaría por un plan válido (lo detectó `verificarPlan`).
  for (const j of p.binarias) {
    if (fijas.has(j)) continue;
    const fila = new Array<number>(c.length).fill(0);
    fila[j] = 1;
    A.push(fila); b.push(1);
  }
  return { lp: { c, A, b }, constante };
}

export function resolverMIP(p: ProblemaMIP, o: OpcionesMIP = {}): SolucionMIP {
  const reloj = o.reloj ?? (() => Date.now());
  const t0 = reloj();
  const maxNodos = o.maxNodos ?? 5000;
  const maxMs = o.maxMs ?? 3000;
  const tol = o.tolerancia ?? 1e-4;
  let nodos = 0, iteracionesLP = 0, mejorasHeuristica = 0;

  let mejor: { x: number[]; valor: number } | null = o.incumbenteInicial
    ? { x: [...o.incumbenteInicial.x], valor: o.incumbenteInicial.valor } : null;
  const supera = (v: number) => mejor === null || v > mejor.valor + tol * Math.max(1, Math.abs(mejor.valor));

  /** Resuelve el LP con fijaciones y devuelve x completo (con las fijas). */
  const resolver = (fijas: Map<number, 0 | 1>) => {
    const { lp, constante } = fijar(p, fijas);
    const s = resolverLP(lp);
    iteracionesLP += s.iteraciones;
    if (s.estado !== "optimo") return null;
    const x = s.x;
    for (const [j, v] of fijas) x[j] = v;
    return { x, valor: s.valor + constante };
  };

  const probarHeuristica = (x: readonly number[]) => {
    if (!o.redondear) return;
    const f = o.redondear(x);
    if (!f) return;
    const s = resolver(f);
    if (s && supera(s.valor)) { mejor = s; mejorasHeuristica++; }
  };

  interface Nodo { fijas: Map<number, 0 | 1>; cota: number }
  // Montículo de máximos por cota: siempre se explora la más prometedora.
  const monton: Nodo[] = [];
  const subir = (i: number) => {
    while (i > 0) { const p2 = (i - 1) >> 1; if (monton[p2].cota >= monton[i].cota) break; [monton[p2], monton[i]] = [monton[i], monton[p2]]; i = p2; }
  };
  const bajar = (i: number) => {
    for (;;) {
      const l = 2 * i + 1, r = l + 1; let m = i;
      if (l < monton.length && monton[l].cota > monton[m].cota) m = l;
      if (r < monton.length && monton[r].cota > monton[m].cota) m = r;
      if (m === i) return; [monton[m], monton[i]] = [monton[i], monton[m]]; i = m;
    }
  };
  const meter = (nd: Nodo) => { monton.push(nd); subir(monton.length - 1); };
  const sacar = () => { const top = monton[0]; const ult = monton.pop()!; if (monton.length) { monton[0] = ult; bajar(0); } return top; };

  meter({ fijas: new Map(), cota: Infinity });
  let raizCota = Infinity;
  let agotado = false;

  while (monton.length) {
    if (!supera(monton[0].cota)) { monton.length = 0; break; }   // nada mejor queda
    if (nodos >= maxNodos || reloj() - t0 > maxMs) { agotado = true; break; }
    const nodo = sacar();
    nodos++;
    const s = resolver(nodo.fijas);
    if (!s) continue;
    if (nodos === 1) raizCota = s.valor;
    if (!supera(s.valor)) continue;

    // binaria más fraccionaria
    let rama = -1, dist = 1;
    for (const j of p.binarias) {
      if (nodo.fijas.has(j)) continue;
      const f = s.x[j] - Math.floor(s.x[j]);
      if (f > ENTERO && f < 1 - ENTERO && Math.abs(f - 0.5) < dist) { dist = Math.abs(f - 0.5); rama = j; }
    }
    if (rama < 0) { mejor = s; continue; }       // relajación entera: nuevo incumbente
    if (nodos === 1 || nodos % 10 === 0) probarHeuristica(s.x);

    const cero = new Map(nodo.fijas); cero.set(rama, 0);
    const uno = new Map(nodo.fijas); uno.set(rama, 1);
    meter({ fijas: uno, cota: s.valor });
    meter({ fijas: cero, cota: s.valor });
  }

  const ms = reloj() - t0;
  if (!mejor) {
    return { estado: agotado ? "limite" : "infactible", x: [], valor: NaN, cota: raizCota,
      brecha: NaN, nodos, iteracionesLP, mejorasHeuristica, ms };
  }
  const incumbente: { x: number[]; valor: number } = mejor;
  // Cota global: lo mejor que podría haber en los nodos sin explorar.
  const abiertos = agotado ? monton.filter((n) => supera(n.cota)) : [];
  const cota = abiertos.length
    ? Math.max(incumbente.valor, ...abiertos.map((n) => (Number.isFinite(n.cota) ? n.cota : raizCota)))
    : incumbente.valor;
  const brecha = Math.abs(cota) > 1e-12 ? Math.max(0, (cota - incumbente.valor) / Math.abs(cota)) : 0;
  return {
    estado: abiertos.length ? "limite" : "optimo",
    x: incumbente.x, valor: incumbente.valor, cota, brecha,
    nodos, iteracionesLP, mejorasHeuristica, ms,
  };
}
