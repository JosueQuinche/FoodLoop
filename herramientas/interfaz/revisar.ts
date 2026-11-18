/**
 * FoodLoop · Punto 6 · Revisión automática de la interfaz
 *
 *     npm run interfaz:revisar
 *
 * Levanta el prototipo (backend en memoria con los datos del centro y el
 * frontend de Vite), entra como chef ejecutivo y recorre todas las
 * pantallas en escritorio (1440 px) y en móvil (390 px), en modo claro y
 * oscuro. En cada una comprueba lo que un usuario notaría primero:
 *
 *   · que no haya errores de JavaScript en la página;
 *   · que la página no se desborde a lo ancho (en móvil, ninguna barra
 *     de desplazamiento horizontal);
 *   · que no se cuele «NaN», «undefined» ni «[object Object]»;
 *   · que las cifras con unidad usen coma decimal (es-EC), no punto;
 *   · que el selector de unidad cambie las cifras a kg, g y lb.
 *
 * Necesita Playwright con Chromium (`npm i -D playwright` y
 * `npx playwright install chromium` si no está). Escribe
 * evidencias/3-experimentacion/interfaz/revision.txt y las capturas en
 * evidencias/3-experimentacion/interfaz/capturas/.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";

const BACK = 3101, FRONT = 5273;
const USUARIO = "m.calderon@cateringandes.ec", CLAVE = "foodloop2026";
const PANTALLAS = [
  "Panel", "Registrar merma", "Ingredientes disponibles", "Recomendaciones", "Plan del día",
  "El modelo", "Laboratorio", "Procedencia", "Histórico", "Mi perfil",
];
const DIR = "evidencias/3-experimentacion/interfaz";
const CAPTURAS = path.join(DIR, "capturas");

const lineas: string[] = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };
let fallos = 0, hechas = 0;
const comprobar = (que: string, ok: boolean, detalle = "") => {
  hechas++; if (!ok) fallos++;
  decir(`  ${ok ? "✓" : "✗"} ${que}${!ok && detalle ? `\n      ${detalle}` : ""}`);
};

function cargarPlaywright(): typeof import("playwright") | null {
  for (const base of [process.cwd() + "/", ...(process.env.NODE_PATH ?? "").split(path.delimiter).filter(Boolean).map((d) => d + "/")]) {
    try { return createRequire(base)("playwright"); } catch { /* siguiente */ }
  }
  return null;
}

async function esperar(url: string, ms = 90_000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* aún no */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No respondió ${url}`);
}

async function principal() {
  const pw = cargarPlaywright();
  if (!pw) {
    console.error("\n  Falta Playwright. Instálelo con:\n    npm i -D playwright && npx playwright install chromium\n");
    process.exit(2);
  }
  fs.mkdirSync(CAPTURAS, { recursive: true });
  decir("\n  FOODLOOP · PUNTO 6 · REVISIÓN AUTOMÁTICA DE LA INTERFAZ");
  decir("  " + "═".repeat(78));

  const hijos: ChildProcess[] = [];
  const lanzar = (cmd: string, args: string[], env: Record<string, string>) => {
    hijos.push(spawn(cmd, args, { env: { ...process.env, ...env }, stdio: "ignore", detached: true }));
  };
  const cerrar = () => { for (const h of hijos) try { process.kill(-h.pid!, "SIGTERM"); } catch { /* ya cerrado */ } };
  process.on("exit", cerrar);

  lanzar("npx", ["tsx", "herramientas/servidor-memoria.ts", "./datos"], { PORT: String(BACK) });
  lanzar("npx", ["vite", "frontend", "--port", String(FRONT), "--strictPort"],
    { FOODLOOP_API: `http://localhost:${BACK}` });
  await esperar(`http://localhost:${BACK}/api/salud`);
  await esperar(`http://localhost:${FRONT}/`);

  const navegador = await pw.chromium.launch();
  try {
    for (const [ancho, tema] of [[1440, "claro"], [390, "claro"], [1440, "oscuro"]] as const) {
      decir(`\n  ${ancho === 390 ? "MÓVIL" : "ESCRITORIO"} · ${ancho} px · modo ${tema}`);
      decir("  " + "─".repeat(78));
      const p = await navegador.newPage({ viewport: { width: ancho, height: 900 } });
      const errores: string[] = [];
      p.on("pageerror", (e) => errores.push(e.message));
      p.on("console", (m) => { if (m.type() === "error") errores.push(m.text()); });
      await p.goto(`http://localhost:${FRONT}/`);
      await p.waitForTimeout(1000);
      const anchoPortada = await p.evaluate(() => document.documentElement.scrollWidth);
      comprobar(`Portada sin desborde horizontal (${anchoPortada} px)`, anchoPortada <= ancho);
      await p.getByText("Iniciar sesión").first().click();
      await p.fill("input[autocomplete=username]", USUARIO);
      await p.fill("#au-clave", CLAVE);
      await p.getByRole("button", { name: /^Entrar/ }).click();
      await p.waitForTimeout(2500);
      await p.keyboard.press("Escape");
      const velo = p.locator(".velo button");
      if (await velo.count()) await velo.last().click();
      if (tema === "oscuro") await p.evaluate(() => { document.documentElement.dataset.tema = "oscuro"; });

      const ir = async (nombre: string) => {
        const b = p.getByRole("button", { name: nombre, exact: true }).first();
        await b.scrollIntoViewIfNeeded();
        await b.click();
        await p.waitForTimeout(nombre === "Plan del día" || nombre === "Laboratorio" ? 3000 : 1200);
      };

      for (const nombre of PANTALLAS) {
        await ir(nombre);
        if (nombre === "Recomendaciones") {
          // se llega con un lote analizado, como en el uso real
          await ir("Panel");
          await p.getByRole("button", { name: "Analizar", exact: true }).first().click();
          await p.waitForTimeout(2500);
        }
        const r = await p.evaluate(() => {
          const texto = document.querySelector("main")?.innerText ?? document.body.innerText;
          return {
            ancho: document.documentElement.scrollWidth,
            raros: (texto.match(/NaN|undefined|\[object Object\]/g) ?? []).slice(0, 3),
            punto: (texto.match(/\b\d+\.\d{1,2}\s?(kg|lb|%|°C|h|min)\b/g) ?? []).slice(0, 3),
          };
        });
        const problemas = [
          ...(r.ancho > ancho ? [`desborde ${r.ancho} px`] : []),
          ...r.raros.map((x) => `texto «${x}»`),
          ...r.punto.map((x) => `decimal con punto «${x}»`),
        ];
        comprobar(`${nombre.padEnd(26)} ${problemas.length ? "" : "sin desborde · textos y cifras correctos"}`,
          problemas.length === 0, problemas.join(" · "));
        const archivo = `${String(PANTALLAS.indexOf(nombre)).padStart(2, "0")}-${nombre.toLowerCase().replace(/[^a-záéíóúñ]+/g, "-")}`;
        await p.screenshot({ path: path.join(CAPTURAS, `${archivo}-${ancho}-${tema}.png`), fullPage: false });
      }

      if (ancho === 1440 && tema === "claro") {
        await ir("Panel");
        const cifra = async () => (await p.locator(".kpi").first().innerText()).replace(/\s+/g, " ");
        const vistas: Record<string, string> = {};
        for (const u of ["g", "lb", "kg"]) {
          await p.selectOption("select[aria-label='Unidad en que se muestran las cantidades']", u);
          await p.waitForTimeout(400);
          vistas[u] = await cifra();
        }
        const num = (s: string) => Number((s.match(/([\d.]+,\d+|[\d.]+)\s*(kg|g|lb)\b/)?.[1] ?? "0").replace(/\./g, "").replace(",", "."));
        const kg = num(vistas.kg), g = num(vistas.g), lb = num(vistas.lb);
        comprobar(`Selector de unidad: ${vistas.kg.match(/[\d.,]+\s*kg/)?.[0]} = ${vistas.g.match(/[\d.,]+\s*g\b/)?.[0]} = ${vistas.lb.match(/[\d.,]+\s*lb/)?.[0]}`,
          kg > 0 && Math.abs(g - kg * 1000) <= 100 && Math.abs(lb - kg * 2.20462262) <= 0.2,
          JSON.stringify(vistas));
        await ir("Registrar merma");
        await p.selectOption("select[aria-label='Unidad en que se muestran las cantidades']", "g");
        await p.waitForTimeout(300);
        const rotulo = await p.locator("label", { hasText: "Cantidad" }).first().innerText();
        comprobar(`Registro en gramos: el campo se rotula «${rotulo.replace(/\s*\*$/, "").trim()}»`, /\(g\)/.test(rotulo));
        await p.selectOption("select[aria-label='Unidad en que se muestran las cantidades']", "kg");

        // Punto 7: la sesión la guarda el servidor (cookie firmada HttpOnly).
        const cookies = await p.context().cookies();
        const c = cookies.find((x) => x.name === "foodloop_sesion");
        comprobar("Sesión en cookie HttpOnly y SameSite=Strict, invisible para el JavaScript de la página",
          !!c && c.httpOnly && c.sameSite === "Strict"
          && !(await p.evaluate(() => document.cookie)).includes("foodloop_sesion"));
        await p.reload(); await p.waitForTimeout(2500);
        comprobar("Recargar la página mantiene la sesión abierta",
          await p.getByRole("button", { name: "Cerrar sesión" }).first().isVisible());
        await p.getByRole("button", { name: "Cerrar sesión" }).first().click();
        await p.waitForTimeout(1500);
        const tras = (await p.request.get(`http://localhost:${FRONT}/api/operacion`)).status();
        comprobar(`Cerrar sesión vuelve al acceso y la API deja de responder (${tras})`,
          tras === 401 && await p.locator("#au-clave").isVisible());
        // Perfil de consulta: el servidor no le deja registrar mermas y la
        // pantalla no se le ofrece.
        await p.fill("input[autocomplete=username]", "k.jimenez@cateringandes.ec");
        await p.fill("#au-clave", CLAVE);
        await p.getByRole("button", { name: /^Entrar/ }).click();
        await p.waitForTimeout(2500);
        await p.keyboard.press("Escape");
        if (await velo.count()) await velo.last().click().catch(() => {});
        const registrar = await p.getByRole("button", { name: "Registrar merma", exact: true }).count();
        comprobar("La analista administrativa entra con su perfil y no ve «Registrar merma»", registrar === 0);
      }
      comprobar(`Sin errores de JavaScript en ${PANTALLAS.length} pantallas`, errores.length === 0, errores.slice(0, 3).join(" | "));
      await p.close();
    }
  } finally {
    await navegador.close();
    cerrar();
  }

  decir("\n  " + "═".repeat(78));
  decir(`  ${hechas} comprobaciones · ${fallos === 0 ? "todas pasan · interfaz revisada" : `${fallos} FALLAN`}`);
  decir(`  Capturas en ${CAPTURAS}/\n`);
  fs.writeFileSync(path.join(DIR, "revision.txt"), lineas.join("\n") + "\n");
  process.exit(fallos === 0 ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
