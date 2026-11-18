/**
 * FoodLoop · Punto 6 · Variedad de las recomendaciones, antes y después
 *
 *     npm run interfaz:variedad
 *
 * Diagnóstico: la repetición no viene del tamaño del recetario (208
 * recetas) sino de que los 1 577 lotes se reparten entre diez
 * ingredientes, de que el orden puro pone casi siempre tres recetas de
 * la misma categoría y de que los empates se resolvían por orden
 * alfabético del código.
 *
 * Mide, sobre los lotes reales, lo que ve el usuario (las tres primeras
 * propuestas) con el orden puro y con la diversidad por categoría para
 * varios márgenes, y lo que cuesta en acierto con el objetivo v4 del
 * Punto 1 en el periodo de prueba (mayo y junio):
 *
 *   variedad   recetas distintas en el primer puesto y en el top 3,
 *              cobertura del recetario, cuota de las 5 recetas más
 *              repetidas, listas con las tres de la misma categoría,
 *              categorías por lista y entropía normalizada;
 *   acierto    HR@1, HR@3 y NDCG@3 graduado (ganancia del objetivo v4).
 *
 * Escribe evidencias/3-experimentacion/interfaz/variedad.txt y variedad.json.
 */
import fs from "node:fs";
import path from "node:path";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import {
  LotesMongo, CatalogoMongo, CargasMongo,
} from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import { ejecutarModelo, categoriaDe, DIVERSIDAD_APLICACION, diaLocal } from "@foodloop/dominio";
import type { Resultado } from "@foodloop/dominio";
import { construirConjunto } from "../ml/conjunto";

const CORTE = "2026-05-01";
const MARGENES = [0, 1, 2, 3, 4, 5, 10, 20];
/** Regla de elección: el mayor margen que no baja el HR@3 de prueba más de esto. */
const TOLERANCIA_HR3 = 0.01;
const lineas: string[] = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };

interface Metricas {
  nombre: string; lotes: number;
  distintas1: number; distintas3: number; cobertura: number; cuotaTop5: number;
  mismaCategoria: number; categoriasPorLista: number; entropia: number; porIngrediente: number;
  desplazadas: number; perdidaMedia: number;
  prueba: { lotes: number; hr1: number; hr3: number; ndcg3: number };
}

async function principal() {
  const T0 = Date.now();
  decir("\n  FOODLOOP · PUNTO 6 · VARIEDAD DE LAS RECOMENDACIONES");
  decir("  " + "═".repeat(84));

  // Ganancia del objetivo v4 de cada pareja lote × receta (Punto 1)
  const C = await construirConjunto("./datos", "reaprovechamiento");
  const ganancia = new Map(C.ejemplos.map((e) => [`${e.lote}|${e.receta}`, e.ganancia]));
  const idealPorLote = new Map<string, number[]>();
  for (const e of C.ejemplos) {
    const g = idealPorLote.get(e.lote) ?? [];
    g.push(e.ganancia); idealPorLote.set(e.lote, g);
  }

  const db = baseEnMemoria() as never;
  const cl = console.log; console.log = () => {};
  try { await importar("./datos", db); } finally { console.log = cl; }
  const repo = new LotesMongo(db);
  const cat = await new CatalogoMongo(db).listarActivos();
  const car = await new CargasMongo(db).cargasPorArea();
  const inv = await repo.inventarioDisponible();
  const lotes = await repo.listarPendientes();

  const medir = (nombre: string, margen: number | null): Metricas => {
    const top1 = new Map<string, number>(), top3 = new Map<string, number>();
    const porIng = new Map<string, Set<string>>();
    let listas = 0, misma = 0, cats = 0, desplazadas = 0, perdida = 0;
    let lp = 0, hr1 = 0, hr3 = 0, nd = 0;
    for (const l of lotes) {
      const ahora = new Date(l.registradoEn.getTime() + 2 * 3_600_000);
      const s = ejecutarModelo([l], cat, inv, car, ahora, {
        topN: 3, modo: "potencial", ...(margen === null ? {} : { diversidad: { margen } }) });
      const r: Resultado[] = s.resultados;
      if (!r.length) continue;
      listas++;
      r.forEach((x, i) => {
        top3.set(x.item.codigo, (top3.get(x.item.codigo) ?? 0) + 1);
        if (i === 0) top1.set(x.item.codigo, (top1.get(x.item.codigo) ?? 0) + 1);
        if (x.diversidad) { desplazadas++; perdida += x.diversidad.perdida; }
      });
      const k = `${l.ingrediente}|${l.estadoProducto}`;
      const set = porIng.get(k) ?? new Set(); r.forEach((x) => set.add(x.item.codigo)); porIng.set(k, set);
      const cs = new Set(r.map((x) => categoriaDe(x.item)));
      cats += cs.size;
      if (r.length === 3 && cs.size === 1) misma++;
      // acierto en el periodo de prueba
      if (diaLocal(ahora) >= CORTE) {
        const ideal = [...(idealPorLote.get(l.codigo) ?? [])].sort((a, b) => b - a);
        if (ideal[0] > 0) {
          lp++;
          const g = r.map((x) => ganancia.get(`${l.codigo}|${x.item.codigo}`) ?? 0);
          if (g[0] >= 0.5) hr1++;
          if (g.some((v) => v >= 0.5)) hr3++;
          const dcg = g.reduce((a, v, i) => a + v / Math.log2(i + 2), 0);
          const idcg = ideal.slice(0, 3).reduce((a, v, i) => a + v / Math.log2(i + 2), 0);
          nd += idcg > 0 ? dcg / idcg : 0;
        }
      }
    }
    const tot3 = [...top3.values()].reduce((a, b) => a + b, 0);
    const ent = -[...top3.values()].reduce((a, n) => a + (n / tot3) * Math.log(n / tot3), 0) / Math.log(cat.length);
    const s1 = [...top1.values()].sort((a, b) => b - a);
    return {
      nombre, lotes: listas, distintas1: top1.size, distintas3: top3.size,
      cobertura: top3.size / cat.length, cuotaTop5: s1.slice(0, 5).reduce((a, b) => a + b, 0) / listas,
      mismaCategoria: misma / listas, categoriasPorLista: cats / listas, entropia: ent,
      porIngrediente: [...porIng.values()].reduce((a, s) => a + s.size, 0) / porIng.size,
      desplazadas, perdidaMedia: desplazadas ? perdida / desplazadas : 0,
      prueba: { lotes: lp, hr1: hr1 / lp, hr3: hr3 / lp, ndcg3: nd / lp },
    };
  };

  const filas: Metricas[] = [medir("Orden puro (antes)", null), ...MARGENES.map((m) => medir(`Diversidad, margen ${m} pts`, m))];
  const f = (n: number, d = 3) => n.toFixed(d);
  const p = (n: number) => `${(100 * n).toFixed(1)} %`;

  decir(`\n  VARIEDAD · tres primeras propuestas de ${filas[0].lotes} lotes reales (recetario de ${cat.length})`);
  decir("  " + "─".repeat(84));
  decir(`  ${"".padEnd(28)}${"1.º dist.".padStart(10)}${"top3 dist.".padStart(11)}${"cobertura".padStart(10)}${"cuota top5".padStart(11)}${"misma cat.".padStart(11)}${"cat/lista".padStart(10)}${"entropía".padStart(9)}`);
  for (const m of filas)
    decir(`  ${m.nombre.padEnd(28)}${String(m.distintas1).padStart(10)}${String(m.distintas3).padStart(11)}${p(m.cobertura).padStart(10)}`
      + `${p(m.cuotaTop5).padStart(11)}${p(m.mismaCategoria).padStart(11)}${f(m.categoriasPorLista, 2).padStart(10)}${f(m.entropia, 2).padStart(9)}`);

  decir(`\n  ACIERTO · periodo de prueba (${CORTE} a 2026-06-30), objetivo v4 del Punto 1, ${filas[0].prueba.lotes} lotes evaluables`);
  decir("  " + "─".repeat(84));
  decir(`  ${"".padEnd(28)}${"HR@1".padStart(8)}${"HR@3".padStart(8)}${"NDCG@3".padStart(9)}${"puestos cedidos".padStart(17)}${"pérdida media".padStart(15)}`);
  for (const m of filas)
    decir(`  ${m.nombre.padEnd(28)}${f(m.prueba.hr1).padStart(8)}${f(m.prueba.hr3).padStart(8)}${f(m.prueba.ndcg3).padStart(9)}`
      + `${String(m.desplazadas).padStart(17)}${(m.desplazadas ? `${m.perdidaMedia.toFixed(1)} pts` : "—").padStart(15)}`);

  const antes = filas[0];
  const elegido = filas.find((m) => m.nombre.endsWith(`margen ${DIVERSIDAD_APLICACION.margen} pts`))!;
  const porRegla = [...MARGENES].reverse().find((m, i, arr) =>
    filas[1 + MARGENES.indexOf(m)].prueba.hr3 >= antes.prueba.hr3 - TOLERANCIA_HR3 && arr.length > 0);
  decir(`\n  MARGEN DE LA APLICACIÓN: ${DIVERSIDAD_APLICACION.margen} puntos`);
  decir("  " + "─".repeat(84));
  decir(`  Regla: el mayor margen cuyo HR@3 de prueba no baja más de ${TOLERANCIA_HR3} → ${porRegla} puntos`
    + (porRegla === DIVERSIDAD_APLICACION.margen ? " (coincide con el de la aplicación)" : " (NO coincide: revisar)"));
  decir(`  Recetas distintas en el top 3        ${antes.distintas3} → ${elegido.distintas3}  (cobertura ${p(antes.cobertura)} → ${p(elegido.cobertura)})`);
  decir(`  Recetas distintas en el 1.er puesto   ${antes.distintas1} → ${elegido.distintas1}`);
  decir(`  Listas con las tres de una categoría  ${p(antes.mismaCategoria)} → ${p(elegido.mismaCategoria)}`);
  decir(`  Categorías por lista                  ${f(antes.categoriasPorLista, 2)} → ${f(elegido.categoriasPorLista, 2)}`);
  decir(`  Recetas distintas por ingrediente     ${f(antes.porIngrediente, 1)} → ${f(elegido.porIngrediente, 1)}`);
  decir(`  HR@3 · NDCG@3 en prueba               ${f(antes.prueba.hr3)} → ${f(elegido.prueba.hr3)} · ${f(antes.prueba.ndcg3)} → ${f(elegido.prueba.ndcg3)}`);
  decir("  La primera propuesta no cambia salvo en los empates, que ahora rotan; las que ceden");
  decir(`  su puesto pierden de media ${elegido.perdidaMedia.toFixed(1)} puntos de aptitud y la pantalla lo explica.`);
  decir(`\n  ${((Date.now() - T0) / 1000).toFixed(0)} s\n`);
  if (porRegla !== DIVERSIDAD_APLICACION.margen) process.exitCode = 1;

  const dir = "evidencias/3-experimentacion/interfaz";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "variedad.txt"), lineas.join("\n").replace(/\n  \d+ s\n$/, "\n") + "\n");
  fs.writeFileSync(path.join(dir, "variedad.json"), JSON.stringify({
    margenAplicacion: DIVERSIDAD_APLICACION.margen, margenPorRegla: porRegla, toleranciaHR3: TOLERANCIA_HR3, filas }, null, 2));
}

principal().catch((e) => { console.error(e); process.exit(1); });
