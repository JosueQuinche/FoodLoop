/**
 * FoodLoop · Etapa 4 · Puntuación
 *
 * Qué recibe:  el vector de características, los pesos de valor y el
 *              modelo aprendido.
 * Qué produce: la aptitud en [0,100] y, por separado, sus componentes
 *              con la contribución de cada eje.
 *
 * Desde la versión 4 la puntuación tiene tres piezas:
 *
 *   VALOR       valor = recorte( Σ pesoᵢ · característicaᵢ · 100 , 0 , 100 )
 *               Qué tan buena es la propuesta PARA LA MERMA si se
 *               ejecuta. Siete pesos de criterio experto. Es la aptitud
 *               del modelo 2, sin cambios.
 *
 *   AFINIDAD    P = σ( b + Σ wⱼ · xⱼ )         diez coeficientes ESTIMADOS
 *               afinidad = recorte( (logit − ℓmin) / (ℓmax − ℓmin), 0, 1 )
 *               Qué tan probable es que la cocina, dentro de la vida útil
 *               del lote, ejecute una producción de la receta que absorba
 *               al menos la mitad del excedente. El rango [ℓmin, ℓmax] es
 *               fijo (percentiles 1 y 99 del logit en entrenamiento): la
 *               afinidad de una receta no depende de las demás candidatas.
 *
 *   APTITUD     aptitud = (1 − α) · valor  +  α · 100 · afinidad
 *               La afinidad aprendida es UN FACTOR MÁS, con peso α. Los
 *               siete factores expertos quedan con peso (1 − α)·pesoᵢ, de
 *               modo que la aptitud es una suma de ocho términos y la
 *               explicación sigue siendo exacta: los ocho aportes suman la
 *               aptitud, sin aproximaciones posteriores tipo SHAP.
 *
 * POR QUÉ ADITIVA Y NO P × VALOR (versión 3)
 *
 * La probabilidad media es del orden del 3 %. Multiplicar el valor por
 * ella hacía que el orden lo decidiera casi solo P —y P, entrenada sobre
 * «la receta salió en el menú», era en la práctica la frecuencia en el
 * menú—: una receta excelente para la merma pero sin historial quedaba
 * en aptitud ≈ 0. Con la suma, el criterio experto conserva siempre al
 * menos (1 − ALFA_MAXIMO) = 50 % de la puntuación. La combinación
 * multiplicativa se conserva (modelo con `combinacion: "multiplicativa"`)
 * para poder reproducir la v3 y compararla.
 *
 * El aprendizaje no toca las restricciones: la etapa 2 sigue antes que
 * esta, de modo que ningún coeficiente aprendido puede rescatar una
 * propuesta insegura.
 */

import type { Caracteristica, EntradaAprendida, ModeloAprendido, VectorPesos } from "./pesos";
import { CARACTERISTICAS, ENTRADAS_APRENDIDAS, PESOS } from "./pesos";
import { MODELO_APRENDIDO } from "./modelo-aprendido";
import type { Caracteristicas, ModoPuntuacion, Puntuacion } from "./tipos";
import { sigmoide } from "../aprendizaje/regresion-logistica";

/** Las diez entradas del componente aprendido, en orden canónico. */
export function entradasAprendidas(c: Caracteristicas): Record<EntradaAprendida, number> {
  return { ...c.valores, ...c.senales };
}

/** Lleva un logit a [0,1] con el rango fijo del modelo. */
export function afinidadDesdeLogit(z: number, modelo: ModeloAprendido): number {
  const { logitMin, logitMax } = modelo.normalizacion;
  const ancho = logitMax - logitMin;
  if (!(ancho > 0)) return 0;
  return Math.max(0, Math.min(1, (z - logitMin) / ancho));
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function puntuar(
  c: Caracteristicas,
  pesos: VectorPesos = PESOS,
  modelo: ModeloAprendido = MODELO_APRENDIDO,
  modo: ModoPuntuacion = "aprendida",
): Puntuacion {
  // --- valor de aprovechamiento (criterio experto) -------------------
  const contribuciones = {} as Record<Caracteristica, number>;
  let bruto = 0;
  for (const eje of CARACTERISTICAS) {
    const aporte = c.valores[eje] * pesos[eje] * 100;
    contribuciones[eje] = aporte;
    bruto += aporte;
  }
  const recortado = Math.max(0, Math.min(100, bruto));
  const valor = r1(recortado);

  // --- componente aprendido ------------------------------------------
  const x = entradasAprendidas(c);
  const contribucionesEjecucion = {} as Record<EntradaAprendida, number>;
  let logit = modelo.intercepto;
  for (const e of ENTRADAS_APRENDIDAS) {
    const aporte = (modelo.coeficientes[e] ?? 0) * x[e];
    contribucionesEjecucion[e] = aporte;
    logit += aporte;
  }
  const probabilidad = sigmoide(logit);
  const afinidad = afinidadDesdeLogit(logit, modelo);

  // --- combinación ----------------------------------------------------
  let aptitud: number, alfa = 0, aporteExperto = recortado, aporteAprendido = 0;
  let combinacion: Puntuacion["combinacion"];
  if (modo === "experta") {
    combinacion = "experta";
    aptitud = valor;
  } else if (modelo.combinacion === "multiplicativa") {
    combinacion = "multiplicativa";
    aptitud = r1(probabilidad * recortado);
  } else {
    combinacion = "aditiva";
    alfa = modelo.alfa;
    aporteExperto = (1 - alfa) * recortado;
    aporteAprendido = alfa * 100 * afinidad;
    aptitud = r1(aporteExperto + aporteAprendido);
  }

  return {
    aptitud, valor, probabilidad, logit, afinidad, alfa,
    aporteExperto, aporteAprendido, combinacion,
    intercepto: modelo.intercepto,
    contribucionesEjecucion,
    coeficientes: modelo.coeficientes,
    modo,
    contribuciones,
    bruto,
    recortada: recortado !== bruto,
    pesos,
  };
}
