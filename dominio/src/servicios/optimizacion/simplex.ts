/**
 * FoodLoop · Programación lineal por el método símplex
 *
 * Resuelve
 *
 *     maximizar   c · x
 *     sujeto a    A · x ≤ b
 *                 x ≥ 0
 *
 * con el método símplex de dos fases sobre una tabla densa. Es el
 * subproblema que resuelve, en cada nodo, la ramificación y
 * acotamiento de `ramificacion.ts`.
 *
 * POR QUÉ ESCRITO AQUÍ Y NO CON UNA BIBLIOTECA
 *
 * El dominio no tiene dependencias (lo comprueba `npm run verificar`):
 * el mismo motor corre en el navegador y en el servidor, y puede
 * auditarse leyendo este archivo. Los problemas de un día de cocina son
 * pequeños —decenas de lotes y recetas, unos cientos de variables—, de
 * modo que una tabla densa basta y responde en milisegundos.
 *
 * CÓMO FUNCIONA
 *
 *   · Cada fila «aᵢ·x ≤ bᵢ» recibe una holgura sᵢ ≥ 0. Si bᵢ ≥ 0 la
 *     holgura arranca en la base; si bᵢ < 0 la fila se multiplica por
 *     −1 y necesita una variable artificial.
 *   · Fase 1: se maximiza −Σ artificiales. Si el óptimo es < 0 no hay
 *     solución factible.
 *   · Fase 2: se maximiza c·x desde la base factible encontrada.
 *   · Regla de entrada: mayor coste reducido (Dantzig); tras muchas
 *     iteraciones degeneradas cambia a la regla de Bland, que garantiza
 *     que el método no cicla.
 *   · Perturbación: los problemas de planificación tienen muchas filas
 *     con lado derecho 0 (vértices degenerados), donde el símplex da
 *     miles de pasos sin avanzar. Se suma a cada bᵢ una cantidad ínfima
 *     y distinta (≤ 1e-7 relativa), técnica clásica de Charnes, que
 *     rompe los empates. Al terminar, la solución se recalcula con los
 *     lados derechos originales sobre la base óptima (x_B = B⁻¹·b).
 */

export interface ProblemaLP {
  /** Coeficientes del objetivo (se maximiza). */
  c: readonly number[];
  /** Filas de restricciones, cada una de longitud `c.length`. */
  A: readonly (readonly number[])[];
  /** Lados derechos. Pueden ser negativos. */
  b: readonly number[];
}

export interface SolucionLP {
  estado: "optimo" | "infactible" | "no_acotado" | "limite";
  x: number[];
  valor: number;
  iteraciones: number;
}

const EPS = 1e-9;
/** Pivote mínimo admitido: evita dividir por números casi nulos. */
const PIVOTE = 1e-9;

export function resolverLP(p: ProblemaLP, maxIter = 20_000, perturbar = true): SolucionLP {
  const n = p.c.length;
  const m = p.b.length;
  const bp = perturbar
    ? p.b.map((bi, i) => bi + 1e-7 * (1 + Math.abs(bi)) * (1 + ((i * 7919) % 101) / 101))
    : p.b;
  const negativas: number[] = [];
  for (let i = 0; i < m; i++) if (bp[i] < -EPS) negativas.push(i);
  const k = negativas.length;
  const cols = n + m + k;          // originales, holguras, artificiales
  const rhs = cols;                // última columna: lado derecho
  const ancho = cols + 1;

  // --- tabla ---------------------------------------------------------
  const T: Float64Array[] = [];
  const base = new Int32Array(m);
  let art = 0;
  for (let i = 0; i < m; i++) {
    const fila = new Float64Array(ancho);
    const signo = bp[i] < -EPS ? -1 : 1;
    const a = p.A[i];
    for (let j = 0; j < n; j++) fila[j] = signo * (a[j] ?? 0);
    fila[n + i] = signo;            // holgura (−1 si la fila se invirtió)
    fila[rhs] = signo * bp[i];
    if (signo < 0) {
      fila[n + m + art] = 1;        // artificial
      base[i] = n + m + art;
      art++;
    } else base[i] = n + i;
    T.push(fila);
  }
  const z = new Float64Array(ancho);   // fila del objetivo: z − c·x = valor
  let iteraciones = 0;

  const pivotar = (f: number, col: number) => {
    const piv = T[f];
    const d = piv[col];
    for (let j = 0; j < ancho; j++) piv[j] /= d;
    for (let i = 0; i < m; i++) {
      if (i === f) continue;
      const r = T[i];
      const factor = r[col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = 0; j < ancho; j++) r[j] -= factor * piv[j];
    }
    const fz = z[col];
    if (Math.abs(fz) > 1e-15) for (let j = 0; j < ancho; j++) z[j] -= fz * piv[j];
    base[f] = col;
  };

  /** Itera hasta el óptimo de la fila z actual. `prohibidas` no entran. */
  const iterar = (limiteCol: number): "optimo" | "no_acotado" | "limite" => {
    let degeneradas = 0;
    for (;;) {
      if (iteraciones >= maxIter) return "limite";
      const bland = degeneradas > 50;
      let entra = -1, mejor = -EPS;
      for (let j = 0; j < limiteCol; j++) {
        if (z[j] < mejor) {
          entra = j;
          if (bland) break;         // Bland: el primer índice que mejora
          mejor = z[j];
        }
      }
      if (entra < 0) return "optimo";
      let sale = -1, razon = Infinity;
      for (let i = 0; i < m; i++) {
        const a = T[i][entra];
        if (a > PIVOTE) {
          const r = T[i][rhs] / a;
          if (r < razon - EPS || (Math.abs(r - razon) <= EPS && sale >= 0 && base[i] < base[sale])) {
            razon = r; sale = i;
          }
        }
      }
      if (sale < 0) return "no_acotado";
      degeneradas = razon < EPS ? degeneradas + 1 : 0;
      pivotar(sale, entra);
      iteraciones++;
    }
  };

  // --- fase 1 ---------------------------------------------------------
  if (k > 0) {
    // maximizar −Σ artificiales  ⇒  z[art] = +1, luego se expresa en la base
    for (let a = 0; a < k; a++) z[n + m + a] = 1;
    for (let i = 0; i < m; i++)
      if (base[i] >= n + m) for (let j = 0; j < ancho; j++) z[j] -= T[i][j];
    const e1 = iterar(cols);
    if (e1 === "limite") return { estado: "limite", x: new Array(n).fill(0), valor: NaN, iteraciones };
    if (z[rhs] < -1e-7) return { estado: "infactible", x: new Array(n).fill(0), valor: NaN, iteraciones };
    // Saca de la base las artificiales que quedaron a cero.
    for (let i = 0; i < m; i++) {
      if (base[i] < n + m) continue;
      let col = -1;
      for (let j = 0; j < n + m; j++) if (Math.abs(T[i][j]) > 1e-7) { col = j; break; }
      if (col >= 0) pivotar(i, col);
    }
  }

  // --- fase 2 ---------------------------------------------------------
  z.fill(0);
  for (let j = 0; j < n; j++) z[j] = -p.c[j];
  for (let i = 0; i < m; i++) {
    const cb = base[i] < n ? p.c[base[i]] : 0;
    if (cb !== 0) { const r = T[i]; for (let j = 0; j < ancho; j++) z[j] += cb * r[j]; }
  }
  // Las artificiales no vuelven a entrar.
  const e2 = iterar(n + m);
  // Solución exacta: con la base óptima del problema perturbado se
  // recalcula x_B = B⁻¹·b con los lados derechos ORIGINALES. Las columnas
  // de holgura de la tabla final contienen B⁻¹ (con el signo de cada fila
  // ya incorporado), de modo que basta un producto.
  const x = new Array<number>(n).fill(0);
  for (let i = 0; i < m; i++) {
    if (base[i] >= n) continue;
    let v = T[i][rhs];
    if (perturbar) { v = 0; for (let k = 0; k < m; k++) v += T[i][n + k] * p.b[k]; }
    x[base[i]] = Math.max(0, v);
  }
  const valor = p.c.reduce((a, cj, j) => a + cj * x[j], 0);
  return { estado: e2, x, valor, iteraciones };
}
