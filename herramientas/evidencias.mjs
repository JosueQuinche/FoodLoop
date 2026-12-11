/**
 * FoodLoop · Organización de las evidencias por fase metodológica (Punto 8)
 *
 * Única definición de dónde vive cada evidencia. Las cuatro fases son las
 * de la metodología del trabajo:
 *
 *   1 · Definición y validación de requerimientos
 *   2 · Evaluación del modelo
 *   3 · Experimentación
 *   4 · Análisis de resultados
 *
 * Cada herramienta escribe en la carpeta de su fase, y `npm run
 * evidencias:indice` genera `evidencias/LEEME.md` e `indice.json` a partir
 * de esta tabla, comprobando que cada archivo exista. Así el índice no
 * puede quedarse desfasado de lo que hay en disco.
 */

export const RAIZ = "evidencias";

export const FASES = [
  {
    n: 1, carpeta: "1-requerimientos", titulo: "Definición y validación de requerimientos",
    proposito: "Comprobar, ejecutando el sistema, que cumple lo que se le pidió: requerimientos funcionales y no funcionales, casos de uso, interfaz de programación, procedencia de los datos y control de acceso.",
  },
  {
    n: 2, carpeta: "2-evaluacion-modelo", titulo: "Evaluación del modelo",
    proposito: "Evaluar el modelo construido sobre los datos del centro: inocuidad, cobertura, determinismo, monotonía y sensibilidad, y el entrenamiento y diagnóstico del componente aprendido.",
  },
  {
    n: 3, carpeta: "3-experimentacion", titulo: "Experimentación",
    proposito: "Ejecutar el prototipo integrado y los experimentos: recorrido de las sesiones con usuarios, funcionamiento integrado de interfaz, servidor, modelo y base, optimización multi-lote, laboratorio de explicabilidad, variedad de las propuestas y pruebas con datos sintéticos.",
  },
  {
    n: 4, carpeta: "4-analisis-resultados", titulo: "Análisis de resultados",
    proposito: "Reunir y comparar los resultados: indicadores de operación, modelo y explicabilidad, evaluación unificada de los contendientes, circuito de decisiones para la calibración y evaluación con usuarios.",
  },
];

/** Carpeta de una fase dentro de una raíz (también `evidencias-potencial`). */
export const carpetaFase = (n, raiz = RAIZ) => `${raiz}/${FASES[n - 1].carpeta}`;

/** Carpetas por tema, para las herramientas. */
export const EVIDENCIAS = {
  fase1: carpetaFase(1),
  procedencia: `${carpetaFase(1)}/procedencia`,
  pruebas: `${carpetaFase(1)}/pruebas`,
  seguridad: `${carpetaFase(1)}/seguridad`,
  fase2: carpetaFase(2),
  ml: `${carpetaFase(2)}/ml`,
  fase3: carpetaFase(3),
  integracion: `${carpetaFase(3)}/integracion`,
  optimizacion: `${carpetaFase(3)}/optimizacion`,
  laboratorio: `${carpetaFase(3)}/laboratorio`,
  interfaz: `${carpetaFase(3)}/interfaz`,
  sinteticos: `${carpetaFase(3)}/sinteticos`,
  fase4: carpetaFase(4),
  evaluacion: `${carpetaFase(4)}/evaluacion`,
  retroalimentacion: `${carpetaFase(4)}/retroalimentacion`,
  validacion: `${carpetaFase(4)}/validacion`,
  validacionEjemplo: `${carpetaFase(4)}/validacion-ejemplo`,
};

/**
 * Índice: cada evidencia principal con su fase, el punto de la propuesta
 * al que responde, qué demuestra y el comando que la regenera.
 * `opcional` marca las que dependen de algo externo (Playwright, la
 * dirección publicada).
 */
export const INDICE = [
  // Fase 1
  { fase: 1, ruta: `${EVIDENCIAS.fase1}/fase1.txt`, punto: "Base", comando: "npm run evidencias", que: "16 requerimientos (funcionales y no funcionales) verificados contra la base" },
  { fase: 1, ruta: `${EVIDENCIAS.pruebas}/casos-uso.txt`, punto: "Punto 8", comando: "npm run pruebas:casos-uso", que: "Los 13 casos de uso del dominio, caminos correctos y de error" },
  { fase: 1, ruta: `${EVIDENCIAS.pruebas}/api.txt`, punto: "Punto 8", comando: "npm run pruebas:api", que: "Todas las rutas de la API: estados, validación, errores y cobertura de rutas" },
  { fase: 1, ruta: `${EVIDENCIAS.pruebas}/cobertura.txt`, punto: "Punto 8", comando: "npm run pruebas:cobertura", que: "Cobertura de código de los casos de uso y del adaptador HTTP" },
  { fase: 1, ruta: `${EVIDENCIAS.procedencia}/procedencia.txt`, punto: "Punto 5", comando: "npm run datos:procedencia", que: "Procedencia de cada registro de la base, por conjunto, clase y regla" },
  { fase: 1, ruta: `${EVIDENCIAS.procedencia}/procedencia-registros.csv`, punto: "Punto 5", comando: "npm run datos:procedencia", que: "Una fila por registro: archivo, línea, clase y reglas" },
  { fase: 1, ruta: `${EVIDENCIAS.seguridad}/pruebas.txt`, punto: "Punto 7", comando: "npm run seguridad:probar", que: "Control de acceso: sesión firmada, atribuciones, costos, HTTPS" },
  { fase: 1, ruta: `${EVIDENCIAS.seguridad}/ensayo-https-local.txt`, punto: "Punto 7", comando: "(ensayo manual, ver el archivo)", que: "Ensayo de producción con HTTPS real detrás de un proxy TLS" },
  { fase: 1, ruta: `${EVIDENCIAS.seguridad}/vercel.txt`, punto: "Punto 7", comando: "npm run vercel:probar", que: "Ensayo local del despliegue en Vercel: rutas, cabeceras, sesión y 503 ante configuraciones inseguras" },
  { fase: 1, ruta: `${EVIDENCIAS.seguridad}/despliegue.txt`, punto: "Punto 7", comando: "npm run despliegue:verificar -- <url>", que: "Dirección publicada: certificado, HTTPS y acceso controlado", opcional: true },
  // Fase 2
  { fase: 2, ruta: `${EVIDENCIAS.fase2}/fase2.txt`, punto: "Base", comando: "npm run evidencias", que: "Inocuidad, cobertura, determinismo, monotonía y sensibilidad del modelo" },
  { fase: 2, ruta: `${EVIDENCIAS.ml}/diagnostico-v3.txt`, punto: "Punto 1", comando: "npm run ml:diagnostico", que: "Por qué la v3 se comportaba como la popularidad" },
  { fase: 2, ruta: `${EVIDENCIAS.ml}/entrenamiento.txt`, punto: "Punto 1", comando: "npm run ml:entrenar", que: "Entrenamiento del modelo v4, selección de α y comparación" },
  // Fase 3
  { fase: 3, ruta: `${EVIDENCIAS.fase3}/fase3.txt`, punto: "Base", comando: "npm run evidencias", que: "Recorrido del prototipo integrado y demostración XAI" },
  { fase: 3, ruta: `${EVIDENCIAS.integracion}/integracion.txt`, punto: "Punto 8", comando: "npm run pruebas:integracion", que: "Funcionamiento integrado: interfaz, servidor, modelo y base, contrastados entre sí", opcional: true },
  { fase: 3, ruta: `${EVIDENCIAS.optimizacion}/experimento.txt`, punto: "Punto 2", comando: "npm run opt:experimento", que: "Optimización multi-lote frente al motor lote a lote" },
  { fase: 3, ruta: `${EVIDENCIAS.laboratorio}/demo.txt`, punto: "Punto 3", comando: "npm run lab:demo", que: "Laboratorio de explicabilidad y estudio de estabilidad" },
  { fase: 3, ruta: `${EVIDENCIAS.interfaz}/variedad.txt`, punto: "Punto 6", comando: "npm run interfaz:variedad", que: "Variedad de las recomendaciones antes y después" },
  { fase: 3, ruta: `${EVIDENCIAS.interfaz}/revision.txt`, punto: "Punto 6", comando: "npm run interfaz:revisar", que: "Revisión automática de las 10 pantallas", opcional: true },
  { fase: 3, ruta: `${EVIDENCIAS.sinteticos}/sinteticos.txt`, punto: "Punto 5", comando: "npm run datos:pruebas", que: "Pruebas técnicas con los 12 000 eventos sintéticos" },
  // Fase 4
  { fase: 4, ruta: `${EVIDENCIAS.fase4}/fase4.txt`, punto: "Base", comando: "npm run evidencias", que: "Indicadores de operación, modelo y explicabilidad" },
  { fase: 4, ruta: `${EVIDENCIAS.evaluacion}/informe.txt`, punto: "Punto 4", comando: "npm run evaluacion", que: "Evaluación unificada: contendientes, sensibilidad, estabilidad y tiempos" },
  { fase: 4, ruta: `${EVIDENCIAS.evaluacion}/informe.html`, punto: "Punto 4", comando: "npm run evaluacion", que: "Informe visual de la evaluación (se abre con el navegador)" },
  { fase: 4, ruta: `${EVIDENCIAS.retroalimentacion}/retroalimentacion.txt`, punto: "Punto 5", comando: "npm run datos:retroalimentacion", que: "Circuito de decisiones: conservación y calibración" },
  { fase: 4, ruta: `${EVIDENCIAS.validacionEjemplo}/pruebas.txt`, punto: "Punto 9", comando: "npm run validacion:probar", que: "Elementos técnicos de la validación con usuarios: estadística, lectura, circuito de la sesión y análisis" },
  { fase: 4, ruta: `${EVIDENCIAS.validacionEjemplo}/informe.txt`, punto: "Punto 9", comando: "npm run validacion:probar", que: "Ejemplo del análisis con datos SIMULADOS (no son resultados)" },
  { fase: 4, ruta: `${EVIDENCIAS.validacion}/informe.txt`, punto: "Punto 9", comando: "npm run validacion:analizar -- validacion/respuestas.csv", que: "Resultados de la evaluación con usuarios (tras las sesiones)", opcional: true },
];
