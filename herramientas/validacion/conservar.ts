/**
 * FoodLoop · Puntos 5 y 9 · Conservar las decisiones del prototipo local
 *
 * El prototipo local (`npm run prototipo`) reconstruye la base en memoria
 * en cada arranque. Era aceptable para recorrerlo, pero no para una
 * sesión de evaluación con usuarios: al cerrar la terminal se perdían
 * las decisiones y las valoraciones de las explicaciones, que son
 * justamente los datos que la evaluación necesita (Punto 9) y los que el
 * Punto 5 promete conservar.
 *
 * Este módulo las guarda en `datos/.decisiones-sesiones.json` con el
 * MISMO formato que `decisiones_historicas` en MongoDB (lotes y receta
 * por código, factores, decisión y valoraciones), usando la misma
 * función `archivarDecisiones` del backend:
 *
 *   · al arrancar, las vuelve a cargar en `decisiones_historicas`;
 *   · tras cada decisión o valoración, y al cerrar, las escribe.
 *
 * Una valoración que llega después de la decisión actualiza el registro
 * ya guardado: antes de archivar se retiran del archivo las decisiones
 * todavía presentes en la base, para que se archiven con sus valoraciones
 * al día. Con MongoDB (local o Atlas) nada de esto hace falta: la base
 * ya persiste, y `npm run validacion:exportar` lee de ella.
 */
import fs from "node:fs";
import path from "node:path";
import type { Db } from "mongodb";
import { archivarDecisiones } from "../../backend/src/infraestructura/adaptadores/salida/mongo/decisiones";

export const ARCHIVO_SESIONES = ".decisiones-sesiones.json";

const FECHAS = ["generadaEn", "archivadaEn"];

/** Devuelve los campos de fecha de un registro leído de JSON a Date (el esquema los exige). */
function revivir(doc: any) {
  for (const k of FECHAS) if (doc[k]) doc[k] = new Date(doc[k]);
  if (doc.decision?.decididaEn) doc.decision.decididaEn = new Date(doc.decision.decididaEn);
  for (const f of doc.feedback ?? []) if (f.registradoEn) f.registradoEn = new Date(f.registradoEn);
  return doc;
}

/**
 * Formato del archivo: { decisiones: [...], cuentas: { usuarioId: correo } }.
 * Las cuentas permiten vincular después cada decisión con el cuestionario
 * de quien la tomó (el prototipo recrea las cuentas de ejemplo con otro
 * identificador en cada arranque).
 */
export function leerArchivoCompleto(archivo: string): { decisiones: any[]; cuentas: Record<string, string> } {
  if (!fs.existsSync(archivo)) return { decisiones: [], cuentas: {} };
  const datos = JSON.parse(fs.readFileSync(archivo, "utf8"));
  const lista = Array.isArray(datos) ? datos : datos?.decisiones;
  if (!Array.isArray(lista)) throw new Error(`${archivo} no contiene una lista de decisiones.`);
  return { decisiones: lista.map(revivir), cuentas: Array.isArray(datos) ? {} : datos.cuentas ?? {} };
}

export const leerArchivo = (archivo: string) => leerArchivoCompleto(archivo).decisiones;

/** Carga en `decisiones_historicas` las decisiones guardadas de sesiones anteriores. */
export async function cargarDecisiones(db: Db, archivo: string): Promise<number> {
  const col = db.collection<any>("decisiones_historicas");
  let n = 0;
  for (const d of leerArchivo(archivo)) {
    if (await col.findOne({ _id: d._id })) continue;
    await col.insertOne(d);
    n++;
  }
  return n;
}

/** Archiva las decisiones vigentes y escribe todo el archivo (escritura atómica). */
export async function guardarDecisiones(db: Db, archivo: string): Promise<number> {
  const vigentes = await db.collection<any>("recomendaciones").find({ decision: { $exists: true } }).toArray();
  const ids = vigentes.map((r) => r.decision.id);
  if (ids.length) await db.collection<any>("decisiones_historicas").deleteMany({ _id: { $in: ids } });
  await archivarDecisiones(db);
  const todas = await db.collection<any>("decisiones_historicas").find().toArray();
  todas.sort((a, b) => String(a.decision?.decididaEn).localeCompare(String(b.decision?.decididaEn)) || String(a._id).localeCompare(String(b._id)));
  const cuentas = leerArchivoCompleto(archivo).cuentas;
  for (const u of await db.collection<any>("usuarios").find().toArray()) cuentas[String(u._id)] = u.correo;
  fs.mkdirSync(path.dirname(path.resolve(archivo)), { recursive: true });
  const tmp = `${archivo}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ decisiones: todas, cuentas }, null, 1), "utf8");
  fs.renameSync(tmp, archivo);
  return todas.length;
}

/**
 * Programa el guardado tras las peticiones que cambian decisiones o
 * valoraciones (agrupando las que llegan seguidas) y al cerrar el proceso.
 */
export function guardadoAutomatico(db: Db, archivo: string) {
  let pendiente: NodeJS.Timeout | null = null;
  let cadena = Promise.resolve();
  const guardar = () => {
    cadena = cadena.then(() => guardarDecisiones(db, archivo).then(() => undefined))
      .catch((e) => console.error(`  No se pudieron guardar las decisiones: ${e.message}`));
    return cadena;
  };
  const programar = () => {
    if (pendiente) clearTimeout(pendiente);
    pendiente = setTimeout(() => { pendiente = null; void guardar(); }, 300);
  };
  const cerrar = async () => {
    if (pendiente) clearTimeout(pendiente);
    await guardar();
    process.exit(0);
  };
  process.once("SIGINT", cerrar);
  process.once("SIGTERM", cerrar);
  /** Para envolver la aplicación: observa cada respuesta terminada. */
  const observar = (metodo: string | undefined, url: string | undefined, estado: number) => {
    if (metodo === "POST" && estado < 400 && /^\/api\/(decisiones|feedback)\b/.test(url ?? "")) programar();
  };
  return { guardar, observar };
}
