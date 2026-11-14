/**
 * FoodLoop · Construcción del conjunto de aprendizaje
 *
 * Convierte los registros del centro en ejemplos supervisados: una fila
 * por pareja (lote, receta admisible), con las diez entradas del
 * componente aprendido y DOS variables objetivo, para poder comparar.
 *
 * OBJETIVO v4 · REAPROVECHAMIENTO VERIFICABLE (el que se usa)
 *
 *     y = 1  si, entre el día del lote y el día en que vence (su vida
 *            útil real, no un horizonte fijo), el centro produjo la
 *            receta en un volumen cuyo requisito del ingrediente habría
 *            absorbido al menos UMBRAL_ABSORCION (50 %) de la merma;
 *     y = 0  si no.
 *
 *     ganancia = fracción del lote que la mayor de esas producciones
 *                habría absorbido, en [0,1]. Es la relevancia graduada
 *                del NDCG y, multiplicada por los kilos del lote, los
 *                «kg reaprovechables» de la evaluación.
 *
 * OBJETIVO v3 · PRESENCIA EN EL MENÚ (se conserva para el diagnóstico)
 *
 *     y = 1  si la receta se produjo el día del lote o en los dos
 *            siguientes, sin mirar cantidades ni vida útil.
 *
 * Por qué se cambió: el objetivo v3 mide si la receta está en el menú,
 * no si la merma se aprovecha. Una sopa que se cocina a diario con 50 g
 * del ingrediente contaba como acierto para un lote de 3 kg, y un lote
 * cocido de 24 h contaba como acierto con una producción de 48 h
 * después, cuando ya había vencido. El objetivo v4 exige las dos cosas
 * que hacen falta para reaprovechar: que la producción llegue a tiempo y
 * que tenga volumen para dar salida al excedente. El diagnóstico
 * cuantitativo está en `diagnostico.ts`.
 *
 * Lo que sigue siendo un sustituto, y se declara: el libro del centro no
 * dice qué hizo la cocina con cada lote («No autorizada» en las 1 577
 * filas). El objetivo v4 dice que el reaprovechamiento era FACTIBLE con
 * la producción que la cocina hizo de verdad, no que se ejecutara.
 *
 * Cada lote se evalúa en SU momento (registro + 2 h) y en modo
 * potencial: el dictamen y la temperatura no se midieron. Las reglas R0,
 * R2, R3 y R5 sí se aplican. Las señales de operación solo ven
 * producciones ANTERIORES al día del lote, y el objetivo solo
 * producciones del día del lote en adelante: la entrada nunca contiene
 * la respuesta.
 */
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import {
  LotesMongo, CatalogoMongo, CargasMongo,
} from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import {
  ejecutarModelo, ENTRADAS_APRENDIDAS, diaLocal, kgAbsorbibles, UMBRAL_ABSORCION,
} from "@foodloop/dominio";
import type { EntradaAprendida, ItemCatalogo, Lote, ObjetivoAprendizaje } from "@foodloop/dominio";

/** Días posteriores al del lote que cuentan en el objetivo v3 (menú). */
export const HORIZONTE_DIAS = 2;
/** Horas tras el registro en que se evalúa cada lote. */
export const DESFASE_H = 2;

export interface Ejemplo {
  lote: string;
  fecha: string;
  ingrediente: string;
  receta: string;
  nombre: string;
  x: Record<EntradaAprendida, number>;
  /** Valor de aprovechamiento: la aptitud del modelo 2. */
  valor: number;
  /** Kilos que la propuesta del motor consumiría. */
  kg: number;
  costo: number;
  /** Kilos del lote. */
  kgLote: number;
  /** Objetivo v3: producida en ≤ 48 h. */
  yMenu: 0 | 1;
  /** Objetivo v4: reaprovechamiento verificable. */
  yReap: 0 | 1;
  /** Fracción del lote absorbible por la mayor producción en su vida útil. */
  ganancia: number;
  /** El objetivo activo. Lo fija `fijarObjetivo`. */
  y: 0 | 1;
  /** Conjunto del lote (Punto 5): real o sintético. */
  conjunto: string;
}

export interface Conjunto {
  ejemplos: Ejemplo[];
  lotes: Lote[];
  catalogo: ItemCatalogo[];
  /** Valor de lo que el centro tenía en merma, por lote. */
  valorLote: Map<string, number>;
  kgLote: Map<string, number>;
  fechaLote: Map<string, string>;
}

export const sumarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00`);
  d.setDate(d.getDate() + n);
  return diaLocal(d);
};

/** Activa una de las dos variables objetivo en todos los ejemplos. */
export function fijarObjetivo(es: Ejemplo[], objetivo: ObjetivoAprendizaje): void {
  for (const e of es) e.y = objetivo === "menu" ? e.yMenu : e.yReap;
}

export async function construirConjunto(
  carpeta: string, objetivo: ObjetivoAprendizaje = "reaprovechamiento",
  opciones: { sinteticos?: string } = {},
): Promise<Conjunto> {
  const db = baseEnMemoria() as never;
  const consola = console.log;
  console.log = () => {};          // el informe de importación no interesa aquí
  // Sin `sinteticos` solo entra el conjunto real: es lo que entrena y
  // evalúa el modelo desplegado (Punto 5).
  try { await importar(carpeta, db, opciones); } finally { console.log = consola; }

  const repo = new LotesMongo(db);
  const catalogo = await new CatalogoMongo(db).listarActivos();
  const inventario = await repo.inventarioDisponible();
  const cargas = await new CargasMongo(db).cargasPorArea();
  const lotes = await repo.listarPendientes();

  const porCodigoReceta = new Map(catalogo.map((c) => [c.codigo, c]));
  const producida = new Map(catalogo.map((c) => [c.codigo, new Set(c.producciones ?? [])]));
  const ejemplos: Ejemplo[] = [];
  const valorLote = new Map<string, number>();
  const kgLote = new Map<string, number>();
  const fechaLote = new Map<string, string>();

  for (const lote of lotes) {
    const ahora = new Date(lote.registradoEn.getTime() + DESFASE_H * 3_600_000);
    const dia = diaLocal(ahora);
    const vence = diaLocal(lote.venceEn);
    valorLote.set(lote.codigo, lote.cantidad * lote.costoUnitario);
    kgLote.set(lote.codigo, lote.cantidad);
    fechaLote.set(lote.codigo, dia);
    const merma = new Map([[lote.ingredienteId, lote.cantidad]]);

    const s = ejecutarModelo([lote], catalogo, inventario, cargas, ahora, {
      topN: 10_000, modo: "potencial", puntuacion: "experta",
    });
    const porCodigo = new Map(s.resultados.map((r) => [r.item.codigo, r]));
    const dias48 = Array.from({ length: HORIZONTE_DIAS + 1 }, (_, i) => sumarDias(dia, i));

    for (const v of s.traza.vectores) {
      const r = porCodigo.get(v.receta)!;
      const item = porCodigoReceta.get(v.receta)!;
      const x = {} as Record<EntradaAprendida, number>;
      for (const e of ENTRADAS_APRENDIDAS)
        x[e] = e in v.valores
          ? v.valores[e as keyof typeof v.valores]
          : v.senales[e as keyof typeof v.senales];

      // --- objetivo v3: presencia en el menú ---------------------------
      const fechas = producida.get(v.receta) ?? new Set<string>();
      const yMenu = dias48.some((d) => fechas.has(d)) ? 1 : 0;

      // --- objetivo v4: reaprovechamiento verificable -----------------
      // La mayor producción entre el día del lote y el de su vencimiento.
      let mejorKg = 0;
      for (const p of item.produccionesDetalle ?? [])
        if (p.fecha >= dia && p.fecha <= vence)
          mejorKg = Math.max(mejorKg, kgAbsorbibles(item, p.porciones, merma));
      const ganancia = Math.min(1, mejorKg / lote.cantidad);
      const yReap = ganancia >= UMBRAL_ABSORCION - 1e-9 ? 1 : 0;

      ejemplos.push({
        lote: lote.codigo, fecha: dia, ingrediente: lote.ingrediente,
        receta: v.receta, nombre: r.item.nombre, x,
        valor: v.valor, kg: r.kgAprovechados, costo: r.costoRecuperado,
        kgLote: lote.cantidad, yMenu, yReap, ganancia,
        y: objetivo === "menu" ? yMenu : yReap,
        conjunto: lote.procedencia?.conjunto ?? "real",
      });
    }
  }
  return { ejemplos, lotes, catalogo, valorLote, kgLote, fechaLote };
}

/** Agrupa los ejemplos por lote, conservando el orden de aparición. */
export function porLote<T extends { lote: string }>(filas: readonly T[]): T[][] {
  const m = new Map<string, T[]>();
  for (const f of filas) {
    const g = m.get(f.lote) ?? [];
    g.push(f);
    m.set(f.lote, g);
  }
  return [...m.values()];
}
