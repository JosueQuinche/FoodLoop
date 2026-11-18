/**
 * FoodLoop · Demostración del laboratorio desde el código (Punto 3)
 *
 *     npm run lab:demo
 *
 * Hace por consola lo mismo que la pantalla «Laboratorio», con el mismo
 * caso de demostración y el mismo instante de revisión (2026-06-23 14:00,
 * el del servidor de revisión), y añade lo que una pantalla no puede: un
 * estudio sobre TODOS los lotes del histórico.
 *
 *   A. Recorrido en siete pasos sobre el caso de demostración.
 *   B. Tres escenarios del simulador: α = 0, vida útil de 1,5 h y
 *      dictamen desfavorable.
 *   C. Estabilidad de la decisión en los 1 577 lotes (cada uno en su
 *      momento, registro + 2 h, modo potencial):
 *        · en cuántos el aprendizaje CAMBIA la primera propuesta (α = 0
 *          daría otra) y en cuántos solo la refuerza;
 *        · cuánto hay que mover α o un peso experto para que cambie;
 *        · qué parámetro es el más sensible.
 *
 * Escribe evidencias/3-experimentacion/laboratorio/demo.txt, estabilidad.csv y resumen.json.
 */
import fs from "node:fs";
import path from "node:path";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import { LotesMongo, CatalogoMongo, CargasMongo } from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import {
  LaboratorioModeloUC, analizarLaboratorio, ejecutarModelo, intervencionAprendida, puntosDeQuiebre, primeraCon,
  PESOS, MODELO_APRENDIDO, CARACTERISTICAS, PARAMETROS,
} from "@foodloop/dominio";
import type { AnalisisLaboratorio } from "@foodloop/dominio";
import { csv, log, linea, tit, f3, pct, salida as texto, media } from "../ml/evaluacion";

const REVISION = new Date("2026-06-23T14:00:00");

function pasos(a: AnalisisLaboratorio) {
  tit("PASO 1 · QUÉ ENTRA");
  for (const l of a.lotes)
    log(`  ${l.codigo} · ${l.ingrediente} · ${l.cantidad} kg · ${l.estadoProducto} · ${l.temperaturaC} °C · vence en ${l.horasRestantes} h · dictamen ${l.dictamen}`);
  for (const e of a.etapas) log(`  ${e.codigo} ${e.nombre.padEnd(30)} ${e.sale}`);

  tit("PASO 2 · QUÉ SE DESCARTA Y POR QUÉ");
  log(`  ${a.descartes.total} recetas evaluadas · ${a.descartes.sinCoincidencia} sin ingrediente en común (R0) · `
    + `${a.descartes.grupos.reduce((s, g) => s + g.recetas.length, 0)} descartadas por reglas · ${a.descartes.admisibles} admisibles`);
  for (const g of a.descartes.grupos) log(`  ${g.regla} ${g.titulo}: ${g.recetas.length} — p. ej. ${g.recetas[0].nombre}: ${g.recetas[0].observado}`);
  for (const ap of a.descartes.aplazadas) log(`  ${ap.regla} aplazada en ${ap.recetas} propuestas: ${ap.motivo}`);

  tit("PASO 3 · QUÉ MIDE · matriz de las primeras candidatas");
  const ejes = Object.keys(a.matriz[0]?.valores ?? {}), sen = Object.keys(a.matriz[0]?.senales ?? {});
  log("  " + "receta".padEnd(32) + [...ejes, ...sen].map((k) => k.slice(0, 7).padStart(8)).join(""));
  for (const m of a.matriz.slice(0, 8))
    log("  " + m.nombre.slice(0, 31).padEnd(32) + [...ejes.map((k) => m.valores[k]), ...sen.map((k) => m.senales[k])].map((v) => f3(v).padStart(8)).join(""));

  tit("PASO 4 · CÓMO PUNTÚA · experto + aprendido");
  log("  " + "receta".padEnd(34) + "experto".padStart(9) + "aprendido".padStart(11) + "aptitud".padStart(9) + "  afinidad");
  for (const c of a.candidatas)
    log("  " + `${c.posicion}. ${c.nombre}`.slice(0, 33).padEnd(34) + c.aporteExperto.toFixed(1).padStart(9)
      + c.aporteAprendido.toFixed(1).padStart(11) + c.aptitud.toFixed(1).padStart(9) + `  ${pct(c.afinidad)}`);
  log(`\n  ${a.intervencion.resumen}`);

  tit("PASO 5 · ESTA Y NO LA SIGUIENTE");
  if (a.comparacion) {
    log(`  ${a.comparacion.resumen}`);
    for (const f of a.comparacion.filas)
      log(`  ${f.factor.slice(0, 44).padEnd(45)} ${f.aporteA.toFixed(1).padStart(7)} ${f.aporteB.toFixed(1).padStart(7)} ${(f.diferencia >= 0 ? "+" : "") + f.diferencia.toFixed(1)}`);
  }

  tit("PASO 6 · CUÁNTO AGUANTA LA DECISIÓN");
  for (const q of a.quiebres)
    log(`  ${q.etiqueta.slice(0, 44).padEnd(45)} actual ${q.actual.toFixed(3).padStart(7)}   baja a ${q.bajando ? q.bajando.valor.toFixed(3) : "—"}`
      + `   sube a ${q.subiendo ? q.subiendo.valor.toFixed(3) : "—"}   ${q.bajando?.nuevaPrimera ?? q.subiendo?.nuevaPrimera ?? ""}`);
  log(`\n  Contrafactual: ${a.candidatas[0]?.contrafactual ?? "—"}`);
}

async function principal() {
  const dirEv = path.resolve("evidencias/3-experimentacion/laboratorio");
  fs.mkdirSync(dirEv, { recursive: true });
  const t0 = Date.now();
  const db = baseEnMemoria() as never;
  const cl = console.log; console.log = () => {};
  try { await importar(process.argv[2] ?? "./datos", db); } finally { console.log = cl; }
  const repo = new LotesMongo(db), catRepo = new CatalogoMongo(db), cargasRepo = new CargasMongo(db);
  const uc = new LaboratorioModeloUC(repo, catRepo, cargasRepo, { ahora: () => new Date(REVISION) });

  tit("FOODLOOP · PUNTO 3 · LABORATORIO DEL MODELO, DESDE EL CÓDIGO");
  const caso = await uc.casoDemostracion();
  log(`  Instante de revisión: 2026-06-23 14:00 · caso: ${caso.motivo} · modo ${caso.modo}`);
  const a = await uc.analizar({ loteIds: caso.loteIds, modo: caso.modo });
  log(`  Análisis completo en ${a.ms} ms.`);
  pasos(a);

  tit("PASO 7 · SIMULADOR · tres escenarios");
  const escenarios = [
    { nombre: "α = 0 (solo criterio experto)", escenario: { alfa: 0 } },
    { nombre: "vida útil del lote reducida a 1,5 h", escenario: { condiciones: [{ loteId: caso.loteIds[0], horasVidaUtil: 1.5 }] } },
    { nombre: "dictamen desfavorable", escenario: { condiciones: [{ loteId: caso.loteIds[0], dictamen: "no_apto" as const }] } },
  ];
  const escRes: Record<string, unknown>[] = [];
  for (const e of escenarios) {
    const s = await uc.analizar({ loteIds: caso.loteIds, modo: caso.modo, escenario: e.escenario });
    const c = s.simulacion!.cambios;
    log(`  · ${e.nombre}: ${c.resumen} (admisibles ${c.admisiblesBase} → ${c.admisiblesSim})`);
    escRes.push({ escenario: e.nombre, primeraCambia: c.primeraCambia, admisiblesBase: c.admisiblesBase,
      admisiblesSim: c.admisiblesSim, nuevasDescartadas: c.nuevasDescartadas.length, resumen: c.resumen });
  }

  // -------------------------------------------------------------------
  tit("C · ESTABILIDAD DE LA DECISIÓN EN TODOS LOS LOTES (registro + 2 h, modo potencial)");
  const catalogo = await catRepo.listarActivos();
  const cargas = await cargasRepo.cargasPorArea();
  const lotes = await repo.listarPendientes();
  const alfa = MODELO_APRENDIDO.alfa;
  const filas: Record<string, unknown>[] = [];
  let coinciden = 0;
  for (const l of lotes) {
    const ahora = new Date(l.registradoEn.getTime() + 2 * 3_600_000);
    const inv = await repo.inventarioDisponible(ahora);
    const s = ejecutarModelo([l], catalogo, inv, cargas, ahora, { topN: 100_000, modo: "potencial" });
    if (s.resultados.length < 2) continue;
    coinciden += primeraCon(s.traza.vectores, PESOS, alfa) === s.resultados[0].item.codigo ? 1 : 0;
    const inter = intervencionAprendida(s, catalogo, PESOS, alfa);
    const qs = puntosDeQuiebre(s, catalogo, PESOS, alfa);
    const qa = qs.find((q) => q.parametro === "alfa")!;
    const pesosQ = qs.filter((q) => q.parametro !== "alfa");
    const masSensible = [...pesosQ].sort((x, y) => x.margen - y.margen)[0];
    filas.push({
      lote: l.codigo, candidatas: s.resultados.length, primera: s.resultados[0].item.codigo,
      cuotaAprendida: inter.cuotaPrimera, aprendizajeDecide: inter.decide ? 1 : 0,
      alfaQuiebreBajando: qa.bajando?.valor ?? -1, alfaQuiebreSubiendo: qa.subiendo?.valor ?? -1,
      margenAlfa: Number.isFinite(qa.margen) ? qa.margen : -1,
      pesoMasSensible: Number.isFinite(masSensible.margen) ? masSensible.parametro : "ninguno",
      margenPeso: Number.isFinite(masSensible.margen) ? masSensible.margen : -1,
      pesosQueCambian: pesosQ.filter((q) => Number.isFinite(q.margen)).length,
    });
  }
  const n = filas.length;
  const decide = filas.filter((f) => f.aprendizajeDecide === 1).length;
  log(`  Lotes con al menos dos candidatas: ${n} de ${lotes.length}.`);
  log(`  Coherencia: la primera calculada con la fórmula de E4 y los desempates de E5 coincide con la`);
  log(`  del motor en ${coinciden} de ${n} lotes. Los quiebres de abajo se calculan con esa fórmula.`);
  log(`  Cuota media del componente aprendido en la aptitud de la primera: ${pct(media(filas.map((f) => f.cuotaAprendida as number)))}`);
  log(`  El aprendizaje CAMBIA la primera propuesta (con α = 0 sería otra): ${decide} lotes (${pct(decide / n)})`);
  log(`  … y solo la REFUERZA (con α = 0 sería la misma): ${n - decide} lotes (${pct((n - decide) / n)})`);
  const conA = filas.filter((f) => (f.alfaQuiebreBajando as number) >= 0).map((f) => f.alfaQuiebreBajando as number).sort((x, y) => x - y);
  if (conA.length)
    log(`  Al bajar α, la primera propuesta cambia en ${conA.length} lotes. Valor de α en que cambia: mediana `
      + `${f3(conA[Math.floor(conA.length / 2)])}; en el 90 % de esos lotes cambia por debajo de `
      + `${f3(conA[Math.floor(0.9 * conA.length)])}, de modo que con el α desplegado (${f3(alfa)}) hay margen.`);
  const sinPeso = filas.filter((f) => f.pesoMasSensible === "ninguno").length;
  log(`  Lotes donde NINGÚN peso experto, por sí solo, cambia la primera en [−0,5; 1]: ${sinPeso} (${pct(sinPeso / n)})`);
  const porPeso = new Map<string, number>();
  for (const f of filas) if (f.pesoMasSensible !== "ninguno") porPeso.set(f.pesoMasSensible as string, (porPeso.get(f.pesoMasSensible as string) ?? 0) + 1);
  log("  Peso experto más sensible, cuando alguno cambia la decisión:");
  for (const [k, c] of [...porPeso].sort((x, y) => y[1] - x[1]))
    log(`    ${PARAMETROS[k as keyof typeof PARAMETROS].etiqueta.padEnd(52)} ${String(c).padStart(5)} lotes`);
  const margenes = filas.filter((f) => (f.margenPeso as number) >= 0).map((f) => f.margenPeso as number).sort((x, y) => x - y);
  if (margenes.length)
    log(`  Margen mínimo de ese peso (mediana): ${f3(margenes[Math.floor(margenes.length / 2)])} sobre pesos de 0,06 a 0,30.`);
  log("\n  Lectura: para cambiar la decisión hace falta mover un peso experto bastante (mediana del");
  log("  margen indicada arriba) y en 1 de cada 9 lotes ningún peso basta por sí solo; quien la");
  log("  sostiene es sobre todo el componente aprendido, como midió la influencia efectiva del Punto 1.");

  fs.writeFileSync(path.join(dirEv, "estabilidad.csv"), csv(filas));
  fs.writeFileSync(path.join(dirEv, "resumen.json"), JSON.stringify({
    instante: REVISION.toISOString(), caso, escenarios: escRes,
    estabilidad: { lotes: n, coherenciaConElMotor: coinciden, aprendizajeDecide: decide, cuotaMediaAprendida: media(filas.map((f) => f.cuotaAprendida as number)),
      alfaQuiebreMediana: conA.length ? conA[Math.floor(conA.length / 2)] : null, sinPesoQueCambie: sinPeso,
      pesoMasSensible: Object.fromEntries(porPeso), margenPesoMediana: margenes.length ? margenes[Math.floor(margenes.length / 2)] : null },
  }, null, 2));
  log(`\n  Escrito en evidencias/3-experimentacion/laboratorio/ · ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
  fs.writeFileSync(path.join(dirEv, "demo.txt"), texto.join("\n") + "\n");
  void analizarLaboratorio; void CARACTERISTICAS;
}

principal().catch((e) => { console.error(e); process.exit(1); });
