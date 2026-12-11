/**
 * FoodLoop · Punto 5 · Pruebas de datos y trazabilidad
 *
 *     npm run datos:probar
 *
 * Pruebas con base de datos (en memoria, con los validadores e índices
 * únicos de MongoDB): esquemas, importación con procedencia, separación
 * de los conjuntos real y sintético, consulta de origen, bloqueo de las
 * propuestas no autorizables y conservación de las decisiones.
 */
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import { aplicarEsquema } from "../../backend/src/infraestructura/adaptadores/salida/mongo/conexion";
import {
  LotesMongo, CatalogoMongo, CargasMongo, DecisionesMongo, TrazasMongo,
} from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import { consultarProcedencia, informeProcedencia } from "../../backend/src/infraestructura/adaptadores/salida/mongo/procedencia";
import { exportarDecisiones } from "../../backend/src/infraestructura/adaptadores/salida/mongo/decisiones";
import { Sesion } from "../../backend/src/infraestructura/configuracion/contenedor";
import { ObtenerRecomendacionesUC, RegistrarDecisionUC } from "@foodloop/dominio";
import type { Procedencia, Reloj } from "@foodloop/dominio";
import type { Db } from "mongodb";

let hechas = 0, fallos = 0, grupos = 0;
const grupo = (n: string) => { grupos++; console.log(`\n  ${n}`); console.log("  " + "─".repeat(74)); };
const comprobar = (q: string, ok: boolean, det = "") => {
  hechas++;
  if (ok) console.log(`  ✓ ${q}`);
  else { fallos++; console.log(`  ✗ ${q}${det ? `\n      ${det}` : ""}`); }
};
const codigoError = async (f: () => Promise<unknown>) => {
  try { await f(); return "aceptado"; } catch (e) { return String((e as { code?: number; codigo?: string }).codigo ?? (e as { code?: number }).code ?? "error"); }
};
const silencio = async <T>(f: () => Promise<T>) => {
  const cl = console.log; console.log = () => {};
  try { return await f(); } finally { console.log = cl; }
};
type ConProc = { codigo?: string; procedencia?: Procedencia; produccion?: { procedencia?: Procedencia }[] };

async function principal() {
  console.log("\n  FOODLOOP · PUNTO 5 · PRUEBAS DE DATOS Y TRAZABILIDAD");
  console.log("  " + "═".repeat(74));

  // -------------------------------------------------------------------
  grupo("ESQUEMAS · la base rechaza lo que MongoDB rechazaría");
  {
    const db = baseEnMemoria() as unknown as Db;
    await aplicarEsquema(db);
    const base = {
      _id: 1, codigo: "T-1", ingredienteId: 0, areaId: 0, servicioId: 0, cantidad: 1,
      estadoProducto: "crudo", temperaturaC: 4, causa: "sobreproduccion", aptoReproceso: true,
      registradoEn: new Date(), venceEn: new Date(Date.now() + 3600e3),
    };
    const proc: Procedencia = { clase: "registrado", conjunto: "operacion", fuente: "prueba", transformaciones: [] };
    comprobar("un lote sin procedencia se rechaza (código 121)",
      await codigoError(() => db.collection("mermas").insertOne(base as never)) === "121");
    comprobar("un lote con procedencia válida se acepta",
      await codigoError(() => db.collection("mermas").insertOne({ ...base, procedencia: proc } as never)) === "aceptado");
    comprobar("una clase de procedencia inventada se rechaza",
      await codigoError(() => db.collection("mermas").insertOne(
        { ...base, _id: 2, codigo: "T-2", procedencia: { ...proc, clase: "inventado" } } as never)) === "121");
    comprobar("un código de lote repetido se rechaza (índice único, código 11000)",
      await codigoError(() => db.collection("mermas").insertOne(
        { ...base, _id: 3, procedencia: proc } as never)) === "11000");
    comprobar("una exposición negativa se rechaza",
      await codigoError(() => db.collection("mermas").insertOne(
        { ...base, _id: 4, codigo: "T-4", exposicionMin: -5, procedencia: proc } as never)) === "121");
    // Imágenes de las recetas, guardadas como binario en la base.
    const img = { _id: "0123456789abcdef01234567", tipo: "image/jpeg", formato: "cuadrada", ancho: 4, alto: 4,
      bytes: 3, datos: Buffer.from([0xff, 0xd8, 0xff]) };
    comprobar("una imagen sin procedencia se rechaza; con procedencia se acepta; con un identificador que no es una huella, se rechaza",
      await codigoError(() => db.collection("imagenes").insertOne(img as never)) === "121"
      && await codigoError(() => db.collection("imagenes").insertOne({ ...img, procedencia: proc } as never)) === "aceptado"
      && await codigoError(() => db.collection("imagenes").insertOne({ ...img, _id: "../x", procedencia: proc } as never)) === "121");
  }

  // -------------------------------------------------------------------
  grupo("IMPORTACIÓN REAL · cada registro con su procedencia");
  const db = baseEnMemoria() as unknown as Db;
  await silencio(() => importar("./datos", db as never));
  {
    let sin = 0, total = 0;
    for (const c of ["areas", "servicios", "ingredientes", "recetas", "mermas", "operacion_diaria"]) {
      const docs = await db.collection<ConProc>(c).find().toArray();
      total += docs.length;
      sin += docs.filter((d) => !d.procedencia).length;
      sin += docs.flatMap((d) => d.produccion ?? []).filter((p) => !p.procedencia).length;
    }
    comprobar(`los ${total} documentos importados tienen procedencia`, sin === 0, `${sin} sin procedencia`);
    const inf = await informeProcedencia(db);
    const regla = (r: string, c: string) => inf.reglas.find((x) => x.regla === r && x.coleccion === c)?.registros ?? 0;
    comprobar("370 lotes reales con ingrediente supuesto (lo que declara datos/LEEME.md)",
      regla("S-INGREDIENTE-GENERICO", "mermas") === 370, String(regla("S-INGREDIENTE-GENERICO", "mermas")));
    comprobar("113 recetas identificadas por balance de masa",
      regla("N-BALANCE-MASA", "recetas") === 113, String(regla("N-BALANCE-MASA", "recetas")));
    const clases = (c: string) => [...new Set(inf.filas.filter((f) => f.coleccion === c).map((f) => f.clase))].join();
    comprobar("mermas reales: reconstruidas; ingredientes y recetas: transformados",
      clases("mermas") === "reconstruido" && clases("ingredientes") === "transformado" && clases("recetas") === "transformado");
    comprobar("sin la opción --sinteticos no entra ningún dato sintético",
      !inf.filas.some((f) => f.conjunto === "sintetico"));
    const r = await consultarProcedencia(db, "MER-20260620-03");
    comprobar("la consulta de un lote devuelve archivo, línea y reglas explicadas",
      r.length === 1 && r[0].procedencia?.fuente === "datos/mermas.csv" && !!r[0].procedencia?.fila
      && r[0].reglas.some((x) => x.regla === "D-TEMP-ALMACEN" && x.descripcion.length > 0));
    comprobar("un código inexistente no devuelve nada", (await consultarProcedencia(db, "NO-EXISTE")).length === 0);
    const imgs = await db.collection<ConProc>("imagenes").find().toArray();
    comprobar(`las ${imgs.length} imágenes guardadas: transformadas (C-IMAGEN-RECORTE) y declaradas ilustrativas`,
      imgs.length > 0 && imgs.every((d) => d.procedencia?.clase === "transformado"
        && d.procedencia.transformaciones.some((t) => t.regla === "C-IMAGEN-RECORTE")
        && /ilustrativa/.test(d.procedencia.origen ?? "")));
    const nuevo = await new LotesMongo(db).crear({
      ingredienteId: 0, areaId: 0, servicioId: 0, cantidad: 2, estadoProducto: "crudo", temperaturaC: 4,
      causa: "sobreproduccion", aptoReproceso: true, registradoEn: new Date(), venceEn: new Date(Date.now() + 72e5),
    } as never);
    const docNuevo = await db.collection<ConProc>("mermas").findOne({ codigo: nuevo.codigo });
    comprobar("un lote registrado en la aplicación queda como «registrado» del conjunto operación",
      docNuevo?.procedencia?.clase === "registrado" && docNuevo.procedencia.conjunto === "operacion");
  }

  // -------------------------------------------------------------------
  grupo("CONJUNTO SINTÉTICO · se carga aparte y no se mezcla");
  {
    const dbS = baseEnMemoria() as unknown as Db;
    await silencio(() => importar("./datos", dbS as never, { sinteticos: "./datos-sinteticos" }));
    const mer = await dbS.collection<ConProc & { exposicionMin?: number; dictamen?: string; registradoEn: Date }>("mermas").find().toArray();
    const sint = mer.filter((m) => m.procedencia?.conjunto === "sintetico");
    const real = mer.filter((m) => m.procedencia?.conjunto === "real");
    comprobar("12 000 lotes sintéticos, todos de clase «simulado»",
      sint.length === 12000 && sint.every((m) => m.procedencia!.clase === "simulado"));
    comprobar("los 1 577 reales no cambian", real.length === 1577);
    comprobar("todos los sintéticos traen exposición medida y dictamen pendiente",
      sint.every((m) => m.exposicionMin !== undefined && m.dictamen === "pendiente"));
    const ultimoReal = Math.max(...real.map((m) => m.registradoEn.getTime()));
    comprobar("ningún lote sintético cae en el periodo real",
      sint.every((m) => m.registradoEn.getTime() > ultimoReal));
    const r = await consultarProcedencia(dbS, "SIMLOT-000001");
    comprobar("un lote sintético se rastrea hasta su evento y su lote patrón",
      r[0]?.procedencia?.detalle?.evento === "SIM-000001" && !!r[0].procedencia.detalle.patron_referencia);
    const op = await dbS.collection<ConProc & { fecha: string }>("operacion_diaria").find().toArray();
    comprobar("la producción simulada queda marcada y separada de la real",
      op.filter((o) => o.fecha > "2026-06-30").every((o) => o.procedencia?.conjunto === "sintetico")
      && op.filter((o) => o.fecha <= "2026-06-30").every((o) => o.procedencia?.conjunto === "real"));
  }

  // -------------------------------------------------------------------
  grupo("DECISIONES · lo no autorizable no se aprueba y nada se pierde al reimportar");
  {
    const lotes = new LotesMongo(db);
    let instante = new Date();
    const reloj: Reloj = { ahora: () => new Date(instante) };
    const obtener = new ObtenerRecomendacionesUC(lotes, new CatalogoMongo(db), new CargasMongo(db),
      new TrazasMongo(db), reloj, 3);
    const decidir = new RegistrarDecisionUC(new DecisionesMongo(db), new Sesion());
    const todos = await lotes.listarPendientes();
    const pend = todos.find((l) => l.dictamen === "pendiente")!;
    instante = new Date(pend.registradoEn.getTime() + 2 * 3600e3);
    const pot = await obtener.ejecutar(pend.id, "potencial");
    comprobar("aprobar una propuesta en modo potencial se rechaza con NO_AUTORIZABLE",
      await codigoError(() => decidir.ejecutar({ recomendacionId: pot.resultados[0].recomendacionId!,
        recetaId: pot.resultados[0].item.id, accion: "aprobada" })) === "NO_AUTORIZABLE");
    comprobar("descartarla sí se admite",
      await codigoError(() => decidir.ejecutar({ recomendacionId: pot.resultados[0].recomendacionId!,
        recetaId: pot.resultados[0].item.id, accion: "descartada" })) === "aceptado");
    const apto = todos.find((l) => l.dictamen === "apto")!;
    instante = new Date(apto.registradoEn.getTime() + 2 * 3600e3);
    const op = await obtener.ejecutar(apto.id, "operacion");
    comprobar("aprobar una propuesta autorizable se admite",
      await codigoError(() => decidir.ejecutar({ recomendacionId: op.resultados[0].recomendacionId!,
        recetaId: op.resultados[0].item.id, accion: "aprobada" })) === "aceptado");
    await silencio(() => importar("./datos", db as never));
    const exp = await exportarDecisiones(db);
    comprobar("tras reimportar, las 2 decisiones siguen en decisiones_historicas y se exportan",
      exp.length === 2 && exp.every((f) => f.fuente === "archivo"));
    comprobar("la exportación conserva receta, lotes por código y el valor de cada factor",
      exp.every((f) => !f.receta.startsWith("#") && !f.lotes.includes("#") && Object.keys(f.x).length >= 7));
    await silencio(() => importar("./datos", db as never));
    comprobar("reimportar otra vez no duplica el archivo",
      await db.collection("decisiones_historicas").countDocuments() === 2);
  }

  // -------------------------------------------------------------------
  grupo("CARPETA SIN MANIFIESTO · se declara, no se inventa");
  {
    const dbP = baseEnMemoria() as unknown as Db;
    await silencio(() => importar("./datos-plantilla", dbP as never));
    const ing = await dbP.collection<ConProc>("ingredientes").find().toArray();
    comprobar("los registros se marcan documentales y señalan que falta el manifiesto",
      ing.length > 0 && ing.every((i) => i.procedencia?.clase === "documental"
        && i.procedencia.origen === "carpeta sin manifiesto de procedencia"));
  }

  console.log("\n  " + "═".repeat(74));
  console.log(`  ${hechas} comprobaciones · ${grupos} grupos · ${fallos === 0 ? "todas pasan" : `${fallos} FALLAN`}\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
