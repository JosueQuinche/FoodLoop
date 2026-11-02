/**
 * FoodLoop · Modelo 3 congelado (referencia)
 *
 * Copia exacta de los coeficientes del modelo 3 tal como se publicó el
 * 2026-10-20 (`npm run ml:entrenar` de esa versión). NO se reentrena:
 * existe para que el diagnóstico (`npm run ml:diagnostico`) y la
 * comparación experimental puedan evaluar, sobre los mismos datos, el
 * modelo que estaba desplegado frente al que lo sustituye.
 *
 * Diferencias con el modelo vigente:
 *   · objetivo «menu»: la receta se produjo en ≤ 48 h, sin mirar si la
 *     producción podía absorber el lote;
 *   · combinación multiplicativa: aptitud = P × valor;
 *   · nueve entradas: `absorcionHistorica` no existía (coeficiente 0).
 */
import type { ModeloAprendido } from "./pesos";

export const MODELO_V3_REFERENCIA: ModeloAprendido = {
  "version": "3.0.0+2026-10-20",
  "algoritmo": "Regresión logística L2 (IRLS)",
  "objetivo": "receta producida en el centro en ≤ 48 h desde el lote",
  "objetivoCodigo": "menu",
  "combinacion": "multiplicativa",
  "alfa": 0,
  "normalizacion": {
    "logitMin": 0,
    "logitMax": 1
  },
  "entrenadoEn": "2026-10-20",
  "periodoEntrenamiento": {
    "desde": "2026-01-01",
    "hasta": "2026-04-30"
  },
  "periodoPrueba": {
    "desde": "2026-05-01",
    "hasta": "2026-06-30"
  },
  "ejemplos": 43651,
  "positivos": 1095,
  "lambda": 1,
  "intercepto": -6.70927,
  "coeficientes": {
    "cobertura": -1.678809,
    "aporteMerma": -1.534165,
    "urgencia": 0.539358,
    "absorcion": 0.04645,
    "jerarquia": 0.681465,
    "aceptacion": 0,
    "cargaArea": 2.000565,
    "frecuenciaMenu": 3.606082,
    "recenciaMenu": 0.257171,
    "absorcionHistorica": 0
  },
  "sinVariacion": [
    "aceptacion"
  ],
  "metricasPrueba": {
    "hr1": 0.256,
    "hr3": 0.4464,
    "p3": 0.1746,
    "ndcg3": 0.2759,
    "mrr": 0.4048,
    "map": 0.3167,
    "aucProbabilidad": 0.784,
    "apProbabilidad": 0.1134,
    "logloss": 0.1081,
    "brier": 0.0249,
    "kgEjecutables": 83.59
  }
};
