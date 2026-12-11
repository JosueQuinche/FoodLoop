/**
 * Levanta el backend completo contra una base en memoria, cargando los
 * datos del centro de producción.
 *
 *     npx tsx herramientas/servidor-memoria.ts ./datos
 *     npx tsx herramientas/servidor-memoria.ts ./datos --fecha=2026-03-15
 *     npx tsx herramientas/servidor-memoria.ts ./datos --sinteticos=./datos-sinteticos --fecha=2026-09-15
 *
 * Sirve para recorrer el prototipo con los datos reales sin instalar
 * MongoDB. Es la misma API y los mismos casos de uso que `npm run
 * dev:backend`; lo único distinto es dónde viven los documentos, y eso
 * el dominio no lo sabe.
 *
 * La base en memoria aplica los mismos validadores $jsonSchema y los
 * mismos índices únicos que MongoDB (Punto 5). Con `--sinteticos` se
 * cargan además los 12 000 eventos simulados, marcados como tales.
 *
 * Sin carpeta de datos usa la semilla de ejemplo.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:http";
import { ARCHIVO_SESIONES, cargarDecisiones, guardadoAutomatico } from "./validacion/conservar";
import { baseEnMemoria } from "./db-memoria.mjs";
import { crearApp } from "../backend/src/infraestructura/adaptadores/entrada/http/app";
import { leerConfiguracion, ErrorConfiguracion } from "../backend/src/infraestructura/seguridad/configuracion";
import { aplicarEsquema } from "../backend/src/infraestructura/adaptadores/salida/mongo/conexion";
import { sembrar } from "../backend/src/infraestructura/adaptadores/salida/mongo/semilla";
import { importar } from "../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import { armarContenedor } from "../backend/src/infraestructura/configuracion/contenedor";
import type { Reloj } from "@foodloop/dominio";
import type { Db } from "mongodb";

const PUERTO = Number(process.env.PORT ?? 3001);

/**
 * Reloj de revisión histórica.
 *
 * Un conjunto de datos histórico no puede alimentar un panel «en vivo»:
 * los lotes del centro van de enero a junio de 2026, de modo que con el
 * reloj del sistema aparecen los 1577 vencidos y el prototipo no muestra
 * nada. Para recorrerlo hay que situarse en una fecha del propio
 * conjunto.
 *
 * Esto NO es falsear la fecha de los datos: los registros conservan la
 * suya. Lo que se mueve es el instante desde el que se los mira, que es
 * el único parámetro que el motor necesita y que ya recibía por la
 * etapa 1. La interfaz avisa de que está en revisión, para que nadie
 * confunda un recorrido histórico con la operación de hoy.
 */
class RelojRevision implements Reloj {
  constructor(private readonly fecha: Date | null) {}
  ahora() { return this.fecha ? new Date(this.fecha) : new Date(); }
  get revisando() { return this.fecha; }
}

// La sesión se importa del contenedor en vez de duplicarse aquí: es la
// misma que usa el servidor de producción, y la copia que había antes
// guardaba el rol en un campo compartido por todas las peticiones.

async function arrancar() {
  const args = process.argv.slice(2);
  const carpeta = args.find((a) => !a.startsWith("--"));
  const pedida = args.find((a) => a.startsWith("--fecha="))?.slice(8);
  const sinteticos = args.find((a) => a.startsWith("--sinteticos="))?.slice(13);
  const db = baseEnMemoria() as unknown as Db;
  await aplicarEsquema(db);

  if (carpeta) await importar(carpeta, db, { sinteticos });
  else await sembrar(db);

  // Sin fecha pedida, se sitúa en el último lote CON DICTAMEN FAVORABLE,
  // más dos horas. Situarse en el último lote a secas dejaba el panel
  // vacío: ese día los lotes estaban todos pendientes de medir y el
  // filtro de accionables no mostraba ninguno.
  let fecha: Date | null = pedida ? new Date(`${pedida}T12:00:00`) : null;
  if (!pedida && carpeta) {
    // El máximo se calcula recorriendo, no con sort().limit(1): la base
    // en memoria no implementa el cursor completo y devolvía vacío.
    const todas = await db.collection("mermas").find().toArray();
    const aptos = todas.filter((m) => m.aptoReproceso === true);
    const t = (aptos.length ? aptos : todas).reduce(
      (a, m) => Math.max(a, (m.registradoEn as Date)?.getTime() ?? 0), 0);
    if (t > 0) fecha = new Date(t + 2 * 3_600_000);
  }
  // --- cuentas, que sí sobreviven al reinicio ------------------------
  //
  // Todo lo demás vive en memoria y se reconstruye en cada arranque,
  // que es lo que hace innecesario instalar MongoDB. Las cuentas son la
  // excepción: crear una y perderla al reiniciar el servidor no es un
  // comportamiento que se pueda explicar a quien está probando el
  // prototipo. Se guardan en un archivo junto a los datos.
  const archivoCuentas = join(carpeta ?? ".", ".usuarios.json");

  if (existsSync(archivoCuentas)) {
    try {
      const guardadas = JSON.parse(readFileSync(archivoCuentas, "utf-8"));
      const col = db.collection("usuarios");
      for (const u of guardadas)
        await col.updateOne(
          { correo: u.correo },
          { $setOnInsert: { ...u, creadoEn: new Date(u.creadoEn) } },
          { upsert: true });
      console.log(`  Cuentas recuperadas de ${archivoCuentas}: ${guardadas.length}`);
    } catch {
      console.log(`  No se pudieron leer las cuentas de ${archivoCuentas}`);
    }
  }

  const guardarCuentas = async () => {
    try {
      const todas = await db.collection("usuarios").find().toArray();
      writeFileSync(archivoCuentas, JSON.stringify(todas, null, 1), "utf-8");
    } catch { /* no crítico: el prototipo sigue funcionando sin esto */ }
  };

  // --- decisiones y valoraciones, que también sobreviven (Puntos 5 y 9)
  //
  // Son los datos de las sesiones de evaluación con usuarios. Se guardan
  // en el formato de `decisiones_historicas` y se recuperan al arrancar;
  // `npm run validacion:exportar` las convierte en CSV para el análisis.
  //
  // Las pruebas automáticas que levantan este servidor (interfaz:revisar,
  // evaluacion) definen FOODLOOP_SIN_CONSERVAR=1: ni leen las decisiones
  // de los participantes ni mezclan con ellas las que toman al probar.
  const conservarActivo = process.env.FOODLOOP_SIN_CONSERVAR !== "1";
  const archivoSesiones = join(carpeta ?? ".", ARCHIVO_SESIONES);
  const recuperadas = conservarActivo ? await cargarDecisiones(db, archivoSesiones) : 0;
  if (recuperadas) console.log(`  Decisiones de sesiones anteriores recuperadas de ${archivoSesiones}: ${recuperadas}`);
  const conservar = conservarActivo ? guardadoAutomatico(db, archivoSesiones) : { observar: () => {} };

  const reloj = new RelojRevision(fecha);
  // Las mismas piezas que el servidor de producción, sobre la base en
  // memoria: solo cambia dónde viven los documentos.
  const contenedor = armarContenedor(db, reloj);

  // Punto 7: el mismo control de acceso que en producción (sesión
  // firmada, caducidad, cierre, atribuciones en el servidor). Lo único
  // que cambia en local es la configuración por defecto: registro
  // abierto, cookie sin Secure (no hay https) y clave de firma temporal.
  let config;
  try { config = leerConfiguracion(); } catch (e) {
    if (e instanceof ErrorConfiguracion) { console.error(`\n  ${e.message}\n`); process.exit(1); }
    throw e;
  }

  const app = crearApp(contenedor, {
    config,
    // Esta ruta permite a la interfaz avisar de que lo que se está
    // mirando es un recorrido histórico.
    rutasPublicas: (r) => r.get("/revision", (_req, res) => {
      res.json({
        revisando: reloj.revisando ? reloj.revisando.toISOString() : null,
        origen: carpeta ?? "semilla de ejemplo",
      });
    }),
    // Tras dar de alta una cuenta se vuelca la colección al archivo.
    alCrearCuenta: () => { void guardarCuentas(); },
  });

  // Se envuelve la aplicación para guardar tras cada decisión o valoración.
  const servidor = createServer((req, res) => {
    // La URL se toma antes: Express la recorta al pasar por /api.
    const url = req.url;
    res.on("finish", () => conservar.observar(req.method, url, res.statusCode));
    app(req, res);
  });
  servidor.listen(PUERTO, () => {
    console.log(`\n  Backend en memoria en http://localhost:${PUERTO}`);
    console.log(`  Datos: ${carpeta ?? "semilla de ejemplo"}`);
    console.log(`  Sesión firmada, ${config.duracionHoras} h · registro ${config.registro}`);
    console.log(reloj.revisando
      ? `  Revisión histórica situada en ${reloj.revisando.toISOString().slice(0, 16).replace("T", " ")}`
      : "  Reloj del sistema");
    console.log(conservarActivo ? `  Decisiones y valoraciones de las sesiones: ${archivoSesiones}\n`
      : "  Decisiones sin conservar (FOODLOOP_SIN_CONSERVAR=1, modo de prueba)\n");
  });
}

arrancar().catch((e) => { console.error(e); process.exit(1); });
