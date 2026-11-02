/**
 * FoodLoop · Modelo aprendido
 *
 * ARCHIVO GENERADO por `npm run ml:entrenar`. No editar a mano: se
 * reescribe en cada entrenamiento con los coeficientes estimados, el
 * peso α elegido por validación temporal y las métricas sobre el
 * periodo de prueba, que el modelo no vio.
 *
 * Coeficientes en log-odds por unidad de cada entrada (todas en [0,1]).
 * Positivo: acerca la propuesta a un reaprovechamiento real. Negativo:
 * la aleja. Un coeficiente en cero con la entrada en `sinVariacion`
 * significa que los datos no permiten estimarlo, no que no importe.
 *
 *     afinidad = recorte((logit − logitMin) / (logitMax − logitMin), 0, 1)
 *     aptitud  = (1 − alfa) · valor + alfa · 100 · afinidad
 */
import type { ModeloAprendido } from "./pesos";

export const MODELO_APRENDIDO: ModeloAprendido = {
  "version": "4.0.0+2026-11-02",
  "algoritmo": "Regresión logística L2 (IRLS)",
  "objetivo": "una producción real de la receta, dentro de la vida útil del lote, habría absorbido ≥ 50 % del excedente",
  "objetivoCodigo": "reaprovechamiento",
  "combinacion": "aditiva",
  "alfa": 0.5,
  "normalizacion": {
    "logitMin": -9.081965,
    "logitMax": -1.200979
  },
  "entrenadoEn": "2026-11-02",
  "periodoEntrenamiento": {
    "desde": "2026-01-01",
    "hasta": "2026-04-30"
  },
  "periodoPrueba": {
    "desde": "2026-05-01",
    "hasta": "2026-06-30"
  },
  "ejemplos": 43651,
  "positivos": 1298,
  "lambda": 1,
  "intercepto": -9.287601,
  "coeficientes": {
    "cobertura": -2.173781,
    "aporteMerma": -2.495607,
    "urgencia": -1.081561,
    "absorcion": 3.776916,
    "jerarquia": 0.373513,
    "aceptacion": 0,
    "cargaArea": 1.775416,
    "frecuenciaMenu": 0.992565,
    "recenciaMenu": 0.172532,
    "absorcionHistorica": 2.896898
  },
  "sinVariacion": [
    "aceptacion"
  ],
  "metricasPrueba": {
    "hr1": 0.2939,
    "hr3": 0.5473,
    "ndcg3": 0.3078,
    "mrr": 0.4573,
    "aucAfinidad": 0.8432,
    "apAfinidad": 0.1564,
    "logloss": 0.1132,
    "brier": 0.0279,
    "kgReaprovechables": 67.3149
  }
};
