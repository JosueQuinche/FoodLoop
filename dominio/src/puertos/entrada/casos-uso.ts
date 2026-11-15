/**
 * FoodLoop · Puertos de entrada (driving ports)
 *
 * Casos de uso que el sistema ofrece al exterior. La interfaz de usuario
 * es solo uno de los posibles adaptadores de entrada: una CLI, una tarea
 * programada o una API REST consumirían exactamente estos mismos puertos.
 *
 * La UI depende de estas interfaces, nunca de sus implementaciones. Eso
 * permite montar la interfaz contra dobles de prueba sin levantar nada.
 */

import type { AnalisisLaboratorio, Escenario } from "../../servicios/laboratorio/index";
import type {
  Lote, Resultado, Descarte, Rol, Decision, Sugerencia, Usuario,
} from "../../modelo/tipos";
import type { TrazaModelo } from "../../servicios/motor/tipos";

export interface LotePendiente {
  lote: Lote;
  horasRestantes: number;
  /**
   * `sin_dictamen` es el lote examinado y rechazado; `pendiente` es el
   * que nadie examinó. Los dos impiden recomendar, pero solo el segundo
   * se resuelve midiendo, y la interfaz tiene que poder ofrecer eso.
   */
  estadoVida: "apto" | "por_vencer" | "critico" | "vencido"
    | "sin_dictamen" | "pendiente";
  valorEnRiesgo: number;
}

export interface ResumenOperacion {
  lotes: LotePendiente[];
  /** Kilos de los lotes que aún no vencieron: lo que se puede aprovechar. */
  kgDisponibles: number;
  /** Lotes que aún no vencieron. */
  lotesVigentes: number;
  /** Kilos de los lotes ya vencidos y sin decisión: lo que ya se perdió. */
  kgVencidos: number;
  enRiesgo: number;
  valorEnRiesgo: number;
  aptos: number;
  decisiones: number;
}

/** Caso de uso 1: consultar el estado de la operación. */
export interface ConsultarOperacion {
  ejecutar(): Promise<ResumenOperacion>;
}

export interface SalidaRecomendacion {
  /** Los lotes que el usuario seleccionó para esta evaluación. */
  lotes: Lote[];
  resultados: Resultado[];
  descartes: Descarte[];
  /** Lotes no seleccionados que elevarían la aptitud. */
  sugerencias: Sugerencia[];
  versionModelo: string;
  /** Modo con que se evaluó. `potencial` aplaza R1 y R4. */
  modo: "operacion" | "potencial";
  /**
   * Reglas que el modo potencial aplazó, con el lote y lo que falta
   * medir. Vacío en el modo de operación.
   */
  aplazadas: { lote: string; falta: string }[];
  /**
   * Traza por etapas de ESTA evaluación.
   *
   * Viaja con el resultado en lugar de pedirse aparte porque volver a
   * pedirla recalcularía el modelo, y entre una llamada y otra el
   * inventario puede cambiar: la pantalla mostraría las etapas de una
   * ejecución distinta de la que el usuario tiene delante.
   */
  traza: TrazaModelo;
}

/** Caso de uso 2: obtener recomendaciones para uno o varios lotes. */
export interface ObtenerRecomendaciones {
  ejecutar(
    loteIds: number | number[],
    modo?: "operacion" | "potencial",
  ): Promise<SalidaRecomendacion>;
}

/** Caso de uso 3: registrar la decisión del responsable. */
export interface RegistrarDecision {
  ejecutar(entrada: {
    recomendacionId: number;
    recetaId: number;
    accion: Decision["accion"];
    motivo?: string;
  }): Promise<Decision>;
}

/** Caso de uso 8: valorar la claridad de una explicación. */
export interface RegistrarFeedback {
  ejecutar(entrada: {
    recomendacionId: number;
    claridad: "clara" | "confusa" | "insuficiente";
    factorConfuso?: string;
    comentario?: string;
  }): Promise<void>;
}

/**
 * Caso de uso 4: consultar qué puede hacer el rol activo.
 *
 * Los permisos viven en el dominio, no en la interfaz. Si la UI los
 * decidiera, cada nuevo adaptador de entrada tendría que reimplementar
 * las mismas reglas y acabarían divergiendo.
 */
export interface Permisos {
  aprueba: boolean;
  editaRecetario: boolean;
  veCostos: boolean;
  dictaminaSanidad: boolean;
  /** Registrar mermas (Punto 7: el servidor lo comprueba). */
  registraMerma: boolean;
}

export interface ConsultarPermisos {
  ejecutar(rol: Rol): Permisos;
}

/** Datos que el usuario captura al registrar una merma. */
export interface EntradaMerma {
  ingredienteId: number;
  areaId: number;
  servicioId: number;
  cantidad: number;
  estadoProducto: "crudo" | "cocido";
  temperaturaC: number;
  causa: Lote["causa"];
  aptoReproceso: boolean;
}

/**
 * Caso de uso 5: registrar una merma.
 *
 * La vida útil no la fija el usuario: se deriva del ingrediente y del
 * estado del producto. Dejar que se escriba a mano abriría la puerta a
 * que un lote vencido pareciera vigente.
 */
export interface RegistrarMerma {
  ejecutar(entrada: EntradaMerma): Promise<Lote>;
}

/** Series para las gráficas del panel. */
export interface Estadisticas {
  porCausa: { causa: string; kg: number }[];
  porArea: { area: string; kg: number; capacidadKg: number }[];
  porDia: { fecha: string; registrada: number; aprovechada: number }[];
  porEstadoVida: { estado: string; lotes: number }[];
  totalKg: number;
  totalValor: number;
  kgAprovechados: number;
  /** Indicadores de aprovechamiento, desperdicio evitado y aceptación (Punto 6). */
  indicadores: IndicadoresAprovechamiento;
}

/**
 * Indicadores del panel (Punto 6). Solo cuentan lo que ocurrió en la
 * aplicación: una merma se da por aprovechada cuando una recomendación
 * que la usa se APRUEBA; lo descartado o lo pendiente no cuenta.
 */
export interface IndicadoresAprovechamiento {
  kgRegistrados: number;
  kgAprovechados: number;
  /** kg aprovechados / kg registrados, entre 0 y 1. */
  porcentajeAprovechado: number;
  /** Desperdicio evitado: valor de la merma aprovechada (USD). */
  costoRecuperado: number;
  valorRegistrado: number;
  decisiones: number;
  aprobadas: number;
  descartadas: number;
  modificadas: number;
  /** aprobadas / decisiones; null si aún no hay decisiones. */
  tasaAprobacion: number | null;
  valoraciones: number;
  claras: number;
  /** claras / valoraciones; null si aún no hay valoraciones. */
  tasaClaridad: number | null;
}

/** Caso de uso 6: indicadores agregados para el panel. */
export interface ConsultarEstadisticas {
  ejecutar(): Promise<Estadisticas>;
}

/** Caso de uso 7: catálogo de ingredientes y áreas para el formulario. */
export interface ConsultarMaestros {
  ejecutar(): Promise<{
    ingredientes: { id: number; nombre: string; unidad: string }[];
    areas: { id: number; nombre: string }[];
    servicios: string[];
  }>;
}

/** Caso de uso 9: autenticar a una persona. */
export interface IniciarSesion {
  ejecutar(entrada: { correo: string; clave: string }): Promise<Usuario>;
}

/** Caso de uso 10: dar de alta una cuenta. */
export interface RegistrarUsuario {
  ejecutar(entrada: {
    correo: string; nombre: string; rol: Rol; clave: string;
  }): Promise<Usuario>;
}

/**
 * Caso de uso 11: inspeccionar el modelo.
 *
 * Devuelve la ficha del modelo —sus etapas, sus reglas y sus parámetros
 * con la procedencia de cada uno— y, para una selección concreta de
 * lotes, la traza de lo que hizo cada etapa.
 *
 * Es un puerto de entrada y no una página de la interfaz porque la
 * necesitan tres consumidores distintos: la interfaz, para mostrar de
 * dónde sale una recomendación; el inspector de línea de comandos, para
 * la revisión académica; y cualquier auditoría posterior. Si viviera en
 * la interfaz, los otros dos tendrían que reimplementarla.
 */
export interface FichaModelo {
  version: string;
  tipo: string;
  etapas: {
    codigo: string; nombre: string; archivo: string;
    entra: string; sale: string; porQue: string;
  }[];
  parametros: {
    eje: string; peso: number; origen: string;
    etiqueta: string; porQue: string; fundamento: string;
  }[];
  reglas: {
    codigo: string; titulo: string; alcance: string;
    motivo: string; fundamento: string;
  }[];
  cotaSuperior: number;
  pendiente: string[];
  /** Componente de aprendizaje automático: qué se estimó y cómo rinde. */
  aprendido: {
    version: string; algoritmo: string; objetivo: string;
    objetivoCodigo: string;
    /** «aditiva» (v4) o «multiplicativa» (v3). */
    combinacion: string;
    /** Peso del componente aprendido en la aptitud. */
    alfa: number;
    normalizacion: { logitMin: number; logitMax: number };
    entrenadoEn: string;
    periodoEntrenamiento: { desde: string; hasta: string };
    periodoPrueba: { desde: string; hasta: string };
    ejemplos: number; positivos: number; lambda: number;
    intercepto: number;
    coeficientes: {
      entrada: string; etiqueta: string; coeficiente: number;
      sinVariacion: boolean;
    }[];
    metricasPrueba: Record<string, number>;
  };
}

export interface InspeccionarModelo {
  /** Ficha del modelo. No depende de datos: describe el artefacto. */
  ficha(): FichaModelo;
  /** Traza de una ejecución sobre los lotes indicados. */
  traza(loteIds: number[]): Promise<{
    lotes: Lote[];
    resultados: Resultado[];
    descartes: Descarte[];
    traza: unknown;
  }>;
}

// ---------------------------------------------------------------------
// Planificación conjunta del día (Punto 2)
// ---------------------------------------------------------------------

/** Un plan del día tal como viaja a la interfaz: sin el catálogo entero. */
export interface PlanDiaVista {
  metodo: string;
  nombre: string;
  asignaciones: {
    receta: { id: number; codigo: string; nombre: string; area: string; minutos: number; tipoProceso: string };
    lotes: { id: number; codigo: string; ingrediente: string; kg: number; cantidad: number; horasRestantes: number }[];
    kg: number; escala: number; porciones: number; costoRecuperado: number;
    aptitud: number; autorizable: boolean;
  }[];
  kgMerma: number; kgAprovechados: number; kgPonderados: number;
  kgUrgentes: number; kgUrgentesTotal: number;
  costoRecuperado: number; valorEnRiesgo: number;
  lotesSinAsignar: { id: number; codigo: string; ingrediente: string; kgRestante: number; motivo: string }[];
  minutosPorArea: { areaId: number; area: string; usados: number; capacidad: number }[];
  solver?: {
    estado: string; valor: number; cota: number; brecha: number;
    nodos: number; iteracionesLP: number;
    variables: number; restricciones: number; binarias: number;
    valorReferencia: number;
  };
  ms: number;
}

export interface SalidaPlan {
  /** Instante de evaluación. */
  ahora: string;
  modo: "operacion" | "potencial";
  capacidadMin: number;
  lotesEvaluados: number;
  optimo: PlanDiaVista;
  /** El motor actual, lote a lote, sobre los mismos lotes y con la misma capacidad. */
  referencia: PlanDiaVista;
  /** Violaciones que el verificador independiente encontró. Debe estar vacía. */
  violaciones: string[];
}

export interface PlanificarDia {
  ejecutar(e: {
    loteIds?: number[];
    modo?: "operacion" | "potencial";
    capacidadMin?: number;
  }): Promise<SalidaPlan>;
}

// ---------------------------------------------------------------------
// Laboratorio del modelo (Punto 3)
// ---------------------------------------------------------------------

export interface LaboratorioModelo {
  /** Analiza una selección y, si se da, un escenario alterado. */
  analizar(e: {
    loteIds: number[];
    modo?: "operacion" | "potencial";
    escenario?: Escenario;
  }): Promise<AnalisisLaboratorio>;
  /** Un caso con el que recorrer el laboratorio si no hay selección. */
  casoDemostracion(): Promise<{ loteIds: number[]; modo: "operacion" | "potencial"; motivo: string }>;
}

/** Error de dominio. La UI lo distingue de un fallo de infraestructura. */
export class ErrorDominio extends Error {
  constructor(mensaje: string, readonly codigo: string) {
    super(mensaje);
    this.name = "ErrorDominio";
  }
}
