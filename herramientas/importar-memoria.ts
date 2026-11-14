/**
 * Ejecuta el importador de la Fase 2 contra una base en memoria.
 *
 *     npx tsx herramientas/importar-memoria.ts ./datos
 *     npx tsx herramientas/importar-memoria.ts ./datos --sinteticos=./datos-sinteticos
 *
 * Sirve para revisar el informe de preparación de datos —qué filas
 * entraron, cuántas se descartaron y por qué— sin necesidad de un
 * servidor de MongoDB. La base en memoria aplica los mismos validadores
 * $jsonSchema y los mismos índices únicos que el servidor.
 *
 * La base queda en memoria y se pierde al terminar, de modo que el
 * comando siguiente la vuelve a construir. Para evaluar el modelo sobre
 * los datos cargados, `herramientas/evaluar-historico.ts` hace las dos
 * cosas en una sola ejecución.
 */
import { baseEnMemoria } from "./db-memoria.mjs";
import { importar } from "../backend/src/infraestructura/adaptadores/salida/mongo/importar";

async function principal() {
  const args = process.argv.slice(2);
  const carpeta = args.find((a) => !a.startsWith("--")) ?? "./datos";
  const sinteticos = args.find((a) => a.startsWith("--sinteticos="))?.split("=")[1];
  const db = baseEnMemoria() as never;
  const t0 = Date.now();
  await importar(carpeta, db, { sinteticos });
  console.log(`  Importación en memoria: ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);
}

principal().catch((e) => { console.error(e); process.exit(1); });
