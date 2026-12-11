/**
 * FoodLoop · Punto 8 · Comprobación automática del funcionamiento integrado
 *
 *     npm run pruebas:integracion
 *
 * Verifica que las cuatro capas funcionan juntas y dicen lo mismo:
 *
 *     INTERFAZ (navegador real) ⇄ SERVIDOR (HTTP, sesión) ⇄ MODELO (motor E1–E6) ⇄ BASE DE DATOS
 *
 * En un solo proceso: la base en memoria con los datos del centro (mismos
 * validadores que MongoDB), la aplicación HTTP que se despliega sirviendo
 * la interfaz compilada, y Chromium guiado por Playwright. Cada acción se
 * hace en la pantalla, como un usuario, y su efecto se comprueba por
 * otro camino:
 *
 *   · lo que la pantalla muestra se compara con lo que hay en la base;
 *   · las recomendaciones que se ven se comparan con el motor ejecutado
 *     aparte (ejecutarModelo) sobre los mismos datos leídos de la base, y
 *     con las propuestas que el servidor guardó;
 *   · lo que el usuario decide en pantalla se busca en la base, con su
 *     cuenta y su perfil.
 *
 * Necesita Playwright con Chromium. Escribe
 * evidencias/3-experimentacion/integracion/integracion.txt y capturas.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { ejecutarModelo, DIVERSIDAD_APLICACION } from "@foodloop/dominio";
import { crearApp } from "../../backend/src/infraestructura/adaptadores/entrada/http/app";
import { leerConfiguracion } from "../../backend/src/infraestructura/seguridad/configuracion";
import { CatalogoMongo, LotesMongo, CargasMongo } from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import { EVIDENCIAS } from "../evidencias.mjs";
import { Informe, entornoConDatos } from "./comun";

const CAPTURAS = path.join(EVIDENCIAS.integracion, "capturas");
/** «1.648,4» → 1648.4 (formato es-EC de la interfaz). */
const num = (t: string) => Number(t.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));

function cargarPlaywright(): typeof import("playwright") | null {
  for (const base of [process.cwd() + "/", ...(process.env.NODE_PATH ?? "").split(path.delimiter).filter(Boolean).map((d) => d + "/")]) {
    try { return createRequire(base)("playwright"); } catch { /* siguiente */ }
  }
  return null;
}

async function principal() {
  const pw = cargarPlaywright();
  if (!pw) {
    console.error("\n  Falta Playwright: npm i -D playwright && npx playwright install chromium\n");
    process.exit(2);
  }
  const I = new Informe("FOODLOOP · PUNTO 8 · FUNCIONAMIENTO INTEGRADO: INTERFAZ ⇄ SERVIDOR ⇄ MODELO ⇄ BASE");

  // La interfaz que se prueba es la compilada, la misma que se publica.
  const b = spawnSync("npm run build --workspace=@foodloop/frontend", { shell: true, encoding: "utf8", windowsHide: true });
  if (b.status !== 0) { console.error(b.stdout, b.stderr); process.exit(1); }
  const { db, c, ahora } = await entornoConDatos();
  const app = crearApp(c, {
    config: leerConfiguracion({ FRONTEND_DIST: "frontend/dist" }),
    rutasPublicas: (r) => r.get("/revision", (_q, s) => { s.json({ revisando: ahora.toISOString(), origen: "./datos" }); }),
  });
  const servidor: Server = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const url = `http://localhost:${(servidor.address() as AddressInfo).port}`;
  I.decir(`  Interfaz compilada servida por el backend en ${url} · datos del centro · instante ${ahora.toISOString()}`);
  fs.mkdirSync(CAPTURAS, { recursive: true });

  const navegador = await pw.chromium.launch();
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 1000 } });
  const p = await ctx.newPage();
  const errores: string[] = [];
  p.on("pageerror", (e) => errores.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") errores.push(m.text()); });
  const foto = (n: string) => p.screenshot({ path: path.join(CAPTURAS, `${n}.png`) });
  const respuestas: { url: string; cuerpo: string }[] = [];
  p.on("response", async (r) => { if (r.url().includes("/api/")) { try { respuestas.push({ url: r.url(), cuerpo: await r.text() }); } catch { /* sin cuerpo */ } } });
  const ir = async (n: string) => { await p.getByRole("button", { name: n, exact: true }).first().click(); await p.waitForTimeout(1200); };
  const cuenta = async (correo: string) => (await c.usuarios.buscarPorCorreo(correo))!;

  try {
    // ----------------------------------------------------------------
    I.grupo("1 · ACCESO · la sesión la abre el servidor y queda en la base");
    await p.goto(url); await p.waitForTimeout(1200);
    await p.getByText("Iniciar sesión").first().click(); await p.waitForTimeout(600);
    await p.fill("input[autocomplete=username]", "m.calderon@cateringandes.ec");
    await p.fill("#au-clave", "foodloop2026");
    await p.getByRole("button", { name: /^Entrar/ }).click(); await p.waitForTimeout(2500);
    await p.keyboard.press("Escape");
    const velo = p.locator(".velo button"); if (await velo.count()) await velo.last().click();
    const chef = await cuenta("m.calderon@cateringandes.ec");
    const sesiones = await db.collection<any>("sesiones").find({ usuarioId: chef.id, revocada: false }).toArray();
    const ck = (await ctx.cookies()).find((x) => x.name === "foodloop_sesion");
    const jti = ck ? JSON.parse(Buffer.from(decodeURIComponent(ck.value).split(".")[1], "base64url").toString()).jti : null;
    I.comprobar("el formulario abre sesión: cookie HttpOnly en el navegador cuyo token apunta a la sesión registrada en la base",
      sesiones.length === 1 && !!ck?.httpOnly && jti === sesiones[0]._id);
    I.comprobar("la pantalla muestra a la persona y el perfil de la cuenta (no los elige el navegador)",
      (await p.locator(".lateral-pie").innerText()).includes("Mateo Calderón"));
    await foto("01-panel");

    // ----------------------------------------------------------------
    I.grupo("2 · PANEL · las cifras de la pantalla son las de la base");
    const mermas = await db.collection<any>("mermas").find().toArray();
    const vigentes = mermas.filter((m) => m.registradoEn <= ahora && m.venceEn > ahora);
    const kgBase = vigentes.reduce((a, m) => a + m.cantidad, 0);
    const kpi = await p.locator(".kpi", { hasText: "Merma disponible" }).first().locator(".v").innerText();
    I.comprobar(`merma disponible: pantalla ${kpi.trim()} = base ${kgBase.toFixed(2)} kg (${vigentes.length} lotes vigentes)`,
      Math.abs(num(kpi) - Number(kgBase.toFixed(1))) < 0.051);
    const sub = await p.locator(".cabecera p").first().innerText();
    const existentes = mermas.filter((m) => m.registradoEn <= ahora).length;
    I.comprobar(`lotes sin decisión: pantalla «${sub.split(",")[0]}» = base ${existentes} (registrados hasta el instante del reloj)`,
      num(sub.split(" ")[0]) === existentes);

    // ----------------------------------------------------------------
    I.grupo("3 · REGISTRO · lo que se teclea llega a la base con su procedencia");
    const patron = mermas.find((m) => m.codigo === "MER-20260620-03") ?? vigentes.find((m) => m.aptoReproceso)!;
    const ing = await db.collection<any>("ingredientes").findOne({ _id: patron.ingredienteId });
    await ir("Registrar merma"); await p.waitForTimeout(800);
    await p.selectOption("#f-ing", String(patron.ingredienteId));
    await p.fill("#f-cant", "2.4");
    await p.getByRole("radio", { name: "Crudo", exact: true }).check();
    await p.fill("#f-temp", "4");
    await foto("02-registro");
    await p.getByRole("button", { name: /Guardar lote/ }).click(); await p.waitForTimeout(2500);
    const nuevo = (await db.collection<any>("mermas").find().toArray()).find((m) => m.procedencia?.clase === "registrado");
    I.comprobar(`el lote ${nuevo?.codigo ?? "?"} está en la base: ${ing?.nombre}, 2,4 kg, crudo, 4 °C`,
      !!nuevo && nuevo.ingredienteId === patron.ingredienteId && nuevo.cantidad === 2.4 && nuevo.estadoProducto === "crudo" && nuevo.temperaturaC === 4);
    I.comprobar("la vida útil la puso el servidor a partir del ingrediente, desde el instante del reloj",
      !!nuevo && nuevo.registradoEn.getTime() === ahora.getTime()
      && Math.abs((nuevo.venceEn - nuevo.registradoEn) / 3_600_000 - ing.vidaUtilCrudoH) < 1e-6);
    I.comprobar("procedencia «registrado», conjunto «operación» (no se confunde con los datos del centro)",
      nuevo?.procedencia?.clase === "registrado" && nuevo?.procedencia?.conjunto === "operacion");
    const fila = p.locator("tr", { has: p.locator(`[aria-label="Seleccionar lote ${nuevo.codigo}"]`) });
    I.comprobar("al volver al panel, la pantalla lo lista", (await fila.count()) === 1);

    // ----------------------------------------------------------------
    I.grupo("4 · RECOMENDACIÓN · pantalla = servidor = motor = base");
    const antes = await db.collection("recomendaciones").countDocuments();
    await fila.getByRole("button", { name: "Analizar" }).click(); await p.waitForTimeout(3000);
    await foto("03-recomendaciones");
    const tarjetas = p.locator("article.rec");
    const enPantalla: { nombre: string; aptitud: number }[] = [];
    for (let i = 0; i < await tarjetas.count(); i++)
      enPantalla.push({ nombre: (await tarjetas.nth(i).locator("h2").innerText()).trim(), aptitud: num(await tarjetas.nth(i).locator(".rec-punt .v").innerText()) });
    const lote = (await new LotesMongo(db).obtenerPorId(nuevo._id))!;
    const motor = ejecutarModelo([lote], await new CatalogoMongo(db).listarActivos(), await new LotesMongo(db).inventarioDisponible(ahora),
      await new CargasMongo(db).cargasPorArea(), ahora, { topN: 3, diversidad: DIVERSIDAD_APLICACION });
    I.comprobar(`la pantalla muestra ${enPantalla.length} propuestas: ${enPantalla.map((x) => `${x.nombre} ${x.aptitud}`).join(" · ")}`, enPantalla.length > 0);
    I.comprobar("son las del motor ejecutado aparte sobre los mismos datos (recetas y aptitudes)",
      enPantalla.length === motor.resultados.length && enPantalla.every((x, i) =>
        x.nombre === motor.resultados[i].item.nombre && Math.abs(x.aptitud - Number(motor.resultados[i].aptitud.toFixed(1))) < 0.051),
      JSON.stringify(motor.resultados.map((r) => [r.item.nombre, r.aptitud])));
    const guardadas = await db.collection<any>("recomendaciones").find().toArray();
    const nuevas = guardadas.slice(antes).filter((d) => d.aportes?.some((a: any) => a.mermaId === nuevo._id));
    I.comprobar(`el servidor guardó esas ${nuevas.length} propuestas en la base, con las mismas recetas, aptitudes y factores`,
      nuevas.length === motor.resultados.length && nuevas.every((d, i) => d.recetaId === motor.resultados[i].item.id
        && Math.abs(d.aptitud - motor.resultados[i].aptitud) < 1e-9 && d.factores.length === motor.resultados[i].factores.length));
    const todas = motor.resultados.every((r) => r.aportes.some((a) => a.lote.id === nuevo._id));
    I.comprobar("todas aprovechan el lote recién registrado y respetan sus reglas sanitarias", todas && motor.resultados.every((r) => r.autorizable !== false));
    // Las imágenes de los platos salen de la base (colección imagenes) y
    // entran despacio: se espera a que termine la transición.
    await p.waitForTimeout(2500);
    const enTarjetas = await tarjetas.evaluateAll((els) => els.map((e) => {
      const im = e.querySelector("img.foto-entrada") as HTMLImageElement | null;
      return im ? { src: im.getAttribute("src"), ancho: im.naturalWidth, visible: im.classList.contains("visible"),
        opacidad: getComputedStyle(im).opacity } : null;
    }));
    const esperadas = motor.resultados.map((r) => r.item.imagen?.mini ?? null);
    I.comprobar(`${esperadas.filter(Boolean).length} de ${esperadas.length} tarjetas con la imagen guardada en la base, descargada y visible tras la entrada lenta`,
      esperadas.some(Boolean) && esperadas.every((id, i) => id === null
        || (enTarjetas[i]?.src === `/api/imagenes/${id}` && enTarjetas[i]!.ancho > 0 && enTarjetas[i]!.visible && enTarjetas[i]!.opacidad === "1")),
      JSON.stringify(enTarjetas));

    // ----------------------------------------------------------------
    I.grupo("5 · EXPLICACIÓN · los factores de la pantalla son los guardados y suman la aptitud");
    await tarjetas.first().getByRole("button", { name: /Por qué/ }).click(); await p.waitForTimeout(2000);
    await foto("04-explicacion");
    const pcts = await p.locator(".factor .pct").allInnerTexts();
    const guardada = nuevas[0];
    const suma = guardada.factores.reduce((a: number, f: any) => a + f.contribucion, 0);
    I.comprobar(`${pcts.length} factores en pantalla = ${guardada.factores.length} guardados, con las mismas contribuciones`,
      pcts.length >= guardada.factores.length && guardada.factores.every((f: any, i: number) => Math.abs(num(pcts[i]) - Number(f.contribucion.toFixed(1))) < 0.051));
    I.comprobar(`las contribuciones guardadas suman la aptitud (${suma.toFixed(2)} = ${guardada.aptitud.toFixed(2)})`, Math.abs(suma - guardada.aptitud) < 0.05);
    await p.getByRole("button", { name: "Sí, la entiendo" }).click(); await p.waitForTimeout(1500);
    const conFb = await db.collection<any>("recomendaciones").findOne({ _id: guardada._id });
    I.comprobar("la valoración «la entiendo» llega a la base, atribuida a la cuenta",
      JSON.stringify(conFb?.feedback ?? "").includes("clara") && JSON.stringify(conFb?.feedback ?? "").includes(chef.id));

    // ----------------------------------------------------------------
    I.grupo("6 · DECISIÓN · aprobar en pantalla queda en la base y cambia los indicadores");
    await ir("Recomendaciones");
    await p.locator("article.rec").first().getByRole("button", { name: "Aprobar", exact: true }).click(); await p.waitForTimeout(800);
    const confirmar = p.getByRole("button", { name: /Confirmar|Enviar a producción|Aprobar y enviar/ });
    if (await confirmar.count()) { await confirmar.first().click(); }
    await p.waitForTimeout(2000);
    const decidida = await db.collection<any>("recomendaciones").findOne({ _id: guardada._id });
    I.comprobar("la decisión «aprobada» está en la base con la cuenta y el perfil del chef",
      decidida?.decision?.accion === "aprobada" && decidida.decision.usuarioId === chef.id && decidida.decision.rol === "chef");
    await ir("Panel"); await p.waitForTimeout(1500);
    await foto("05-panel-indicadores");
    const indicadores = await p.locator(".tarjeta", { hasText: "Indicadores de aprovechamiento" }).last().innerText();
    const kgAprob = decidida.aportes.reduce((a: number, x: any) => a + x.cantidadUsada, 0);
    I.comprobar(`aceptación 100 % y «1 aprobada de 1 decisión» en pantalla`, /100\s*%/.test(indicadores) && indicadores.includes("1 aprobada de 1 decisión"));
    I.comprobar(`desperdicio evitado en pantalla = kg aprobados en la base (${kgAprob.toFixed(2)} kg)`,
      indicadores.replace(/\s+/g, " ").includes(`${kgAprob.toLocaleString("es-EC", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`));
    await ir("Histórico"); await p.waitForTimeout(1200);
    const hist = await p.locator("main").innerText();
    I.comprobar("el histórico muestra la decisión y la valoración", hist.includes(motor.resultados[0].item.nombre) && /Mateo Calder/.test(hist));

    // ----------------------------------------------------------------
    I.grupo("7 · UNIDADES · la conversión de la pantalla coincide con la base");
    await ir("Panel");
    await p.selectOption("select[aria-label='Unidad en que se muestran las cantidades']", "g"); await p.waitForTimeout(500);
    const g = await p.locator(".kpi", { hasText: "Merma disponible" }).first().locator(".v").innerText();
    // Disponible = lo vigente menos lo ya comprometido por decisiones aprobadas
    // (el lote registrado arriba se aprobó entero: deja de estar disponible).
    const comprometido = new Map<number, number>();
    for (const d of await db.collection<any>("recomendaciones").find({ "decision.accion": "aprobada" }).toArray())
      for (const a of d.aportes) comprometido.set(a.mermaId, (comprometido.get(a.mermaId) ?? 0) + a.cantidadUsada);
    const kgAhora = (await db.collection<any>("mermas").find().toArray())
      .filter((m) => m.registradoEn <= ahora && m.venceEn > ahora)
      .reduce((a, m) => a + Math.max(0, m.cantidad - (comprometido.get(m._id) ?? 0)), 0);
    I.comprobar(`en gramos: pantalla ${g.trim()} = base ${(kgAhora * 1000).toFixed(0)} g (vigente menos lo aprobado)`, Math.abs(num(g) - Math.round(kgAhora * 1000)) <= 1);
    await p.selectOption("select[aria-label='Unidad en que se muestran las cantidades']", "kg");

    // ----------------------------------------------------------------
    I.grupo("8 · PERFILES · lo que no se ve en pantalla tampoco viaja por la red");
    const conDinero = respuestas.filter((r) => /"(costoUnitario|costoRecuperado|valorEnRiesgo|totalValor)"/.test(r.cuerpo));
    I.comprobar(`el chef no recibió ningún importe en ${respuestas.length} respuestas de la API`, conDinero.length === 0, conDinero.map((r) => r.url).join(", "));
    await p.getByRole("button", { name: "Cerrar sesión" }).first().click(); await p.waitForTimeout(1500);
    const revocada = await db.collection<any>("sesiones").findOne({ _id: sesiones[0]._id });
    I.comprobar("cerrar sesión en pantalla revoca la sesión en la base", revocada?.revocada === true);
    respuestas.length = 0;
    await p.fill("input[autocomplete=username]", "l.ordonez@cateringandes.ec");
    await p.fill("#au-clave", "foodloop2026");
    await p.getByRole("button", { name: /^Entrar/ }).click(); await p.waitForTimeout(2500);
    await p.keyboard.press("Escape"); if (await velo.count()) await velo.last().click().catch(() => {});
    const prodTexto = await p.locator("main").innerText();
    I.comprobar("la jefa de producción sí ve importes, porque su perfil los tiene", /\$\s?\d/.test(prodTexto));
    await foto("06-produccion");

    I.grupo("9 · SALUD DE LA INTERFAZ");
    I.comprobar("sin errores de JavaScript ni de consola en todo el recorrido", errores.length === 0, errores.slice(0, 3).join(" | "));
  } finally {
    await navegador.close();
    servidor.close();
  }
  const ok = I.cerrar(EVIDENCIAS.integracion, "integracion.txt");
  process.exit(ok ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
