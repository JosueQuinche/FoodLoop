/**
 * FoodLoop · Adaptador de entrada HTTP
 *
 * Express es un detalle de implementación: traduce peticiones HTTP a
 * llamadas de casos de uso y respuestas de dominio a JSON. No contiene
 * reglas de negocio. Si mañana se añadiera una CLI o una cola de mensajes,
 * serían otros adaptadores de entrada invocando los mismos casos de uso.
 */

import { Router } from "express";
import type { Contenedor } from "../../../configuracion/contenedor";
import { ErrorDominio } from "@foodloop/dominio";
import type { Rol, Procedencia } from "@foodloop/dominio";
import {
  informeProcedencia, consultarProcedencia,
} from "../../salida/mongo/procedencia";
import { leerImagen } from "../../salida/mongo/imagenes";

const ROLES: Rol[] = ["chef", "produccion", "admin", "calidad"];

/**
 * Lista de identificadores de lote del cuerpo. Punto 8: las pruebas de la
 * API encontraron que un `loteIds` que no era una lista («"1"», 5) hacía
 * fallar `.map` y respondía 500; y que un identificador no numérico
 * llegaba al caso de uso como NaN. Ahora: si no es una lista, se trata
 * como selección vacía (400 SELECCION_VACIA); si algún elemento no es un
 * entero positivo, 400 ID_INVALIDO.
 */
function idsDeLotes(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const ids = v.map((x) => Number(x));
  if (ids.some((n) => !Number.isInteger(n) || n <= 0))
    throw new ErrorDominio("Los identificadores de lote deben ser enteros positivos.", "ID_INVALIDO");
  return ids;
}

export function crearRutas(c: Contenedor): Router {
  const r = Router();

  // Punto 7: quién hace la petición ya no lo dice una cabecera del
  // navegador. Lo establece `acceso.ts` a partir de la sesión firmada,
  // antes de llegar aquí; inicio y cierre de sesión y alta de cuentas
  // viven también allí. Todas las rutas de este archivo exigen sesión.

  /**
   * Plan conjunto del día (Punto 2): reparte el excedente pendiente, o la
   * selección indicada, entre varias recetas con programación entera.
   * Como en /recomendaciones, un modo mal escrito cae en «operacion»: un
   * parámetro erróneo no debe relajar una regla sanitaria.
   */
  r.post("/plan", async (req, res, next) => {
    try {
      const ids = req.body?.loteIds === undefined ? undefined : idsDeLotes(req.body.loteIds);
      res.json(await c.planificarDia.ejecutar({
        loteIds: ids,
        modo: req.body?.modo === "potencial" ? "potencial" : "operacion",
        capacidadMin: Number(req.body?.capacidadMin) || undefined,
      }));
    } catch (e) { next(e); }
  });

  /**
   * Laboratorio del modelo (Punto 3). El escenario solo puede alterar
   * pesos, α y condiciones de los lotes seleccionados; los números se
   * sanean aquí para que un valor no numérico no llegue al motor.
   */
  r.post("/laboratorio", async (req, res, next) => {
    try {
      const b = req.body ?? {};
      const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined
        : Number.isFinite(Number(v)) ? Number(v) : undefined);
      const esc = b.escenario && typeof b.escenario === "object" ? b.escenario : undefined;
      const escenario = esc ? {
        alfa: num(esc.alfa),
        pesos: Object.fromEntries(Object.entries(esc.pesos ?? {})
          .map(([k, v]) => [k, num(v)]).filter(([, v]) => v !== undefined)),
        condiciones: (Array.isArray(esc.condiciones) ? esc.condiciones : []).map((c: Record<string, unknown>) => ({
          loteId: Number(c.loteId),
          temperaturaC: num(c.temperaturaC), horasVidaUtil: num(c.horasVidaUtil), cantidad: num(c.cantidad),
          dictamen: ["apto", "no_apto", "pendiente"].includes(String(c.dictamen)) ? c.dictamen as "apto" : undefined,
          estadoProducto: c.estadoProducto === "crudo" || c.estadoProducto === "cocido" ? c.estadoProducto : undefined,
        })),
      } : undefined;
      res.json(await c.laboratorio.analizar({
        loteIds: idsDeLotes(b.loteIds),
        modo: b.modo === "potencial" ? "potencial" : "operacion",
        escenario,
      }));
    } catch (e) { next(e); }
  });

  r.get("/laboratorio/caso", async (_req, res, next) => {
    try { res.json(await c.laboratorio.casoDemostracion()); } catch (e) { next(e); }
  });

  r.get("/operacion", async (_req, res, next) => {
    try {
      res.json(await c.consultarOperacion.ejecutar());
    } catch (e) { next(e); }
  });

  r.get("/lotes", async (_req, res, next) => {
    try {
      const { lotes } = await c.consultarOperacion.ejecutar();
      res.json(lotes);
    } catch (e) { next(e); }
  });

  r.get("/lotes/:id/recomendaciones", async (req, res, next) => {
    try {
      res.json(await c.obtenerRecomendaciones.ejecutar(idsDeLotes([req.params.id])));
    } catch (e) { next(e); }
  });

  /**
   * Evaluación de varios lotes a la vez. Los identificadores viajan en
   * el cuerpo y no en la ruta porque una selección puede ser larga y las
   * URL tienen límite de longitud.
   */
  r.post("/recomendaciones", async (req, res, next) => {
    try {
      const ids = idsDeLotes(req.body?.loteIds);
      // `potencial` aplaza las dos reglas que dependen de una medición
      // ausente. Cualquier otro valor cae en el modo de operación: un
      // parámetro mal escrito no debe relajar una regla sanitaria.
      const modo = req.body.modo === "potencial" ? "potencial" : "operacion";
      res.json(await c.obtenerRecomendaciones.ejecutar(ids, modo));
    } catch (e) { next(e); }
  });

  r.post("/feedback", async (req, res, next) => {
    try {
      await c.registrarFeedback.ejecutar({
        recomendacionId: Number(req.body.recomendacionId),
        claridad: req.body.claridad,
        factorConfuso: req.body.factorConfuso,
        comentario: req.body.comentario,
      });
      res.status(201).json({ estado: "registrado" });
    } catch (e) { next(e); }
  });

  r.get("/estadisticas", async (_req, res, next) => {
    try {
      res.json(await c.consultarEstadisticas.ejecutar());
    } catch (e) { next(e); }
  });

  /**
   * Disponibilidad de ingredientes. Agrupa los lotes vigentes por
   * ingrediente, que es como lo consulta una cocina: no importa cuántos
   * lotes de pollo hay, importa cuánto pollo hay y para cuándo.
   */
  /**
   * Disponibilidad de ingredientes agrupada, ordenada por urgencia. La
   * consulta vive en el adaptador de la base, no aquí: este archivo solo
   * traduce HTTP.
   */
  r.get("/inventario", async (_req, res, next) => {
    try { res.json(await c.consultas.inventario()); } catch (e) { next(e); }
  });

  /** Histórico de aprovechamiento: qué se propuso y qué se decidió. */
  r.get("/historial", async (_req, res, next) => {
    try { res.json(await c.consultas.historial()); } catch (e) { next(e); }
  });

  /**
   * Ficha del modelo: sus etapas, sus reglas y sus parámetros con la
   * procedencia de cada uno. No consulta la base de datos, porque
   * describe el artefacto y no los datos.
   *
   * Está en la API y no en un documento aparte para que lo que se cuenta
   * del modelo no pueda divergir de lo que el modelo hace.
   */
  r.get("/modelo", (_req, res) => {
    res.json(c.inspeccionarModelo.ficha());
  });

  /**
   * Traza de una ejecución del modelo sobre una selección de lotes:
   * qué entró, qué reglas se aplicaron, qué se midió, con qué pesos se
   * combinó y de dónde sale cada frase de la explicación.
   *
   * No persiste nada: la traza que se guarda es la de una recomendación
   * que el usuario vio, no la de una inspección.
   */
  r.post("/modelo/traza", async (req, res, next) => {
    try {
      const ids = idsDeLotes(req.body?.loteIds);
      res.json(await c.inspeccionarModelo.traza(ids));
    } catch (e) { next(e); }
  });

  r.get("/maestros", async (_req, res, next) => {
    try {
      res.json(await c.consultarMaestros.ejecutar());
    } catch (e) { next(e); }
  });

  r.post("/lotes", async (req, res, next) => {
    try {
      const l = await c.registrarMerma.ejecutar({
        ingredienteId: Number(req.body.ingredienteId),
        areaId: Number(req.body.areaId),
        servicioId: Number(req.body.servicioId),
        cantidad: Number(req.body.cantidad),
        estadoProducto: req.body.estadoProducto,
        temperaturaC: Number(req.body.temperaturaC),
        causa: req.body.causa,
        aptoReproceso: req.body.aptoReproceso !== false,
      });
      res.status(201).json(l);
    } catch (e) { next(e); }
  });

  r.post("/decisiones", async (req, res, next) => {
    try {
      res.status(201).json(await c.registrarDecision.ejecutar({
        recomendacionId: Number(req.body.recomendacionId),
        recetaId: Number(req.body.recetaId),
        accion: req.body.accion,
        motivo: req.body.motivo,
      }));
    } catch (e) { next(e); }
  });

  /**
   * Procedencia de los datos (Punto 5). El recuento de toda la base por
   * conjunto y clase, y unos ejemplos con los que empezar a consultar.
   */
  r.get("/procedencia", async (_req, res, next) => {
    try {
      const inf = await informeProcedencia(c.db);
      const ejemplos: { codigo: string; etiqueta: string }[] = [];
      for (const [coleccion, etiqueta] of [["mermas", "lote"], ["recetas", "receta"], ["ingredientes", "ingrediente"]]) {
        for (const conjunto of ["real", "sintetico", "desarrollo", "operacion"]) {
          const d = await c.db.collection<{ codigo: string; procedencia?: Procedencia }>(coleccion)
            .findOne({ "procedencia.conjunto": conjunto });
          if (d) ejemplos.push({ codigo: d.codigo, etiqueta: `${etiqueta} · ${conjunto}` });
        }
      }
      res.json({ ...inf, ejemplos });
    } catch (e) { next(e); }
  });

  /** De dónde viene un registro concreto: archivo, fila, clase y reglas. */
  r.get("/procedencia/:codigo", async (req, res, next) => {
    try {
      const r2 = await consultarProcedencia(c.db, String(req.params.codigo));
      if (!r2.length) {
        res.status(404).json({ error: "Ningún registro con ese código.", codigo: "REGISTRO_NO_ENCONTRADO" });
        return;
      }
      res.json(r2);
    } catch (e) { next(e); }
  });

  /**
   * Imagen de un plato, guardada en la base (colección `imagenes`). El
   * identificador es la huella del contenido, de modo que la respuesta
   * no cambia nunca y el navegador la guarda sin volver a pedirla; es
   * «private» porque, como el resto de la API, exige sesión.
   */
  r.get("/imagenes/:id", async (req, res, next) => {
    try {
      const img = await leerImagen(c.db, String(req.params.id));
      if (!img) {
        res.status(404).json({ error: "Ninguna imagen con ese identificador.", codigo: "IMAGEN_NO_ENCONTRADA" });
        return;
      }
      res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
      res.type(img.tipo).send(img.datos);
    } catch (e) { next(e); }
  });

  r.get("/permisos/:rol", (req, res) => {
    const rol = req.params.rol as Rol;
    if (!ROLES.includes(rol)) {
      res.status(404).json({ error: "Rol desconocido", codigo: "ROL_INVALIDO" });
      return;
    }
    res.json(c.consultarPermisos.ejecutar(rol));
  });

  return r;
}

/**
 * Un error de dominio es una respuesta legítima del negocio (404, 403),
 * no un fallo del servidor. Distinguirlos permite que la interfaz
 * muestre el motivo real en lugar de un mensaje genérico.
 */
export function manejarErrores(err: unknown, _req: unknown, res: any, _next: unknown) {
  if (err instanceof ErrorDominio) {
    const estado = err.codigo.endsWith("_NO_ENCONTRADO") || err.codigo.endsWith("_NO_ENCONTRADA") ? 404
      : err.codigo === "SIN_ATRIBUCION" ? 403
      : err.codigo === "CREDENCIALES" || err.codigo === "CUENTA_INACTIVA" ? 401
      : err.codigo === "CORREO_DUPLICADO" || err.codigo === "YA_DECIDIDA"
        || err.codigo === "NO_AUTORIZABLE" ? 409 : 400;
    res.status(estado).json({ error: err.message, codigo: err.codigo });
    return;
  }
  // Errores del lector de JSON de Express: son del cliente, no del servidor.
  const tipo = (err as { type?: string })?.type;
  if (tipo === "entity.parse.failed") {
    res.status(400).json({ error: "El cuerpo no es JSON válido.", codigo: "JSON_INVALIDO" });
    return;
  }
  if (tipo === "entity.too.large") {
    res.status(413).json({ error: "El cuerpo de la petición es demasiado grande.", codigo: "CUERPO_GRANDE" });
    return;
  }
  // El detalle va al registro del servidor, nunca a la respuesta.
  console.error(err);
  res.status(500).json({ error: "Error interno", codigo: "INTERNO" });
}
