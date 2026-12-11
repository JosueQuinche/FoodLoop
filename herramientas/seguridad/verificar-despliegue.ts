/**
 * FoodLoop · Punto 7 · Verificación del despliegue publicado
 *
 *     npm run despliegue:verificar -- https://foodloop.vercel.app
 *
 *     # con una cuenta, para probar también el ciclo de sesión:
 *     VERIFICAR_CORREO=m.calderon@cateringandes.ec VERIFICAR_CLAVE=... \
 *       npm run despliegue:verificar -- https://foodloop.vercel.app
 *
 * Comprueba, desde fuera y como lo vería cualquiera en internet, que la
 * dirección publicada cumple el cierre del Punto 7: responde por HTTPS
 * con un certificado válido, redirige http a https, envía las cabeceras
 * de seguridad, no entrega ningún dato sin sesión (ni con la cabecera
 * X-Rol del prototipo), y con una cuenta real abre y cierra sesión con
 * la cookie protegida. Comprueba además que la contraseña de ejemplo del
 * prototipo no abre la cuenta del chef.
 *
 * Sirve para Vercel y para Render. Un servicio gratuito dormido (Render)
 * o una función que abre la conexión (Vercel) puede tardar en la primera
 * petición: se espera hasta dos minutos.
 *
 * Escribe evidencias/1-requerimientos/seguridad/despliegue.txt.
 */
import fs from "node:fs";
import tls from "node:tls";

const lineas: string[] = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };
let hechas = 0, fallos = 0;
const comprobar = (que: string, ok: boolean, detalle = "") => {
  hechas++; if (!ok) fallos++;
  decir(`  ${ok ? "✓" : "✗"} ${que}${!ok && detalle ? `\n      ${detalle}` : ""}`);
};

function certificado(host: string): Promise<{ emisor: string; hasta: Date; autorizado: boolean }> {
  return new Promise((ok, mal) => {
    const s = tls.connect({ host, port: 443, servername: host }, () => {
      const c = s.getPeerCertificate();
      ok({ emisor: String(c.issuer?.O ?? c.issuer?.CN ?? "?"), hasta: new Date(c.valid_to), autorizado: s.authorized });
      s.end();
    });
    s.on("error", mal);
  });
}

async function principal() {
  const url = (process.argv.slice(2).find((a) => !a.startsWith("--")) ?? process.env.FOODLOOP_URL ?? "").replace(/\/$/, "");
  if (!/^https:\/\/[^/]+$/.test(url)) {
    console.error("\n  Indique la dirección publicada, con https y sin ruta:\n    npm run despliegue:verificar -- https://foodloop.vercel.app\n");
    process.exit(2);
  }
  const host = new URL(url).host;
  decir("\n  FOODLOOP · PUNTO 7 · VERIFICACIÓN DEL DESPLIEGUE");
  decir("  " + "═".repeat(74));
  decir(`  ${url} · ${new Date().toISOString()}\n`);

  // Despertar el servicio (plan gratuito)
  let salud: Response | null = null;
  const t0 = Date.now();
  for (let i = 0; i < 24 && !salud?.ok; i++) {
    try { salud = await fetch(`${url}/api/salud`); } catch { /* despertando */ }
    if (!salud?.ok) await new Promise((r) => setTimeout(r, 5000));
  }
  comprobar(`responde en ${url} (${((Date.now() - t0) / 1000).toFixed(0)} s, incluye despertar el servicio)`, !!salud?.ok);
  if (!salud?.ok) { terminar(); return; }

  decir("\n  HTTPS");
  decir("  " + "─".repeat(74));
  try {
    const c = await certificado(host);
    const dias = Math.floor((c.hasta.getTime() - Date.now()) / 86_400_000);
    comprobar(`certificado válido y de confianza (emisor ${c.emisor}, vence en ${dias} días)`, c.autorizado && dias > 0);
  } catch (e) { comprobar("certificado TLS", false, String(e)); }
  const http = await fetch(`http://${host}/`, { redirect: "manual" }).catch(() => null);
  comprobar(`http:// redirige a https:// (${http?.status ?? "sin respuesta"})`,
    !!http && [301, 302, 307, 308].includes(http.status) && (http.headers.get("location") ?? "").startsWith("https://"));
  const cab = salud.headers;
  comprobar("HSTS (el navegador recordará usar solo https)", /max-age=\d{7,}/.test(cab.get("strict-transport-security") ?? ""));
  comprobar("Content-Security-Policy, nosniff, X-Frame-Options y sin X-Powered-By",
    (cab.get("content-security-policy") ?? "").includes("script-src 'self'") && cab.get("x-content-type-options") === "nosniff"
    && cab.get("x-frame-options") === "DENY" && !cab.get("x-powered-by"));

  decir("\n  APLICACIÓN Y CONFIGURACIÓN");
  decir("  " + "─".repeat(74));
  const pagina = await fetch(`${url}/`);
  const html = await pagina.text();
  comprobar("la interfaz se sirve en la misma dirección", pagina.ok && html.includes('id="root"'));
  const ent = await (await fetch(`${url}/api/entorno`)).json().catch(() => null);
  comprobar(`modo producción · registro ${ent?.registro ?? "?"} · sesión de ${ent?.sesionHoras ?? "?"} h`,
    ent?.produccion === true && ent?.registro !== "abierto");

  decir("\n  SIN SESIÓN");
  decir("  " + "─".repeat(74));
  const rutas = ["/api/operacion", "/api/estadisticas", "/api/inventario", "/api/historial", "/api/maestros", "/api/procedencia"];
  const abiertas: string[] = [];
  for (const r of rutas) {
    const x = await fetch(url + r, { headers: { "X-Rol": "chef", "X-Usuario": "verificador" } });
    if (x.status !== 401) abiertas.push(`${r} → ${x.status}`);
  }
  comprobar(`${rutas.length} rutas de datos → 401, aun enviando X-Rol: chef`, abiertas.length === 0, abiertas.join(", "));
  const otro = await fetch(`${url}/api/decisiones`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://atacante.example" }, body: "{}" });
  comprobar("una escritura desde otro origen se rechaza (403)", otro.status === 403);

  const correo = process.env.VERIFICAR_CORREO, clave = process.env.VERIFICAR_CLAVE;
  if (correo && clave) {
    decir("\n  CICLO DE SESIÓN con " + correo);
    decir("  " + "─".repeat(74));
    const r = await fetch(`${url}/api/sesion`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ correo, clave }) });
    const sc = r.headers.get("set-cookie") ?? "";
    comprobar(`inicio de sesión (${r.status})`, r.ok);
    comprobar("cookie HttpOnly, Secure y SameSite=Strict", /HttpOnly/i.test(sc) && /Secure/i.test(sc) && /SameSite=Strict/i.test(sc));
    const cookie = sc.split(";")[0];
    const op = await fetch(`${url}/api/operacion`, { headers: { Cookie: cookie } });
    comprobar(`con sesión, los datos responden (${op.status})`, op.ok);
    const fuera = await fetch(`${url}/api/sesion`, { method: "DELETE", headers: { Cookie: cookie } });
    const tras = await fetch(`${url}/api/operacion`, { headers: { Cookie: cookie } });
    comprobar(`cerrar sesión (${fuera.status}) invalida el token al instante (${tras.status})`, fuera.status === 204 && tras.status === 401);
  } else {
    decir("\n  (Sin VERIFICAR_CORREO y VERIFICAR_CLAVE no se prueba el ciclo de sesión.)");
  }

  decir("\n  CONTRASEÑA DE EJEMPLO DEL PROTOTIPO");
  decir("  " + "─".repeat(74));
  const demo = await fetch(`${url}/api/sesion`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ correo: "m.calderon@cateringandes.ec", clave: "foodloop2026" }) });
  comprobar(`«foodloop2026» no abre la cuenta del chef (${demo.status})`, demo.status === 401 || demo.status === 429);
  terminar();
}

function terminar() {
  decir("\n  " + "═".repeat(74));
  decir(`  ${hechas} comprobaciones · ${fallos === 0 ? "todas pasan · despliegue verificado" : `${fallos} FALLAN`}\n`);
  fs.mkdirSync("evidencias/1-requerimientos/seguridad", { recursive: true });
  fs.writeFileSync("evidencias/1-requerimientos/seguridad/despliegue.txt", lineas.join("\n") + "\n");
  process.exit(fallos === 0 ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
