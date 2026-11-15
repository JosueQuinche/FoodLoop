/**
 * FoodLoop · Política de autorización
 *
 * Servicio de dominio puro. Define quién puede hacer qué según el modelo
 * de responsabilidades de un centro de producción, no según conveniencia
 * de la interfaz.
 *
 * La separación relevante: el chef ejecutivo responde por la producción
 * pero no por el presupuesto, de modo que no ve costos; la analista
 * administrativa valoriza pero no decide sobre el alimento; el supervisor
 * de calidad es el único que puede emitir dictamen sanitario, que es la
 * restricción dura del modelo de recomendación.
 */

import type { Rol, Decision } from "../modelo/tipos";
import type { Permisos } from "../puertos/entrada/casos-uso";

const MATRIZ: Record<Rol, Permisos> = {
  chef: {
    aprueba: true, editaRecetario: true,
    veCostos: false, dictaminaSanidad: false, registraMerma: true,
  },
  produccion: {
    aprueba: true, editaRecetario: false,
    veCostos: true, dictaminaSanidad: false, registraMerma: true,
  },
  admin: {
    aprueba: false, editaRecetario: false,
    veCostos: true, dictaminaSanidad: false, registraMerma: false,
  },
  calidad: {
    aprueba: false, editaRecetario: false,
    veCostos: false, dictaminaSanidad: true, registraMerma: true,
  },
};

export const permisosDe = (rol: Rol): Permisos => MATRIZ[rol];

/**
 * ¿Puede este perfil tomar esta decisión sobre una recomendación?
 *
 * Aprobar o modificar compromete la producción: solo chef y jefa de
 * producción. Descartar también puede hacerlo calidad, que es quien
 * rechaza un alimento por motivo sanitario. La analista administrativa
 * consulta, no decide sobre el alimento.
 */
export function puedeDecidir(rol: Rol, accion: Decision["accion"]): boolean {
  const p = permisosDe(rol);
  return accion === "descartada" ? p.aprueba || p.dictaminaSanidad : p.aprueba;
}

/**
 * Campos con importes en dólares. Un perfil sin `veCostos` no los recibe:
 * el servidor los retira de cada respuesta (Punto 7). Antes los enviaba a
 * todos y era la interfaz la que no los pintaba, lo que dejaba los costos
 * a la vista de cualquiera que abriera las herramientas del navegador.
 */
export const CAMPOS_DE_COSTO: ReadonlySet<string> = new Set([
  "costoUnitario", "costoRecuperado", "costoPreparacion",
  "valorEnRiesgo", "valorRegistrado", "totalValor",
]);

/**
 * Copia de `dato` sin los campos de costo, a cualquier profundidad. Las
 * fechas y los valores simples se conservan tal cual. `extra` añade
 * nombres propios de una respuesta concreta (el `valor` del inventario
 * es un importe, el `valor` de una puntuación no lo es).
 */
export function sinCostos<T>(dato: T, extra: readonly string[] = []): T {
  const fuera = extra.length ? new Set([...CAMPOS_DE_COSTO, ...extra]) : CAMPOS_DE_COSTO;
  const limpiar = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(limpiar);
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) if (!fuera.has(k)) o[k] = limpiar(x);
      return o;
    }
    return v;
  };
  return limpiar(dato) as T;
}

export const PERFILES: Record<Rol, { nombre: string; ini: string; titulo: string }> = {
  chef: { nombre: "Mateo Calderón", ini: "MC", titulo: "Chef ejecutivo" },
  produccion: { nombre: "Lucía Ordóñez", ini: "LO", titulo: "Jefa de producción" },
  admin: { nombre: "Karla Jiménez", ini: "KJ", titulo: "Analista administrativa" },
  calidad: { nombre: "Andrés Vega", ini: "AV", titulo: "Supervisor de calidad" },
};

/** Ámbito de cada rol en cada pantalla, para orientar al usuario. */
export const AMBITO: Record<Rol, Record<string, string>> = {
  chef: {
    panel: "Ves las mermas disponibles del turno, sin datos de costo.",
    recomendaciones: "Puedes aprobar la recomendación y enviarla a producción.",
    xai: "Revisas el sustento del modelo antes de comprometer la línea.",
    receta: "Eres el único perfil que edita el recetario estandarizado.",
    plan: "Ves cómo repartir todo el excedente del día entre varias recetas.",
    laboratorio: "Compruebas por qué el modelo decide lo que decide y qué lo haría cambiar.",
  },
  produccion: {
    panel: "Ves carga de línea y costo recuperable. Programas la ejecución.",
    recomendaciones: "Apruebas y programas, pero no modificas el estándar.",
    xai: "Verificas que el modelo pondere la carga de trabajo de tu área.",
    receta: "Envías a producción; la edición del estándar es del chef.",
    plan: "Ajustas la capacidad de cada área y ves qué preparaciones caben.",
    laboratorio: "Ves cómo cambia la propuesta si un lote vence antes o el área se carga.",
  },
  admin: {
    panel: "Perfil de consulta: ves el valor en riesgo pero no apruebas.",
    recomendaciones: "Consultas el costo recuperado de cada alternativa.",
    xai: "Revisas el sustento del modelo para el informe del comité.",
    receta: "Solo lectura, para verificar el costo por porción.",
    plan: "Comparas lo que recupera el plan conjunto frente al lote a lote.",
    laboratorio: "Revisas el sustento del modelo y cuánto pesa el aprendizaje automático.",
  },
  calidad: {
    panel: "Ves el estado sanitario de los lotes, no los costos.",
    recomendaciones: "Verificas que la alternativa respete la ventana sanitaria.",
    xai: "Compruebas que el modelo pondere la vida útil restante.",
    receta: "Revisas el punto crítico de control de la preparación.",
    plan: "Ningún lote entra en una receta que incumpla una regla sanitaria.",
    laboratorio: "Compruebas qué regla sanitaria descarta cada receta y con qué dato.",
  },
};
