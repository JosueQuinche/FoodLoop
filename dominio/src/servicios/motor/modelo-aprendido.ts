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
  "version": "4.0.1+2026-11-05",
  "algoritmo": "Regresión logística L2 (IRLS)",
  "objetivo": "una producción real de la receta, dentro de la vida útil del lote, habría absorbido ≥ 50 % del excedente",
  "objetivoCodigo": "reaprovechamiento",
  "combinacion": "aditiva",
  "alfa": 0.5,
  "normalizacion": {
    "logitMin": -9.171193,
    "logitMax": -1.153158
  },
  "entrenadoEn": "2026-11-05",
  "periodoEntrenamiento": {
    "desde": "2026-01-01",
    "hasta": "2026-04-30"
  },
  "periodoPrueba": {
    "desde": "2026-05-01",
    "hasta": "2026-06-30"
  },
  "ejemplos": 38089,
  "positivos": 1159,
  "lambda": 1,
  "intercepto": -9.846747,
  "coeficientes": {
    "cobertura": -2.750832,
    "aporteMerma": -2.276287,
    "urgencia": -1.140371,
    "absorcion": 4.344994,
    "jerarquia": 0.440735,
    "aceptacion": 0,
    "cargaArea": 1.730463,
    "frecuenciaMenu": 3.838441,
    "recenciaMenu": 0.187107,
    "absorcionHistorica": 0
  },
  "sinVariacion": [
    "aceptacion",
    "absorcionHistorica"
  ],
  "metricasPrueba": {
    "hr1": 0.3241,
    "hr3": 0.5968,
    "ndcg3": 0.3348,
    "mrr": 0.4879,
    "aucAfinidad": 0.8459,
    "apAfinidad": 0.1701,
    "logloss": 0.1151,
    "brier": 0.0286,
    "kgReaprovechables": 67.5959
  }
};
