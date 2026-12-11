/**
 * FoodLoop · Punto 9 · El cuestionario de la evaluación con usuarios
 *
 * Única definición de los ítems, sus dimensiones, las preguntas abiertas
 * y los perfiles. La usan:
 *   · `npm run validacion:formulario`  → validacion/cuestionario.html (imprimible)
 *                                        y validacion/respuestas-plantilla.csv
 *   · `npm run validacion:analizar`    → el análisis de las respuestas
 * y la reproduce INSTRUMENTO-EVALUACION.md. Si se cambia un ítem, se
 * cambia aquí y se regeneran el formulario y la plantilla.
 *
 * Los ítems 1–21 son los del instrumento original. Los 22–24 se añaden
 * en la versión 4 para evaluar con los usuarios las dos contribuciones
 * nuevas que se exponen en la sustentación: el plan del día
 * (optimización conjunta) y el laboratorio del modelo (explicabilidad).
 */

export const ESCALA = [
  "1 · Totalmente en desacuerdo", "2 · En desacuerdo", "3 · Ni de acuerdo ni en desacuerdo",
  "4 · De acuerdo", "5 · Totalmente de acuerdo",
];

export interface Dimension { id: string; nombre: string; items: number[]; pregunta: string }

export const DIMENSIONES: Dimension[] = [
  { id: "facilidad", nombre: "Facilidad de uso", items: [1, 2, 3],
    pregunta: "¿Pueden usarlo sin ayuda?" },
  { id: "claridad", nombre: "Claridad de la interfaz", items: [4, 5, 6],
    pregunta: "¿Se entiende lo que muestra cada pantalla?" },
  { id: "utilidad", nombre: "Utilidad del modelo", items: [7, 8, 9, 10],
    pregunta: "¿Las propuestas sirven en la operación real?" },
  { id: "recomendaciones", nombre: "Comprensión de las recomendaciones", items: [11, 12],
    pregunta: "¿Saben por qué se propone cada preparación?" },
  { id: "xai", nombre: "Comprensión de las explicaciones (XAI)", items: [13, 14, 15, 16],
    pregunta: "¿La explicación factor a factor se entiende?" },
  { id: "confianza", nombre: "Confianza", items: [17, 18, 19],
    pregunta: "¿Confían en el sistema, y por las razones correctas?" },
  { id: "satisfaccion", nombre: "Satisfacción general", items: [20, 21],
    pregunta: "¿Lo usarían y lo recomendarían?" },
  { id: "optimizacion", nombre: "Plan del día y laboratorio (v4)", items: [22, 23, 24],
    pregunta: "¿Las contribuciones nuevas se entienden y aportan?" },
];

export const ITEMS: Record<number, string> = {
  1: "Me resultó sencillo encontrar lo que necesitaba en la pantalla principal.",
  2: "Supe qué hacer en cada paso sin necesidad de ayuda.",
  3: "Seleccionar varios lotes para una misma preparación me resultó natural.",
  4: "La información de cada lote (cantidad, vida útil, estado) se presenta de forma clara.",
  5: "Distingo sin dificultad un lote apto de uno crítico o vencido.",
  6: "Entiendo qué acciones puedo realizar y cuáles no me corresponden.",
  7: "Las preparaciones propuestas son viables en nuestra operación real.",
  8: "El orden en que se presentan las alternativas me parece razonable.",
  9: "El sistema me ayudaría a decidir más rápido que como lo hago hoy.",
  10: "Que el sistema combine varios lotes en una misma receta refleja cómo trabajamos realmente.",
  11: "Entiendo por qué el sistema propone cada preparación.",
  12: "La información de cada propuesta (porciones, cantidad aprovechada, lotes que consume) es suficiente para decidir.",
  13: "Los factores que muestra la explicación me resultan comprensibles.",
  14: "Entiendo por qué unos factores pesan más que otros.",
  15: "Las situaciones alternativas («si el lote tuviera menos horas…») me ayudan a entender el alcance de la recomendación.",
  16: "Saber por qué se descartaron otras alternativas me resulta útil.",
  17: "Confío en que las recomendaciones respetan los criterios sanitarios.",
  18: "Aprobaría una recomendación del sistema sin verificarla por mi cuenta.",
  19: "Si el sistema no propone nada, confío en que hay una razón válida.",
  20: "Usaría este sistema en mi trabajo diario.",
  21: "Recomendaría su implementación en el centro de producción.",
  22: "El plan del día reparte el excedente entre recetas de una forma que yo aceptaría.",
  23: "En el laboratorio entiendo qué cambia en la recomendación al modificar un peso o una condición del lote.",
  24: "Distingo qué parte de la recomendación viene del criterio experto y qué parte del aprendizaje automático.",
};

export const N_ITEMS = Object.keys(ITEMS).length;

export const ABIERTAS = [
  { id: "a1", texto: "¿Qué fue lo más confuso de todo el recorrido?" },
  { id: "a2", texto: "¿Qué información le hizo falta para decidir con seguridad?" },
  { id: "a3", texto: "¿Hay alguna situación de su trabajo que el sistema no contempla?" },
  { id: "a4", texto: "Si pudiera cambiar una sola cosa, ¿cuál sería?" },
];

/** Perfiles de los participantes; coinciden con los roles de la aplicación. */
export const PERFILES: Record<string, string> = {
  chef: "Chefs y cocineros de línea",
  produccion: "Responsables de producción",
  admin: "Personal administrativo",
  calidad: "Control de calidad",
};

/** Sinónimos admitidos en la columna `perfil` (formularios en línea, hojas de cálculo). */
export function normalizarPerfil(texto: string): string | null {
  const t = texto.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (!t) return null;
  if (/^(chef|cocin|cocina)/.test(t)) return "chef";
  if (/^(produccion|jef|responsable)/.test(t)) return "produccion";
  if (/^(admin|analista|administrativ)/.test(t)) return "admin";
  if (/^(calidad|supervis|control)/.test(t)) return "calidad";
  return null;
}

/** Columnas de la plantilla de respuestas, en orden. */
export const COLUMNAS = [
  "participante", "perfil", "cuenta", "fecha",
  ...Object.keys(ITEMS).map((n) => `i${n}`),
  ...ABIERTAS.map((a) => a.id),
];
