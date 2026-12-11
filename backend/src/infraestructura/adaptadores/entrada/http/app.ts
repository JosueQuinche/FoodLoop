/**
 * FoodLoop · Aplicación HTTP (Punto 7)
 *
 * Monta, en un solo sitio y en este orden, todo lo que rodea a las rutas
 * de negocio. La usan el servidor de producción (MongoDB) y el servidor
 * en memoria del prototipo, de modo que el control de acceso que se
 * prueba en local es exactamente el que se publica.
 *
 *   1. HTTPS: en producción, una petición por http se redirige a https.
 *   2. Cabeceras de seguridad en toda respuesta (CSP, HSTS, nosniff…).
 *   3. Cuerpo JSON de como mucho 200 kB.
 *   4. Origen: las peticiones que cambian datos solo se aceptan desde la
 *      propia aplicación (o los orígenes declarados). Junto con la cookie
 *      SameSite=Strict, impide que otra web actúe en nombre del usuario.
 *   5. Identificación por sesión firmada (acceso.ts).
 *   6. Rutas públicas: salud, entorno, inicio y cierre de sesión, alta.
 *   7. Todo lo demás de /api exige sesión, y los costos se retiran a los
 *      perfiles que no deben verlos.
 *   8. La interfaz compilada, si se indica su carpeta: así aplicación y
 *      API comparten origen y la cookie no tiene que cruzar dominios.
 */
import express, { Router, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Contenedor } from "../../../configuracion/contenedor";
import type { ConfigSeguridad } from "../../../seguridad/configuracion";
import { crearRutas, manejarErrores } from "./rutas";
import { identificar, exigirSesion, ocultarCostos, rutasDeAcceso } from "./acceso";

export interface OpcionesApp {
  config: ConfigSeguridad;
  /** Rutas públicas propias de quien monta la aplicación (p. ej. /revision). */
  rutasPublicas?: (r: Router) => void;
  /** Se llama tras dar de alta una cuenta (el servidor en memoria la guarda en disco). */
  alCrearCuenta?: () => void;
}

/**
 * Content-Security-Policy: solo se ejecuta código servido por la propia
 * aplicación. Las tipografías vienen de Google Fonts; los estilos en
 * línea los usa React en atributos `style`, y no ejecutan código.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * Cabeceras de seguridad de toda respuesta. Exportadas porque en Vercel
 * la interfaz no la sirve Express sino la red de Vercel, y el
 * empaquetador (`herramientas/vercel/construir.ts`) le pone estas mismas.
 */
export function cabecerasSeguridad(soloHttps: boolean): Record<string, string> {
  return {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    ...(soloHttps ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" } : {}),
  };
}

function cabeceras(cfg: ConfigSeguridad) {
  const todas = Object.entries(cabecerasSeguridad(cfg.soloHttps));
  return (_req: Request, res: Response, next: NextFunction) => {
    for (const [k, v] of todas) res.setHeader(k, v);
    next();
  };
}

/** Origen de la propia aplicación, tal como lo ve el navegador. */
function origenPropio(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function controlarOrigen(cfg: ConfigSeguridad) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) { next(); return; }
    const origen = req.header("origin");
    const permitido = !origen || origen === origenPropio(req) || cfg.origenes.includes(origen)
      || (cfg.origenesLocales && LOCAL.test(origen));
    if (!permitido) {
      res.status(403).json({ error: "Origen no permitido.", codigo: "ORIGEN_NO_PERMITIDO" });
      return;
    }
    // Un formulario de otra web puede enviar text/plain sin preflight;
    // JSON no. Exigirlo cierra esa puerta.
    if (req.method !== "DELETE" && !req.is("application/json")) {
      res.status(415).json({ error: "Se espera un cuerpo JSON.", codigo: "TIPO_NO_ADMITIDO" });
      return;
    }
    next();
  };
}

export function crearApp(c: Contenedor, o: OpcionesApp): express.Express {
  const cfg = o.config;
  const app = express();
  app.disable("x-powered-by");
  // Vercel, Render o cualquier proxy delante termina el TLS: se confía en la
  // primera cabecera X-Forwarded-* para saber si la petición vino por https.
  app.set("trust proxy", 1);

  if (cfg.soloHttps)
    app.use((req, res, next) => {
      // La comprobación de salud la hace el propio proveedor por dentro.
      if (req.secure || req.path === "/api/salud") { next(); return; }
      res.redirect(301, `https://${req.get("host")}${req.originalUrl}`);
    });

  app.use(cabeceras(cfg));
  if (cfg.origenes.length) app.use("/api", cors({ origin: cfg.origenes, credentials: true }));

  const api = Router();
  api.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  api.use(controlarOrigen(cfg));
  api.use(express.json({ limit: "200kb" }));
  api.use(identificar(c, cfg));

  api.get("/salud", (_req, res) => { res.json({ estado: "ok", version: "1.0.0" }); });
  o.rutasPublicas?.(api);
  rutasDeAcceso(api, c, cfg, o.alCrearCuenta);

  api.use(exigirSesion, ocultarCostos, crearRutas(c));
  api.use((_req, res) => { res.status(404).json({ error: "Ruta inexistente.", codigo: "RUTA_NO_ENCONTRADA" }); });
  api.use(manejarErrores);
  app.use("/api", api);

  if (cfg.frontend) {
    const dir = resolve(cfg.frontend);
    if (!existsSync(join(dir, "index.html")))
      throw new Error(`FRONTEND_DIST apunta a ${dir}, pero no hay index.html. Compile antes: npm run build`);
    // Los archivos con huella en el nombre no cambian nunca: caché larga.
    app.use("/assets", express.static(join(dir, "assets"), { immutable: true, maxAge: "365d", index: false }));
    app.use(express.static(dir, { index: false, maxAge: "1h" }));
    // Aplicación de una sola página: cualquier otra ruta devuelve el index.
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(join(dir, "index.html"));
    });
  }
  return app;
}
