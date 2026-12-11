/**
 * Punto de entrada de PRUEBA de la función de Vercel.
 *
 * Es `backend/src/vercel.ts` con una sola diferencia: en lugar de abrir
 * MongoDB Atlas, abre la base en memoria del prototipo (los mismos
 * validadores e índices) y le carga los datos del centro. `npm run
 * vercel:probar` lo empaqueta con las MISMAS opciones que la función
 * real (`empaquetar` en construir.ts) y lo ejecuta detrás de un
 * enrutador que interpreta el `config.json` generado. No se publica.
 */
import type { Db } from "mongodb";
import { baseEnMemoria } from "../db-memoria.mjs";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import { aplicarEsquema } from "../../backend/src/infraestructura/adaptadores/salida/mongo/conexion";
import { crearManejador } from "../../backend/src/infraestructura/adaptadores/entrada/vercel/manejador";

export interface OpcionesPrueba {
  env: Record<string, string | undefined>;
  /** Carpeta con los CSV del centro; sin ella, la base queda vacía. */
  datos?: string;
  /** Contraseña con que el importador crea las cuentas (CLAVE_INICIAL). */
  claveInicial?: string;
}

export async function prepararBase(o: OpcionesPrueba): Promise<Db> {
  const db = baseEnMemoria() as unknown as Db;
  await aplicarEsquema(db);
  if (o.datos) {
    const antes = process.env.CLAVE_INICIAL;
    const log = console.log;
    if (o.claveInicial) process.env.CLAVE_INICIAL = o.claveInicial; else delete process.env.CLAVE_INICIAL;
    console.log = () => {};
    try { await importar(o.datos, db); }
    finally {
      console.log = log;
      if (antes === undefined) delete process.env.CLAVE_INICIAL; else process.env.CLAVE_INICIAL = antes;
    }
  }
  return db;
}

export function manejadorDePrueba(db: Db, env: Record<string, string | undefined>) {
  return crearManejador({ env, origen: "memoria (prueba)", abrirBase: async () => db });
}
