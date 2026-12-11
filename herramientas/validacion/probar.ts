/**
 * FoodLoop · Punto 9 · Pruebas de los elementos técnicos de la validación
 *
 *     npm run validacion:probar
 *
 * Antes de las sesiones con usuarios hay que poder confiar en lo que va a
 * medirlas. Comprueba:
 *
 *   1 · Estadística: cada función contra valores conocidos (media, DE,
 *       mediana, alfa de Cronbach, Kruskal–Wallis, chi cuadrado, prueba
 *       de signos, bootstrap reproducible).
 *   2 · Lectura de respuestas: plantilla, formulario en línea (cabeceras
 *       con el texto de la pregunta, «;», respuestas en texto), valores
 *       no válidos y regla de exclusión.
 *   3 · Circuito de la sesión: un participante entra en la aplicación
 *       (la misma `crearApp`), valora una explicación y decide; las
 *       decisiones se guardan en disco, SOBREVIVEN a reiniciar el
 *       prototipo y se exportan con su valoración (validacion:exportar).
 *   4 · Análisis completo sobre un conjunto SIMULADO, marcado como tal en
 *       cada archivo: evidencias/4-analisis-resultados/validacion-ejemplo/.
 *
 * Los datos simulados solo sirven para probar el análisis. Los resultados
 * reales salen de `npm run validacion:analizar` con las respuestas de las
 * sesiones.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Db } from "mongodb";
import { baseEnMemoria } from "../db-memoria.mjs";
import { aplicarEsquema } from "../../backend/src/infraestructura/adaptadores/salida/mongo/conexion";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import { exportarDecisiones } from "../../backend/src/infraestructura/adaptadores/salida/mongo/decisiones";
import { armarContenedor, RelojSistema } from "../../backend/src/infraestructura/configuracion/contenedor";
import { crearApp } from "../../backend/src/infraestructura/adaptadores/entrada/http/app";
import { leerConfiguracion } from "../../backend/src/infraestructura/seguridad/configuracion";
import {
  media, desviacion, mediana, alfaCronbach, kruskalWallis, chiCuadradoCola, pruebaSignos, icBootstrap, azar,
} from "./estadistica";
import { leerCsv, valorLikert, clasificarColumna, leerRespuestas, leerDecisiones, analizar, escribirInformes } from "./analizar";
import { guardarDecisiones, cargarDecisiones } from "./conservar";
import { COLUMNAS, ITEMS, DIMENSIONES, N_ITEMS } from "./cuestionario";
import { generarPlantillas } from "./formulario";

const lineas: string[] = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };
const tit = (s: string) => { decir(`\n  ${s}`); decir("  " + "─".repeat(78)); };
let hechas = 0, fallos = 0, grupos = 0;
const comprobar = (que: string, ok: boolean, v: unknown = "") => {
  hechas++; if (!ok) fallos++;
  decir(`  ${ok ? "✓" : "✗"} ${que.padEnd(66)} ${String(v).padStart(10)}`);
};
const cerca = (a: number, b: number, tol = 1e-4) => Math.abs(a - b) <= tol;
const silencio = async <T>(f: () => Promise<T>) => { const l = console.log; console.log = () => {}; try { return await f(); } finally { console.log = l; } };

async function principal() {
  decir("\n  FOODLOOP · PUNTO 9 · ELEMENTOS TÉCNICOS DE LA VALIDACIÓN CON USUARIOS");
  decir("  " + "═".repeat(78));

  // -------------------------------------------------------------------
  tit("1 · ESTADÍSTICA CONTRA VALORES CONOCIDOS"); grupos++;
  const x = [2, 4, 4, 4, 5, 5, 7, 9];
  comprobar("media de 2,4,4,4,5,5,7,9 = 5", media(x) === 5, media(x));
  comprobar("desviación típica muestral = √(32/7) = 2,1381", cerca(desviacion(x), Math.sqrt(32 / 7)), desviacion(x).toFixed(4));
  comprobar("mediana = 4,5", mediana(x) === 4.5, mediana(x));
  const iguales = [[1, 1, 1], [2, 2, 2], [4, 4, 4], [5, 5, 5]];
  comprobar("alfa de Cronbach con ítems idénticos = 1", cerca(alfaCronbach(iguales).alfa, 1), alfaCronbach(iguales).alfa.toFixed(3));
  // Fórmula alternativa, independiente: α = k·c̄ / (v̄ + (k−1)·c̄)
  const r = azar(7), m = Array.from({ length: 30 }, () => { const b = r() * 3; return Array.from({ length: 4 }, () => Math.round(1 + b + r() * 2)); });
  const k = 4, cov = (a: number[], b: number[]) => { const ma = media(a), mb = media(b); return a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / (a.length - 1); };
  const colm = (j: number) => m.map((f) => f[j]);
  let sv = 0, sc = 0, nc = 0;
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { if (i === j) sv += cov(colm(i), colm(j)); else { sc += cov(colm(i), colm(j)); nc++; } }
  const alt = (k * (sc / nc)) / (sv / k + (k - 1) * (sc / nc));
  comprobar("alfa coincide con la fórmula de covarianzas medias", cerca(alfaCronbach(m).alfa, alt, 1e-9), alt.toFixed(4));
  const kw = kruskalWallis([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  comprobar("Kruskal–Wallis {1,2,3},{4,5,6},{7,8,9}: H = 7,2", cerca(kw.H, 7.2), kw.H.toFixed(4));
  comprobar("… p = e^(−3,6) = 0,02732", cerca(kw.p, Math.exp(-3.6)), kw.p.toFixed(5));
  const kwE = kruskalWallis([[1, 1, 2], [2, 3, 3]]);
  comprobar("Kruskal–Wallis con empates: 3,048 sin corregir → 3,333 corregido", kwE.H > 3.0476 && cerca(kwE.H, 10 / 3, 1e-3), kwE.H.toFixed(3));
  comprobar("χ² gl=1: P(≥ 3,8415) = 0,05", cerca(chiCuadradoCola(3.841459, 1), 0.05, 1e-5), chiCuadradoCola(3.841459, 1).toFixed(5));
  comprobar("χ² gl=3: P(≥ 7,8147) = 0,05", cerca(chiCuadradoCola(7.814728, 3), 0.05, 1e-5), chiCuadradoCola(7.814728, 3).toFixed(5));
  const sg = pruebaSignos([5, 5, 5, 5, 5, 5, 5, 5, 1, 1, 3], [1, 1, 1, 1, 1, 1, 1, 1, 5, 5, 3]);
  comprobar("prueba de signos 8 a 2: p = 2·56/1024 = 0,1094", cerca(sg.p, 0.109375) && sg.iguales === 1, sg.p.toFixed(4));
  const ic1 = icBootstrap([3, 4, 4, 5, 2, 4, 5, 3]), ic2 = icBootstrap([3, 4, 4, 5, 2, 4, 5, 3]);
  comprobar("bootstrap reproducible y contiene la media", ic1[0] === ic2[0] && ic1[1] === ic2[1] && ic1[0] < 3.75 && ic1[1] > 3.75, `${ic1[0].toFixed(2)}–${ic1[1].toFixed(2)}`);

  // -------------------------------------------------------------------
  tit("2 · LECTURA DE LAS RESPUESTAS"); grupos++;
  comprobar("respuestas en número y en texto", valorLikert("4") === 4 && valorLikert("4 · De acuerdo") === 4
    && valorLikert("Totalmente de acuerdo") === 5 && valorLikert("Ni de acuerdo ni en desacuerdo") === 3
    && valorLikert("En desacuerdo") === 2 && valorLikert("totalmente en desacuerdo") === 1 && Number.isNaN(valorLikert("tal vez")), "7 casos");
  const c7 = clasificarColumna("7. Las preparaciones propuestas son viables en nuestra operación real.");
  const c13 = clasificarColumna("Los factores que muestra la explicación me resultan comprensibles.");
  comprobar("cabeceras de formulario en línea: por número y por texto", c7.tipo === "item" && (c7 as any).n === 7 && c13.tipo === "item" && (c13 as any).n === 13, "i7, i13");
  comprobar("la plantilla reconoce los 24 ítems y las 4 abiertas",
    COLUMNAS.map(clasificarColumna).filter((c) => c.tipo === "item").length === N_ITEMS
    && COLUMNAS.map(clasificarColumna).filter((c) => c.tipo === "abierta").length === 4, `${N_ITEMS} + 4`);
  const csvPc = `participante;perfil;${Object.keys(ITEMS).map((n) => `i${n}`).join(";")};a1\nP1;Chef;${Object.keys(ITEMS).map(() => "4").join(";")};"dos\nlíneas; con punto y coma"\n`;
  const lp = leerRespuestas(csvPc);
  comprobar("separador «;» y texto con salto de línea entre comillas", lp.participantes.length === 1 && lp.participantes[0].abiertas.a1 === "dos\nlíneas; con punto y coma"
    && lp.participantes[0].perfil === "chef", leerCsv(csvPc).length + " filas");
  const vacio = `participante,perfil,${Object.keys(ITEMS).map((n) => `i${n}`).join(",")}\nP1,chef,${Object.keys(ITEMS).map((n) => (Number(n) <= 5 ? "" : "4")).join(",")}\nP2,calidad,${Object.keys(ITEMS).map((n) => (Number(n) === 3 ? "x" : "5")).join(",")}\n`;
  const lv = leerRespuestas(vacio), av = analizar(lv.participantes, null);
  comprobar("regla de exclusión: 5 de 24 vacíos (> 20 %) se excluye", av.excluidos.length === 1 && av.excluidos[0].id === "P1", `${av.validos} válido`);
  comprobar("un valor no válido cuenta como vacío y se avisa", lv.avisos.some((a) => a.includes("P2") && a.includes("i3")) && Number.isNaN(lv.participantes[1].r[3]), "i3=«x»");

  // -------------------------------------------------------------------
  tit("3 · CIRCUITO DE LA SESIÓN: DECIDIR, CONSERVAR TRAS REINICIAR, EXPORTAR"); grupos++;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foodloop-validacion-"));
  const archivo = path.join(dir, ".decisiones-sesiones.json");
  const db = baseEnMemoria() as unknown as Db;
  await aplicarEsquema(db);
  await silencio(() => importar("./datos", db));
  const app = crearApp(armarContenedor(db, new RelojSistema(new Date("2026-06-23T12:00:00"))), { config: leerConfiguracion({}) });
  const srv = app.listen(0);
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;
  const j = { "Content-Type": "application/json" };
  const ini = await fetch(`${url}/sesion`, { method: "POST", headers: j, body: JSON.stringify({ correo: "m.calderon@cateringandes.ec", clave: "foodloop2026" }) });
  const cookie = { Cookie: (ini.headers.get("set-cookie") ?? "").split(";")[0] };
  const lotes = await (await fetch(`${url}/lotes`, { headers: cookie })).json() as any[];
  // Como en la sesión: el participante analiza un lote vigente y apto.
  let apto: any = null, rec: any = null;
  for (const l of lotes.filter((x) => x.lote?.aptoReproceso && x.horasRestantes > 0)) {
    rec = await (await fetch(`${url}/recomendaciones`, { method: "POST", headers: { ...j, ...cookie }, body: JSON.stringify({ loteIds: [l.lote.id] }) })).json();
    if (rec.resultados?.length) { apto = l; break; }
  }
  const prop = rec?.resultados?.[0];
  comprobar(`el participante obtiene propuestas para ${apto?.lote?.codigo}`, !!prop?.recomendacionId, rec?.resultados?.length ?? 0);
  if (!prop) throw new Error("Ningún lote vigente recibió propuestas el 23/06/2026.");
  const fb = await fetch(`${url}/feedback`, { method: "POST", headers: { ...j, ...cookie }, body: JSON.stringify({ recomendacionId: prop.recomendacionId, claridad: "confusa" }) });
  const de = await fetch(`${url}/decisiones`, { method: "POST", headers: { ...j, ...cookie }, body: JSON.stringify({ recomendacionId: prop.recomendacionId, recetaId: prop.item?.receta?.id ?? prop.item?.id, accion: "aprobada" }) });
  comprobar(`valora la explicación (${fb.status}) y aprueba la primera propuesta (${de.status})`, fb.status === 201 && de.status === 201, "");
  await guardarDecisiones(db, archivo);
  // Una valoración DESPUÉS de decidir también debe quedar guardada
  const fb2 = await fetch(`${url}/feedback`, { method: "POST", headers: { ...j, ...cookie }, body: JSON.stringify({ recomendacionId: prop.recomendacionId, claridad: "clara" }) });
  await guardarDecisiones(db, archivo);
  srv.close();
  const enDisco = JSON.parse(fs.readFileSync(archivo, "utf8"));
  comprobar("las decisiones se escriben en disco, con el correo de cada cuenta", enDisco.decisiones?.length === 1
    && Object.values(enDisco.cuentas ?? {}).includes("m.calderon@cateringandes.ec"), "1 decisión");
  // «Reinicio»: una base nueva, como la del prototipo al volver a arrancar
  const db2 = baseEnMemoria() as unknown as Db;
  await aplicarEsquema(db2);
  await silencio(() => importar("./datos", db2));
  const recuperadas = await cargarDecisiones(db2, archivo);
  const exp = await exportarDecisiones(db2);
  comprobar("tras reiniciar el prototipo, la decisión se recupera", recuperadas === 1 && exp.length === 1 && exp[0].accion === "aprobada", `${recuperadas}`);
  comprobar(`la exportación conserva quién, posición y la última valoración (${fb2.status})`,
    exp[0].usuario === "Mateo Calderón" && exp[0].posicion === 1 && exp[0].claridad === "clara", exp[0].claridad);
  comprobar("cargar dos veces no duplica", (await cargarDecisiones(db2, archivo)) === 0, "0 nuevas");
  fs.rmSync(dir, { recursive: true, force: true });

  // -------------------------------------------------------------------
  tit("4 · ANÁLISIS COMPLETO SOBRE UN CONJUNTO SIMULADO (marcado como tal)"); grupos++;
  generarPlantillas();
  const { respuestas, decisiones } = simular();
  fs.mkdirSync("validacion/ejemplo", { recursive: true });
  fs.writeFileSync("validacion/ejemplo/respuestas-simuladas.csv", respuestas);
  fs.writeFileSync("validacion/ejemplo/decisiones-simuladas.csv", decisiones);
  const sal = "evidencias/4-analisis-resultados/validacion-ejemplo";
  const leidas = leerRespuestas(respuestas);
  const res = analizar(leidas.participantes, leerDecisiones(decisiones));
  escribirInformes(res, sal, { origen: "validacion/ejemplo/respuestas-simuladas.csv", decisiones: "validacion/ejemplo/decisiones-simuladas.csv", avisos: leidas.avisos, simulado: true });
  comprobar(`18 participantes simulados, 1 excluido por la regla del 20 %`, res.n === 18 && res.excluidos.length === 1, `${res.validos} válidos`);
  comprobar(`las ${DIMENSIONES.length} dimensiones con media, IC y alfa`, res.dimensiones.every((d) => Number.isFinite(d.media) && Number.isFinite(d.ic[0]) && (d.items.length < 2 || Number.isFinite(d.alfa))), "");
  comprobar("Kruskal–Wallis por perfil calculado en cada dimensión", res.porPerfil.every((d) => d.kw && Number.isFinite(d.kw.p)), `${res.porPerfil.length}`);
  comprobar("contraste cuestionario ⇄ valoraciones en la aplicación", !!res.contraste && res.contraste.vinculados.length > 0, `${res.contraste?.vinculados.length} vinculados`);
  comprobar("la discrepancia plantada (P03) se detecta", !!res.contraste?.vinculados.find((v) => v.id === "P03")?.discrepa, "P03");
  const archivos = ["informe.txt", "por-item.csv", "por-dimension.csv", "por-perfil.csv", "abiertas.md", "resultados-articulo.md", "resumen.json"];
  comprobar("siete archivos de resultados", archivos.every((a) => fs.existsSync(path.join(sal, a))), archivos.length);
  comprobar("cada archivo legible advierte que los datos son SIMULADOS",
    ["informe.txt", "abiertas.md", "resultados-articulo.md"].every((a) => /SIMULADOS/.test(fs.readFileSync(path.join(sal, a), "utf8")))
    && JSON.parse(fs.readFileSync(path.join(sal, "resumen.json"), "utf8")).simulado === true, "");
  const otraVez = analizar(leerRespuestas(respuestas).participantes, leerDecisiones(decisiones));
  comprobar("el análisis es determinista (misma entrada, mismas cifras)", JSON.stringify(otraVez) === JSON.stringify(res), "");

  decir("\n  " + "═".repeat(78));
  decir(`  ${hechas} comprobaciones · ${grupos} grupos · ${fallos === 0 ? "todas pasan" : `${fallos} FALLAN`}`);
  decir(`  Ejemplo del análisis (datos simulados): ${sal}/informe.txt`);
  decir("  Con las respuestas reales: npm run validacion:analizar -- validacion/respuestas.csv\n");
  fs.mkdirSync("evidencias/4-analisis-resultados/validacion-ejemplo", { recursive: true });
  fs.writeFileSync("evidencias/4-analisis-resultados/validacion-ejemplo/pruebas.txt", lineas.join("\n") + "\n");
  process.exit(fallos === 0 ? 0 : 1);
}

/**
 * Conjunto SIMULADO, con semilla fija. 18 participantes (7 chefs, 5 de
 * producción, 4 administrativos, 2 de calidad). Planta a propósito lo que
 * el análisis debe encontrar: un participante con 6 ítems vacíos (se
 * excluye) y uno (P03) que valora bien las explicaciones en el
 * cuestionario y las marcó «confusas» al usar la aplicación.
 */
function simular() {
  const r = azar(20261215);
  const perfiles = [...Array(7).fill("chef"), ...Array(5).fill("produccion"), ...Array(4).fill("admin"), ...Array(2).fill("calidad")];
  const sesgo: Record<string, number> = { chef: 0.2, produccion: 0.1, admin: -0.3, calidad: 0 };
  const dificil = new Set([14, 18, 24]);
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const filas = [COLUMNAS.join(",")];
  const dec = ['"decision_id","decidida_en","posicion","aptitud","accion","aprobada","rol","usuario_id","usuario","correo","claridad"'];
  perfiles.forEach((perfil, i) => {
    const id = `P${String(i + 1).padStart(2, "0")}`, cuenta = `participante${i + 1}@ejemplo.ec`;
    const base = 3.6 + sesgo[perfil] + (r() - 0.5) * 1.2;
    const it = Object.keys(ITEMS).map((n) => {
      if (i === 10 && Number(n) <= 6) return "";
      const v = Math.round(base - (dificil.has(Number(n)) ? 0.9 : 0) + (r() - 0.5) * 1.6);
      return String(Math.max(1, Math.min(5, v)));
    });
    if (id === "P03") for (const n of [13, 14, 15, 16]) it[n - 1] = "5";
    const abiertas = [
      r() < 0.5 ? "Al principio no supe dónde estaba el plan del día" : "",
      r() < 0.4 ? "La temperatura de recepción del lote" : "",
      r() < 0.3 ? "Mermas de panadería que salen al final del turno" : "",
      r() < 0.5 ? "Ver la receta completa sin salir de la propuesta" : "",
    ];
    filas.push([id, perfil, cuenta, "2026-12-11", ...it, ...abiertas].map(esc).join(","));
    const nDec = 3 + Math.floor(r() * 3);
    for (let d = 0; d < nDec; d++) {
      const pos = 1 + Math.floor(r() * 3);
      const aprob = r() < (pos === 1 ? 0.75 : 0.45);
      const claridad = id === "P03" ? "confusa" : r() < 0.7 ? "clara" : r() < 0.6 ? "confusa" : "insuficiente";
      dec.push([`${id}-${d}`, "2026-12-11T10:00:00Z", pos, (60 + r() * 30).toFixed(1), aprob ? "aprobada" : "descartada", aprob ? 1 : 0,
        perfil, `u-${i + 1}`, `Participante ${i + 1}`, cuenta, claridad].map((v) => esc(String(v))).join(","));
    }
  });
  return { respuestas: filas.join("\n") + "\n", decisiones: dec.join("\n") + "\n" };
}

principal().catch((e) => { console.error(e); process.exit(1); });
