/**
 * FoodLoop · Punto 8 · Diagramas de arquitectura
 *
 *     npm run docs:diagramas
 *
 * Convierte cada `docs/diagramas/*.mmd` (Mermaid, que GitHub muestra
 * tal cual) en `.svg` y `.png`, para usarlos fuera de GitHub: en el
 * artículo, en una presentación o en un documento de Word. El SVG usa
 * texto plano (sin HTML incrustado) para que se vea igual en cualquier
 * visor. Necesita Playwright con Chromium.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const DIR = "docs/diagramas";

function cargarPlaywright(): typeof import("playwright") | null {
  for (const base of [process.cwd() + "/", ...(process.env.NODE_PATH ?? "").split(path.delimiter).filter(Boolean).map((d) => d + "/")]) {
    try { return createRequire(base)("playwright"); } catch { /* siguiente */ }
  }
  return null;
}

async function principal() {
  const pw = cargarPlaywright();
  if (!pw) { console.error("\n  Falta Playwright: npm i -D playwright && npx playwright install chromium\n"); process.exit(2); }
  const fuentes = fs.readdirSync(DIR).filter((f) => f.endsWith(".mmd")).sort();
  const navegador = await pw.chromium.launch();
  const p = await navegador.newPage({ deviceScaleFactor: 2, viewport: { width: 1400, height: 1000 } });
  await p.setContent("<!doctype html><html><body style='margin:0;background:#fff'><div id=d></div></body></html>");
  await p.addScriptTag({ path: "node_modules/mermaid/dist/mermaid.min.js" });
  await p.evaluate(() => (window as any).mermaid.initialize({
    startOnLoad: false, theme: "neutral", securityLevel: "strict",
    fontFamily: "Arial, Helvetica, sans-serif",
    flowchart: { htmlLabels: false, curve: "basis" }, sequence: { useMaxWidth: false }, er: { useMaxWidth: false },
  }));
  for (const f of fuentes) {
    const codigo = fs.readFileSync(path.join(DIR, f), "utf8");
    const svg = await p.evaluate(async ([c, id]) => (await (window as any).mermaid.render(id, c)).svg, [codigo, `g${fuentes.indexOf(f)}`]);
    const base = path.join(DIR, f.replace(/\.mmd$/, ""));
    fs.writeFileSync(`${base}.svg`, svg);
    await p.evaluate((s) => { document.getElementById("d")!.innerHTML = s; }, svg);
    await p.locator("#d svg").screenshot({ path: `${base}.png`, omitBackground: false });
    console.log(`  ✓ ${f} → ${path.basename(base)}.svg · .png`);
  }
  await navegador.close();
  console.log(`\n  ${fuentes.length} diagramas en ${DIR}/\n`);
}

principal().catch((e) => { console.error(e); process.exit(1); });
