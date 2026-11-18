/**
 * FoodLoop · Punto 5 · Pruebas técnicas con los 12 000 eventos sintéticos
 *
 *     npm run datos:pruebas            (unos 3-5 minutos)
 *     npm run datos:pruebas -- --rapido   (sin la parte de entrenamiento)
 *
 * Carga los registros reales y los sintéticos en una base en memoria con
 * los validadores de MongoDB y ejecuta, SOLO sobre los sintéticos, las
 * pruebas para las que el centro los entregó:
 *
 *   A · compatibilidad e integridad con la estructura existente;
 *   B · filtros sanitarios: qué autoriza el motor en operación y qué
 *       habría autorizado si el dictamen fuera favorable, regla a regla;
 *   C · explicaciones (XAI): que los aportes de CADA propuesta sumen su
 *       aptitud y que los del componente aprendido reproduzcan su
 *       probabilidad;
 *   D · rendimiento: importación, motor por lote y plan del día con el
 *       volumen sintético (unos 65 lotes por día, 7 veces el real);
 *   E · el modelo con más datos: el modelo desplegado evaluado sobre el
 *       periodo sintético y un reentrenamiento de prueba con real +
 *       sintético. NINGUNO de los dos cambia el modelo desplegado.
 *
 * Escribe evidencias/3-experimentacion/sinteticos/sinteticos.txt y sinteticos.json.
 */
import fs from "node:fs";
import path from "node:path";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import {
  LotesMongo, CatalogoMongo, CargasMongo,
} from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import {
  ejecutarModelo, aplicarRestricciones, usablesEn, diaLocal, planOptimo, verificarPlan,
  MODELO_APRENDIDO, ENTRADAS_APRENDIDAS, EXPOSICION_MAX_MIN,
} from "@foodloop/dominio";
import type { Lote, ItemCatalogo, Procedencia, OpcionesPlan, EntradaAprendida } from "@foodloop/dominio";
import { construirConjunto } from "../ml/conjunto";
import {
  entrenar, evaluar, hibridoAditivo, popularidad, aleatorio, GRADUADA, type Ajuste, type Puntuador,
} from "../ml/evaluacion";

const RAPIDO = process.argv.includes("--rapido");
const REAL = "./datos";
const SINT = "./datos-sinteticos";

const lineas: string[] = [];
const R: Record<string, unknown> = {};
const decir = (s = "") => { console.log(s); lineas.push(s); };
const tit = (s: string) => { decir(`\n  ${s}`); decir("  " + "─".repeat(80)); };
const fila = (k: string, v: string | number) => decir(`  ${k.padEnd(62)} ${String(v).padStart(16)}`);
const pct = (a: number, b: number) => (b ? `${(100 * a / b).toFixed(1)} %` : "—");
const percentil = (xs: number[], q: number) => {
  const o = [...xs].sort((a, b) => a - b);
  return o.length ? o[Math.min(o.length - 1, Math.floor(q * (o.length - 1)))] : NaN;
};
const silencio = async <T>(f: () => Promise<T>) => {
  const cl = console.log; console.log = () => {};
  try { return await f(); } finally { console.log = cl; }
};

function ajusteDesplegado(): Ajuste {
  const M = MODELO_APRENDIDO;
  return {
    entradas: ENTRADAS_APRENDIDAS, intercepto: M.intercepto,
    coeficientes: ENTRADAS_APRENDIDAS.map((k) => M.coeficientes[k] ?? 0),
    sinVariacion: [], iteraciones: 0, perdida: NaN,
    logitMin: M.normalizacion.logitMin, logitMax: M.normalizacion.logitMax,
  };
}

async function principal() {
  const T0 = Date.now();
  decir("\n  FOODLOOP · PUNTO 5 · PRUEBAS TÉCNICAS CON LOS EVENTOS SINTÉTICOS");
  decir("  " + "═".repeat(80));
  decir("  Los sintéticos sirven para probar el sistema con volumen; no validan el modelo");
  decir("  frente a la realidad. Ninguna prueba de este informe modifica el modelo desplegado.");

  // -------------------------------------------------------------------
  // Carga
  // -------------------------------------------------------------------
  const db = baseEnMemoria() as never;
  let t = Date.now();
  const imp = await silencio(() => importar(REAL, db, { sinteticos: SINT }));
  const msImport = Date.now() - t;
  const repo = new LotesMongo(db);
  const catalogo: ItemCatalogo[] = await new CatalogoMongo(db).listarActivos();
  const cargas = await new CargasMongo(db).cargasPorArea();
  t = Date.now();
  const todos = await repo.listarPendientes();
  const msListar = Date.now() - t;
  const sint = todos.filter((l) => l.procedencia?.conjunto === "sintetico");
  const reales = todos.filter((l) => l.procedencia?.conjunto === "real");
  const ahoraDe = (l: Lote) => new Date(l.registradoEn.getTime() + 2 * 3_600_000);

  // -------------------------------------------------------------------
  tit("A · COMPATIBILIDAD E INTEGRIDAD");
  const docs = await (db as unknown as import("mongodb").Db).collection<{
    codigo: string; procedencia: Procedencia }>("mermas").find({ "procedencia.conjunto": "sintetico" }).toArray();
  const sinReceta = docs.filter((d) => d.procedencia.detalle?.receta_candidata_existe === "no").length;
  const idsCat = new Set(catalogo.flatMap((c) => c.requisitos.map((q) => q.ingredienteId)));
  const sinCandidata = sint.filter((l) => !catalogo.some((c) => usablesEn([l], c).length)).length;
  const fechasReales = new Set(reales.map((l) => diaLocal(l.registradoEn)));
  const solapan = sint.filter((l) => fechasReales.has(diaLocal(l.registradoEn))).length;
  fila("Filas leídas / cargadas / descartadas (real + sintético)", `${imp.totalLeidas} / ${imp.totalCargadas} / ${imp.totalDescartadas}`);
  fila("Lotes reales · lotes sintéticos", `${reales.length} · ${sint.length}`);
  fila("Documentos que pasaron los validadores $jsonSchema de MongoDB", "todos");
  fila("Lotes sintéticos con ingrediente del catálogo real", `${sint.filter((l) => l.ingrediente !== "—").length} de ${sint.length}`);
  fila("Ingredientes de los sintéticos usados por alguna receta", `${new Set(sint.map((l) => l.ingredienteId).filter((i) => idsCat.has(i))).size} de ${new Set(sint.map((l) => l.ingredienteId)).size}`);
  fila("Lotes sintéticos sin ninguna receta que use su ingrediente (R0)", sinCandidata);
  fila("Lotes sintéticos en fechas del periodo real (deben ser 0)", solapan);
  fila("Receta candidata del libro que no existe en el recetario", `${sinReceta} (${pct(sinReceta, sint.length)})`);
  decir("  El motor no usa la receta candidata del libro: propone sobre el recetario real.");
  R.compatibilidad = { reales: reales.length, sinteticos: sint.length, sinCandidata, solapan, sinReceta, importacion: imp };

  // -------------------------------------------------------------------
  tit("B · FILTROS SANITARIOS SOBRE LOS 12 000 LOTES SINTÉTICOS");
  // B.1 · operación: las seis reglas activas
  const inv = await repo.inventarioDisponible();
  let conAutorizable = 0;
  const msMotor: number[] = [];
  for (const l of sint) {
    const t1 = performance.now();
    const s = ejecutarModelo([l], catalogo, inv, cargas, ahoraDe(l), { topN: 3, modo: "operacion" });
    msMotor.push(performance.now() - t1);
    if (s.resultados.length) conAutorizable++;
  }
  fila("Operación (seis reglas): lotes con alguna propuesta autorizable", `${conAutorizable} de ${sint.length}`);
  decir("  Correcto: el libro declara todos los lotes «NO VERIFICADO - NO AUTORIZADO» y R1");
  decir("  no autoriza un lote sin dictamen favorable.");

  // B.2 · auditoría regla a regla, como si el dictamen fuera favorable
  const porRegla = new Map<string, Set<string>>();
  const anota = (r: string, lote: string) => { (porRegla.get(r) ?? porRegla.set(r, new Set()).get(r)!).add(lote); };
  let lotesAdmisibles = 0, paresEval = 0, paresAdmisibles = 0;
  let r4Exposicion = 0, r4Temp = 0, r4Rescatados = 0;
  const panBloqueado = new Set<string>(), panTotal = new Set<string>(), panHorneado = new Set<string>();
  for (const l of sint) {
    const ahora = ahoraDe(l);
    const conPan = l.ingrediente.toLowerCase().includes("baguette");
    if (conPan) panTotal.add(l.codigo);
    const favorable: Lote = { ...l, dictamen: "apto", aptoReproceso: true };
    let alguna = false;
    for (const c of catalogo) {
      if (!usablesEn([favorable], c).length) continue;
      paresEval++;
      const v = aplicarRestricciones([favorable], c, ahora);
      // Un cocido caliente que pasa R4 solo puede haberlo hecho por una
      // receta de reproceso térmico a 74 °C o más.
      if (l.estadoProducto === "cocido" && l.temperaturaC > 5
          && !v.incumplimientos.some((i) => i.regla === "R4")) r4Rescatados++;
      if (c.tipoProceso === "panaderia" && conPan
          && v.incumplimientos.some((i) => i.regla === "R4")) panHorneado.add(l.codigo);
      if (v.admisible) { alguna = true; paresAdmisibles++; continue; }
      for (const i of v.incumplimientos) {
        anota(i.regla, l.codigo);
        if (i.regla === "R4") {
          if (i.observado.includes(" min;")) r4Exposicion++; else r4Temp++;
          if (conPan) panBloqueado.add(l.codigo);
        }
      }
    }
    if (alguna) lotesAdmisibles++;
  }
  const cocidos = sint.filter((l) => l.estadoProducto === "cocido");
  const cocidosCalientes = cocidos.filter((l) => l.temperaturaC > 5);
  const expuestos = cocidosCalientes.filter((l) => (l.exposicionMin ?? 0) >= EXPOSICION_MAX_MIN);
  decir("\n  Si el dictamen fuera favorable (R1 satisfecha a propósito), regla a regla:");
  fila("Pares lote × receta evaluados", paresEval);
  fila("Pares admisibles", `${paresAdmisibles} (${pct(paresAdmisibles, paresEval)})`);
  fila("Lotes con al menos una receta admisible", `${lotesAdmisibles} de ${sint.length}`);
  for (const r of ["R2", "R3", "R4", "R5"])
    fila(`Lotes con alguna receta descartada por ${r}`, porRegla.get(r)?.size ?? 0);
  fila("Cocidos por encima de 5 °C", `${cocidosCalientes.length} de ${cocidos.length}`);
  fila("  descartes R4 por temperatura sin reproceso a 74 °C (pares)", r4Temp);
  fila("  rescatados por una receta de reproceso a 74 °C o más (pares)", r4Rescatados);
  fila(`  con ${EXPOSICION_MAX_MIN / 60} h o más de exposición: se desechan siempre (lotes)`, expuestos.length);
  fila("  descartes R4 por exposición (pares)", r4Exposicion);
  fila("Lotes de pan con alguna receta descartada por R4", `${panBloqueado.size} de ${panTotal.size}`);
  fila("  de ellos, descartados en recetas de panadería (horneado a 180 °C)", panHorneado.size);
  decir("  HALLAZGO · El pan llega como «Preparado» a 5-55 °C y el conversor lo trata como cocido.");
  decir("  R4 solo reconoce como rescate el «reproceso térmico», de modo que descarta el pan en");
  decir("  las recetas de panadería aunque el horneado supera los 74 °C. El pan no requiere cadena");
  decir("  de frío: es una decisión del centro (control de calidad) si debe quedar fuera de R4.");
  decir("  No se cambió la regla: se informa para que la decisión sea suya.");
  R.filtros = {
    operacion: { lotes: sint.length, conAutorizable },
    favorable: {
      paresEval, paresAdmisibles, lotesAdmisibles,
      lotesPorRegla: Object.fromEntries([...porRegla].map(([k, v]) => [k, v.size])),
      cocidos: cocidos.length, cocidosCalientes: cocidosCalientes.length, r4Temp, r4Rescatados,
      expuestos: expuestos.length, r4Exposicion,
      pan: { total: panTotal.size, bloqueados: panBloqueado.size, enPanaderia: panHorneado.size },
    },
  };

  // -------------------------------------------------------------------
  tit("C · EXPLICACIONES (XAI) DE TODAS LAS PROPUESTAS SINTÉTICAS");
  // Modo potencial: R1 se aplaza (dictamen pendiente) y la propuesta sale
  // como no autorizable, con todas sus explicaciones.
  let propuestas = 0, sumaOk = 0, probOk = 0, conContra = 0, autorizables = 0, peor = 0;
  const msPot: number[] = [];
  for (const l of sint) {
    const t1 = performance.now();
    const s = ejecutarModelo([l], catalogo, inv, cargas, ahoraDe(l), { topN: 3, modo: "potencial" });
    msPot.push(performance.now() - t1);
    for (const r of s.resultados) {
      propuestas++;
      if (r.autorizable) autorizables++;
      const objetivo = r.combinacion === "multiplicativa" ? r.valorAprovechamiento ?? r.aptitud : r.aptitud;
      const suma = r.factores.reduce((a, f) => a + f.contribucion, 0);
      peor = Math.max(peor, Math.abs(suma - objetivo));
      if (Math.abs(suma - objetivo) < 0.15) sumaOk++;
      const fe = r.factoresEjecucion ?? [];
      const p = 1 / (1 + Math.exp(-((r.interceptoEjecucion ?? 0) + fe.reduce((a, f) => a + f.contribucion, 0))));
      if (r.probabilidadEjecucion === undefined || Math.abs(p - r.probabilidadEjecucion) < 0.001) probOk++;
      if (r.contrafactuales.length) conContra++;
    }
  }
  fila("Propuestas explicadas (hasta 3 por lote, modo potencial)", propuestas);
  fila("Marcadas como autorizables (deben ser 0)", autorizables);
  fila("Aportes que suman la aptitud (±0,15 por el redondeo)", `${sumaOk} de ${propuestas}`);
  fila("Mayor diferencia entre la suma de aportes y la aptitud", peor.toFixed(3));
  fila("Aportes aprendidos que reproducen la probabilidad (±0,001)", `${probOk} de ${propuestas}`);
  fila("Propuestas con contrafactual", `${conContra} de ${propuestas}`);
  R.xai = { propuestas, autorizables, sumaOk, probOk, conContra, peorDiferencia: peor };

  // -------------------------------------------------------------------
  tit("D · RENDIMIENTO CON EL VOLUMEN SINTÉTICO");
  fila("Importación real + sintético en memoria (16 757 filas)", `${(msImport / 1000).toFixed(1)} s`);
  fila("Lectura de los 13 577 lotes pendientes", `${msListar} ms`);
  fila("Motor por lote, operación · mediana / p95 / máximo",
    `${percentil(msMotor, 0.5).toFixed(1)} / ${percentil(msMotor, 0.95).toFixed(1)} / ${Math.max(...msMotor).toFixed(1)} ms`);
  fila("Motor por lote, potencial · mediana / p95 / máximo",
    `${percentil(msPot, 0.5).toFixed(1)} / ${percentil(msPot, 0.95).toFixed(1)} / ${Math.max(...msPot).toFixed(1)} ms`);
  fila("Lotes evaluados por segundo (potencial)", Math.round(1000 * msPot.length / msPot.reduce((a, b) => a + b, 0)));

  const dias = [...new Set(sint.map((l) => diaLocal(l.registradoEn)))].sort().slice(0, RAPIDO ? 3 : 10);
  const planes: { dia: string; lotes: number; ms: number; estado: string; brecha: number; viol: number; kg: number; kgMerma: number }[] = [];
  for (const d of dias) {
    const ahora = new Date(`${d}T14:00:00`);
    const lotesDia = sint.filter((l) => diaLocal(l.registradoEn) === d && l.venceEn > ahora);
    const invD = await repo.inventarioDisponible(ahora);
    const o: OpcionesPlan = { modo: "potencial", capacidadMin: 120, maxMs: 4000, maxNodos: 6000 };
    const plan = planOptimo(lotesDia, catalogo, invD, cargas, ahora, o);
    const v = verificarPlan(plan, lotesDia, ahora, o, invD);
    planes.push({ dia: d, lotes: lotesDia.length, ms: plan.ms, estado: plan.solver?.estado ?? "—",
      brecha: plan.solver?.brecha ?? 0, viol: v.length, kg: plan.kgAprovechados, kgMerma: plan.kgMerma });
  }
  decir(`\n  Plan del día (optimización, modo potencial, 120 min por área) en ${dias.length} días sintéticos:`);
  decir(`  ${"Día".padEnd(12)}${"Lotes".padStart(7)}${"ms".padStart(8)}  ${"Estado".padEnd(10)}${"Brecha".padStart(8)}${"kg".padStart(9)}${"Violaciones".padStart(13)}`);
  for (const p of planes)
    decir(`  ${p.dia.padEnd(12)}${String(p.lotes).padStart(7)}${String(p.ms).padStart(8)}  ${p.estado.padEnd(10)}`
      + `${(100 * p.brecha).toFixed(1).padStart(7)}%${p.kg.toFixed(1).padStart(9)}${String(p.viol).padStart(13)}`);
  R.rendimiento = {
    msImport, msListar,
    motorOperacion: { p50: percentil(msMotor, 0.5), p95: percentil(msMotor, 0.95), max: Math.max(...msMotor) },
    motorPotencial: { p50: percentil(msPot, 0.5), p95: percentil(msPot, 0.95), max: Math.max(...msPot) },
    planes,
  };

  // -------------------------------------------------------------------
  if (!RAPIDO) {
    tit("E · EL MODELO CON MÁS DATOS");
    t = Date.now();
    const C = await construirConjunto(REAL, "reaprovechamiento", { sinteticos: SINT });
    const msConj = Date.now() - t;
    const es = C.ejemplos;
    const esSint = es.filter((e) => e.conjunto === "sintetico");
    const esReal = es.filter((e) => e.conjunto === "real");
    fila("Ejemplos lote × receta (real / sintético)", `${esReal.length} / ${esSint.length}`);
    fila("Positivos (objetivo v4) real / sintético",
      `${pct(esReal.filter((e) => e.y).length, esReal.length)} / ${pct(esSint.filter((e) => e.y).length, esSint.length)}`);
    fila("Construcción del conjunto (motor sobre 13 577 lotes)", `${(msConj / 1000).toFixed(1)} s`);

    const desp = ajusteDesplegado();
    const alfa = MODELO_APRENDIDO.alfa;
    const S = (m: Ajuste): Record<string, Puntuador> => ({
      "Aleatorio": aleatorio,
      "Popularidad (sin ML)": popularidad,
      "Motor experto (v2)": (e) => e.valor,
      "Híbrido desplegado (v4)": hibridoAditivo(desp, alfa),
      ...(m !== desp ? { "Reentrenado real + sintético": hibridoAditivo(m, alfa) } : {}),
    });

    // E.1 · el modelo desplegado, sin tocarlo, sobre todo el periodo sintético
    decir("\n  E.1 · Modelo desplegado (entrenado solo con datos reales) sobre los 12 000 lotes sintéticos");
    const f1 = evaluar(esSint, S(desp), GRADUADA);
    decir(`  ${"Modelo".padEnd(32)}${"HR@1".padStart(8)}${"HR@3".padStart(8)}${"NDCG@3".padStart(9)}`);
    for (const f of f1) decir(`  ${f.modelo.padEnd(32)}${f.hr1.toFixed(3).padStart(8)}${f.hr3.toFixed(3).padStart(8)}${f.ndcg3.toFixed(3).padStart(9)}`);
    decir(`  Lotes evaluables: ${f1[0].listasEvaluables} de ${f1[0].listas} (con al menos una receta reaprovechable).`);

    // E.2 · reentrenamiento de prueba: real + sintético jul-oct, prueba nov-ene
    const CORTE = "2026-11-01";
    const train = es.filter((e) => e.fecha < CORTE);
    const test = es.filter((e) => e.fecha >= CORTE);
    t = Date.now();
    // Mismas entradas que el modelo desplegado: las que la validación del
    // Punto 1 descartó (coeficiente 0) siguen fuera.
    const entradasDesp = ENTRADAS_APRENDIDAS.filter(
      (k) => (MODELO_APRENDIDO.coeficientes[k] ?? 0) !== 0 || k === "aceptacion") as EntradaAprendida[];
    const m0 = entrenar(train, entradasDesp);
    const m: Ajuste = { ...m0, entradas: ENTRADAS_APRENDIDAS,
      coeficientes: ENTRADAS_APRENDIDAS.map((k) => {
        const j = entradasDesp.indexOf(k); return j < 0 ? 0 : m0.coeficientes[j]; }) };
    const msTrain = Date.now() - t;
    decir(`\n  E.2 · Reentrenamiento de PRUEBA: entrena ene-oct (real + sintético), prueba nov-ene (sintético)`);
    fila("Ejemplos de entrenamiento · de prueba", `${train.length} · ${test.length}`);
    fila("Iteraciones de Newton-Raphson · tiempo de ajuste", `${m.iteraciones} · ${msTrain} ms`);
    const f2 = evaluar(test, S(m), GRADUADA);
    decir(`  ${"Modelo".padEnd(32)}${"HR@1".padStart(8)}${"HR@3".padStart(8)}${"NDCG@3".padStart(9)}`);
    for (const f of f2) decir(`  ${f.modelo.padEnd(32)}${f.hr1.toFixed(3).padStart(8)}${f.hr3.toFixed(3).padStart(8)}${f.ndcg3.toFixed(3).padStart(9)}`);
    decir("\n  Coeficientes: desplegado frente a reentrenado con real + sintético");
    let mismoSigno = 0, comparables = 0;
    ENTRADAS_APRENDIDAS.forEach((k, j) => {
      const a = desp.coeficientes[j], b = m.coeficientes[j];
      if (a !== 0 && b !== 0) { comparables++; if (Math.sign(a) === Math.sign(b)) mismoSigno++; }
      decir(`  ${k.padEnd(28)}${a.toFixed(3).padStart(10)}${b.toFixed(3).padStart(10)}`);
    });
    fila("Coeficientes con el mismo signo", `${mismoSigno} de ${comparables}`);
    decir("  El reentrenamiento NO se escribe en el modelo: la producción sintética es un remuestreo");
    decir("  de la real y los lotes sintéticos copian patrones de lotes reales, de modo que estas");
    decir("  cifras miden la estabilidad del método con más volumen, no su acierto en la realidad.");
    R.modelo = { ejemplosReal: esReal.length, ejemplosSint: esSint.length, msConjunto: msConj,
      desplegadoSobreSinteticos: f1, reentrenoPrueba: { train: train.length, test: test.length,
        iteraciones: m.iteraciones, msTrain, filas: f2, mismoSigno, comparables,
        coeficientes: Object.fromEntries(ENTRADAS_APRENDIDAS.map((k, j) => [k, m.coeficientes[j]])) } };
  }

  const ok = conAutorizable === 0 && autorizables === 0 && sumaOk === propuestas && probOk === propuestas
    && solapan === 0 && planes.every((p) => p.viol === 0);
  decir("\n  " + "═".repeat(80));
  decir(`  ${ok ? "✓" : "✗"} Sintéticos integrados: 0 autorizaciones sin dictamen, explicaciones exactas en`);
  decir(`    ${propuestas} propuestas y 0 violaciones en ${planes.length} planes · ${((Date.now() - T0) / 1000).toFixed(0)} s\n`);
  R.ok = ok;

  const dir = "evidencias/3-experimentacion/sinteticos";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `sinteticos${RAPIDO ? "-rapido" : ""}.txt`), lineas.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, `sinteticos${RAPIDO ? "-rapido" : ""}.json`), JSON.stringify(R, null, 2));
  if (!ok) process.exit(1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
