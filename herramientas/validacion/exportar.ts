/**
 * FoodLoop · Punto 9 · Exportar las decisiones de las sesiones con usuarios
 *
 *     npm run validacion:exportar                 prototipo local (datos/.decisiones-sesiones.json)
 *     MONGODB_URI="mongodb+srv://…" npm run validacion:exportar     la base publicada (Atlas)
 *     npm run validacion:exportar -- --salida=otra/ruta.csv
 *
 * Escribe `validacion/decisiones.csv`: una fila por propuesta decidida
 * durante las sesiones, con quién la decidió, la acción, la posición que
 * ocupaba, su aptitud, el valor de cada factor mostrado y la valoración
 * de la explicación (clara, confusa o insuficiente). Es la misma
 * exportación que comprueba el circuito de retroalimentación del Punto 5
 * (`exportarDecisiones`), y la entrada de `npm run validacion:analizar`
 * para contrastar el cuestionario con lo que los participantes hicieron.
 *
 * El archivo contiene nombres de participantes: no se versiona
 * (.gitignore) y en el artículo solo se reportan cifras agregadas.
 */
import fs from "node:fs";
import path from "node:path";
import type { Db } from "mongodb";
import { baseEnMemoria } from "../db-memoria.mjs";
import { conectar, aplicarEsquema } from "../../backend/src/infraestructura/adaptadores/salida/mongo/conexion";
import { exportarDecisiones, decisionesCsv } from "../../backend/src/infraestructura/adaptadores/salida/mongo/decisiones";
import { ARCHIVO_SESIONES, cargarDecisiones, leerArchivoCompleto } from "./conservar";
import { leerCsv } from "./analizar";

async function principal() {
  const args = process.argv.slice(2);
  const salida = args.find((a) => a.startsWith("--salida="))?.slice(9) ?? "validacion/decisiones.csv";
  const archivoLocal = args.find((a) => a.startsWith("--archivo="))?.slice(10) ?? path.join("datos", ARCHIVO_SESIONES);
  const uri = process.env.MONGODB_URI?.trim();

  let db: Db, origen: string, cerrar = async () => {};
  let cuentas: Record<string, string> = {};
  if (uri && !args.includes("--local")) {
    const c = await conectar(uri, process.env.MONGODB_DB?.trim() || "foodloop");
    db = c.db; cerrar = () => c.cliente.close();
    origen = `MongoDB ${uri.replace(/:[^:@/]+@/, ":****@")}`;
    for (const u of await db.collection<any>("usuarios").find().toArray()) cuentas[String(u._id)] = u.correo;
  } else {
    if (!fs.existsSync(archivoLocal)) {
      console.error(`\n  No hay decisiones que exportar: no existe ${archivoLocal}.`);
      console.error("  Se crea al aprobar o descartar una propuesta en el prototipo local (npm run prototipo).");
      console.error("  Si las sesiones se hicieron en la dirección publicada, defina MONGODB_URI con la cadena de Atlas.\n");
      process.exit(2);
    }
    db = baseEnMemoria() as unknown as Db;
    await aplicarEsquema(db);
    await cargarDecisiones(db, archivoLocal);
    cuentas = leerArchivoCompleto(archivoLocal).cuentas;
    origen = archivoLocal;
  }

  const filas = await exportarDecisiones(db);
  await cerrar();
  fs.mkdirSync(path.dirname(salida), { recursive: true });
  // La exportación del Punto 5, más el correo de la cuenta: es lo que el
  // participante anota en el cuestionario para vincular ambos.
  const tabla = leerCsv(decisionesCsv(filas));
  const esc = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const iId = tabla[0].indexOf("usuario_id");
  const texto = tabla.map((f, i) => [...f, i === 0 ? "correo" : cuentas[f[iId]] ?? ""].map(esc).join(",")).join("\n") + "\n";
  fs.writeFileSync(salida, texto, "utf8");

  const usuarios = new Set(filas.map((f) => f.usuario));
  const aprobadas = filas.filter((f) => f.aprobada === 1).length;
  const valoradas = filas.filter((f) => f.claridad).length;
  console.log("\n  FOODLOOP · PUNTO 9 · DECISIONES DE LAS SESIONES");
  console.log("  " + "═".repeat(70));
  console.log(`  Origen: ${origen}`);
  console.log(`  ${filas.length} decisiones de ${usuarios.size} usuario(s) · ${aprobadas} aprobadas · ${valoradas} con valoración de la explicación`);
  console.log(`  Escrito en ${salida}`);
  console.log(`  Siguiente paso: npm run validacion:analizar -- validacion/respuestas.csv\n`);
}

principal().catch((e) => { console.error("\n  No se pudo exportar:", e.message, "\n"); process.exit(1); });
