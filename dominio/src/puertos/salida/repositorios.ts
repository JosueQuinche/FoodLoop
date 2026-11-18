/**
 * FoodLoop · Puertos de salida (driven ports)
 *
 * Interfaces que el DOMINIO declara según lo que necesita, no según lo
 * que la infraestructura sabe ofrecer. Esta es la inversión de
 * dependencias que sostiene la arquitectura hexagonal: la flecha apunta
 * hacia adentro.
 *
 * Ninguna firma menciona SQL, HTTP, localStorage ni React. Si mañana el
 * repositorio pasa de PostgreSQL a MongoDB, cambia el adaptador y no
 * cambia ni el dominio ni la interfaz de usuario.
 *
 * Todas las operaciones son asíncronas aunque el adaptador en memoria
 * resuelva de inmediato. Declararlas síncronas ataría el contrato a la
 * implementación más simple y obligaría a reescribir las firmas al
 * introducir el adaptador HTTP.
 */

import type {
  Lote, ItemCatalogo, Decision, Rol, Descarte, Usuario,
} from "../../modelo/tipos";

/** Acceso a los elementos disponibles. Aquí, las mermas registradas. */
export interface RepositorioLotes {
  listarPendientes(): Promise<Lote[]>;
  obtenerPorId(id: number): Promise<Lote | null>;
  /** Cantidad vigente por ingrediente, para evaluar la cobertura. */
  /**
   * Inventario disponible EN UN INSTANTE DADO.
   *
   * El instante es un parámetro y no `new Date()` dentro del adaptador
   * por la misma razón por la que el motor lo recibe en la etapa 1: un
   * reloj escondido en la infraestructura hace que revisar un día
   * pasado devuelva el inventario de hoy, que está vacío. Por omisión,
   * el reloj del sistema.
   */
  /** Kilos por ingrediente de los lotes aptos que existen y no han vencido en `ahora`. */
  inventarioDisponible(ahora?: Date): Promise<Map<number, number>>;
  /** Persiste un lote nuevo y devuelve el registro con su identificador. */
  crear(datos: NuevoLote): Promise<Lote>;
}

/** Lo mínimo para dar de alta un lote. El resto lo deriva el dominio. */
export interface NuevoLote {
  ingredienteId: number;
  areaId: number;
  servicioId: number;
  cantidad: number;
  estadoProducto: "crudo" | "cocido";
  temperaturaC: number;
  causa: Lote["causa"];
  aptoReproceso: boolean;
  registradoEn: Date;
  venceEn: Date;
}

/** Acceso al catálogo de alternativas. Aquí, el recetario institucional. */
export interface RepositorioCatalogo {
  listarActivos(): Promise<ItemCatalogo[]>;
  obtenerPorId(id: number): Promise<ItemCatalogo | null>;
}

/** Maestros necesarios para validar y presentar el formulario de alta. */
export interface RepositorioMaestros {
  ingredientes(): Promise<{
    id: number; nombre: string; unidad: string; costoUnitario: number;
    vidaUtilCrudoH: number; vidaUtilCocidoH: number; tempMaxC: number;
  }[]>;
  areas(): Promise<{ id: number; nombre: string; capacidadKg: number }[]>;
  servicios(): Promise<string[]>;
}

/** Agregados para las gráficas. El cálculo lo hace la base, no el dominio. */
export interface RepositorioEstadisticas {
  /** Las tres agregaciones cuentan solo lo registrado hasta `hasta` (el reloj). */
  porCausa(hasta?: Date): Promise<{ causa: string; kg: number }[]>;
  porArea(hasta?: Date): Promise<{ area: string; kg: number; capacidadKg: number }[]>;
  /** Serie de los `dias` días que terminan en `hasta` (el reloj del sistema). */
  porDia(dias: number, hasta?: Date): Promise<{ fecha: string; registrada: number; aprovechada: number }[]>;
  totales(hasta?: Date): Promise<{ totalKg: number; totalValor: number; kgAprovechados: number }>;
  /** Decisiones, costo recuperado y valoraciones, para los indicadores (Punto 6). */
  actividad(): Promise<{
    decisiones: number; aprobadas: number; descartadas: number; modificadas: number;
    costoRecuperado: number; valoraciones: number; claras: number;
  }>;
}

/** Ocupación de cada área productiva, entre 0 y 1. */
export interface RepositorioCargas {
  cargasPorArea(): Promise<Map<number, number>>;
}

/**
 * Persistencia de las decisiones del usuario. Es lo que permite auditar
 * el modelo y alimentar su reentrenamiento, según la Fase 4.
 */
export interface RepositorioDecisiones {
  registrar(d: Omit<Decision, "id" | "decididaEn">): Promise<Decision>;
  listar(): Promise<Decision[]>;
  /** Lotes ya comprometidos en recomendaciones aprobadas. */
  lotesDecididos(): Promise<Set<number>>;
}

/** Valoración de la explicación. Alimenta la evaluación del XAI. */
export interface RepositorioFeedback {
  registrar(f: {
    recomendacionId: number; rol: Rol; usuarioId: string; usuario: string;
    claridad: "clara" | "confusa" | "insuficiente";
    factorConfuso?: string; comentario?: string;
  }): Promise<void>;
  claridadPorReceta(): Promise<
    { receta: string; valoraciones: number; claras: number; pctClaras: number }[]>;
}

/**
 * Traza de recomendaciones generadas. Separado del repositorio de
 * decisiones a propósito: una recomendación existe aunque nadie decida
 * sobre ella, y la Fase 3 necesita justamente esos casos.
 */
export interface RepositorioTrazas {
  /** Devuelve el id asignado a cada propuesta, en orden de posición. */
  guardar(traza: TrazaRecomendacion): Promise<number[]>;
  listar(): Promise<TrazaRecomendacion[]>;
}

/**
 * Lo que el modelo propuso en una evaluación. Se persiste siempre,
 * incluso cuando no propuso nada: la Fase 3 necesita esos casos.
 */
export interface TrazaRecomendacion {
  loteIds: number[];
  generadaEn: Date;
  versionModelo: string;
  descartes: Descarte[];
  propuestas: PropuestaPersistida[];
  /**
   * Modo con que se evaluó. Se persiste porque una propuesta calculada
   * aplazando una regla sanitaria no puede, meses después, parecer una
   * propuesta autorizada: la diferencia tiene que estar en el registro
   * y no solo en la pantalla que la mostró.
   */
  modo?: "operacion" | "potencial";
}

/** Una alternativa concreta, con los lotes que consumiría. */
export interface PropuestaPersistida {
  recetaId: number;
  posicion: number;
  aptitud: number;
  porciones: number;
  kgAprovechados: number;
  costoRecuperado: number;
  factores: { nombre: string; valorObservado: string; peso: number; contribucion: number }[];
  contrafactuales: string[];
  aportes: { mermaId: number; cantidadUsada: number; esPrincipal: boolean }[];
}

/**
 * Acceso a las cuentas.
 *
 * El dominio nunca ve contraseñas en claro más allá del momento de
 * verificarlas: el hash y su comprobación son responsabilidad del
 * adaptador, que es quien conoce el algoritmo.
 */
export interface RepositorioUsuarios {
  buscarPorCorreo(correo: string): Promise<Usuario | null>;
  /** Devuelve el usuario si la contraseña coincide, null si no. */
  verificar(correo: string, clave: string): Promise<Usuario | null>;
  crear(datos: {
    correo: string; nombre: string; rol: Rol; clave: string;
  }): Promise<Usuario>;
  registrarAcceso(id: string): Promise<void>;
  listar(): Promise<Usuario[]>;
}

/** Reloj. Inyectarlo hace el dominio determinista y testeable. */
export interface Reloj {
  ahora(): Date;
}

/** Quién opera el sistema. La UI no decide permisos; los consulta. */
export interface ProveedorSesion {
  rolActual(): Rol;
  /** Identificador de la cuenta. Es la referencia con la que se consulta. */
  usuarioIdActual(): string;
  /** Nombre para mostrar. Se conserva junto al identificador. */
  usuarioActual(): string;
}
