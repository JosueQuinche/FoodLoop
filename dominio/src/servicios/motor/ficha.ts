/**
 * FoodLoop · Descripción del propio modelo
 *
 * El modelo se describe a sí mismo: qué etapas tiene, qué hace cada una,
 * en qué archivo vive y por qué está separada de las demás.
 *
 * Esto no es documentación suelta. Está en el código y se sirve por la
 * API, de modo que lo que se cuenta del modelo y lo que el modelo hace
 * no pueden divergir: si una etapa cambia de responsabilidad y nadie
 * actualiza esta tabla, la discrepancia aparece en la pantalla que la
 * muestra, no en una memoria que ya nadie relee.
 */

export interface DescripcionEtapa {
  codigo: "E1" | "E2" | "E3" | "E4" | "E5" | "E6";
  nombre: string;
  archivo: string;
  entra: string;
  sale: string;
  porQue: string;
}

export const ETAPAS: readonly DescripcionEtapa[] = [
  {
    codigo: "E1",
    nombre: "Entrada de datos",
    archivo: "dominio/src/servicios/motor/e1-entrada.ts",
    entra: "lotes seleccionados, catálogo de recetas, inventario de bodega, "
      + "carga por área e instante de evaluación",
    sale: "la misma entrada depurada, más el registro de lo que se rechazó "
      + "y por qué",
    porQue: "El motor no consulta la base ni lee el reloj: todo entra como "
      + "argumento. Es lo que permite ejecutarlo sobre un caso congelado y "
      + "obtener la misma salida, que es la condición para poder verificarlo.",
  },
  {
    codigo: "E2",
    nombre: "Restricciones duras",
    archivo: "dominio/src/servicios/motor/e2-restricciones.ts",
    entra: "una receta candidata y los lotes seleccionados",
    sale: "si es admisible y, si no, qué reglas incumple y cuál decide",
    porQue: "Va antes de medir y de puntuar. Así ninguna puntuación alta "
      + "puede rescatar una propuesta que incumple una restricción "
      + "sanitaria: estructuralmente, no llega a puntuarse.",
  },
  {
    codigo: "E3",
    nombre: "Extracción de características",
    archivo: "dominio/src/servicios/motor/e3-caracteristicas.ts",
    entra: "una receta admisible y los lotes que puede usar",
    sale: "siete números en [0,1] —el vector del modelo—, tres señales de "
      + "operación sacadas del histórico de producción (frecuencia, "
      + "recencia y absorción histórica del excedente) y lo observado en "
      + "cada eje, en palabras",
    porQue: "Es la etapa que convierte una situación de cocina en una "
      + "representación comparable entre recetas distintas. No conoce los "
      + "pesos: solo mide. Separarla permite comprobar que el modelo mide lo "
      + "que dice medir sin discutir a la vez cómo lo combina.",
  },
  {
    codigo: "E4",
    nombre: "Puntuación",
    archivo: "dominio/src/servicios/motor/e4-puntuacion.ts",
    entra: "el vector, los siete pesos de valor, los diez coeficientes "
      + "aprendidos por regresión logística y el peso α del componente "
      + "aprendido",
    sale: "la aptitud = (1 − α)·valor + α·100·afinidad, con la "
      + "contribución de cada uno de los ocho factores",
    porQue: "El valor dice qué conviene a la merma (criterio experto); la "
      + "afinidad, qué termina absorbiendo de verdad la operación (aprendida "
      + "de datos). Entra como un factor más con peso α ≤ 0,5, de modo que "
      + "el criterio de aprovechamiento conserva al menos la mitad de la "
      + "puntuación y la explicación sigue siendo una suma exacta.",
  },
  {
    codigo: "E5",
    nombre: "Ordenamiento",
    archivo: "dominio/src/servicios/motor/e5-ordenamiento.ts",
    entra: "las candidatas admisibles con su puntuación",
    sale: "las N mejores, ordenadas",
    porQue: "Los tres desempates están declarados —kilos aprovechados, "
      + "ventana más corta, código— para que la salida no dependa del orden "
      + "en que el catálogo venga de la base de datos.",
  },
  {
    codigo: "E6",
    nombre: "Explicación",
    archivo: "dominio/src/servicios/motor/e6-explicacion.ts",
    entra: "el vector, la puntuación y los pesos",
    sale: "la descomposición en ocho factores, la del componente aprendido, "
      + "el resumen y el contrafactual",
    porQue: "La explicación se lee de la aritmética que ya calculó la etapa "
      + "4, no se reconstruye. Los ocho factores suman la aptitud, las diez "
      + "contribuciones del componente aprendido suman el logit de la "
      + "afinidad, y puede comprobarse con una calculadora.",
  },
] as const;

/** Lo que el modelo todavía no hace, dicho sin adornos. */
export const PENDIENTE: readonly string[] = [
  "El componente aprendido se entrena sobre un sustituto: que una "
  + "producción real de la receta, dentro de la vida útil del lote, habría "
  + "absorbido al menos la mitad del excedente. Dice que el "
  + "reaprovechamiento era factible con lo que la cocina hizo, no que se "
  + "ejecutara; eso exige registrar las decisiones del chef.",
  "Las 53 recetas de aprovechamiento (deshidratados, polvos, caldos) no "
  + "tienen producción registrada: el componente aprendido no puede decir "
  + "nada de ellas y les asigna afinidad baja. Su lugar en el orden lo "
  + "decide el criterio experto, que conserva al menos la mitad del peso.",
  "La serie de producción del centro es una reconstrucción referencial. "
  + "Las métricas describen el comportamiento del modelo sobre esos "
  + "registros y deben confirmarse con datos de operación medidos.",
  "Los siete pesos del valor de aprovechamiento siguen siendo de criterio "
  + "experto: son el objetivo del sistema, que se declara y no se infiere.",
] as const;

export const TIPO_MODELO =
  "Recomendador híbrido con aprendizaje automático supervisado: "
  + "restricciones sanitarias duras, valor de aprovechamiento de criterio "
  + "experto y afinidad de reaprovechamiento estimada por regresión "
  + "logística sobre el histórico de producción, combinadas como una suma "
  + "ponderada: aptitud = (1 − α)·valor + α·100·afinidad, con α ≤ 0,5.";
