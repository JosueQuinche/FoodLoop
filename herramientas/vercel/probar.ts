/**
 * FoodLoop · Punto 7 · Prueba local del despliegue en Vercel
 *
 *     npm run vercel:probar
 *
 * Comprueba, sin cuenta de Vercel ni de Atlas, que lo que `npm run
 * vercel-build` produce funcionará al publicarse:
 *
 *   1. Construye `.vercel/output/` (como Vercel en cada despliegue).
 *   2. Empaqueta un punto de entrada de prueba con las MISMAS opciones
 *      que la función real; solo cambia la base (memoria en vez de Atlas).
 *   3. Levanta un enrutador que interpreta el `config.json` generado
 *      (cabeceras, /api → función, archivos, aplicación de una página) y
 *      añade X-Forwarded-Proto: https, como hace Vercel.
 *   4. Recorre la aplicación en modo producción: interfaz, cabeceras de
 *      seguridad, rutas protegidas, inicio y cierre de sesión, panel,
 *      recomendaciones, plan del día y laboratorio.
 *   5. Comprueba que una configuración insegura NO se atiende: sin clave
 *      de sesión, base vacía, cuentas con la contraseña de ejemplo y,
 *      con la función REAL empaquetada, sin MONGODB_URI o con Atlas
 *      inaccesible.
 *
 * Escribe evidencias/1-requerimientos/seguridad/vercel.txt. Lo que esta
 * prueba no puede cubrir —el certificado, el dominio y Atlas reales— lo
 * comprueba `npm run despliegue:verificar -- https://…` tras publicar.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { construir, empaquetar } from "./construir";
import type { Manejador } from "../../backend/src/infraestructura/adaptadores/entrada/vercel/manejador";

const RAIZ = path.resolve(import.meta.dirname, "../..");
const SALIDA = path.join(RAIZ, ".vercel/output");
const DATOS = path.join(RAIZ, "datos");
const CLAVE = "clave-de-prueba-larga-2026";
const SECRETO = "s".repeat(48);
const ENV_PROD = { NODE_ENV: "production", SESION_SECRETO: SECRETO, REGISTRO: "cerrado", REVISION_FECHA: "2026-06-23" };

const lineas: string[] = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };
const tit = (s: string) => { decir(`\n  ${s}`); decir("  " + "─".repeat(76)); };
let hechas = 0, fallos = 0;
const comprobar = (que: string, ok: boolean, detalle = "") => {
  hechas++; if (!ok) fallos++;
  decir(`  ${ok ? "✓" : "✗"} ${que}${!ok && detalle ? `\n      ${detalle}` : ""}`);
};

// ---------------------------------------------------------------------
// Enrutador que interpreta config.json como lo hace Vercel
// ---------------------------------------------------------------------
interface Ruta { src?: string; dest?: string; headers?: Record<string, string>; continue?: boolean; handle?: string }
const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json", ".txt": "text/plain",
};

function enrutador(rutas: Ruta[], estaticos: string, funcion: () => Manejador) {
  return http.createServer(async (req, res) => {
    const ruta = new URL(req.url ?? "/", "http://x").pathname;
    const cab: Record<string, string> = {};
    const servir = (archivo: string) => {
      for (const [k, v] of Object.entries(cab)) res.setHeader(k, v);
      res.setHeader("Content-Type", TIPOS[path.extname(archivo)] ?? "application/octet-stream");
      res.end(fs.readFileSync(archivo));
    };
    for (const r of rutas) {
      if (r.handle === "filesystem") {
        const f = path.join(estaticos, decodeURIComponent(ruta));
        if (f.startsWith(estaticos) && fs.existsSync(f) && fs.statSync(f).isFile()) return servir(f);
        continue;
      }
      if (!r.src || !new RegExp(r.src).test(ruta)) continue;
      Object.assign(cab, r.headers ?? {});
      if (r.continue) continue;
      if (r.dest === "/api") {
        req.headers["x-forwarded-proto"] = "https";
        for (const [k, v] of Object.entries(cab)) res.setHeader(k, v);
        return funcion()(req, res);
      }
      if (r.dest) return servir(path.join(estaticos, r.dest));
    }
    res.statusCode = 404; res.end("no encontrado");
  });
}

async function levantar(rutas: Ruta[], funcion: () => Manejador): Promise<{ url: string; cerrar: () => void }> {
  const srv = enrutador(rutas, path.join(SALIDA, "static"), funcion);
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const { port } = srv.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, cerrar: () => srv.close() };
}

const json = async (r: Response) => r.json().catch(() => null) as Promise<any>;

async function principal() {
  decir("\n  FOODLOOP · PUNTO 7 · PRUEBA LOCAL DEL DESPLIEGUE EN VERCEL");
  decir("  " + "═".repeat(76));
  decir(`  ${new Date().toISOString()} · Node ${process.version}`);

  tit("1 · CONSTRUCCIÓN (.vercel/output, Build Output API v3)");
  const compilar = process.argv.includes("--compilar") || !fs.existsSync(path.join(RAIZ, "frontend/dist/index.html"));
  const t0 = Date.now();
  const { kb } = await construir({ compilar, silencio: true });
  const cfgFun = JSON.parse(fs.readFileSync(path.join(SALIDA, "functions/api.func/.vc-config.json"), "utf8"));
  const config = JSON.parse(fs.readFileSync(path.join(SALIDA, "config.json"), "utf8"));
  comprobar(`construcción en ${((Date.now() - t0) / 1000).toFixed(1)} s · función de ${kb} kB`, kb > 0 && kb < 50_000);
  comprobar(`función: ${cfgFun.runtime}, NODE_ENV=${cfgFun.environment?.NODE_ENV}, handler ${cfgFun.handler}`,
    /^nodejs\d+\.x$/.test(cfgFun.runtime) && cfgFun.environment?.NODE_ENV === "production"
    && fs.existsSync(path.join(SALIDA, "functions/api.func", cfgFun.handler)));
  comprobar("interfaz estática con index.html y recursos", fs.existsSync(path.join(SALIDA, "static/index.html"))
    && fs.readdirSync(path.join(SALIDA, "static/assets")).length > 0);
  const empaquetado = fs.readFileSync(path.join(SALIDA, "functions/api.func/index.mjs"), "utf8");
  comprobar("la función no contiene secretos (.env, cadenas mongodb+srv con contraseña)",
    !/mongodb\+srv:\/\/[^"'\s:]+:[^"'\s@]+@/.test(empaquetado) && !fs.existsSync(path.join(SALIDA, "static/.env")));

  // La función de prueba, empaquetada igual que la real
  const dirPrueba = fs.mkdtempSync(path.join(os.tmpdir(), "foodloop-vercel-"));
  await empaquetar(path.join(RAIZ, "herramientas/vercel/entrada-prueba.ts"), path.join(dirPrueba, "index.mjs"));
  fs.writeFileSync(path.join(dirPrueba, "package.json"), '{"type":"module"}');
  const prueba = await import(pathToFileURL(path.join(dirPrueba, "index.mjs")).href);

  tit("2 · LA APLICACIÓN PUBLICADA (modo producción, datos del centro)");
  const db = await prueba.prepararBase({ env: ENV_PROD, datos: DATOS, claveInicial: CLAVE });
  const manejador: Manejador = prueba.manejadorDePrueba(db, ENV_PROD);
  const s = await levantar(config.routes, () => manejador);
  try {
    const pag = await fetch(`${s.url}/`);
    const html = await pag.text();
    comprobar(`la interfaz se sirve en la misma dirección (${pag.status})`, pag.ok && html.includes('id="root"'));
    comprobar("la interfaz lleva CSP, HSTS, nosniff y X-Frame-Options",
      (pag.headers.get("content-security-policy") ?? "").includes("script-src 'self'")
      && /max-age=\d{7,}/.test(pag.headers.get("strict-transport-security") ?? "")
      && pag.headers.get("x-content-type-options") === "nosniff" && pag.headers.get("x-frame-options") === "DENY");
    const recurso = fs.readdirSync(path.join(SALIDA, "static/assets")).find((f) => f.endsWith(".js"))!;
    const a = await fetch(`${s.url}/assets/${recurso}`);
    comprobar("los recursos con huella se guardan un año en caché", a.ok && /immutable/.test(a.headers.get("cache-control") ?? ""));
    const spa = await fetch(`${s.url}/laboratorio`);
    comprobar("una ruta de la aplicación (/laboratorio) devuelve la interfaz", spa.ok && (await spa.text()).includes('id="root"'));

    const salud = await fetch(`${s.url}/api/salud`);
    comprobar(`/api/salud responde a través de la función (${salud.status})`, salud.ok && (await json(salud))?.estado === "ok");
    comprobar("la API no se guarda en caché y lleva sus cabeceras", salud.headers.get("cache-control") === "no-store"
      && (salud.headers.get("content-security-policy") ?? "").includes("default-src 'self'") && !salud.headers.get("x-powered-by"));
    const ent = await json(await fetch(`${s.url}/api/entorno`));
    comprobar(`modo producción · registro ${ent?.registro} · sesión de ${ent?.sesionHoras} h`, ent?.produccion === true && ent?.registro === "cerrado");
    const rev = await json(await fetch(`${s.url}/api/revision`));
    comprobar(`REVISION_FECHA sitúa la aplicación en ${String(rev?.revisando).slice(0, 10)}`, String(rev?.revisando).startsWith("2026-06-23"));

    const rutas = ["/api/operacion", "/api/estadisticas", "/api/lotes", "/api/maestros", "/api/procedencia", "/api/historial"];
    const abiertas: string[] = [];
    for (const r of rutas) {
      const x = await fetch(s.url + r, { headers: { "X-Rol": "chef", "X-Usuario": "intruso" } });
      if (x.status !== 401) abiertas.push(`${r} → ${x.status}`);
    }
    comprobar(`sin sesión, ${rutas.length} rutas de datos → 401 (aun enviando X-Rol: chef)`, !abiertas.length, abiertas.join(", "));
    const otro = await fetch(`${s.url}/api/decisiones`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://atacante.example" }, body: "{}" });
    comprobar(`una escritura desde otro origen se rechaza (${otro.status})`, otro.status === 403);
    const demo = await fetch(`${s.url}/api/sesion`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ correo: "m.calderon@cateringandes.ec", clave: "foodloop2026" }) });
    comprobar(`la contraseña de ejemplo no abre la cuenta del chef (${demo.status})`, demo.status === 401);

    const ini = await fetch(`${s.url}/api/sesion`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ correo: "m.calderon@cateringandes.ec", clave: CLAVE }) });
    const sc = ini.headers.get("set-cookie") ?? "";
    comprobar(`inicio de sesión con CLAVE_INICIAL (${ini.status})`, ini.ok);
    comprobar("cookie HttpOnly, Secure y SameSite=Strict", /HttpOnly/i.test(sc) && /Secure/i.test(sc) && /SameSite=Strict/i.test(sc));
    const cookie = { Cookie: sc.split(";")[0] };
    const op = await fetch(`${s.url}/api/operacion`, { headers: cookie });
    comprobar(`panel del turno (${op.status})`, op.ok);
    const lotes = await json(await fetch(`${s.url}/api/lotes`, { headers: cookie }));
    comprobar(`lotes pendientes: ${Array.isArray(lotes) ? lotes.length : "?"}`, Array.isArray(lotes) && lotes.length > 0);
    const primero = Array.isArray(lotes) ? lotes.find((l: any) => l.lote?.aptoReproceso) ?? lotes[0] : null;
    const rec = await fetch(`${s.url}/api/lotes/${primero?.lote?.id}/recomendaciones`, { headers: cookie });
    comprobar(`recomendaciones del lote ${primero?.lote?.codigo} (${rec.status})`, rec.ok);
    const t1 = Date.now();
    const plan = await fetch(`${s.url}/api/plan`, { method: "POST", headers: { ...cookie, "Content-Type": "application/json" }, body: JSON.stringify({}) });
    comprobar(`plan del día por programación entera (${plan.status}, ${Date.now() - t1} ms)`, plan.ok);
    const caso = await fetch(`${s.url}/api/laboratorio/caso`, { headers: cookie });
    comprobar(`caso del laboratorio (${caso.status})`, caso.ok);
    const nada = await fetch(`${s.url}/api/no-existe`, { headers: cookie });
    comprobar(`ruta inexistente de la API → 404 en JSON, no la interfaz (${nada.status})`, nada.status === 404 && /json/.test(nada.headers.get("content-type") ?? ""));
    const fuera = await fetch(`${s.url}/api/sesion`, { method: "DELETE", headers: cookie });
    const tras = await fetch(`${s.url}/api/operacion`, { headers: cookie });
    comprobar(`cerrar sesión (${fuera.status}) invalida el token al instante (${tras.status})`, fuera.status === 204 && tras.status === 401);
  } finally { s.cerrar(); }

  tit("3 · UNA CONFIGURACIÓN INSEGURA NO SE ATIENDE (503 con el motivo)");
  const caso503 = async (que: string, m: Manejador, codigo: string) => {
    const x = await levantar(config.routes, () => m);
    try {
      const r = await fetch(`${x.url}/api/salud`);
      const b = await json(r);
      comprobar(`${que} → ${r.status} ${b?.codigo ?? ""}`, r.status === 503 && b?.codigo === codigo, JSON.stringify(b));
      const p = await fetch(`${x.url}/`);
      comprobar("   … y la interfaz sigue cargando para mostrar el aviso", p.ok);
    } finally { x.cerrar(); }
  };
  await caso503("sin SESION_SECRETO en producción", prueba.manejadorDePrueba(db, { NODE_ENV: "production" }), "CONFIGURACION_INSEGURA");
  await caso503("REGISTRO=abierto en producción", prueba.manejadorDePrueba(db, { ...ENV_PROD, REGISTRO: "abierto" }), "CONFIGURACION_INSEGURA");
  const vacia = await prueba.prepararBase({ env: ENV_PROD });
  await caso503("base de datos vacía (sin importar)", prueba.manejadorDePrueba(vacia, ENV_PROD), "BASE_VACIA");
  const ejemplo = await prueba.prepararBase({ env: ENV_PROD, datos: DATOS });
  await caso503("cuentas con la contraseña de ejemplo", prueba.manejadorDePrueba(ejemplo, ENV_PROD), "CLAVE_DE_EJEMPLO");

  tit("4 · LA FUNCIÓN REAL (.vercel/output/functions/api.func/index.mjs)");
  const antes = { ...process.env };
  Object.assign(process.env, ENV_PROD);
  delete process.env.MONGODB_URI;
  const real = (await import(pathToFileURL(path.join(SALIDA, "functions/api.func/index.mjs")).href)).default as Manejador;
  await caso503("sin MONGODB_URI", real, "SIN_MONGODB_URI");
  process.env.MONGODB_URI = "mongodb://127.0.0.1:9/?serverSelectionTimeoutMS=1500";
  await caso503("Atlas inaccesible", real, "BASE_INACCESIBLE");
  process.env = antes;

  fs.rmSync(dirPrueba, { recursive: true, force: true });
  decir("\n  " + "═".repeat(76));
  decir(`  ${hechas} comprobaciones · ${fallos === 0 ? "todas pasan · listo para publicar en Vercel" : `${fallos} FALLAN`}`);
  decir("  Tras publicar: npm run despliegue:verificar -- https://<su-dirección>\n");
  fs.mkdirSync(path.join(RAIZ, "evidencias/1-requerimientos/seguridad"), { recursive: true });
  fs.writeFileSync(path.join(RAIZ, "evidencias/1-requerimientos/seguridad/vercel.txt"), lineas.join("\n") + "\n");
  process.exit(fallos === 0 ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
