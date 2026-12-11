/**
 * FoodLoop · Punto 9 · Estadística del cuestionario, sin dependencias
 *
 * Lo justo para analizar una escala de Likert con 15 a 20 participantes:
 *
 *   · media, desviación típica (muestral, n − 1) y mediana;
 *   · alfa de Cronbach: consistencia interna de cada dimensión;
 *   · intervalo de confianza del 95 % por bootstrap de percentiles, con
 *     semilla fija (la misma entrada da siempre el mismo intervalo);
 *   · Kruskal–Wallis con corrección por empates: ¿difiere una dimensión
 *     entre perfiles? No paramétrica, porque con grupos de 2 a 8 personas
 *     y respuestas ordinales no se puede suponer normalidad;
 *   · prueba de signos exacta (binomial) para comparar dos ítems del
 *     mismo participante (18 frente a 19).
 *
 * `npm run validacion:probar` comprueba cada función con valores
 * conocidos de los libros de texto.
 */

export const media = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);

export function desviacion(x: number[]): number {
  if (x.length < 2) return NaN;
  const m = media(x);
  return Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / (x.length - 1));
}

export function varianza(x: number[]): number { const d = desviacion(x); return d * d; }

export function mediana(x: number[]): number {
  if (!x.length) return NaN;
  const o = [...x].sort((a, b) => a - b), k = o.length >> 1;
  return o.length % 2 ? o[k] : (o[k - 1] + o[k]) / 2;
}

/**
 * Alfa de Cronbach sobre una matriz participantes × ítems, solo con los
 * participantes que respondieron todos los ítems (casos completos).
 *   α = k/(k−1) · (1 − Σ varianza(ítem) / varianza(suma))
 */
export function alfaCronbach(filas: number[][]): { alfa: number; n: number; k: number } {
  const completas = filas.filter((f) => f.every((v) => Number.isFinite(v)));
  const k = completas[0]?.length ?? 0;
  if (k < 2 || completas.length < 3) return { alfa: NaN, n: completas.length, k };
  const vItems = Array.from({ length: k }, (_, j) => varianza(completas.map((f) => f[j])));
  const vTotal = varianza(completas.map((f) => f.reduce((a, b) => a + b, 0)));
  if (!(vTotal > 0)) return { alfa: NaN, n: completas.length, k };
  return { alfa: (k / (k - 1)) * (1 - vItems.reduce((a, b) => a + b, 0) / vTotal), n: completas.length, k };
}

/** Lectura convencional del alfa (George y Mallery). */
export function lecturaAlfa(a: number): string {
  if (!Number.isFinite(a)) return "no calculable";
  if (a >= 0.9) return "excelente";
  if (a >= 0.8) return "buena";
  if (a >= 0.7) return "aceptable";
  if (a >= 0.6) return "cuestionable";
  if (a >= 0.5) return "pobre";
  return "inaceptable";
}

/** Generador con semilla (LCG), el mismo que usa el dominio para los experimentos. */
export function azar(semilla: number): () => number {
  let s = semilla >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** IC 95 % de la media por bootstrap de percentiles. */
export function icBootstrap(x: number[], remuestreos = 2000, semilla = 20261215): [number, number] {
  if (x.length < 2) return [NaN, NaN];
  const r = azar(semilla), medias: number[] = [];
  for (let b = 0; b < remuestreos; b++) {
    let s = 0;
    for (let i = 0; i < x.length; i++) s += x[Math.floor(r() * x.length)];
    medias.push(s / x.length);
  }
  medias.sort((a, b) => a - b);
  return [medias[Math.floor(0.025 * remuestreos)], medias[Math.ceil(0.975 * remuestreos) - 1]];
}

// --- función gamma incompleta, para la chi cuadrado -------------------
function lnGamma(z: number): number {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z, t = x + 5.5;
  t -= (x + 0.5) * Math.log(t);
  let s = 1.000000000190015;
  for (const c of g) s += c / ++y;
  return -t + Math.log(2.5066282746310005 * s / x);
}

/** Q(a, x): función gamma incompleta superior regularizada. */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) {
    let ap = a, sum = 1 / a, del = sum;
    for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
  }
  let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}

/** P(χ² ≥ x) con gl grados de libertad. */
export const chiCuadradoCola = (x: number, gl: number) => gammaQ(gl / 2, x / 2);

/** Rangos medios (empates reciben el promedio de sus rangos). */
function rangos(valores: number[]): { r: number[]; empates: number[] } {
  const orden = valores.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(valores.length), empates: number[] = [];
  for (let i = 0; i < orden.length;) {
    let j = i;
    while (j + 1 < orden.length && orden[j + 1][0] === orden[i][0]) j++;
    const medio = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[orden[k][1]] = medio;
    if (j > i) empates.push(j - i + 1);
    i = j + 1;
  }
  return { r, empates };
}

/** Kruskal–Wallis con corrección por empates. Grupos con al menos 1 dato. */
export function kruskalWallis(grupos: number[][]): { H: number; gl: number; p: number; N: number } {
  const g = grupos.filter((x) => x.length > 0);
  const todos = g.flat(), N = todos.length;
  if (g.length < 2 || N < 3) return { H: NaN, gl: g.length - 1, p: NaN, N };
  const { r, empates } = rangos(todos);
  let H = 0, pos = 0;
  for (const x of g) {
    const R = r.slice(pos, pos + x.length).reduce((a, b) => a + b, 0);
    H += (R * R) / x.length; pos += x.length;
  }
  H = (12 / (N * (N + 1))) * H - 3 * (N + 1);
  const corr = 1 - empates.reduce((a, t) => a + t ** 3 - t, 0) / (N ** 3 - N);
  if (corr > 0) H /= corr;
  const gl = g.length - 1;
  return { H, gl, p: chiCuadradoCola(H, gl), N };
}

/** Prueba de signos exacta, bilateral. Descarta los pares iguales. */
export function pruebaSignos(a: number[], b: number[]): { mas: number; menos: number; iguales: number; p: number } {
  let mas = 0, menos = 0, iguales = 0;
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue;
    if (a[i] > b[i]) mas++; else if (a[i] < b[i]) menos++; else iguales++;
  }
  const n = mas + menos, k = Math.min(mas, menos);
  if (n === 0) return { mas, menos, iguales, p: 1 };
  let cola = 0, comb = 1;
  for (let i = 0; i <= k; i++) { if (i > 0) comb = (comb * (n - i + 1)) / i; cola += comb; }
  return { mas, menos, iguales, p: Math.min(1, (2 * cola) / 2 ** n) };
}

export const r2 = (n: number) => (Number.isFinite(n) ? (Math.round(n * 100) / 100).toFixed(2) : "—");
export const r3 = (n: number) => (Number.isFinite(n) ? (Math.round(n * 1000) / 1000).toFixed(3) : "—");
export const pct = (n: number) => (Number.isFinite(n) ? `${(Math.round(n * 1000) / 10).toFixed(1)} %` : "—");
