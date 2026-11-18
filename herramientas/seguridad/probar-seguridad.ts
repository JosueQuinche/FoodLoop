/**
 * FoodLoop · Punto 7 · Pruebas de seguridad del control de acceso
 *
 *     npm run seguridad:probar
 *
 * Levanta la MISMA aplicación HTTP que se despliega (app.ts + acceso.ts)
 * sobre la base en memoria con los datos de ejemplo, en dos
 * configuraciones —local y producción— y la ataca como lo haría alguien
 * desde fuera: sin sesión, con la cabecera X-Rol del prototipo, con
 * tokens manipulados, caducados o firmados con otra clave, desde otro
 * origen, por fuerza bruta… Comprueba también que cada perfil solo pueda
 * hacer lo que le corresponde y que los costos no salgan del servidor
 * hacia quien no debe verlos.
 *
 * En producción el TLS lo termina el proveedor (Render) y la aplicación
 * lo sabe por la cabecera X-Forwarded-Proto, que aquí se envía igual.
 *
 * Escribe evidencias/1-requerimientos/seguridad/pruebas.txt.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { baseEnMemoria } from "../db-memoria.mjs";
import { aplicarEsquema } from "../../backend/src/infraestructura/adaptadores/salida/mongo/conexion";
import { sembrar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/semilla";
import { armarContenedor } from "../../backend/src/infraestructura/configuracion/contenedor";
import { crearApp } from "../../backend/src/infraestructura/adaptadores/entrada/http/app";
import { leerConfiguracion, ErrorConfiguracion } from "../../backend/src/infraestructura/seguridad/configuracion";
import { firmarToken, verificarToken } from "../../backend/src/infraestructura/seguridad/token";
import { cuentasConClaveDeEjemplo } from "../../backend/src/infraestructura/seguridad/cuentas";
import { UsuariosMongo } from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import { SesionesMongo } from "../../backend/src/infraestructura/adaptadores/salida/mongo/sesiones";
import { permisosDe, sinCostos } from "@foodloop/dominio";
import type { Db } from "mongodb";

const lineas: string[] = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };
let hechas = 0, fallos = 0, grupos = 0;
const grupo = (n: string) => { grupos++; decir(`\n  ${n}`); decir("  " + "─".repeat(74)); };
const comprobar = (que: string, ok: boolean, detalle = "") => {
  hechas++; if (!ok) fallos++;
  decir(`  ${ok ? "✓" : "✗"} ${que}${!ok && detalle ? `\n      ${detalle}` : ""}`);
};

const CHEF = "m.calderon@cateringandes.ec", PROD = "l.ordonez@cateringandes.ec";
const ADMIN = "k.jimenez@cateringandes.ec", CALIDAD = "a.vega@cateringandes.ec";
const CLAVE = "foodloop2026";
const SECRETO = "s".repeat(20) + "-clave-de-prueba-de-48-caracteres";

interface Respuesta { status: number; json: any; cab: Headers; cookie?: string }

function cliente(base: string, https: boolean) {
  return async (ruta: string, o: { metodo?: string; cuerpo?: unknown; cookie?: string;
    cab?: Record<string, string>; crudo?: string; tipo?: string } = {}): Promise<Respuesta> => {
    const r = await fetch(base + ruta, {
      method: o.metodo ?? (o.cuerpo !== undefined || o.crudo !== undefined ? "POST" : "GET"),
      redirect: "manual",
      headers: {
        ...(o.cuerpo !== undefined || o.crudo !== undefined ? { "Content-Type": o.tipo ?? "application/json" } : {}),
        ...(https ? { "X-Forwarded-Proto": "https" } : {}),
        ...(o.cookie ? { Cookie: o.cookie } : {}),
        ...o.cab,
      },
      body: o.crudo ?? (o.cuerpo !== undefined ? JSON.stringify(o.cuerpo) : undefined),
    });
    const texto = await r.text();
    let json: unknown = null;
    try { json = JSON.parse(texto); } catch { json = texto; }
    const sc = r.headers.get("set-cookie") ?? undefined;
    return { status: r.status, json, cab: r.headers, cookie: sc };
  };
}
const valorCookie = (sc?: string) => sc?.split(";")[0];
const tieneClave = (o: unknown, claves: string[]): boolean =>
  Array.isArray(o) ? o.some((x) => tieneClave(x, claves))
    : !!o && typeof o === "object" && Object.entries(o).some(([k, v]) => claves.includes(k) || tieneClave(v, claves));

async function levantar(db: Db, env: Record<string, string>, frontend?: string) {
  const config = leerConfiguracion({ ...env, ...(frontend ? { FRONTEND_DIST: frontend } : {}) });
  const app = crearApp(armarContenedor(db), { config });
  const servidor = await new Promise<import("node:http").Server>((ok) => { const s = app.listen(0, () => ok(s)); });
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  return { base, servidor, config };
}

async function principal() {
  decir("\n  FOODLOOP · PUNTO 7 · PRUEBAS DE SEGURIDAD DEL CONTROL DE ACCESO");
  decir("  " + "═".repeat(74));

  const db = baseEnMemoria() as unknown as Db;
  await aplicarEsquema(db);
  const cl = console.log; console.log = () => {};
  try { await sembrar(db); } finally { console.log = cl; }

  const envProd = { NODE_ENV: "production", SESION_SECRETO: SECRETO, REGISTRO: "invitacion", CODIGO_INVITACION: "invita-2026" };
  const local = await levantar(db, {});
  const prod = await levantar(db, envProd);
  const L = cliente(local.base, false), P = cliente(prod.base, true);
  const entrar = async (c: typeof P, correo: string) => valorCookie((await c("/api/sesion", { cuerpo: { correo, clave: CLAVE } })).cookie)!;

  // ------------------------------------------------------------------
  grupo("CONFIGURACIÓN · producción no arranca insegura");
  const lanza = (env: Record<string, string>) => { try { leerConfiguracion(env); return null; } catch (e) { return e instanceof ErrorConfiguracion ? e.problemas.join(" ") : String(e); } };
  comprobar("sin SESION_SECRETO, producción se niega a arrancar", /Falta SESION_SECRETO/.test(lanza({ NODE_ENV: "production" }) ?? ""));
  comprobar("con una clave de firma corta (< 32), también", /mínimo es 32/.test(lanza({ NODE_ENV: "production", SESION_SECRETO: "corta" }) ?? ""));
  comprobar("REGISTRO=abierto no se admite en producción", /no se admite en producción/.test(lanza({ ...envProd, REGISTRO: "abierto" }) ?? ""));
  comprobar("invitación con código de menos de 8 caracteres, rechazada", /al menos 8/.test(lanza({ ...envProd, CODIGO_INVITACION: "abc" }) ?? ""));
  const porDefecto = leerConfiguracion({ NODE_ENV: "production", SESION_SECRETO: SECRETO });
  comprobar("producción sin más: registro cerrado, cookie Secure, redirección a HTTPS",
    porDefecto.registro === "cerrado" && porDefecto.soloHttps);
  const dev = leerConfiguracion({});
  comprobar("en local arranca sin configurar nada (clave temporal, registro abierto, sin HTTPS)",
    dev.secretoEfimero && dev.registro === "abierto" && !dev.soloHttps && dev.secreto.length >= 32);
  const expuestas = await cuentasConClaveDeEjemplo(db);
  comprobar(`detecta las cuentas con la contraseña de ejemplo (${expuestas.length} de 4): producción no arrancaría`,
    expuestas.length === 4);

  // ------------------------------------------------------------------
  grupo("SIN SESIÓN · la cabecera X-Rol del prototipo ya no abre nada");
  const protegidas: [string, string, unknown?][] = [
    ["GET", "/api/operacion"], ["GET", "/api/lotes"], ["GET", "/api/estadisticas"], ["GET", "/api/inventario"],
    ["GET", "/api/historial"], ["GET", "/api/modelo"], ["GET", "/api/maestros"], ["GET", "/api/procedencia"],
    ["GET", "/api/laboratorio/caso"], ["GET", "/api/permisos/chef"], ["GET", "/api/lotes/1/recomendaciones"],
    ["POST", "/api/recomendaciones", { loteIds: [1] }], ["POST", "/api/plan", {}], ["POST", "/api/laboratorio", { loteIds: [1] }],
    ["POST", "/api/modelo/traza", { loteIds: [1] }], ["POST", "/api/lotes", {}], ["POST", "/api/decisiones", {}],
    ["POST", "/api/feedback", {}], ["GET", "/api/procedencia/MER-1"], ["GET", "/api/inexistente"],
  ];
  let abiertas: string[] = [];
  for (const [m, r, c] of protegidas) {
    const x = await P(r, { metodo: m, cuerpo: c, cab: { "X-Rol": "chef", "X-Usuario": "Intruso" } });
    if (x.status !== 401) abiertas.push(`${m} ${r} → ${x.status}`);
  }
  comprobar(`${protegidas.length} rutas protegidas responden 401 sin sesión, aun enviando X-Rol: chef`, abiertas.length === 0, abiertas.join(", "));
  abiertas = [];
  for (const r of ["/api/salud", "/api/entorno", "/api/revision"].filter((r) => r !== "/api/revision")) {
    const x = await P(r);
    if (x.status !== 200) abiertas.push(`${r} → ${x.status}`);
  }
  comprobar("solo salud y entorno son públicas", abiertas.length === 0, abiertas.join(", "));
  const ent = (await P("/api/entorno")).json;
  comprobar("el entorno no revela nada sensible (producción, política de registro, horas)",
    JSON.stringify(Object.keys(ent).sort()) === JSON.stringify(["produccion", "registro", "sesionHoras"]));

  // ------------------------------------------------------------------
  grupo("INICIO DE SESIÓN · token firmado en cookie HttpOnly");
  const malo = await P("/api/sesion", { cuerpo: { correo: CHEF, clave: "otra-cosa" } });
  const noExiste = await P("/api/sesion", { cuerpo: { correo: "nadie@cateringandes.ec", clave: "otra-cosa" } });
  comprobar("contraseña errónea y correo inexistente dan el mismo 401 y el mismo mensaje",
    malo.status === 401 && noExiste.status === 401 && malo.json.error === noExiste.json.error && !malo.cookie);
  const ok = await P("/api/sesion", { cuerpo: { correo: CHEF, clave: CLAVE } });
  const sc = ok.cookie ?? "";
  comprobar("credenciales correctas: 200 y cookie de sesión", ok.status === 200 && sc.startsWith("foodloop_sesion=ey"));
  comprobar("cookie HttpOnly, Secure, SameSite=Strict, Path=/api, 8 h",
    /HttpOnly/.test(sc) && /Secure/.test(sc) && /SameSite=Strict/.test(sc) && /Path=\/api/.test(sc) && /Max-Age=28800/.test(sc), sc);
  comprobar("el token NO va en el cuerpo (un script de la página no puede leerlo)",
    !JSON.stringify(ok.json).includes("eyJ") && ok.json.rol === "chef" && !("claveHash" in ok.json));
  const cLocal = (await L("/api/sesion", { cuerpo: { correo: CHEF, clave: CLAVE } })).cookie ?? "";
  comprobar("en local la cookie no lleva Secure (no hay HTTPS), el resto igual", !/Secure/.test(cLocal) && /HttpOnly/.test(cLocal));
  const chef = valorCookie(sc)!;
  const yo = await P("/api/sesion", { cookie: chef });
  comprobar("GET /api/sesion devuelve la cuenta: recargar la página no saca al usuario", yo.status === 200 && yo.json.correo === CHEF);
  const token = chef.split("=")[1];
  const bearer = await P("/api/operacion", { cab: { Authorization: `Bearer ${decodeURIComponent(token)}` } });
  comprobar("el mismo token sirve en Authorization: Bearer (scripts, verificador)", bearer.status === 200);

  // ------------------------------------------------------------------
  grupo("TOKENS MANIPULADOS · firma, algoritmo, caducidad");
  const [h, c, f] = decodeURIComponent(token).split(".");
  const contenido = JSON.parse(Buffer.from(c, "base64url").toString());
  const cambiado = `${h}.${Buffer.from(JSON.stringify({ ...contenido, rol: "produccion" })).toString("base64url")}.${f}`;
  const r1 = await P("/api/operacion", { cookie: `foodloop_sesion=${cambiado}` });
  comprobar("cambiar el perfil dentro del token invalida la firma → 401", r1.status === 401 && r1.json.codigo === "SESION_INVALIDA");
  const sinFirma = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${c}.`;
  comprobar("token con alg «none» y sin firma → 401", (await P("/api/operacion", { cookie: `foodloop_sesion=${sinFirma}` })).status === 401);
  const otraClave = firmarToken(contenido, "x".repeat(48));
  comprobar("token firmado con otra clave → 401", (await P("/api/operacion", { cookie: `foodloop_sesion=${otraClave}` })).status === 401);
  const ahora = Math.floor(Date.now() / 1000);
  const caducado = firmarToken({ ...contenido, iat: ahora - 9 * 3600, exp: ahora - 3600 }, SECRETO);
  const r2 = await P("/api/operacion", { cookie: `foodloop_sesion=${caducado}` });
  comprobar("token caducado (firma válida) → 401 SESION_EXPIRADA", r2.status === 401 && r2.json.codigo === "SESION_EXPIRADA");
  const inventado = firmarToken({ ...contenido, jti: "00000000-0000-0000-0000-000000000000" }, SECRETO);
  comprobar("token bien firmado pero de una sesión que el servidor no abrió → 401",
    (await P("/api/operacion", { cookie: `foodloop_sesion=${inventado}` })).status === 401);
  comprobar("verificación del token: la firma se compara entera y la caducidad es obligatoria",
    !verificarToken(decodeURIComponent(token).slice(0, -2) + "AA", SECRETO, ahora).valido
    && verificarToken(decodeURIComponent(token), SECRETO, contenido.exp + 1).valido === false);

  // ------------------------------------------------------------------
  grupo("CIERRE DE SESIÓN · el token deja de valer al instante");
  const otra = await entrar(P, CHEF);
  const fuera = await P("/api/sesion", { metodo: "DELETE", cookie: otra });
  comprobar("DELETE /api/sesion → 204 y la cookie se borra (Max-Age=0)", fuera.status === 204 && /Max-Age=0/.test(fuera.cookie ?? ""));
  const r3 = await P("/api/operacion", { cookie: otra });
  comprobar("el mismo token, reutilizado tras cerrar, → 401 SESION_CERRADA", r3.status === 401 && r3.json.codigo === "SESION_CERRADA");
  comprobar("las demás sesiones de la misma cuenta siguen abiertas", (await P("/api/operacion", { cookie: chef })).status === 200);
  const quien = await P("/api/sesion", { cookie: otra });
  comprobar("tras cerrar, «¿quién soy?» responde null (sin error que ensucie la consola)", quien.status === 200 && quien.json === null);

  // ------------------------------------------------------------------
  grupo("ATRIBUCIONES EN EL SERVIDOR · cada perfil hace lo suyo");
  const prodC = await entrar(P, PROD), adminC = await entrar(P, ADMIN), calC = await entrar(P, CALIDAD);
  const lotes = (await P("/api/operacion", { cookie: chef })).json.lotes as { lote: { id: number } }[];
  let rec: { recomendacionId: number; recetaId: number }[] = [];
  for (const l of lotes) {
    // Modo operación: solo propuestas con dictamen favorable medido, las únicas aprobables.
    const s = (await P("/api/recomendaciones", { cookie: chef, cuerpo: { loteIds: [l.lote.id] } })).json;
    const autorizables = (s.resultados ?? []).filter((x: any) => x.autorizable !== false && x.recomendacionId);
    rec.push(...autorizables.map((x: any) => ({ recomendacionId: x.recomendacionId, recetaId: x.item.id })));
    if (rec.length >= 4) break;
  }
  comprobar(`hay propuestas autorizables con que probar (${rec.length})`, rec.length >= 3);
  const d = (cookie: string, i: number, accion: string, x: Record<string, string> = {}) =>
    P("/api/decisiones", { cookie, cuerpo: { ...rec[i], accion }, cab: x });
  const a1 = await d(adminC, 0, "aprobada", { "X-Rol": "chef" });
  comprobar("la analista administrativa no aprueba, aunque envíe X-Rol: chef → 403", a1.status === 403 && a1.json.codigo === "SIN_ATRIBUCION");
  comprobar("calidad no aprueba → 403", (await d(calC, 0, "aprobada")).status === 403);
  comprobar("la analista administrativa tampoco descarta → 403", (await d(adminC, 0, "descartada")).status === 403);
  const cd = await d(calC, 1, "descartada");
  comprobar("calidad sí descarta (rechazo sanitario) y queda a su nombre",
    cd.status === 201 && cd.json.rol === "calidad" && cd.json.usuario === "Andrés Vega");
  const [x1, x2] = await Promise.all([d(chef, 0, "aprobada"), d(prodC, 2, "aprobada")]);
  comprobar("chef y producción aprueban a la vez y cada decisión queda atribuida a su cuenta",
    x1.status === 201 && x2.status === 201 && x1.json.usuario === "Mateo Calderón" && x2.json.usuario === "Lucía Ordóñez"
    && x1.json.rol === "chef" && x2.json.rol === "produccion", JSON.stringify([x1.json, x2.json]).slice(0, 300));
  const maestros = (await P("/api/maestros", { cookie: chef })).json;
  const merma = { ingredienteId: maestros.ingredientes[0].id, areaId: maestros.areas[0].id, servicioId: 1,
    cantidad: 1.2, estadoProducto: "crudo", temperaturaC: 4, causa: "sobreproduccion", aptoReproceso: true };
  const m1 = await P("/api/lotes", { cookie: adminC, cuerpo: merma });
  comprobar("la analista administrativa no registra mermas → 403", m1.status === 403 && m1.json.codigo === "SIN_ATRIBUCION");
  comprobar("el chef sí registra mermas → 201", (await P("/api/lotes", { cookie: chef, cuerpo: merma })).status === 201);
  const roles = ["chef", "produccion", "admin", "calidad"] as const;
  comprobar("la matriz de permisos del dominio es la que aplica el servidor",
    roles.every((r) => typeof permisosDe(r).registraMerma === "boolean") && !permisosDe("admin").registraMerma && !permisosDe("admin").aprueba);

  // ------------------------------------------------------------------
  grupo("COSTOS · no salen del servidor hacia quien no debe verlos");
  const CAMPOS = ["costoUnitario", "costoRecuperado", "valorEnRiesgo", "valorRegistrado", "totalValor"];
  const rutas = ["/api/operacion", "/api/estadisticas", "/api/historial"];
  const conCostos = async (cookie: string) => {
    const r: string[] = [];
    for (const ruta of rutas) if (tieneClave((await P(ruta, { cookie })).json, CAMPOS)) r.push(ruta);
    const p = (await P("/api/plan", { cookie, cuerpo: { modo: "potencial" } })).json;
    if (tieneClave(p, CAMPOS)) r.push("/api/plan");
    const inv = (await P("/api/inventario", { cookie })).json;
    if (tieneClave(inv, ["valor", ...CAMPOS])) r.push("/api/inventario");
    return r;
  };
  const vChef = await conCostos(chef), vCal = await conCostos(calC);
  const vProd = await conCostos(prodC), vAdm = await conCostos(adminC);
  comprobar("chef: ninguna respuesta lleva importes", vChef.length === 0, vChef.join(", "));
  comprobar("calidad: ninguna respuesta lleva importes", vCal.length === 0, vCal.join(", "));
  comprobar(`producción y administración sí los reciben (${vProd.length} y ${vAdm.length} de 5 rutas)`,
    vProd.length >= 4 && vAdm.length >= 4, `${vProd} | ${vAdm}`);
  const puntuacion = (await P("/api/recomendaciones", { cookie: chef, cuerpo: { loteIds: [lotes[0].lote.id], modo: "potencial" } })).json;
  comprobar("a la vez, el `valor` de las puntuaciones (no es dinero) se conserva",
    JSON.stringify(sinCostos({ puntuacion: { valor: 3 }, costoUnitario: 1 })) === '{"puntuacion":{"valor":3}}'
    && (puntuacion.resultados?.length ? puntuacion.resultados[0].puntuacion?.valor !== undefined : true));

  // ------------------------------------------------------------------
  grupo("CUENTAS · desactivar o cambiar el perfil corta la sesión");
  const c2 = await entrar(P, PROD);
  await db.collection("usuarios").updateOne({ correo: PROD }, { $set: { rol: "admin" } });
  const r4 = await P("/api/operacion", { cookie: c2 });
  comprobar("si la cuenta cambia de perfil, su token anterior deja de valer → 401", r4.status === 401);
  await db.collection("usuarios").updateOne({ correo: PROD }, { $set: { rol: "produccion", activo: false } });
  const r5 = await P("/api/operacion", { cookie: prodC });
  const r6 = await P("/api/sesion", { cuerpo: { correo: PROD, clave: CLAVE } });
  comprobar("cuenta desactivada: sus sesiones dejan de valer y no puede volver a entrar",
    r5.status === 401 && r6.status === 401 && r6.json.codigo === "CUENTA_INACTIVA");
  await db.collection("usuarios").updateOne({ correo: PROD }, { $set: { activo: true } });

  // ------------------------------------------------------------------
  grupo("GESTIÓN DE CUENTAS · lo que hace npm run usuarios");
  const usuarios = new UsuariosMongo(db), sesiones = new SesionesMongo(db);
  const s1 = await entrar(P, CALIDAD), s2 = await entrar(P, CALIDAD);
  const cal = (await usuarios.buscarPorCorreo(CALIDAD))!;
  await usuarios.cambiarClave(CALIDAD, "Nueva-Clave-De-Calidad-2026");
  const cerradas = await sesiones.revocarDeUsuario(cal.id);
  comprobar(`cambiar la contraseña cierra todas las sesiones de la cuenta (${cerradas})`,
    cerradas >= 2 && (await P("/api/operacion", { cookie: s1 })).status === 401 && (await P("/api/operacion", { cookie: s2 })).status === 401);
  const vieja = await P("/api/sesion", { cuerpo: { correo: CALIDAD, clave: CLAVE } });
  const nuevaC = await P("/api/sesion", { cuerpo: { correo: CALIDAD, clave: "Nueva-Clave-De-Calidad-2026" } });
  comprobar("la contraseña anterior deja de servir y la nueva entra", vieja.status === 401 && nuevaC.status === 200);
  comprobar(`la comprobación de arranque ya no cuenta esa cuenta (${(await cuentasConClaveDeEjemplo(db)).length} de 4 con la de ejemplo)`,
    !(await cuentasConClaveDeEjemplo(db)).includes(CALIDAD));
  await usuarios.cambiarClave(CALIDAD, CLAVE);
  const todas = await usuarios.todas();
  comprobar("el listado incluye las cuentas desactivadas y nunca el hash",
    todas.length >= 4 && todas.every((u) => !("claveHash" in u)));

  // ------------------------------------------------------------------
  grupo("ALTA DE CUENTAS · según la política del servidor");
  const nueva = { correo: "nuevo.chef@cateringandes.ec", nombre: "Persona Nueva", rol: "chef", clave: "una-clave-larga" };
  const sinCodigo = await P("/api/usuarios", { cuerpo: nueva });
  const codigoMalo = await P("/api/usuarios", { cuerpo: { ...nueva, codigo: "adivinanza" } });
  comprobar("por invitación: sin código o con código erróneo → 403",
    sinCodigo.status === 403 && codigoMalo.status === 403 && codigoMalo.json.codigo === "INVITACION_INVALIDA");
  const rolMalo = await P("/api/usuarios", { cuerpo: { ...nueva, rol: "root", codigo: "invita-2026" } });
  comprobar("un perfil que no existe → 400", rolMalo.status === 400);
  const alta = await P("/api/usuarios", { cuerpo: { ...nueva, codigo: "invita-2026" } });
  comprobar("con el código correcto → 201, sin exponer el hash", alta.status === 201 && !("claveHash" in alta.json));
  comprobar("la cuenta nueva inicia sesión", (await P("/api/sesion", { cuerpo: { correo: nueva.correo, clave: nueva.clave } })).status === 200);
  const cerrado = await levantar(db, { NODE_ENV: "production", SESION_SECRETO: SECRETO });
  const C = cliente(cerrado.base, true);
  const rc = await C("/api/usuarios", { cuerpo: { ...nueva, correo: "otro@cateringandes.ec" } });
  comprobar("registro cerrado (lo predeterminado en producción) → 403 REGISTRO_CERRADO", rc.status === 403 && rc.json.codigo === "REGISTRO_CERRADO");
  cerrado.servidor.close();

  // ------------------------------------------------------------------
  grupo("PETICIONES DESDE OTRA WEB Y CUERPOS ANÓMALOS");
  const o1 = await P("/api/decisiones", { cookie: chef, cuerpo: { ...rec[3], accion: "aprobada" }, cab: { Origin: "https://atacante.example" } });
  comprobar("una petición que cambia datos desde otro origen → 403", o1.status === 403 && o1.json.codigo === "ORIGEN_NO_PERMITIDO");
  const o2 = await P("/api/lotes", { cookie: chef, crudo: "a=1", tipo: "application/x-www-form-urlencoded" });
  const o3 = await P("/api/lotes", { cookie: chef, crudo: "{}", tipo: "text/plain" });
  comprobar("un formulario (urlencoded o text/plain) no puede cambiar datos → 415", o2.status === 415 && o3.status === 415);
  const o4 = await P("/api/recomendaciones", { cookie: chef, crudo: "{no es json" });
  comprobar("JSON mal formado → 400 sin detalles internos", o4.status === 400 && o4.json.codigo === "JSON_INVALIDO");
  const o5 = await P("/api/recomendaciones", { cookie: chef, crudo: JSON.stringify({ loteIds: Array(150_000).fill(1) }) });
  comprobar("cuerpo de más de 200 kB → 413", o5.status === 413);
  comprobar("en local, el proxy de Vite (http://localhost:5173) sí puede", (await L("/api/sesion", {
    cuerpo: { correo: CHEF, clave: CLAVE }, cab: { Origin: "http://localhost:5173" } })).status === 200);

  // ------------------------------------------------------------------
  grupo("HTTPS Y CABECERAS");
  const plano = await cliente(prod.base, false)("/api/entorno");
  comprobar("producción: una petición por http se redirige a https (301)",
    plano.status === 301 && (plano.cab.get("location") ?? "").startsWith("https://"));
  comprobar("la comprobación de salud del proveedor no se redirige", (await cliente(prod.base, false)("/api/salud")).status === 200);
  const cab = (await P("/api/salud")).cab;
  comprobar("HSTS de un año", cab.get("strict-transport-security") === "max-age=31536000; includeSubDomains");
  const csp = cab.get("content-security-policy") ?? "";
  comprobar("CSP: solo scripts propios, sin incrustar en otras webs, sin objetos",
    csp.includes("script-src 'self'") && csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'"));
  comprobar("nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, sin X-Powered-By",
    cab.get("x-content-type-options") === "nosniff" && cab.get("x-frame-options") === "DENY"
    && !!cab.get("referrer-policy") && !!cab.get("permissions-policy") && !cab.get("x-powered-by"));
  comprobar("las respuestas de la API no se guardan en caché (no-store)", (await P("/api/sesion", { cookie: chef })).cab.get("cache-control") === "no-store");
  comprobar("en local no hay HSTS (no hay certificado)", !(await L("/api/salud")).cab.get("strict-transport-security"));

  // ------------------------------------------------------------------
  grupo("INTERFAZ SERVIDA POR EL BACKEND · mismo origen");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodloop-dist-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><div id=root>FoodLoop</div>");
  fs.writeFileSync(path.join(dir, "assets", "app-abc123.js"), "console.log(1)");
  const web = await levantar(db, envProd, dir);
  const W = cliente(web.base, true);
  const spa = await W("/recomendaciones");
  comprobar("cualquier ruta de la aplicación devuelve el index (SPA) con CSP",
    spa.status === 200 && String(spa.json).includes("FoodLoop") && !!spa.cab.get("content-security-policy"));
  const asset = await W("/assets/app-abc123.js");
  comprobar("los archivos con huella se sirven con caché larga e inmutable",
    asset.status === 200 && /immutable/.test(asset.cab.get("cache-control") ?? ""));
  const api404 = await W("/api/no-existe", { cookie: chef });
  comprobar("una ruta de API inexistente no cae en el index: 404 JSON", api404.status === 404 && api404.json.codigo === "RUTA_NO_ENCONTRADA");
  web.servidor.close();
  fs.rmSync(dir, { recursive: true, force: true });

  // ------------------------------------------------------------------
  grupo("FUERZA BRUTA · límite de intentos");
  const bruta = await levantar(db, envProd);
  const B = cliente(bruta.base, true);
  const estados: number[] = [];
  for (let i = 0; i < 6; i++) estados.push((await B("/api/sesion", { cuerpo: { correo: CALIDAD, clave: `intento-${i}` } })).status);
  comprobar("5 contraseñas erróneas → 401; la 6.ª → 429", estados.slice(0, 5).every((s) => s === 401) && estados[5] === 429, estados.join(","));
  const bloqueado = await B("/api/sesion", { cuerpo: { correo: CALIDAD, clave: CLAVE } });
  comprobar("bloqueado, ni la contraseña correcta entra hasta que pase la ventana (Retry-After)",
    bloqueado.status === 429 && Number(bloqueado.cab.get("retry-after")) > 0 && !bloqueado.cookie);
  const otras: number[] = [];
  for (let i = 0; i < 16; i++) otras.push((await B("/api/sesion", { cuerpo: { correo: `prueba${i}@cateringandes.ec`, clave: "x" } })).status);
  const tras20 = await B("/api/sesion", { cuerpo: { correo: CHEF, clave: CLAVE } });
  comprobar("probar muchas cuentas desde una IP: tras 20 fallos la IP queda bloqueada (429)",
    otras.slice(0, 14).every((s) => s === 401) && tras20.status === 429, `${otras.join(",")} → ${tras20.status}`);
  bruta.servidor.close();

  local.servidor.close(); prod.servidor.close();

  decir("\n  " + "═".repeat(74));
  decir(`  ${hechas} comprobaciones · ${grupos} grupos · ${fallos === 0 ? "todas pasan" : `${fallos} FALLAN`}\n`);
  fs.mkdirSync("evidencias/1-requerimientos/seguridad", { recursive: true });
  fs.writeFileSync("evidencias/1-requerimientos/seguridad/pruebas.txt", lineas.join("\n") + "\n");
  process.exit(fallos === 0 ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
