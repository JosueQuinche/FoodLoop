/**
 * FoodLoop · Punto 5 · Verificación del circuito de retroalimentación
 *
 *     npm run datos:retroalimentacion
 *
 * Comprueba, ejecutando los MISMOS casos de uso que la API, que las
 * decisiones que los usuarios registran quedan conservadas y sirven para
 * calibrar el modelo. Como el centro no ha registrado todavía ninguna
 * decisión, la prueba usa un CHEF SIMULADO con unas preferencias ocultas
 * conocidas, y comprueba después si la calibración las recupera.
 *
 *   1 · Circuito sobre los 71 lotes reales con dictamen favorable: el
 *       chef simulado decide cada propuesta por la API de dominio; se
 *       comprueba atribución, unicidad, permisos, el bloqueo de lo no
 *       autorizable, la valoración de las explicaciones y que la
 *       aceptación de cada receta se ajusta con las decisiones (RF-07).
 *   2 · Conservación: se REIMPORTAN los datos sobre la misma base y se
 *       comprueba que todas las decisiones siguen en
 *       `decisiones_historicas`, por código, y que la exportación las
 *       devuelve completas (evidencias/4-analisis-resultados/retroalimentacion/decisiones-simuladas.csv).
 *   3 · Calibración: con la exportación se estiman los pesos que
 *       explican las decisiones y se comparan con las preferencias
 *       ocultas. Una curva con los 12 000 lotes sintéticos indica cuántas
 *       decisiones hacen falta para que la calibración sea fiable.
 *
 * Nada de esto toca el modelo desplegado ni los datos de `datos/`.
 */
import fs from "node:fs";
import path from "node:path";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import {
  LotesMongo, CatalogoMongo, CargasMongo, DecisionesMongo, TrazasMongo, FeedbackMongo,
  aceptacionEfectiva, conteoDecisionesPorReceta,
} from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import { exportarDecisiones, decisionesCsv } from "../../backend/src/infraestructura/adaptadores/salida/mongo/decisiones";
import { Sesion } from "../../backend/src/infraestructura/configuracion/contenedor";
import {
  ObtenerRecomendacionesUC, RegistrarDecisionUC, RegistrarFeedbackUC, ejecutarModelo,
  ajustarLogistica, azarSemilla, sigmoide, PARAMETROS, CARACTERISTICAS, PESOS,
} from "@foodloop/dominio";
import type { Reloj, Resultado, Caracteristica, Rol } from "@foodloop/dominio";
import type { Db } from "mongodb";

const lineas: string[] = [];
const R: Record<string, unknown> = {};
const decir = (s = "") => { console.log(s); lineas.push(s); };
const tit = (s: string) => { decir(`\n  ${s}`); decir("  " + "─".repeat(80)); };
const fila = (k: string, v: string | number) => decir(`  ${k.padEnd(64)} ${String(v).padStart(14)}`);
const chequeos: [string, boolean][] = [];
const comprobar = (q: string, ok: boolean, v: string | number) => { chequeos.push([q, ok]); decir(`  ${ok ? "✓" : "✗"} ${q.padEnd(64)} ${String(v).padStart(12)}`); };
const silencio = async <T>(f: () => Promise<T>) => {
  const cl = console.log; console.log = () => {};
  try { return await f(); } finally { console.log = cl; }
};

// ---------------------------------------------------------------------
// El chef simulado: preferencias OCULTAS en escala logit, distintas de
// los pesos del experto a propósito. La aceptación no varía en los datos
// (3,5 en todo el recetario) y no se puede recuperar: se deja en 0.
// ---------------------------------------------------------------------
const OCULTOS: Record<Caracteristica, number> = {
  cobertura: 2.0, aporteMerma: 1.0, urgencia: 3.0, absorcion: 1.0,
  jerarquia: 1.5, aceptacion: 0, cargaArea: -1.5,
};
const INTERCEPTO_OCULTO = -1.5;
const ETIQUETA = new Map(CARACTERISTICAS.map((c) => [PARAMETROS[c].etiqueta, c]));
const ESTIMABLES = CARACTERISTICAS.filter((c) => c !== "aceptacion");

/** Valor de cada factor en [0,1], el mismo que la exportación recupera. */
function xDe(r: Pick<Resultado, "factores">): Record<Caracteristica, number> {
  const x = {} as Record<Caracteristica, number>;
  for (const f of r.factores) {
    const c = ETIQUETA.get(f.nombre);
    if (c && f.peso !== 0) x[c] = f.contribucion / (100 * f.peso);
  }
  return x;
}
const probOculta = (x: Record<Caracteristica, number>) =>
  sigmoide(INTERCEPTO_OCULTO + CARACTERISTICAS.reduce((a, c) => a + OCULTOS[c] * (x[c] ?? 0), 0));

const spearman = (a: number[], b: number[]) => {
  const rk = (v: number[]) => { const o = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = Array(v.length); o.forEach(([, i], k) => (r[i] = k)); return r as number[]; };
  const ra = rk(a), rb = rk(b), n = a.length, m = (n - 1) / 2;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (ra[i] - m) * (rb[i] - m); da += (ra[i] - m) ** 2; db += (rb[i] - m) ** 2; }
  return num / Math.sqrt(da * db);
};

/** Desviación típica de cada factor: un factor que no varía no se puede calibrar. */
const desviacion = (X: Record<Caracteristica, number>[], c: Caracteristica) => {
  const v = X.map((x) => x[c] ?? 0), m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length || 1));
};
const VARIACION_MIN = 0.02;

/**
 * Ajusta aprobada ~ factores y compara con las preferencias ocultas, solo
 * en los factores que varían en los datos (los demás no son estimables:
 * su efecto se confunde con el intercepto).
 */
function calibrar(X: Record<Caracteristica, number>[], y: number[]) {
  const ident = ESTIMABLES.filter((c) => desviacion(X, c) >= VARIACION_MIN);
  const m = ajustarLogistica(X.map((x) => ident.map((c) => x[c] ?? 0)), y, { lambda: 1 });
  const est = ident.map((_, j) => m.coeficientes[j]);
  const ocu = ident.map((c) => OCULTOS[c]);
  const signos = est.filter((w, j) => Math.sign(w) === Math.sign(ocu[j])).length;
  return { coef: Object.fromEntries(ident.map((c, j) => [c, est[j]])), intercepto: m.intercepto,
    identificables: ident, noIdentificables: ESTIMABLES.filter((c) => !ident.includes(c)),
    signos, rho: ident.length >= 3 ? spearman(est, ocu) : NaN, iteraciones: m.iteraciones };
}

async function principal() {
  const T0 = Date.now();
  decir("\n  FOODLOOP · PUNTO 5 · CIRCUITO DE RETROALIMENTACIÓN");
  decir("  " + "═".repeat(80));
  decir("  El centro todavía no ha registrado decisiones. Esta prueba las genera con un chef");
  decir("  simulado de preferencias conocidas y las hace pasar por los casos de uso reales.");

  const db = baseEnMemoria() as unknown as Db;
  await silencio(() => importar("./datos", db as never));
  const lotes = new LotesMongo(db), catalogo = new CatalogoMongo(db), cargas = new CargasMongo(db);
  const decisiones = new DecisionesMongo(db), trazas = new TrazasMongo(db), feedback = new FeedbackMongo(db);
  let instante = new Date();
  const reloj: Reloj = { ahora: () => new Date(instante) };
  const sesion = new Sesion();
  const obtener = new ObtenerRecomendacionesUC(lotes, catalogo, cargas, trazas, reloj, 3);
  const decidir = new RegistrarDecisionUC(decisiones, sesion);
  const valorar = new RegistrarFeedbackUC(feedback, sesion);
  const usuarios = await db.collection<{ _id: string; nombre: string; rol: Rol }>("usuarios").find().toArray();
  const cuenta = (rol: Rol) => usuarios.find((u) => u.rol === rol)!;
  const como = (rol: Rol) => { const u = cuenta(rol); sesion.cambiar(rol, u.nombre, u._id); };
  const codigoDe = async (f: () => Promise<unknown>) => {
    try { await f(); return "aceptada"; } catch (e) { return (e as { codigo?: string }).codigo ?? "error"; }
  };

  // -------------------------------------------------------------------
  tit("1 · CIRCUITO SOBRE LOS LOTES REALES CON DICTAMEN FAVORABLE");
  const aptos = (await lotes.listarPendientes()).filter((l) => l.dictamen === "apto")
    .sort((a, b) => a.registradoEn.getTime() - b.registradoEn.getTime());
  const azar = azarSemilla(20261114);
  let registradas = 0, aprobadas = 0, valoradas = 0, propuestas = 0;
  const recetasDecididas = new Set<number>();
  let duplicado = "—", sinAtribucion = "—", noAutorizable = "—", descartePotencial = "—";
  for (const l of aptos) {
    instante = new Date(l.registradoEn.getTime() + 2 * 3_600_000);
    const s = await obtener.ejecutar(l.id, "operacion");
    if (!s.resultados.length) continue;
    propuestas += s.resultados.length;
    // Una aprobación como mucho por lote: la propuesta que el chef
    // prefiere, si su probabilidad oculta la supera; las demás se descartan.
    const ps = s.resultados.map((r) => probOculta(xDe(r)));
    const mejor = ps.indexOf(Math.max(...ps));
    const aprueba = azar() < ps[mejor];
    for (const [i, r] of s.resultados.entries()) {
      como("chef");
      const accion = aprueba && i === mejor ? "aprobada" : "descartada";
      await decidir.ejecutar({ recomendacionId: r.recomendacionId!, recetaId: r.item.id, accion,
        ...(accion === "descartada" ? { motivo: "chef simulado" } : {}) });
      registradas++; if (accion === "aprobada") aprobadas++;
      recetasDecididas.add(r.item.id);
      if (i === 0 && registradas % 5 === 1) {
        await valorar.ejecutar({ recomendacionId: r.recomendacionId!, claridad: azar() < 0.7 ? "clara" : "confusa" });
        valoradas++;
      }
    }
    // Pruebas negativas, una vez
    if (duplicado === "—") {
      como("chef");
      duplicado = await codigoDe(() => decidir.ejecutar({ recomendacionId: s.resultados[0].recomendacionId!,
        recetaId: s.resultados[0].item.id, accion: "aprobada" }));
    }
  }
  // Atribución: el perfil administrativo no aprueba
  const pendiente = (await lotes.listarPendientes()).find((l) => l.dictamen === "pendiente")!;
  instante = new Date(pendiente.registradoEn.getTime() + 2 * 3_600_000);
  const pot = await obtener.ejecutar(pendiente.id, "potencial");
  if (pot.resultados.length >= 2) {
    como("admin");
    sinAtribucion = await codigoDe(() => decidir.ejecutar({ recomendacionId: pot.resultados[0].recomendacionId!,
      recetaId: pot.resultados[0].item.id, accion: "aprobada" }));
    como("chef");
    noAutorizable = await codigoDe(() => decidir.ejecutar({ recomendacionId: pot.resultados[0].recomendacionId!,
      recetaId: pot.resultados[0].item.id, accion: "aprobada" }));
    descartePotencial = await codigoDe(() => decidir.ejecutar({ recomendacionId: pot.resultados[1].recomendacionId!,
      recetaId: pot.resultados[1].item.id, accion: "descartada", motivo: "falta dictamen" }));
    if (descartePotencial === "aceptada") registradas++;
  }

  const enBase = await db.collection<{ decision?: { usuarioId: string; rol: string; decididaEn: Date } }>("recomendaciones")
    .find({ decision: { $exists: true } }).toArray();
  const chef = cuenta("chef");
  fila("Lotes reales con dictamen favorable", aptos.length);
  fila("Propuestas generadas y decididas por el chef simulado", `${propuestas} · ${registradas - (descartePotencial === "aceptada" ? 1 : 0)}`);
  fila("de ellas aprobadas", aprobadas);
  fila("Explicaciones valoradas (RF-08)", valoradas);
  comprobar("Todas las decisiones están en la base (RF-10)", enBase.length === registradas, `${enBase.length} de ${registradas}`);
  comprobar("Cada decisión atribuida a la cuenta y al rol que la tomó (RF-11)",
    enBase.every((d) => d.decision!.usuarioId === chef._id && d.decision!.rol === "chef" && d.decision!.decididaEn instanceof Date),
    `${enBase.filter((d) => d.decision!.usuarioId === chef._id).length} de ${enBase.length}`);
  comprobar("Una segunda decisión sobre la misma propuesta se rechaza (RNF-03)", duplicado === "YA_DECIDIDA", duplicado);
  comprobar("El perfil administrativo no puede aprobar (RNF-02)", sinAtribucion === "SIN_ATRIBUCION", sinAtribucion);
  comprobar("Una propuesta no autorizable (sin dictamen) no puede aprobarse", noAutorizable === "NO_AUTORIZABLE", noAutorizable);
  comprobar("Pero sí puede descartarse y queda registrada", descartePotencial === "aceptada", descartePotencial);
  const valoracionesBase = (await db.collection<{ feedback?: unknown[] }>("recomendaciones")
    .find({ feedback: { $exists: true } }).toArray()).reduce((a, r) => a + (r.feedback?.length ?? 0), 0);
  comprobar("Las valoraciones de las explicaciones quedan guardadas (RF-08)", valoracionesBase === valoradas, `${valoracionesBase} de ${valoradas}`);

  // RF-07: la aceptación se ajusta con las decisiones
  const items = await catalogo.listarActivos();
  const conteo = await conteoDecisionesPorReceta(db);
  const cuentaPor = conteo;
  let coherentes = 0, movidas = 0, decididas = 0;
  for (const it of items) {
    const c = cuentaPor.get(it.id);
    if (!c) continue;
    decididas++;
    const esperado = aceptacionEfectiva(3.5, c.n, c.aprobadas);
    if (Math.abs(it.aceptacion - esperado) < 1e-9) coherentes++;
    if (it.aceptacion !== 3.5) movidas++;
  }
  comprobar("La aceptación de cada receta decidida sigue la fórmula de encogimiento (RF-07)",
    coherentes === decididas && decididas > 0, `${coherentes} de ${decididas}`);
  fila("Recetas cuya aceptación ya se apartó de 3,5", `${movidas} de ${decididas}`);
  const ejemplo = items.find((it) => cuentaPor.get(it.id)?.aprobadas);
  if (ejemplo) {
    const c = cuentaPor.get(ejemplo.id)!;
    fila(`Ejemplo · ${ejemplo.codigo}: ${c.n} decisiones, ${c.aprobadas} aprobadas → aceptación`, `3,5 → ${ejemplo.aceptacion.toFixed(1)}`);
  }
  R.circuito = { aptos: aptos.length, propuestas, registradas, aprobadas, valoradas, duplicado, sinAtribucion,
    noAutorizable, descartePotencial, aceptacion: { decididas, coherentes, movidas } };

  // -------------------------------------------------------------------
  tit("2 · CONSERVACIÓN: SE REIMPORTAN LOS DATOS SOBRE LA MISMA BASE");
  const antes = await exportarDecisiones(db);
  await silencio(() => importar("./datos", db as never));
  const recsTras = await db.collection("recomendaciones").countDocuments();
  const hist = await db.collection("decisiones_historicas").countDocuments();
  const despues = await exportarDecisiones(db);
  const idsAntes = new Set(antes.map((f) => f.decisionId));
  comprobar("La reimportación vacía las recomendaciones vigentes", recsTras === 0, recsTras);
  comprobar("Y todas las decisiones quedan en decisiones_historicas", hist === registradas, `${hist} de ${registradas}`);
  comprobar("La exportación devuelve las mismas decisiones tras reimportar",
    despues.length === antes.length && despues.every((f) => idsAntes.has(f.decisionId)), `${despues.length} de ${antes.length}`);
  const integras = despues.filter((f) => Math.abs(Object.values(f.aportes).reduce((a, b) => a + b, 0) - f.aptitud) < 0.15).length;
  comprobar("En cada fila exportada los aportes suman la aptitud mostrada", integras === despues.length, `${integras} de ${despues.length}`);
  const conCodigos = despues.filter((f) => !f.lotes.includes("#") && !f.receta.startsWith("#")).length;
  comprobar("Lotes y recetas referenciados por código, no por id interno", conCodigos === despues.length, `${conCodigos} de ${despues.length}`);
  const dir = "evidencias/4-analisis-resultados/retroalimentacion";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "decisiones-simuladas.csv"), decisionesCsv(despues));
  fila("Exportación escrita en", "evidencias/4-analisis-resultados/retroalimentacion/decisiones-simuladas.csv");

  // -------------------------------------------------------------------
  tit("3 · CALIBRACIÓN CON LAS DECISIONES EXPORTADAS");
  const exp = despues.filter((f) => f.modo === "operacion");
  const Xexp = exp.map((f) => {
    const x = {} as Record<Caracteristica, number>;
    for (const [nombre, v] of Object.entries(f.x)) { const c = ETIQUETA.get(nombre); if (c) x[c] = v; }
    return x;
  });
  const c1 = calibrar(Xexp, exp.map((f) => f.aprobada));
  decir(`  Con las ${exp.length} decisiones exportadas (${exp.filter((f) => f.aprobada).length} aprobadas):`);
  decir(`  ${"Factor".padEnd(16)}${"varía (DE)".padStart(12)}${"oculto".padStart(9)}${"estimado".padStart(10)}${"peso experto".padStart(14)}`);
  for (const c of ESTIMABLES)
    decir(`  ${c.padEnd(16)}${desviacion(Xexp, c).toFixed(3).padStart(12)}${OCULTOS[c].toFixed(2).padStart(9)}`
      + `${(c in c1.coef ? c1.coef[c].toFixed(2) : "no estim.").padStart(10)}${PESOS[c].toFixed(2).padStart(14)}`);
  fila("Factores que varían en estas decisiones (estimables)", `${c1.identificables.length} de ${ESTIMABLES.length}`);
  fila("Signos recuperados en los estimables", `${c1.signos} de ${c1.identificables.length}`);
  decir(`  Sin variación en estos lotes: ${c1.noIdentificables.join(", ")}. Con los lotes reales evaluados`);
  decir("  dos horas después de registrarse, la urgencia vale 0 y la absorción, la jerarquía y la");
  decir("  carga son casi constantes: ninguna cantidad de decisiones podría calibrarlos así. Hará");
  decir("  falta registrar decisiones en momentos y con lotes variados.");

  // Curva: cuántas decisiones hacen falta. Mismo chef simulado, decisiones
  // independientes por propuesta, sobre los lotes sintéticos.
  decir("\n  ¿Cuántas decisiones hacen falta? Mismo chef simulado sobre los lotes sintéticos:");
  const dbS = baseEnMemoria() as unknown as Db;
  await silencio(() => importar("./datos", dbS as never, { sinteticos: "./datos-sinteticos" }));
  const lS = new LotesMongo(dbS);
  const cat = await new CatalogoMongo(dbS).listarActivos();
  const car = await new CargasMongo(dbS).cargasPorArea();
  const inv = await lS.inventarioDisponible();
  const sint = (await lS.listarPendientes()).filter((l) => l.procedencia?.conjunto === "sintetico");
  const az2 = azarSemilla(7);
  const X: Record<Caracteristica, number>[] = [], Y: number[] = [];
  for (const l of sint) {
    const s = ejecutarModelo([l], cat, inv, car, new Date(l.registradoEn.getTime() + 2 * 3_600_000), { topN: 3, modo: "potencial" });
    for (const r of s.resultados) { const x = xDe(r); X.push(x); Y.push(az2() < probOculta(x) ? 1 : 0); }
  }
  // Se baraja con semilla fija para que cada tamaño sea una muestra de
  // todo el periodo y no solo de sus primeros días.
  const orden = X.map((_, i) => i);
  for (let i = orden.length - 1; i > 0; i--) { const j = Math.floor(az2() * (i + 1)); [orden[i], orden[j]] = [orden[j], orden[i]]; }
  const Xb = orden.map((i) => X[i]), Yb = orden.map((i) => Y[i]);
  const idTodas = calibrar(Xb, Yb).identificables;
  decir(`  Factores que varían en las propuestas sintéticas: ${idTodas.join(", ")}`);
  const curva: { n: number; signos: number; estimables: number; rho: number }[] = [];
  decir(`  ${"Decisiones".padStart(12)}${"signos".padStart(10)}${"ρ".padStart(8)}`);
  for (const n of [100, 200, 500, 1000, 2000, 5000, 10000, Xb.length]) {
    if (n > Xb.length) continue;
    const c = calibrar(Xb.slice(0, n), Yb.slice(0, n));
    curva.push({ n, signos: c.signos, estimables: c.identificables.length, rho: c.rho });
    decir(`  ${String(n).padStart(12)}${`${c.signos}/${c.identificables.length}`.padStart(10)}${(Number.isFinite(c.rho) ? c.rho.toFixed(2) : "—").padStart(8)}`);
  }
  const fiable = curva.find((c, i) => curva.slice(i).every((d) => d.signos === d.estimables && d.rho >= 0.9));
  decir(fiable
    ? `  Desde unas ${fiable.n} decisiones la calibración recupera los signos y el orden (ρ ≥ 0,9) de los factores que varían, y se mantiene.`
    : "  Ni con todas las decisiones simuladas se recupera de forma estable el orden completo.");
  decir("  Los pesos estimados están en escala logit; para usarlos como pesos del valor hay que");
  decir("  normalizarlos y decidir con el centro, porque expresan lo que el chef aprueba, no lo");
  decir("  que conviene aprovechar. Esta es la calibración que el artículo deja pendiente.");
  R.calibracion = { exportadas: exp.length, real: c1, curva, fiable: fiable?.n ?? null, ocultos: OCULTOS };

  const ok = chequeos.every((c) => c[1]);
  decir("\n  " + "═".repeat(80));
  decir(`  ${ok ? "✓ Circuito verificado" : "✗ Circuito CON FALLOS"}: ${chequeos.filter((c) => c[1]).length} de ${chequeos.length} comprobaciones · ${((Date.now() - T0) / 1000).toFixed(0)} s\n`);
  R.chequeos = chequeos.map(([q, v]) => ({ q, ok: v }));
  fs.writeFileSync(path.join(dir, "retroalimentacion.txt"), lineas.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "retroalimentacion.json"), JSON.stringify(R, null, 2));
  if (!ok) process.exit(1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
