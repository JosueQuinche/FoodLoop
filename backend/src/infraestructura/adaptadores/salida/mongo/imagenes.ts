/**
 * FoodLoop · Imágenes de las recetas en MongoDB
 *
 * Las imágenes de los platos se guardan en la propia base, en la
 * colección `imagenes`, y no como archivos sueltos del servidor: así
 * viajan con los datos (Atlas, base en memoria del prototipo) y la
 * aplicación publicada en Vercel no depende de un disco.
 *
 * MODELO
 *
 *   imagenes   { _id, tipo, formato, ancho, alto, bytes, datos, procedencia }
 *              _id son los 24 primeros caracteres hexadecimales del
 *              SHA-256 del contenido: la misma imagen se guarda una sola
 *              vez aunque la usen varias recetas, y como el identificador
 *              cambia si cambia el contenido, el navegador puede guardarla
 *              en caché sin plazo.
 *
 *   recetas.imagen  { id, mini, alt }   referencia a las dos versiones
 *
 * ORIGEN
 *
 *   datos/imagenes/imagenes.csv     imagen, recetas, descripcion, foco
 *   datos/imagenes/<imagen>.jpg     21:9, ficha de la receta
 *   datos/imagenes/<imagen>-mini.jpg 1:1, tarjeta de la recomendación
 *
 * Los recortes los genera herramientas/imagenes/preparar.py a partir de
 * datos/imagenes/originales/. El motor de recomendación no lee las
 * imágenes: no cambian ninguna cifra del modelo.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Db } from "mongodb";
import type { ImagenReceta } from "@foodloop/dominio";
import { procedencia, ESQUEMA_PROCEDENCIA } from "./procedencia";

export const ESQUEMA_IMAGEN = {
  bsonType: "object",
  required: ["_id", "tipo", "formato", "ancho", "alto", "bytes", "datos", "procedencia"],
  properties: {
    _id: { bsonType: "string", pattern: "^[0-9a-f]{24}$" },
    tipo: { enum: ["image/jpeg", "image/png", "image/webp"] },
    formato: { enum: ["panoramica", "cuadrada"] },
    ancho: { bsonType: ["int", "long", "double"], minimum: 1 },
    alto: { bsonType: ["int", "long", "double"], minimum: 1 },
    // Límite de 2 MB por imagen: una fotografía sin comprimir no debe
    // llegar a la base (MongoDB admite 16 MB por documento).
    bytes: { bsonType: ["int", "long", "double"], minimum: 1, maximum: 2 * 1024 * 1024 },
    datos: { bsonType: "binData" },
    procedencia: ESQUEMA_PROCEDENCIA,
  },
};

/** Esquema del campo `imagen` de una receta. */
export const ESQUEMA_IMAGEN_RECETA = {
  bsonType: "object",
  required: ["id", "mini", "alt"],
  properties: {
    id: { bsonType: "string", pattern: "^[0-9a-f]{24}$" },
    mini: { bsonType: "string", pattern: "^[0-9a-f]{24}$" },
    alt: { bsonType: "string" },
  },
};

export interface DocImagen {
  _id: string;
  tipo: "image/jpeg" | "image/png" | "image/webp";
  formato: "panoramica" | "cuadrada";
  ancho: number;
  alto: number;
  bytes: number;
  datos: Buffer;
  procedencia: ReturnType<typeof procedencia>;
}

export const ID_IMAGEN = /^[0-9a-f]{24}$/;
export const ARCHIVO_IMAGENES = "imagenes/imagenes.csv";

/** Ancho y alto de un JPEG o PNG, leídos de su cabecera. */
export function dimensiones(b: Buffer): { tipo: DocImagen["tipo"]; ancho: number; alto: number } | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47)
    return { tipo: "image/png", ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marca = b[i + 1];
      const largo = b.readUInt16BE(i + 2);
      // SOF0..SOF15 salvo DHT (C4), JPG (C8) y DAC (CC).
      if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca))
        return { tipo: "image/jpeg", alto: b.readUInt16BE(i + 5), ancho: b.readUInt16BE(i + 7) };
      i += 2 + largo;
    }
  }
  return null;
}

const idDe = (b: Buffer) => createHash("sha256").update(b).digest("hex").slice(0, 24);

export interface ResultadoImagenes {
  imagenes: number;
  recetas: number;
  descartadas: { fila: number; motivo: string }[];
}

/**
 * Carga las imágenes declaradas en `filas` (las de imagenes.csv) y
 * enlaza cada una con sus recetas. Una fila con un archivo que falta o
 * una receta que no existe se descarta y se informa, como en el resto
 * del importador; nunca deja una receta apuntando a una imagen ausente.
 */
export async function cargarImagenes(
  db: Db, carpeta: string, filas: Record<string, string>[], idReceta: (codigo: string) => number | undefined,
): Promise<ResultadoImagenes> {
  const r: ResultadoImagenes = { imagenes: 0, recetas: 0, descartadas: [] };
  const col = db.collection<DocImagen>("imagenes");
  const rel = (f: string) => relative(process.cwd(), join(carpeta, f)).replace(/\\/g, "/");

  for (const [i, f] of filas.entries()) {
    const fila = i + 2;
    const nombre = (f.imagen ?? "").trim();
    const alt = (f.descripcion ?? "").trim();
    const codigos = (f.recetas ?? "").split(/[\s|]+/).map((x) => x.trim()).filter(Boolean);
    if (!/^[a-z0-9-]+$/.test(nombre)) { r.descartadas.push({ fila, motivo: "nombre de imagen no válido" }); continue; }
    if (!alt) { r.descartadas.push({ fila, motivo: "falta la descripción (texto alternativo)" }); continue; }

    const ids: Partial<Record<DocImagen["formato"], string>> = {};
    let fallo = "";
    for (const [formato, archivo] of [["panoramica", `imagenes/${nombre}.jpg`], ["cuadrada", `imagenes/${nombre}-mini.jpg`]] as const) {
      const ruta = join(carpeta, archivo);
      if (!existsSync(ruta)) { fallo = `falta ${archivo} (ejecute herramientas/imagenes/preparar.py)`; break; }
      const datos = readFileSync(ruta);
      const dim = dimensiones(datos);
      if (!dim) { fallo = `${archivo} no es un JPEG ni un PNG`; break; }
      const id = idDe(datos);
      if (!(await col.findOne({ _id: id }, { projection: { _id: 1 } }))) {
        await col.insertOne({
          _id: id, ...dim, formato, bytes: datos.length, datos,
          procedencia: procedencia("transformado", "real", rel(archivo),
            [{ campo: "datos", regla: "C-IMAGEN-RECORTE" }], {
              fila,
              origen: "Imagen ilustrativa del plato aportada por el autor del proyecto; "
                + "no es una fotografía del centro de producción",
              detalle: { imagen: nombre, descripcion: alt, tabla: rel(ARCHIVO_IMAGENES) },
            }),
        });
        r.imagenes++;
      }
      ids[formato] = id;
    }
    if (fallo) { r.descartadas.push({ fila, motivo: fallo }); continue; }

    const imagen: ImagenReceta = { id: ids.panoramica!, mini: ids.cuadrada!, alt };
    for (const codigo of codigos) {
      const id = idReceta(codigo);
      if (id === undefined) { r.descartadas.push({ fila, motivo: `la receta ${codigo} no existe` }); continue; }
      await db.collection("recetas").updateOne({ _id: id as never }, { $set: { imagen } });
      r.recetas++;
    }
  }
  return r;
}

/** Los bytes de una imagen, o null si no existe. */
export async function leerImagen(db: Db, id: string): Promise<{ tipo: string; datos: Buffer } | null> {
  if (!ID_IMAGEN.test(id)) return null;
  const d = await db.collection<DocImagen>("imagenes").findOne({ _id: id });
  if (!d) return null;
  // El controlador de MongoDB devuelve un Binary; la base en memoria, el
  // Uint8Array que se guardó. Los dos acaban en un Buffer.
  const v = d.datos as unknown as Uint8Array | { buffer: Uint8Array };
  const bytes = v instanceof Uint8Array ? v : v.buffer;
  return { tipo: d.tipo, datos: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
}
