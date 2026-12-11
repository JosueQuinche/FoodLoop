/**
 * FoodLoop · Adaptador para Vercel (Punto 7)
 *
 * En Vercel no hay un servidor que arranque una vez y escuche en un
 * puerto: cada petición a /api la atiende una FUNCIÓN que la plataforma
 * crea bajo demanda y reutiliza mientras recibe tráfico. Este archivo
 * convierte la aplicación de siempre en esa función, sin duplicar nada:
 *
 *   · la aplicación HTTP es la misma `crearApp` que usan el servidor
 *     Express (`servidor.ts`) y el prototipo en memoria, con el mismo
 *     control de acceso, cabeceras y rutas;
 *   · el contenedor es el mismo `armarContenedor`, sobre MongoDB Atlas;
 *   · la configuración de seguridad es la misma `leerConfiguracion`: en
 *     producción, sin SESION_SECRETO o con REGISTRO=abierto no se atiende.
 *
 * Lo único propio de Vercel es el ciclo de vida:
 *
 *   1. La primera petición de una instancia abre la conexión a Atlas,
 *      aplica los validadores e índices y monta la aplicación. Las
 *      siguientes peticiones de esa instancia reutilizan todo (la
 *      promesa `lista` vive a nivel de módulo).
 *   2. Si el arranque falla (sin MONGODB_URI, Atlas inaccesible, base
 *      vacía, cuentas con la contraseña de ejemplo), la petición recibe
 *      503 con el motivo y la siguiente vuelve a intentarlo. No se
 *      siembran datos desde aquí: la carga se hace antes, desde la
 *      computadora, con `npm run importar` (DESPLIEGUE.md).
 *   3. La interfaz NO la sirve esta función: Vercel la entrega como
 *      archivos estáticos desde su red, en la misma dirección, de modo
 *      que la cookie de sesión sigue siendo SameSite=Strict.
 *
 * El manejador recibe la forma de abrir la base como argumento. El punto
 * de entrada desplegado (`backend/src/vercel.ts`) le pasa la conexión a
 * Atlas; la prueba local (`npm run vercel:probar`) le pasa la base en
 * memoria del prototipo. Así se prueba exactamente el código que se
 * publica.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Db } from "mongodb";
import type { Express } from "express";
import { crearApp } from "../http/app";
import { armarContenedor, RelojSistema } from "../../../configuracion/contenedor";
import { leerConfiguracion, ErrorConfiguracion } from "../../../seguridad/configuracion";
import { cuentasConClaveDeEjemplo } from "../../../seguridad/cuentas";
import { aplicarEsquema } from "../../salida/mongo/conexion";

/** Un fallo de arranque que se explica al usuario tal cual (503). */
export class ErrorArranque extends Error {
  constructor(mensaje: string, readonly codigo: string) { super(mensaje); }
}

export interface OpcionesManejador {
  /** Abre la base. Se llama una vez por instancia (y otra si la anterior falló). */
  abrirBase: () => Promise<Db>;
  /** Variables de entorno; por defecto, las del proceso. */
  env?: Record<string, string | undefined>;
  /** Nombre que se muestra como origen en /api/revision. */
  origen?: string;
}

export type Manejador = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/** Fecha de revisión histórica (REVISION_FECHA=AAAA-MM-DD), como en servidor.ts. */
export function leerRevision(env: Record<string, string | undefined>): Date | null {
  const texto = env.REVISION_FECHA?.trim();
  if (!texto) return null;
  const fecha = new Date(`${texto}T12:00:00`);
  if (Number.isNaN(fecha.getTime()))
    throw new ErrorArranque(`REVISION_FECHA no es una fecha válida: «${texto}». Formato AAAA-MM-DD, por ejemplo 2026-06-23.`, "REVISION_FECHA");
  return fecha;
}

async function montar(o: OpcionesManejador): Promise<Express> {
  const env = o.env ?? process.env;
  let config;
  try {
    config = leerConfiguracion(env);
  } catch (e) {
    if (e instanceof ErrorConfiguracion) throw new ErrorArranque(e.message, "CONFIGURACION_INSEGURA");
    throw e;
  }
  const revision = leerRevision(env);

  const db = await o.abrirBase();
  await aplicarEsquema(db);

  // Una base vacía en producción se carga ANTES, desde la computadora:
  // sembrar dentro de una función arriesga su tiempo máximo y crearía
  // cuentas con una contraseña que nadie ha elegido.
  if (await db.collection("recetas").countDocuments() === 0)
    throw new ErrorArranque(
      "La base de datos está vacía. Cárguela desde la computadora con «npm run importar -- ./datos» "
      + "usando la misma MONGODB_URI (DESPLIEGUE.md, paso 3).", "BASE_VACIA");

  if (config.produccion) {
    const expuestas = await cuentasConClaveDeEjemplo(db);
    if (expuestas.length)
      throw new ErrorArranque(
        `${expuestas.length} cuenta(s) conservan la contraseña de ejemplo (${expuestas.join(", ")}). `
        + "Cámbielas con «npm run usuarios -- clave <correo>» o importe con CLAVE_INICIAL definida.", "CLAVE_DE_EJEMPLO");
  }

  const contenedor = armarContenedor(db, new RelojSistema(revision));
  return crearApp(contenedor, {
    // La interfaz la sirve Vercel como archivos estáticos, no la función.
    config: { ...config, frontend: undefined },
    rutasPublicas: (r) => r.get("/revision", (_req, res) => {
      res.json({ revisando: revision ? revision.toISOString() : null, origen: o.origen ?? "MongoDB Atlas" });
    }),
  });
}

export function crearManejador(o: OpcionesManejador): Manejador {
  let lista: Promise<Express> | null = null;

  return async (req, res) => {
    if (!lista) lista = montar(o).catch((e) => { lista = null; throw e; });
    let app: Express;
    try {
      app = await lista;
    } catch (e) {
      const conocido = e instanceof ErrorArranque;
      const mensaje = conocido ? e.message : `No se pudo conectar con la base de datos: ${(e as Error).message}`;
      console.error(`[FoodLoop] arranque fallido: ${mensaje}`);
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({
        error: mensaje,
        codigo: conocido ? e.codigo : "BASE_INACCESIBLE",
      }));
      return;
    }
    await new Promise<void>((fin) => {
      res.on("finish", fin);
      res.on("close", fin);
      app(req as never, res as never);
    });
  };
}
