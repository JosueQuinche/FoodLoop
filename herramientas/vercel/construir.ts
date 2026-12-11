/**
 * FoodLoop · Construcción para Vercel (Punto 7)
 *
 *     npm run vercel-build        (lo ejecuta Vercel en cada despliegue)
 *
 * Produce `.vercel/output/` en el formato «Build Output API v3» de
 * Vercel. Cuando el comando de construcción deja esa carpeta, Vercel la
 * publica tal cual, sin adivinar nada sobre el proyecto:
 *
 *   .vercel/output/
 *     config.json              rutas y cabeceras
 *     static/                  la interfaz compilada (Vite)
 *     functions/api.func/      la API: un solo archivo con dominio,
 *       index.mjs              backend y dependencias, empaquetado con esbuild
 *       .vc-config.json        entorno de ejecución (Node 22, producción)
 *
 * Rutas, en este orden:
 *   1. /assets/*  → caché de un año (los nombres llevan huella).
 *   2. Todo lo que no es /api recibe las MISMAS cabeceras de seguridad
 *      que la API (CSP, HSTS, nosniff…), tomadas de `cabecerasSeguridad`.
 *   3. /api y /api/*  → la función.
 *   4. Archivos estáticos existentes.
 *   5. Cualquier otra ruta → index.html (aplicación de una sola página).
 *
 * Antes de empaquetar se ejecuta `npm run build`: la regla de
 * arquitectura, la comprobación de tipos del backend y la compilación de
 * la interfaz. Si algo de eso falla, no se publica.
 *
 *     npm run vercel-build -- --sin-compilar   reutiliza frontend/dist (pruebas)
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { cabecerasSeguridad } from "../../backend/src/infraestructura/adaptadores/entrada/http/app";

const RAIZ = path.resolve(import.meta.dirname, "../..");
const SALIDA = path.join(RAIZ, ".vercel/output");
const FUNCION = path.join(SALIDA, "functions/api.func");
const RUNTIME = process.env.FOODLOOP_VERCEL_RUNTIME ?? "nodejs22.x";

/**
 * Dependencias opcionales del controlador de MongoDB (Kerberos, compresión,
 * cifrado en cliente, credenciales de AWS…). El controlador las pide
 * dentro de un try/catch y sigue sin ellas; FoodLoop no usa ninguna.
 */
const OPCIONALES_MONGO = [
  "kerberos", "@mongodb-js/zstd", "@aws-sdk/credential-providers", "gcp-metadata",
  "snappy", "socks", "aws4", "mongodb-client-encryption", "@napi-rs/snappy-*",
];

/**
 * Empaqueta un punto de entrada como lo necesita la función de Vercel.
 * Lo usan la construcción real y la prueba local (`npm run vercel:probar`),
 * para que lo que se prueba esté empaquetado exactamente igual.
 */
export function empaquetar(entrada: string, salida: string) {
  return build({
    entryPoints: [entrada],
    outfile: salida,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: OPCIONALES_MONGO,
    // Express y el controlador de MongoDB son CommonJS y usan `require`
    // para los módulos de Node; en un paquete ESM hay que proporcionarlo.
    banner: { js: "import { createRequire as __fl_cr } from 'node:module'; const require = __fl_cr(import.meta.url);" },
    legalComments: "none",
    logLevel: "error",
    metafile: true,
  });
}

export async function construir(o: { compilar?: boolean; silencio?: boolean } = {}) {
  const decir = (s: string) => { if (!o.silencio) console.log(s); };
  if (o.compilar !== false) {
    decir("\n  1 · Arquitectura, tipos e interfaz (npm run build)");
    execSync("npm run build", { cwd: RAIZ, stdio: o.silencio ? "pipe" : "inherit" });
  }
  const dist = path.join(RAIZ, "frontend/dist");
  if (!fs.existsSync(path.join(dist, "index.html")))
    throw new Error("No existe frontend/dist/index.html. Ejecute npm run build.");

  fs.rmSync(SALIDA, { recursive: true, force: true });
  fs.mkdirSync(FUNCION, { recursive: true });

  decir("  2 · Interfaz → .vercel/output/static");
  fs.cpSync(dist, path.join(SALIDA, "static"), { recursive: true });

  decir("  3 · API → .vercel/output/functions/api.func (esbuild)");
  const r = await empaquetar(path.join(RAIZ, "backend/src/vercel.ts"), path.join(FUNCION, "index.mjs"));
  fs.writeFileSync(path.join(FUNCION, "package.json"), JSON.stringify({ type: "module" }, null, 2));
  fs.writeFileSync(path.join(FUNCION, ".vc-config.json"), JSON.stringify({
    runtime: RUNTIME,
    handler: "index.mjs",
    launcherType: "Nodejs",
    // Sin los ayudantes de Vercel: Express lee el cuerpo él mismo.
    shouldAddHelpers: false,
    maxDuration: 60,
    environment: { NODE_ENV: "production" },
  }, null, 2));

  const seguridad = cabecerasSeguridad(true);
  const config = {
    version: 3,
    routes: [
      { src: "^/assets/(.*)$", headers: { "Cache-Control": "public, max-age=31536000, immutable" }, continue: true },
      { src: "^/(?!api(?:/|$)).*$", headers: seguridad, continue: true },
      { src: "^/api(?:/.*)?$", dest: "/api" },
      { handle: "filesystem" },
      { src: "^/.*$", dest: "/index.html", headers: { "Cache-Control": "no-cache" } },
    ],
  };
  fs.writeFileSync(path.join(SALIDA, "config.json"), JSON.stringify(config, null, 2));

  const kb = (fs.statSync(path.join(FUNCION, "index.mjs")).size / 1024).toFixed(0);
  const estaticos = fs.readdirSync(path.join(SALIDA, "static"), { recursive: true }).length;
  decir(`\n  Listo: función de ${kb} kB (${Object.keys(r.metafile!.inputs).length} módulos), ${estaticos} archivos estáticos, runtime ${RUNTIME}.`);
  return { salida: SALIDA, kb: Number(kb) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  construir({ compilar: !process.argv.includes("--sin-compilar") }).catch((e) => {
    console.error("\n  No se pudo construir para Vercel:", e.message ?? e);
    process.exit(1);
  });
}
