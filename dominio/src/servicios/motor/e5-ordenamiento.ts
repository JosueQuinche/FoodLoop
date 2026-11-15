/**
 * FoodLoop · Etapa 5 · Ordenamiento
 *
 * Qué recibe:  las candidatas admisibles con su puntuación.
 * Qué produce: las N mejores, ordenadas.
 *
 * El criterio principal es la aptitud. Lo que esta etapa añade es qué
 * ocurre cuando dos recetas empatan, que antes quedaba resuelto por el
 * orden en que el catálogo venía de la base de datos: un criterio que no
 * es defendible, porque haría que insertar una receta nueva cambiara
 * recomendaciones que no tienen nada que ver con ella.
 *
 * Los desempates van en orden de objetivo del sistema:
 *
 *   1. aptitud, de mayor a menor;
 *   1b. valor de aprovechamiento, de mayor a menor —desde la versión 3
 *      la aptitud es P × valor, y ante igual aptitud se prefiere la que
 *      más aprovecha si se ejecuta;
 *   2. kilos de merma aprovechados, de mayor a menor —ante igual
 *      puntuación, se prefiere la que da salida a más excedente;
 *   3. ventana sanitaria más corta primero —se atiende antes lo que
 *      antes caduca;
 *   4. código de receta, alfabético —no es un criterio de calidad, es
 *      lo que garantiza que la salida sea reproducible cuando los tres
 *      anteriores empatan.
 *      Con `diversidad` (la aplicación), una rotación determinista por
 *      lote en lugar del orden alfabético; véase más abajo.
 *
 * En el conjunto de prueba actual los desempates no se activan: las 91
 * evaluaciones producen 133 propuestas sin un solo empate de aptitud.
 * Están igualmente porque con datos reales, que tienen muchas más
 * recetas y lotes más parecidos entre sí, los empates aparecen.
 */

/*
 * DIVERSIDAD (Punto 6, opcional)
 *
 * Con los registros del centro, el orden puro concentraba las propuestas:
 * de 208 recetas, solo 38 llegaban alguna vez al primer puesto y 77 al
 * top 3; en el 72 % de las listas las tres eran de la misma categoría, y
 * el 17 % de las posiciones se decidía por el desempate alfabético, que
 * favorecía siempre a los mismos códigos. Con `diversidad`:
 *
 *   · el primer puesto es SIEMPRE el de mayor aptitud: la diversidad no
 *     cambia la mejor propuesta;
 *   · el segundo y el tercero se ceden a una receta de una categoría que
 *     aún no está en la lista solo si su aptitud no es más de `margen`
 *     puntos menor que la que desplaza; si no la hay, se sigue el orden;
 *   · el último desempate deja de ser alfabético y pasa a ser una rotación
 *     determinista por lote (un hash del lote y la receta): la misma
 *     entrada sigue dando la misma salida (RNF-05), pero los empates no
 *     caen siempre del mismo lado.
 *
 * Sin `diversidad`, el orden es el de siempre: es el que miden las
 * evaluaciones de los Puntos 1 a 4.
 */

import type { Candidata } from "./tipos";
import type { ItemCatalogo } from "../../modelo/tipos";

export interface OpcionesDiversidad {
  /** Pérdida máxima de aptitud, en puntos, para cambiar de categoría. */
  margen: number;
  /** Texto que identifica la consulta (los códigos de los lotes). */
  semilla?: string;
}

/** Margen con que la aplicación diversifica; elegido en `herramientas/interfaz/variedad.ts`. */
export const DIVERSIDAD_APLICACION: OpcionesDiversidad = { margen: 2 };

/**
 * Categoría de una receta: el prefijo de su código en el recetario del
 * centro (SOP sopa, PLA plato fuerte, ADIC acompañamiento, APR
 * aprovechamiento, JUG jugo, DIE dieta…).
 */
export const categoriaDe = (item: Pick<ItemCatalogo, "codigo">): string =>
  item.codigo.includes("-") ? item.codigo.slice(0, item.codigo.lastIndexOf("-")) : item.codigo;

/** Nombre legible de cada categoría del recetario del centro. */
export const NOMBRE_CATEGORIA: Record<string, string> = {
  SOP: "Sopa", PLA: "Plato fuerte", ADIC: "Adicional", APR: "Aprovechamiento",
  JUG: "Jugo", DIE: "Dieta",
};
export const nombreCategoria = (item: Pick<ItemCatalogo, "codigo">): string =>
  NOMBRE_CATEGORIA[categoriaDe(item)] ?? categoriaDe(item);

/** FNV-1a de 32 bits: barato, determinista y sin dependencias. */
function hash(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export interface Desplazamiento {
  /** Receta que ocupaba ese puesto en el orden puro. */
  desplazada: string;
  /** Puntos de aptitud que se cedieron para mostrar otra categoría. */
  perdida: number;
}

export function ordenar(candidatas: Candidata[], topN: number, diversidad?: OpcionesDiversidad): {
  ranking: Candidata[];
  /** Cuántas quedaron fuera por el corte, no por el modelo. */
  fueraDeCorte: number;
  /** Por puesto, si la diversidad cambió la receta que le tocaba. */
  desplazamientos: (Desplazamiento | null)[];
} {
  const semilla = diversidad?.semilla ?? "";
  const ultimo = diversidad
    ? (a: Candidata, b: Candidata) =>
      hash(`${semilla}|${a.item.codigo}`) - hash(`${semilla}|${b.item.codigo}`)
      || a.item.codigo.localeCompare(b.item.codigo)
    : (a: Candidata, b: Candidata) => a.item.codigo.localeCompare(b.item.codigo);
  const ordenadas = [...candidatas].sort((a, b) =>
    b.puntuacion.aptitud - a.puntuacion.aptitud
    || b.puntuacion.valor - a.puntuacion.valor
    || b.caracteristicas.kgUsados - a.caracteristicas.kgUsados
    || a.caracteristicas.horasConjunto - b.caracteristicas.horasConjunto
    || ultimo(a, b));

  if (!diversidad) return {
    ranking: ordenadas.slice(0, topN),
    fueraDeCorte: Math.max(0, ordenadas.length - topN),
    desplazamientos: ordenadas.slice(0, topN).map(() => null),
  };

  const restantes = [...ordenadas];
  const ranking: Candidata[] = [];
  const desplazamientos: (Desplazamiento | null)[] = [];
  const usadas = new Set<string>();
  while (ranking.length < topN && restantes.length) {
    const mejor = restantes[0];
    let elegida = mejor;
    if (ranking.length > 0 && usadas.has(categoriaDe(mejor.item))) {
      const otra = restantes.find((c) => !usadas.has(categoriaDe(c.item))
        && mejor.puntuacion.aptitud - c.puntuacion.aptitud <= diversidad.margen + 1e-9);
      if (otra) elegida = otra;
    }
    restantes.splice(restantes.indexOf(elegida), 1);
    ranking.push(elegida);
    usadas.add(categoriaDe(elegida.item));
    desplazamientos.push(elegida === mejor ? null : {
      desplazada: mejor.item.codigo,
      perdida: Math.round((mejor.puntuacion.aptitud - elegida.puntuacion.aptitud) * 10) / 10,
    });
  }
  return { ranking, fueraDeCorte: Math.max(0, ordenadas.length - ranking.length), desplazamientos };
}
