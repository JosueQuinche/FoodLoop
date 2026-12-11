/**
 * FoodLoop · Cliente de la API
 *
 * Toda la fricción de hablar con HTTP vive aquí: rutas, cabeceras,
 * deserialización de fechas y traducción de códigos de error a errores
 * de dominio, para que la interfaz muestre el motivo real.
 */

import { ErrorDominio } from "@foodloop/dominio";
import type {
  ResumenOperacion, SalidaRecomendacion, Decision, Lote,
  Estadisticas, EntradaMerma, Rol, Usuario, FichaModelo, SalidaPlan,
  AnalisisLaboratorio, Escenario,
} from "@foodloop/dominio";

export interface InventarioItem {
  ingredienteId: number;
  ingrediente: string;
  categoria: string;
  unidad: string;
  lotes: number;
  disponible: number;
  valor: number;
  horasMinimas: number;
}

/** Procedencia de los datos (Punto 5). */
export interface ProcedenciaVista {
  clase: "documental" | "transformado" | "reconstruido" | "simulado" | "registrado";
  conjunto: "real" | "sintetico" | "desarrollo" | "operacion";
  fuente: string; fila?: number; origen?: string;
  transformaciones: { campo: string; regla: string }[];
  detalle?: Record<string, string>;
}
export interface ConsultaProcedencia {
  coleccion: string; codigo: string; descripcion: string;
  procedencia: ProcedenciaVista | null;
  reglas: { campo: string; regla: string; titulo: string; tipo: string; descripcion: string; donde: string }[];
  observaciones: string[];
}
export interface InformeProcedenciaVista {
  filas: { coleccion: string; conjunto: string; clase: string; registros: number }[];
  reglas: { regla: string; titulo: string; tipo: string; coleccion: string; conjunto: string; registros: number }[];
  sinProcedencia: { coleccion: string; registros: number }[];
  ejemplos: { codigo: string; etiqueta: string }[];
}

export interface HistorialItem {
  recomendacionId: number;
  generadaEn: string;
  receta: string;
  aptitud: number;
  lotes: string;
  nLotes: number;
  kgAprovechados: number;
  costoRecuperado: number;
  accion: string | null;
  usuario: string | null;
  rol: string | null;
  claridad: string | null;
}

const BASE = (import.meta.env?.VITE_API as string) ?? "/api";

/** Dirección de una imagen de receta guardada en la base. */
export const urlImagen = (id: string) => `${BASE}/imagenes/${encodeURIComponent(id)}`;

export interface Maestros {
  ingredientes: { id: number; nombre: string; unidad: string }[];
  areas: { id: number; nombre: string }[];
  servicios: string[];
}

/** Lo que el servidor dice de sí mismo (Punto 7). */
export interface Entorno {
  produccion: boolean;
  registro: "abierto" | "invitacion" | "cerrado";
  sesionHoras: number;
}

/**
 * Punto 7: la sesión ya no la declara el navegador. Antes cada petición
 * llevaba `X-Rol` y `X-Usuario`, y el servidor se los creía. Ahora el
 * servidor entrega al iniciar sesión una cookie HttpOnly con un token
 * firmado; el navegador la adjunta solo y este código ni la ve ni la
 * puede leer. Si la sesión caduca o se cierra, la API responde 401 y se
 * avisa a quien se haya suscrito (la raíz de la aplicación, que vuelve a
 * la pantalla de acceso).
 */
const CODIGOS_SIN_SESION = new Set(["SIN_SESION", "SESION_EXPIRADA", "SESION_CERRADA", "SESION_INVALIDA"]);
let alPerderSesion: ((mensaje: string) => void) | null = null;

export function siSePierdeLaSesion(f: ((mensaje: string) => void) | null) {
  alPerderSesion = f;
}

async function pedir<T>(ruta: string, opciones: RequestInit = {}): Promise<T> {
  const r = await fetch(`${BASE}${ruta}`, {
    ...opciones,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...opciones.headers,
    },
  });

  if (!r.ok) {
    const cuerpo = await r.json().catch(() => null);
    if (r.status === 401 && CODIGOS_SIN_SESION.has(cuerpo?.codigo) && ruta !== "/sesion")
      alPerderSesion?.(cuerpo.error);
    // Un 4xx con código es una respuesta legítima del negocio, no un fallo.
    if (cuerpo?.codigo)
      throw new ErrorDominio(cuerpo.error ?? "Operación rechazada", cuerpo.codigo);
    throw new Error(`La API respondió ${r.status} en ${ruta}`);
  }
  if (r.status === 204) return undefined as T;
  return r.json() as Promise<T>;
}

const aFecha = (l: Record<string, unknown>): Lote => ({
  ...(l as unknown as Lote),
  registradoEn: new Date(l.registradoEn as string),
  venceEn: new Date(l.venceEn as string),
});

export const api = {
  /** Autenticación contra la base, no contra perfiles del código. */
  async iniciarSesion(correo: string, clave: string): Promise<Usuario> {
    const u = await pedir<Record<string, unknown>>("/sesion", {
      method: "POST", body: JSON.stringify({ correo, clave }),
    });
    return { ...(u as unknown as Usuario), creadoEn: new Date(u.creadoEn as string) };
  },

  /** La sesión abierta, si la hay: al recargar la página se sigue dentro. */
  async sesionActual(): Promise<Usuario | null> {
    try {
      const u = await pedir<Record<string, unknown> | null>("/sesion");
      return u ? { ...(u as unknown as Usuario), creadoEn: new Date(u.creadoEn as string) } : null;
    } catch { return null; }
  },

  /** Cierra la sesión en el servidor: el token deja de valer al instante. */
  async cerrarSesion(): Promise<void> {
    try { await pedir<void>("/sesion", { method: "DELETE" }); } catch { /* ya estaba cerrada */ }
  },

  async entorno(): Promise<Entorno | null> {
    try { return await pedir<Entorno>("/entorno"); } catch { return null; }
  },

  registrar(d: {
    correo: string; nombre: string; rol: Rol; clave: string; codigo?: string;
  }): Promise<Usuario> {
    return pedir<Usuario>("/usuarios", {
      method: "POST", body: JSON.stringify(d),
    });
  },

  /** Inventario vigente, para el panel de disponibilidad. */
  inventario(): Promise<InventarioItem[]> {
    return pedir<InventarioItem[]>("/inventario");
  },

  /** Histórico de aprovechamiento y trazabilidad de decisiones. */
  historial(): Promise<HistorialItem[]> {
    return pedir<HistorialItem[]>("/historial");
  },

  async operacion(): Promise<ResumenOperacion> {
    const d = await pedir<ResumenOperacion>("/operacion");
    return {
      ...d,
      lotes: d.lotes.map((x: ResumenOperacion["lotes"][number]) => ({
        ...x, lote: aFecha(x.lote as unknown as Record<string, unknown>),
      })),
    };
  },

  /**
   * Si el servidor está en revisión histórica, la fecha en que se sitúa.
   *
   * La ruta solo existe en el servidor de revisión, de modo que un 404
   * es la respuesta normal del backend de producción y significa «estoy
   * con el reloj del sistema».
   */
  async revision(): Promise<{ revisando: string | null; origen: string } | null> {
    try {
      return await pedir<{ revisando: string | null; origen: string }>("/revision");
    } catch { return null; }
  },

  /**
   * Plan conjunto del día: reparte el excedente pendiente entre varias
   * recetas con programación entera y lo compara con el motor lote a lote.
   */
  plan(entrada: {
    loteIds?: number[]; modo: "operacion" | "potencial"; capacidadMin: number;
  }): Promise<SalidaPlan> {
    return pedir<SalidaPlan>("/plan", { method: "POST", body: JSON.stringify(entrada) });
  },

  /** Laboratorio del modelo: análisis paso a paso y, si se da, un escenario. */
  laboratorio(entrada: {
    loteIds: number[]; modo: "operacion" | "potencial"; escenario?: Escenario;
  }): Promise<AnalisisLaboratorio> {
    return pedir<AnalisisLaboratorio>("/laboratorio", { method: "POST", body: JSON.stringify(entrada) });
  },

  /** Un caso con el que recorrer el laboratorio cuando no hay selección. */
  casoLaboratorio(): Promise<{ loteIds: number[]; modo: "operacion" | "potencial"; motivo: string }> {
    return pedir("/laboratorio/caso");
  },

  /** Recuento de la procedencia de toda la base, por conjunto y clase. */
  procedencia(): Promise<InformeProcedenciaVista> {
    return pedir<InformeProcedenciaVista>("/procedencia");
  },

  /** De dónde viene un registro concreto y qué reglas lo transformaron. */
  origen(codigo: string): Promise<ConsultaProcedencia[]> {
    return pedir<ConsultaProcedencia[]>(`/procedencia/${encodeURIComponent(codigo)}`);
  },

  /** La ficha del modelo: sus etapas, sus reglas y sus parámetros. */
  modelo(): Promise<FichaModelo> {
    return pedir<FichaModelo>("/modelo");
  },

  /**
   * Evalúa uno o varios lotes como un conjunto.
   *
   * En modo `potencial` las dos reglas que dependen de una medición
   * ausente —dictamen y temperatura— se evalúan pero no bloquean: la
   * propuesta sale marcada como no autorizable con lo que falta medir.
   */
  async recomendaciones(
    loteIds: number[], modo: "operacion" | "potencial" = "operacion",
  ): Promise<SalidaRecomendacion> {
    const d = await pedir<SalidaRecomendacion>("/recomendaciones", {
      method: "POST", body: JSON.stringify({ loteIds, modo }),
    });
    return {
      ...d,
      lotes: d.lotes.map((l) => aFecha(l as unknown as Record<string, unknown>)),
      sugerencias: (d.sugerencias ?? []).map((s) => ({
        ...s, lote: aFecha(s.lote as unknown as Record<string, unknown>),
      })),
      resultados: d.resultados.map((r) => ({
        ...r,
        aportes: (r.aportes ?? []).map((a) => ({
          ...a, lote: aFecha(a.lote as unknown as Record<string, unknown>),
        })),
      })),
    };
  },

  decidir(entrada: {
    recomendacionId: number; recetaId: number;
    accion: Decision["accion"]; motivo?: string;
  }): Promise<Decision> {
    return pedir<Decision>("/decisiones", {
      method: "POST", body: JSON.stringify(entrada),
    });
  },

  /** Valoración de la claridad de la explicación. */
  feedback(entrada: {
    recomendacionId: number;
    claridad: "clara" | "confusa" | "insuficiente";
    factorConfuso?: string;
  }): Promise<{ estado: string }> {
    return pedir<{ estado: string }>("/feedback", {
      method: "POST", body: JSON.stringify(entrada),
    });
  },

  async registrarMerma(entrada: EntradaMerma): Promise<Lote> {
    const l = await pedir<Record<string, unknown>>("/lotes", {
      method: "POST", body: JSON.stringify(entrada),
    });
    return aFecha(l);
  },

  estadisticas(): Promise<Estadisticas> {
    return pedir<Estadisticas>("/estadisticas");
  },

  maestros(): Promise<Maestros> {
    return pedir<Maestros>("/maestros");
  },

  permisos(rol: Rol) {
    return pedir<{
      aprueba: boolean; editaRecetario: boolean;
      veCostos: boolean; dictaminaSanidad: boolean;
    }>(`/permisos/${rol}`);
  },
};
