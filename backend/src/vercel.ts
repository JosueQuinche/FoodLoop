/**
 * FoodLoop · Punto de entrada en Vercel (Punto 7)
 *
 * `npm run vercel-build` empaqueta este archivo, con el dominio y el
 * backend, en la función `/api` de Vercel. Toda la lógica está en
 * `infraestructura/adaptadores/entrada/vercel/manejador.ts`; aquí solo se
 * decide de dónde sale la base: MongoDB Atlas, por MONGODB_URI.
 *
 * Variables (se escriben en Vercel → Settings → Environment Variables):
 *   MONGODB_URI      cadena de Atlas (obligatoria)
 *   MONGODB_DB       nombre de la base (por defecto foodloop)
 *   SESION_SECRETO   clave de firma de las sesiones, ≥ 32 caracteres (obligatoria)
 *   SESION_HORAS     duración de la sesión (por defecto 8)
 *   REGISTRO         cerrado (por defecto) o invitacion + CODIGO_INVITACION
 *   REVISION_FECHA   opcional: AAAA-MM-DD para situarse en un día de los datos
 */
import { conectar } from "./infraestructura/adaptadores/salida/mongo/conexion";
import { crearManejador, ErrorArranque } from "./infraestructura/adaptadores/entrada/vercel/manejador";

const NOMBRE_DB = process.env.MONGODB_DB?.trim() || "foodloop";

export default crearManejador({
  origen: NOMBRE_DB,
  abrirBase: async () => {
    const uri = process.env.MONGODB_URI?.trim();
    if (!uri)
      throw new ErrorArranque("Falta MONGODB_URI en las variables de entorno de Vercel (DESPLIEGUE.md, paso 4).", "SIN_MONGODB_URI");
    const { db } = await conectar(uri, NOMBRE_DB);
    return db;
  },
});
