/**
 * FoodLoop · Procedencia de los datos (Punto 5)
 *
 * Cada documento que el importador escribe lleva un campo `procedencia`
 * que dice de qué archivo y de qué fila salió, a qué clase pertenece
 * (documental, transformado, reconstruido, simulado o registrado) y qué
 * reglas escritas produjeron los valores que no se copiaron tal cual.
 *
 * Este módulo contiene tres cosas:
 *
 *   · el CATÁLOGO DE REGLAS: cada transformación tiene un código, una
 *     descripción y el lugar del código donde se aplica. Un documento
 *     solo guarda el código; la explicación vive aquí, una sola vez;
 *
 *   · la CONSULTA: dado el código de cualquier registro (un lote, una
 *     receta, un ingrediente, un día de operación), devuelve de dónde
 *     procede y qué transformación recibió cada campo;
 *
 *   · el INFORME: recuenta toda la base por colección, conjunto, clase y
 *     regla. Es reproducible: dos ejecuciones sobre los mismos archivos
 *     dan el mismo informe.
 */
import type { Db } from "mongodb";
import type {
  ClaseProcedencia, ConjuntoDatos, Procedencia, Transformacion,
} from "@foodloop/dominio";

export type TipoRegla = "conversion" | "derivacion" | "normalizacion" | "supuesto" | "simulacion";

export interface ReglaProcedencia {
  codigo: string;
  tipo: TipoRegla;
  titulo: string;
  descripcion: string;
  /** Dónde está escrita la regla. */
  donde: string;
}

const CONV = "herramientas/dataset/convertir.py";
const CONV_S = "herramientas/dataset/convertir_sinteticos.py";
const IMP = "backend/src/infraestructura/adaptadores/salida/mongo/importar.ts";

export const REGLAS_PROCEDENCIA: Record<string, ReglaProcedencia> = {
  "C-COSTO-KG": {
    codigo: "C-COSTO-KG", tipo: "conversion", donde: CONV,
    titulo: "Costo llevado a USD por kilogramo",
    descripcion: "El catálogo da el costo por unidad de compra (quintal, libra, atado); "
      + "se divide por el peso de esa unidad. Las cuatro primeras equivalencias son exactas "
      + "y las de uso en cocina, aproximadas.",
  },
  "D-VIDA-CATEGORIA": {
    codigo: "D-VIDA-CATEGORIA", tipo: "derivacion", donde: CONV,
    titulo: "Vida útil derivada de la categoría del ingrediente",
    descripcion: "El catálogo no trae vida útil; se asigna la de su categoría "
      + "(proteína, verdura, cereal...) en crudo y en cocido.",
  },
  "D-TEMPMAX-CATEGORIA": {
    codigo: "D-TEMPMAX-CATEGORIA", tipo: "derivacion", donde: CONV,
    titulo: "Temperatura máxima derivada de la categoría",
    descripcion: "Temperatura máxima de conservación según la categoría del ingrediente.",
  },
  "D-PROCESO-AREA": {
    codigo: "D-PROCESO-AREA", tipo: "derivacion", donde: CONV,
    titulo: "Tipo y temperatura de proceso derivados del área",
    descripcion: "El recetario no declara el proceso; se deduce del área: cocina caliente, "
      + "reproceso térmico a 80 °C; cocina fría, ensamblaje en frío; panadería, horneado a 180 °C.",
  },
  "D-ACEPTACION-NEUTRA": {
    codigo: "D-ACEPTACION-NEUTRA", tipo: "supuesto", donde: CONV,
    titulo: "Aceptación inicial neutra (3,5 sobre 5)",
    descripcion: "El centro no registra la valoración de los comensales; toda receta parte "
      + "de 3,5 y se ajusta con las decisiones que se registren.",
  },
  "C-IMAGEN-RECORTE": {
    codigo: "C-IMAGEN-RECORTE", tipo: "conversion", donde: "herramientas/imagenes/preparar.py",
    titulo: "Imagen del plato recortada y comprimida",
    descripcion: "La imagen original se recorta alrededor del plato a 21:9 (ficha, 1152×494) "
      + "y a 1:1 (tarjeta, 480×480) y se guarda como JPEG de calidad 82. Es ilustrativa: "
      + "no es una fotografía del centro y el motor de recomendación no la usa.",
  },
  "N-BALANCE-MASA": {
    codigo: "N-BALANCE-MASA", tipo: "normalizacion", donde: CONV,
    titulo: "Cantidades de la receta normalizadas por balance de masa",
    descripcion: "Si los ingredientes declarados pesaban más de 1,8 veces el plato que rinden, "
      + "se reescalaron a 1,15 veces su peso conservando las proporciones. Se identifica en "
      + "los datos porque la suma queda en 1,15 veces el peso del plato.",
  },
  "D-CAPACIDAD-AREA": {
    codigo: "D-CAPACIDAD-AREA", tipo: "supuesto", donde: IMP,
    titulo: "Capacidad de referencia del área (60 kg)",
    descripcion: "Las áreas se deducen de los registros y no traen capacidad; se fija 60 kg.",
  },
  "D-HORA-REGISTRO": {
    codigo: "D-HORA-REGISTRO", tipo: "supuesto", donde: IMP,
    titulo: "Hora de registro fija",
    descripcion: "Los registros traen la fecha pero no la hora; el lote se registra a las 12:00.",
  },
  "D-VENCE-CATALOGO": {
    codigo: "D-VENCE-CATALOGO", tipo: "derivacion", donde: IMP,
    titulo: "Vencimiento = registro + vida útil del catálogo",
    descripcion: "Sin vida útil por lote, se suma al registro la vida útil del ingrediente "
      + "en su estado (crudo o cocido).",
  },
  "D-TEMP-ALMACEN": {
    codigo: "D-TEMP-ALMACEN", tipo: "derivacion", donde: CONV,
    titulo: "Temperatura deducida del almacenamiento",
    descripcion: "«No documentada» en el libro del centro. Cámara refrigerada, 4 °C; área de "
      + "segregación, 18 °C.",
  },
  "D-DICTAMEN-CONDICION": {
    codigo: "D-DICTAMEN-CONDICION", tipo: "derivacion", donde: CONV,
    titulo: "Dictamen deducido de la condición de inocuidad",
    descripcion: "«No evaluado» en el libro del centro. De la condición anotada: material "
      + "apto, apto; no aptitud asumida, no apto; el resto, pendiente.",
  },
  "S-INGREDIENTE-GENERICO": {
    codigo: "S-INGREDIENTE-GENERICO", tipo: "supuesto", donde: CONV,
    titulo: "Ingrediente asignado a una descripción genérica",
    descripcion: "«Verduras cocidas», zanahoria; «sopa sobrante», papa; «fruta recortada» y "
      + "«fruta sana recortada», frutilla. El libro no dice de qué producto se trata.",
  },
  "D-DICTAMEN-NO-VERIFICADO": {
    codigo: "D-DICTAMEN-NO-VERIFICADO", tipo: "derivacion", donde: CONV_S,
    titulo: "«No verificado - no autorizado» como dictamen pendiente",
    descripcion: "Nadie examinó el lote: no es apto ni no apto. Nunca se autoriza en operación.",
  },
  "N-ESTADO-PREPARADO": {
    codigo: "N-ESTADO-PREPARADO", tipo: "normalizacion", donde: CONV_S,
    titulo: "«Preparado» tratado como producto cocido",
    descripcion: "Solo aparece en el pan no servido, que el conversor real ya trataba como cocido.",
  },
  "S-EVENTO-SINTETICO": {
    codigo: "S-EVENTO-SINTETICO", tipo: "simulacion", donde: CONV_S,
    titulo: "Escenario de merma simulado por el centro",
    descripcion: "Uno de los 12 000 eventos del libro de eventos sintéticos complementarios "
      + "(PROCEDENCIA = SINTETICO_SIMULACION_NO_REAL), generado a partir de un lote real "
      + "que el libro cita como patrón.",
  },
  "S-ASISTENCIA-MEDIANA": {
    codigo: "S-ASISTENCIA-MEDIANA", tipo: "simulacion", donde: CONV_S,
    titulo: "Asistencia simulada: mediana de los eventos del servicio",
    descripcion: "El libro repite los comensales en cada evento y con valores distintos dentro "
      + "del mismo servicio; se toma la mediana.",
  },
  "S-PRODUCCION-REMUESTREO": {
    codigo: "S-PRODUCCION-REMUESTREO", tipo: "simulacion", donde: CONV_S,
    titulo: "Producción simulada por remuestreo semanal de la real",
    descripcion: "Cada día simulado copia la producción real del mismo día de la semana, "
      + "recorriendo en ciclo las 25 semanas reales. Sin azar.",
  },
  "S-SEMILLA-DESARROLLO": {
    codigo: "S-SEMILLA-DESARROLLO", tipo: "simulacion",
    donde: "backend/src/infraestructura/adaptadores/salida/mongo/semilla.ts",
    titulo: "Datos de desarrollo generados",
    descripcion: "Conjunto de 25 lotes construido con parámetros del sector para desarrollar el modelo.",
  },
};

/** Balance de masa al que la conversión llevó las recetas normalizadas. */
export const BALANCE_OBJETIVO = 1.15;
export const TOLERANCIA_BALANCE = 0.005;

// ---------------------------------------------------------------------
// Construcción
// ---------------------------------------------------------------------

export function procedencia(
  clase: ClaseProcedencia, conjunto: ConjuntoDatos, fuente: string,
  transformaciones: Transformacion[] = [],
  extra: { fila?: number; origen?: string; detalle?: Record<string, string> } = {},
): Procedencia {
  const p: Procedencia = { clase, conjunto, fuente, transformaciones };
  if (extra.fila !== undefined) p.fila = extra.fila;
  if (extra.origen) p.origen = extra.origen;
  if (extra.detalle && Object.keys(extra.detalle).length) p.detalle = extra.detalle;
  return p;
}

const t = (campo: string, regla: string): Transformacion => ({ campo, regla });
export { t as transformacion };

/** Esquema $jsonSchema del campo, para los validadores de la base. */
export const ESQUEMA_PROCEDENCIA = {
  bsonType: "object",
  required: ["clase", "conjunto", "fuente", "transformaciones"],
  properties: {
    clase: { enum: ["documental", "transformado", "reconstruido", "simulado", "registrado"] },
    conjunto: { enum: ["real", "sintetico", "desarrollo", "operacion"] },
    fuente: { bsonType: "string" },
    fila: { bsonType: ["int", "long", "double"] },
    origen: { bsonType: "string" },
    transformaciones: {
      bsonType: "array",
      items: {
        bsonType: "object",
        required: ["campo", "regla"],
        properties: { campo: { bsonType: "string" }, regla: { bsonType: "string" } },
      },
    },
    detalle: { bsonType: "object" },
  },
};

// ---------------------------------------------------------------------
// Consulta: ¿de dónde viene este dato?
// ---------------------------------------------------------------------

export interface RespuestaProcedencia {
  coleccion: string;
  codigo: string;
  descripcion: string;
  procedencia: Procedencia | null;
  reglas: (Transformacion & { titulo: string; tipo: TipoRegla; descripcion: string; donde: string })[];
  /** Para un día de operación: procedencia de su producción y asistencia. */
  observaciones: string[];
}

const DESCRIBE_CLASE: Record<ClaseProcedencia, string> = {
  documental: "Copiado de un documento del centro sin alterarlo.",
  transformado: "De origen documental; algunos campos se convirtieron o derivaron con reglas declaradas.",
  reconstruido: "Serie que el propio centro declara reconstruida, no registrada en el momento.",
  simulado: "Generado para pruebas. No describe la operación real.",
  registrado: "Capturado en FoodLoop por un usuario.",
};

export const describirClase = (c: ClaseProcedencia) => DESCRIBE_CLASE[c];

function explicar(p: Procedencia | null | undefined) {
  return (p?.transformaciones ?? []).map((x) => {
    const r = REGLAS_PROCEDENCIA[x.regla];
    return {
      ...x,
      titulo: r?.titulo ?? "Regla no catalogada",
      tipo: r?.tipo ?? "derivacion",
      descripcion: r?.descripcion ?? "",
      donde: r?.donde ?? "",
    };
  });
}

/**
 * Busca un registro por su código en las colecciones de datos y devuelve
 * su procedencia explicada. Acepta el código de un lote, de una receta o
 * de un ingrediente, o un día de operación como «AAAA-MM-DD».
 */
export async function consultarProcedencia(db: Db, codigo: string): Promise<RespuestaProcedencia[]> {
  const c = codigo.trim();
  const out: RespuestaProcedencia[] = [];
  type ConProc = { codigo?: string; nombre?: string; procedencia?: Procedencia };

  const mer = await db.collection<ConProc & { _id: number; cantidad: number }>("mermas")
    .findOne({ codigo: c });
  if (mer) out.push({
    coleccion: "mermas", codigo: c,
    descripcion: `Lote de merma de ${mer.cantidad} kg`,
    procedencia: mer.procedencia ?? null, reglas: explicar(mer.procedencia), observaciones: [],
  });
  for (const coleccion of ["recetas", "ingredientes"]) {
    const d = await db.collection<ConProc & { _id: number }>(coleccion).findOne({ codigo: c });
    if (d) out.push({
      coleccion, codigo: c, descripcion: d.nombre ?? "",
      procedencia: d.procedencia ?? null, reglas: explicar(d.procedencia), observaciones: [],
    });
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(c)) {
    const dias = await db.collection<{
      _id: string; servicioId: number; procedencia?: Procedencia;
      produccion: { recetaId: number; porciones: number; procedencia?: Procedencia }[];
    }>("operacion_diaria").find({ fecha: c }).toArray();
    const serv = new Map((await db.collection<{ _id: number; nombre: string }>("servicios")
      .find().toArray()).map((s) => [s._id, s.nombre]));
    for (const d of dias) {
      const clasesProd = [...new Set(d.produccion.map((p) => p.procedencia?.clase ?? "—"))];
      out.push({
        coleccion: "operacion_diaria", codigo: d._id,
        descripcion: `${c} · ${serv.get(d.servicioId) ?? d.servicioId} · ${d.produccion.length} producciones`,
        procedencia: d.procedencia ?? null, reglas: explicar(d.procedencia),
        observaciones: d.produccion.length
          ? [`Producción: ${clasesProd.join(", ")}`,
             ...[...new Set(d.produccion.flatMap((p) => explicar(p.procedencia).map((r) => `${r.regla} · ${r.titulo}`)))]]
          : [],
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------
// Informe reproducible
// ---------------------------------------------------------------------

export interface FilaInforme { coleccion: string; conjunto: string; clase: string; registros: number }
export interface InformeProcedencia {
  filas: FilaInforme[];
  reglas: { regla: string; titulo: string; tipo: TipoRegla; coleccion: string; conjunto: string; registros: number }[];
  sinProcedencia: { coleccion: string; registros: number }[];
}

export async function informeProcedencia(db: Db): Promise<InformeProcedencia> {
  const filas: FilaInforme[] = [];
  const reglas: InformeProcedencia["reglas"] = [];
  const sinProcedencia: InformeProcedencia["sinProcedencia"] = [];
  const colecciones = ["areas", "servicios", "ingredientes", "recetas", "mermas", "operacion_diaria"];

  for (const coleccion of colecciones) {
    const docs = await db.collection<{ procedencia?: Procedencia;
      produccion?: { procedencia?: Procedencia }[] }>(coleccion).find().toArray();
    const cuenta = new Map<string, number>();
    const porRegla = new Map<string, number>();
    let sin = 0;
    const anotar = (p: Procedencia | undefined, nombre: string) => {
      if (!p) { sin++; return; }
      const k = `${nombre}|${p.conjunto}|${p.clase}`;
      cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
      for (const r of new Set(p.transformaciones.map((x) => x.regla))) {
        const kr = `${nombre}|${p.conjunto}|${r}`;
        porRegla.set(kr, (porRegla.get(kr) ?? 0) + 1);
      }
    };
    for (const d of docs) {
      anotar(d.procedencia, coleccion);
      if (coleccion === "operacion_diaria")
        for (const p of d.produccion ?? []) anotar(p.procedencia, "operacion_diaria.produccion");
    }
    if (sin) sinProcedencia.push({ coleccion, registros: sin });
    for (const [k, n] of [...cuenta.entries()].sort()) {
      const [c, conjunto, clase] = k.split("|");
      filas.push({ coleccion: c, conjunto, clase, registros: n });
    }
    for (const [k, n] of [...porRegla.entries()].sort()) {
      const [c, conjunto, regla] = k.split("|");
      const r = REGLAS_PROCEDENCIA[regla];
      reglas.push({ regla, titulo: r?.titulo ?? "—", tipo: r?.tipo ?? "derivacion",
        coleccion: c, conjunto, registros: n });
    }
  }
  return { filas, reglas, sinProcedencia };
}
