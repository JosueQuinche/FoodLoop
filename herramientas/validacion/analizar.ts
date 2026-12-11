/**
 * FoodLoop · Punto 9 · Análisis de la evaluación con usuarios
 *
 *     npm run validacion:analizar -- validacion/respuestas.csv
 *     npm run validacion:analizar -- validacion/respuestas.csv --decisiones=validacion/decisiones.csv
 *
 * Lee las respuestas al cuestionario de INSTRUMENTO-EVALUACION.md (24
 * ítems de Likert y 4 preguntas abiertas) y, si existen, las decisiones
 * que los participantes tomaron en la aplicación durante la sesión
 * (`npm run validacion:exportar`). Produce en
 * evidencias/4-analisis-resultados/validacion/:
 *
 *   informe.txt        el análisis completo, para leer y citar
 *   por-item.csv       media, desviación, mediana, % favorable y distribución de cada ítem
 *   por-dimension.csv  las 8 dimensiones: media, DE, IC 95 %, % favorable, alfa de Cronbach
 *   por-perfil.csv     cada dimensión por perfil, con Kruskal–Wallis
 *   abiertas.md        las respuestas abiertas, textuales, agrupadas por pregunta
 *   resultados-articulo.md  borrador del párrafo de resultados con las cifras
 *   resumen.json       todo lo anterior en un archivo
 *
 * El análisis es el que el instrumento declara de antemano («Análisis
 * previsto»), y las reglas se fijan antes de ver los datos:
 *   · se excluye a quien dejó sin responder más del 20 % de los ítems;
 *   · la puntuación de una dimensión es la media de sus ítems
 *     respondidos, si respondió al menos la mitad;
 *   · «favorable» es una puntuación ≥ 4 (de acuerdo o totalmente).
 *
 * Acepta el CSV de la plantilla (validacion/respuestas-plantilla.csv) y
 * también la exportación de un formulario en línea: las columnas de los
 * ítems se reconocen por «i7», por el número al principio («7. Las
 * preparaciones…») o por el texto del ítem; separador «,» o «;»; las
 * respuestas como número (4) o como texto («De acuerdo»).
 */
import fs from "node:fs";
import path from "node:path";
import { DIMENSIONES, ITEMS, N_ITEMS, ABIERTAS, PERFILES, normalizarPerfil } from "./cuestionario";
import {
  media, desviacion, mediana, alfaCronbach, lecturaAlfa, icBootstrap, kruskalWallis, pruebaSignos, r2, r3, pct,
} from "./estadistica";

// ---------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------
export function leerCsv(texto: string): string[][] {
  texto = texto.replace(/^﻿/, "");
  const primera = texto.split(/\r?\n/, 1)[0] ?? "";
  const fuera = primera.replace(/"[^"]*"/g, "");
  const sep = (fuera.match(/;/g)?.length ?? 0) > (fuera.match(/,/g)?.length ?? 0) ? ";" : ",";
  const filas: string[][] = [];
  let fila: string[] = [], campo = "", comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      fila.push(campo); campo = "";
      if (fila.some((v) => v.trim() !== "")) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  fila.push(campo);
  if (fila.some((v) => v.trim() !== "")) filas.push(fila);
  return filas;
}

const normal = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** Una respuesta de Likert, como número o como texto. NaN si está vacía o no es válida. */
export function valorLikert(v: string): number {
  const t = normal(v);
  if (!t) return NaN;
  const num = t.match(/^([1-5])(?:[.,]0+)?(?:\b|$)/);
  if (num) return Number(num[1]);
  if (t.startsWith("ni de acuerdo") || t === "neutral" || t === "indiferente") return 3;
  if (t.startsWith("totalmente en desacuerdo") || t.startsWith("muy en desacuerdo")) return 1;
  if (t.startsWith("en desacuerdo")) return 2;
  if (t.startsWith("totalmente de acuerdo") || t.startsWith("muy de acuerdo")) return 5;
  if (t.startsWith("de acuerdo")) return 4;
  return NaN;
}

type Columna = { tipo: "item"; n: number } | { tipo: "abierta"; id: string }
  | { tipo: "participante" | "perfil" | "cuenta" | "fecha" } | { tipo: "otra" };

export function clasificarColumna(cab: string): Columna {
  const h = normal(cab);
  let m = h.match(/^i(\d{1,2})$/) ?? h.match(/^(?:item|pregunta)?\s*(\d{1,2})\s*[.):\-]/);
  if (m && ITEMS[Number(m[1])]) return { tipo: "item", n: Number(m[1]) };
  const a = h.match(/^a([1-4])$/);
  if (a) return { tipo: "abierta", id: `a${a[1]}` };
  for (const [n, texto] of Object.entries(ITEMS))
    if (h.includes(normal(texto).slice(0, 30))) return { tipo: "item", n: Number(n) };
  for (const ab of ABIERTAS)
    if (h.includes(normal(ab.texto).replace(/[¿?]/g, "").slice(0, 25))) return { tipo: "abierta", id: ab.id };
  if (/^(participante|id|codigo|código)$/.test(h)) return { tipo: "participante" };
  if (/^(perfil|rol|puesto|cargo)/.test(h)) return { tipo: "perfil" };
  if (/^(cuenta|correo|usuario|email|e-mail|direccion de correo)/.test(h)) return { tipo: "cuenta" };
  if (/^(fecha|marca temporal|timestamp)/.test(h)) return { tipo: "fecha" };
  return { tipo: "otra" };
}

export interface Participante {
  id: string; perfil: string | null; perfilTexto: string; cuenta: string; fecha: string;
  r: Record<number, number>; abiertas: Record<string, string>; invalidos: string[];
}

export function leerRespuestas(texto: string): { participantes: Participante[]; avisos: string[] } {
  const filas = leerCsv(texto);
  const avisos: string[] = [];
  if (filas.length < 2) return { participantes: [], avisos: ["El archivo no tiene respuestas (solo la cabecera o nada)."] };
  const cols = filas[0].map(clasificarColumna);
  const items = new Set(cols.filter((c): c is { tipo: "item"; n: number } => c.tipo === "item").map((c) => c.n));
  const faltan = Object.keys(ITEMS).map(Number).filter((n) => !items.has(n));
  if (faltan.length) avisos.push(`No se encontró la columna de los ítems ${faltan.join(", ")}: cuentan como sin responder.`);
  const otras = filas[0].filter((_, i) => cols[i].tipo === "otra");
  if (otras.length) avisos.push(`Columnas ignoradas: ${otras.map((o) => `«${o}»`).join(", ")}.`);

  const participantes = filas.slice(1).map((f, k) => {
    const p: Participante = { id: "", perfil: null, perfilTexto: "", cuenta: "", fecha: "", r: {}, abiertas: {}, invalidos: [] };
    cols.forEach((c, i) => {
      const v = (f[i] ?? "").trim();
      if (c.tipo === "item") {
        const x = valorLikert(v);
        p.r[c.n] = x;
        if (v && Number.isNaN(x)) p.invalidos.push(`i${c.n}=«${v}»`);
      } else if (c.tipo === "abierta") p.abiertas[c.id] = v;
      else if (c.tipo === "participante") p.id = v;
      else if (c.tipo === "perfil") { p.perfilTexto = v; p.perfil = normalizarPerfil(v); }
      else if (c.tipo === "cuenta") p.cuenta = v;
      else if (c.tipo === "fecha") p.fecha = v;
    });
    if (!p.id) p.id = `P${String(k + 1).padStart(2, "0")}`;
    if (p.perfilTexto && !p.perfil) avisos.push(`${p.id}: perfil «${p.perfilTexto}» no reconocido (chef, produccion, admin o calidad).`);
    if (p.invalidos.length) avisos.push(`${p.id}: respuestas no válidas, cuentan como vacías: ${p.invalidos.join(", ")}.`);
    return p;
  });
  const ids = participantes.map((p) => p.id);
  const repetidos = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (repetidos.length) avisos.push(`Participantes repetidos: ${[...new Set(repetidos)].join(", ")}.`);
  return { participantes, avisos };
}

export interface Decision {
  usuario: string; correo: string; usuarioId: string; rol: string;
  posicion: number; accion: string; aprobada: boolean; claridad: string;
}

export function leerDecisiones(texto: string): Decision[] {
  const filas = leerCsv(texto);
  if (filas.length < 2) return [];
  const cab = filas[0].map((c) => normal(c));
  const col = (n: string) => cab.indexOf(n);
  const [u, co, ui, ro, po, ac, ap, cl] = ["usuario", "correo", "usuario_id", "rol", "posicion", "accion", "aprobada", "claridad"].map(col);
  if (ac < 0) throw new Error("El archivo de decisiones no tiene la columna «accion»: ¿es el de npm run validacion:exportar?");
  return filas.slice(1).map((f) => ({
    usuario: f[u] ?? "", correo: co >= 0 ? f[co] ?? "" : "", usuarioId: ui >= 0 ? f[ui] ?? "" : "",
    rol: f[ro] ?? "", posicion: Number(f[po]) || 0, accion: f[ac] ?? "",
    aprobada: ap >= 0 ? f[ap] === "1" : f[ac] === "aprobada", claridad: cl >= 0 ? (f[cl] ?? "").trim() : "",
  }));
}

// ---------------------------------------------------------------------
// Análisis
// ---------------------------------------------------------------------
export const UMBRAL_FALTANTES = 0.2;
const fav = (x: number) => x >= 4;

export function analizar(todos: Participante[], decisiones: Decision[] | null) {
  const nItems = N_ITEMS;
  const excluidos: { id: string; motivo: string }[] = [];
  const validos = todos.filter((p) => {
    const sin = Object.keys(ITEMS).filter((n) => !Number.isFinite(p.r[Number(n)])).length;
    if (sin / nItems > UMBRAL_FALTANTES) { excluidos.push({ id: p.id, motivo: `${sin} de ${nItems} ítems sin responder` }); return false; }
    return true;
  });

  const items = Object.entries(ITEMS).map(([k, texto]) => {
    const n = Number(k);
    const x = validos.map((p) => p.r[n]).filter(Number.isFinite);
    const dist = [1, 2, 3, 4, 5].map((v) => x.filter((y) => y === v).length);
    return {
      n, texto, dimension: DIMENSIONES.find((d) => d.items.includes(n))!.id, N: x.length,
      media: media(x), de: desviacion(x), mediana: mediana(x),
      favorable: x.length ? x.filter(fav).length / x.length : NaN,
      desacuerdo: x.length ? x.filter((y) => y <= 2).length / x.length : NaN, dist,
    };
  });

  const puntuacion = (p: Participante, d: (typeof DIMENSIONES)[number]) => {
    const x = d.items.map((n) => p.r[n]).filter(Number.isFinite);
    return x.length >= Math.ceil(d.items.length / 2) ? media(x) : NaN;
  };
  const dimensiones = DIMENSIONES.map((d) => {
    const x = validos.map((p) => puntuacion(p, d)).filter(Number.isFinite);
    const a = alfaCronbach(validos.map((p) => d.items.map((n) => p.r[n])));
    return {
      id: d.id, nombre: d.nombre, items: d.items, N: x.length, media: media(x), de: desviacion(x), mediana: mediana(x),
      ic: icBootstrap(x), favorable: x.length ? x.filter(fav).length / x.length : NaN,
      alfa: a.alfa, nAlfa: a.n, lecturaAlfa: d.items.length < 2 ? "—" : lecturaAlfa(a.alfa),
    };
  });
  const global = alfaCronbach(validos.map((p) => Object.keys(ITEMS).map((n) => p.r[Number(n)])));

  const perfilesPresentes = Object.keys(PERFILES).filter((k) => validos.some((p) => p.perfil === k));
  const sinPerfil = validos.filter((p) => !p.perfil).length;
  const porPerfil = DIMENSIONES.map((d) => {
    const grupos = perfilesPresentes.map((k) => validos.filter((p) => p.perfil === k).map((p) => puntuacion(p, d)).filter(Number.isFinite));
    const kw = grupos.filter((g) => g.length >= 2).length >= 2 ? kruskalWallis(grupos.filter((g) => g.length >= 1)) : null;
    return {
      id: d.id, nombre: d.nombre,
      perfiles: Object.fromEntries(perfilesPresentes.map((k, i) => [k, { n: grupos[i].length, media: media(grupos[i]), de: desviacion(grupos[i]) }])),
      kw,
    };
  });

  // Ítems de control: 18 (aprobaría sin verificar) y 19 (confía cuando calla)
  const pares = validos.filter((p) => Number.isFinite(p.r[18]) && Number.isFinite(p.r[19]));
  const control = {
    n: pares.length,
    ambosAltos: pares.filter((p) => p.r[18] >= 4 && p.r[19] >= 4).length,
    ambosBajos: pares.filter((p) => p.r[18] <= 2 && p.r[19] <= 2).length,
    confiaCuandoPropone: pares.filter((p) => p.r[18] >= 4 && p.r[19] <= 2).length,
    confiaCuandoCalla: pares.filter((p) => p.r[18] <= 2 && p.r[19] >= 4).length,
    signos: pruebaSignos(pares.map((p) => p.r[18]), pares.map((p) => p.r[19])),
    media18: media(pares.map((p) => p.r[18])), media19: media(pares.map((p) => p.r[19])),
  };

  // Lo que hicieron en la aplicación
  let sistema = null as null | {
    n: number; usuarios: number; aprobadas: number; primeraN: number; primeraAprobadas: number;
    porRol: Record<string, { n: number; aprobadas: number }>; claridad: Record<string, number>; valoradas: number;
  };
  let contraste = null as null | {
    xaiFavorable: number; clara: number; diferencia: number; aviso: string;
    vinculados: { id: string; xai: number; valoraciones: number; clara: number; discrepa: boolean }[];
  };
  if (decisiones) {
    const porRol: Record<string, { n: number; aprobadas: number }> = {};
    for (const d of decisiones) {
      const r = (porRol[d.rol || "—"] ??= { n: 0, aprobadas: 0 });
      r.n++; if (d.aprobada) r.aprobadas++;
    }
    const claridad: Record<string, number> = { clara: 0, confusa: 0, insuficiente: 0 };
    for (const d of decisiones) if (d.claridad) claridad[d.claridad] = (claridad[d.claridad] ?? 0) + 1;
    const valoradas = Object.values(claridad).reduce((a, b) => a + b, 0);
    const primera = decisiones.filter((d) => d.posicion === 1);
    sistema = {
      n: decisiones.length, usuarios: new Set(decisiones.map((d) => d.usuario || d.usuarioId)).size,
      aprobadas: decisiones.filter((d) => d.aprobada).length,
      primeraN: primera.length, primeraAprobadas: primera.filter((d) => d.aprobada).length,
      porRol, claridad, valoradas,
    };
    const dXai = DIMENSIONES.find((d) => d.id === "xai")!;
    const xai = validos.map((p) => puntuacion(p, dXai)).filter(Number.isFinite);
    const xaiFavorable = xai.length ? xai.filter(fav).length / xai.length : NaN;
    const clara = valoradas ? claridad.clara / valoradas : NaN;
    const vinculados = validos.filter((p) => p.cuenta).map((p) => {
      const c = normal(p.cuenta);
      const suyas = decisiones.filter((d) => [d.usuario, d.correo, d.usuarioId].some((v) => v && normal(v) === c) && d.claridad);
      const x = puntuacion(p, dXai);
      const cl = suyas.length ? suyas.filter((d) => d.claridad === "clara").length / suyas.length : NaN;
      return { id: p.id, xai: x, valoraciones: suyas.length, clara: cl, discrepa: suyas.length > 0 && x >= 4 && cl < 0.5 };
    }).filter((v) => v.valoraciones > 0);
    const diferencia = xaiFavorable - clara;
    contraste = {
      xaiFavorable, clara, diferencia, vinculados,
      aviso: !valoradas ? "No hay valoraciones de las explicaciones registradas en la aplicación: no se puede contrastar."
        : diferencia > 0.2 ? "El cuestionario es más favorable que la valoración en el momento de uso (> 20 puntos): reportar la discrepancia."
        : diferencia < -0.2 ? "La valoración en el momento de uso es más favorable que el cuestionario (> 20 puntos)."
        : "Cuestionario y valoración en el momento de uso coinciden (diferencia ≤ 20 puntos).",
    };
  }

  const porMedia = [...items].filter((i) => Number.isFinite(i.media)).sort((a, b) => a.media - b.media);
  return {
    n: todos.length, validos: validos.length, excluidos, sinPerfil,
    perfiles: Object.fromEntries(Object.keys(PERFILES).map((k) => [k, validos.filter((p) => p.perfil === k).length])),
    items, dimensiones, alfaGlobal: { ...global, lectura: lecturaAlfa(global.alfa) }, porPerfil, control, sistema, contraste,
    masBajos: porMedia.slice(0, 3).map((i) => i.n), masAltos: porMedia.slice(-3).reverse().map((i) => i.n),
    abiertas: ABIERTAS.map((a) => ({
      ...a, respuestas: validos.filter((p) => p.abiertas[a.id]).map((p) => ({ id: p.id, perfil: p.perfil ?? "—", texto: p.abiertas[a.id] })),
    })),
  };
}

export type Resultado = ReturnType<typeof analizar>;

// ---------------------------------------------------------------------
// Informes
// ---------------------------------------------------------------------
const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csv = (cab: string[], filas: unknown[][]) => [cab.map(esc).join(","), ...filas.map((f) => f.map(esc).join(","))].join("\n") + "\n";

export function escribirInformes(r: Resultado, dir: string, o: { origen: string; decisiones?: string; avisos: string[]; simulado?: boolean }) {
  fs.mkdirSync(dir, { recursive: true });
  const L: string[] = [];
  const decir = (s = "") => L.push(s);
  const tit = (s: string) => { decir(`\n  ${s}`); decir("  " + "─".repeat(84)); };
  const SIM = "  ▲▲▲ DATOS SIMULADOS PARA PROBAR EL ANÁLISIS · NO SON RESULTADOS · NO SE REPORTAN ▲▲▲";

  decir("\n  FOODLOOP · PUNTO 9 · EVALUACIÓN CON USUARIOS");
  decir("  " + "═".repeat(84));
  if (o.simulado) decir(SIM);
  decir(`  Respuestas: ${o.origen}`);
  decir(`  Decisiones en la aplicación: ${o.decisiones ?? "no se indicaron (npm run validacion:exportar)"}`);
  decir(`  Participantes: ${r.n} · válidos ${r.validos} · excluidos ${r.excluidos.length} (regla: > ${UMBRAL_FALTANTES * 100} % de ítems sin responder)`);
  decir(`  Perfiles: ${Object.entries(r.perfiles).map(([k, n]) => `${PERFILES[k]} ${n}`).join(" · ")}${r.sinPerfil ? ` · sin perfil ${r.sinPerfil}` : ""}`);
  for (const e of r.excluidos) decir(`    excluido ${e.id}: ${e.motivo}`);
  for (const a of o.avisos) decir(`  ! ${a}`);

  tit("POR DIMENSIÓN · escala 1–5 · favorable = puntuación ≥ 4");
  decir(`  ${"Dimensión".padEnd(40)} ${"n".padStart(3)} ${"media".padStart(6)} ${"DE".padStart(5)} ${"med.".padStart(5)}   ${"IC 95 %".padEnd(11)} ${"favor.".padStart(7)}   alfa`);
  for (const d of r.dimensiones)
    decir(`  ${d.nombre.padEnd(40)} ${String(d.N).padStart(3)} ${r2(d.media).padStart(6)} ${r2(d.de).padStart(5)} ${r2(d.mediana).padStart(5)}   ${`${r2(d.ic[0])}–${r2(d.ic[1])}`.padEnd(11)} ${pct(d.favorable).padStart(7)}   ${d.items.length < 2 ? "—" : `${r2(d.alfa)} (${d.lecturaAlfa})`}`);
  decir(`  Alfa de Cronbach de los ${N_ITEMS} ítems: ${r2(r.alfaGlobal.alfa)} (${r.alfaGlobal.lectura}, ${r.alfaGlobal.n} casos completos)`);
  decir("  IC por bootstrap de percentiles, 2 000 remuestreos, semilla fija. Con alfa < 0,7 la dimensión no se");
  decir("  interpreta como una escala: se comentan sus ítems por separado.");

  tit("POR ÍTEM");
  decir(`  ${"Ítem".padEnd(6)} ${"n".padStart(3)} ${"media".padStart(6)} ${"DE".padStart(5)} ${"med.".padStart(5)} ${"favor.".padStart(7)} ${"desac.".padStart(7)}   1  2  3  4  5`);
  for (const i of r.items)
    decir(`  ${String(i.n).padStart(2)}     ${String(i.N).padStart(3)} ${r2(i.media).padStart(6)} ${r2(i.de).padStart(5)} ${r2(i.mediana).padStart(5)} ${pct(i.favorable).padStart(7)} ${pct(i.desacuerdo).padStart(7)}  ${i.dist.map((v) => String(v).padStart(2)).join(" ")}`);
  decir(`  Peor valorados: ${r.masBajos.map((n) => `${n} («${ITEMS[n].slice(0, 46)}…»)`).join("; ")}`);
  decir(`  Mejor valorados: ${r.masAltos.map((n) => `${n} («${ITEMS[n].slice(0, 46)}…»)`).join("; ")}`);

  tit("POR PERFIL · media de cada dimensión · Kruskal–Wallis (con corrección por empates)");
  const ps = Object.keys(r.perfiles).filter((k) => r.perfiles[k] > 0);
  decir(`  ${"Dimensión".padEnd(40)} ${ps.map((k) => `${k}(${r.perfiles[k]})`.padStart(15)).join("")}   H      p`);
  for (const d of r.porPerfil)
    decir(`  ${d.nombre.padEnd(40)} ${ps.map((k) => r2(d.perfiles[k]?.media).padStart(15)).join("")}   ${d.kw ? `${r2(d.kw.H).padStart(5)}  ${r3(d.kw.p)}` : "  —  (hace falta ≥ 2 perfiles con ≥ 2 personas)"}`);
  decir("  Con grupos tan pequeños, p < 0,05 indica una diferencia que conviene comentar, no una conclusión general.");

  tit("ÍTEMS DE CONTROL · 18 (aprobaría sin verificar) frente a 19 (si no propone nada, hay una razón)");
  const c = r.control;
  decir(`  Participantes con ambos respondidos: ${c.n} · medias ${r2(c.media18)} y ${r2(c.media19)}`);
  decir(`  Ambos altos (≥ 4), confianza coherente:                   ${c.ambosAltos}`);
  decir(`  Confía cuando propone pero no cuando calla (18 ≥ 4, 19 ≤ 2): ${c.confiaCuandoPropone}`);
  decir(`  Confía cuando calla pero verifica lo que propone (18 ≤ 2, 19 ≥ 4): ${c.confiaCuandoCalla}`);
  decir(`  Ambos bajos (≤ 2):                                         ${c.ambosBajos}`);
  decir(`  Prueba de signos 18 vs 19: ${c.signos.mas} más alto en 18, ${c.signos.menos} más alto en 19, ${c.signos.iguales} iguales · p = ${r3(c.signos.p)}`);

  tit("LO QUE HICIERON EN LA APLICACIÓN Y CONTRASTE CON EL CUESTIONARIO");
  if (!r.sistema || !r.contraste) decir("  Sin archivo de decisiones. Exporte las de las sesiones con npm run validacion:exportar.");
  else {
    const s = r.sistema, k = r.contraste;
    decir(`  Decisiones: ${s.n} de ${s.usuarios} usuario(s) · aprobadas ${s.aprobadas} (${pct(s.aprobadas / s.n)})`);
    decir(`  Primera propuesta aprobada: ${s.primeraAprobadas} de ${s.primeraN} (${pct(s.primeraAprobadas / s.primeraN)})`);
    for (const [rol, v] of Object.entries(s.porRol)) decir(`    ${rol.padEnd(12)} ${v.n} decisiones · ${pct(v.aprobadas / v.n)} aprobadas`);
    decir(`  Valoraciones de la explicación: ${s.valoradas} · clara ${s.claridad.clara ?? 0} · confusa ${s.claridad.confusa ?? 0} · insuficiente ${s.claridad.insuficiente ?? 0}`);
    decir(`  Dimensión XAI favorable en el cuestionario: ${pct(k.xaiFavorable)} · «clara» en el momento de uso: ${pct(k.clara)}`);
    decir(`  → ${k.aviso}`);
    if (k.vinculados.length) {
      decir(`  Participantes vinculados por su cuenta (${k.vinculados.length}):`);
      for (const v of k.vinculados)
        decir(`    ${v.id.padEnd(8)} XAI ${r2(v.xai)} · ${v.valoraciones} valoraciones, ${pct(v.clara)} claras${v.discrepa ? "  ← discrepancia: valora bien en el cuestionario y mal al usarlo" : ""}`);
    } else decir("  (Para comparar persona a persona, rellene la columna «cuenta» con el nombre o el correo de su cuenta.)");
  }

  tit("PREGUNTAS ABIERTAS");
  for (const a of r.abiertas) decir(`  ${a.texto}  →  ${a.respuestas.length} respuestas (textuales en abiertas.md)`);
  if (o.simulado) decir("\n" + SIM);
  decir("");
  fs.writeFileSync(path.join(dir, "informe.txt"), L.join("\n"));

  fs.writeFileSync(path.join(dir, "por-item.csv"), csv(
    ["item", "dimension", "texto", "n", "media", "de", "mediana", "favorable", "desacuerdo", "r1", "r2", "r3", "r4", "r5"],
    r.items.map((i) => [i.n, i.dimension, i.texto, i.N, r3(i.media), r3(i.de), i.mediana, r3(i.favorable), r3(i.desacuerdo), ...i.dist])));
  fs.writeFileSync(path.join(dir, "por-dimension.csv"), csv(
    ["dimension", "nombre", "items", "n", "media", "de", "mediana", "ic95_inf", "ic95_sup", "favorable", "alfa", "alfa_n", "lectura_alfa"],
    r.dimensiones.map((d) => [d.id, d.nombre, d.items.join(" "), d.N, r3(d.media), r3(d.de), d.mediana, r3(d.ic[0]), r3(d.ic[1]), r3(d.favorable), r3(d.alfa), d.nAlfa, d.lecturaAlfa])));
  fs.writeFileSync(path.join(dir, "por-perfil.csv"), csv(
    ["dimension", "perfil", "n", "media", "de", "kw_H", "kw_gl", "kw_p"],
    r.porPerfil.flatMap((d) => Object.entries(d.perfiles).map(([k, v]) => [d.id, k, v.n, r3(v.media), r3(v.de), r3(d.kw?.H ?? NaN), d.kw?.gl ?? "", r3(d.kw?.p ?? NaN)]))));

  const md = ["# Preguntas abiertas · respuestas textuales", "",
    o.simulado ? "> **DATOS SIMULADOS PARA PROBAR EL ANÁLISIS. NO SON RESULTADOS.**\n" : "",
    "Se transcriben sin interpretar. Para el artículo, agrúpelas por tema y cite la frecuencia de cada tema y algún ejemplo textual con el perfil, nunca con el nombre.", ""];
  for (const a of r.abiertas) {
    md.push(`## ${a.texto}`, "");
    if (!a.respuestas.length) md.push("*(sin respuestas)*", "");
    for (const x of a.respuestas) md.push(`- **${x.id}** (${PERFILES[x.perfil] ?? "sin perfil"}): ${x.texto}`);
    md.push("");
  }
  fs.writeFileSync(path.join(dir, "abiertas.md"), md.join("\n"));

  fs.writeFileSync(path.join(dir, "resultados-articulo.md"), parrafo(r, !!o.simulado));
  fs.writeFileSync(path.join(dir, "resumen.json"), JSON.stringify({ simulado: !!o.simulado, origen: o.origen, decisiones: o.decisiones ?? null, avisos: o.avisos, ...r }, null, 2));
  return L.join("\n");
}

/** Borrador del párrafo de resultados, con las cifras ya puestas. */
function parrafo(r: Resultado, simulado: boolean): string {
  const coma = (s: string) => s.replace(".", ",");
  const orden = [...r.dimensiones].filter((d) => Number.isFinite(d.media)).sort((a, b) => b.media - a.media);
  const mejor = orden[0], peor = orden.at(-1);
  const corto: Record<string, string> = { chef: "chefs o cocineros", produccion: "responsables de producción", admin: "administrativos", calidad: "de control de calidad" };
  const lista = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(", ")} y ${x.at(-1)}` : x.join(""));
  const per = lista(Object.entries(r.perfiles).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${corto[k]}`));
  const kwSig = r.porPerfil.filter((d) => d.kw && d.kw.p < 0.05);
  const out = [
    "# Borrador · resultados de la evaluación con usuarios", "",
    simulado ? "> **DATOS SIMULADOS. Este borrador solo muestra cómo quedará el texto; no contiene resultados.**\n" : "",
    "> Generado por `npm run validacion:analizar`. Revíselo y redáctelo con su voz: las cifras salen de `informe.txt`.", "",
    `Participaron ${r.validos} personas vinculadas a la operación (${per})${r.excluidos.length ? `; ${r.excluidos.length === 1 ? "1 cuestionario se excluyó" : `${r.excluidos.length} cuestionarios se excluyeron`} por dejar más del 20 % de los ítems sin responder` : ""}. ` +
    `El cuestionario de ${N_ITEMS} ítems mostró una consistencia interna ${r.alfaGlobal.lectura} (α de Cronbach = ${coma(r2(r.alfaGlobal.alfa))}).`, "",
    mejor && peor ? `La dimensión mejor valorada fue **${mejor.nombre.toLowerCase()}** (media ${coma(r2(mejor.media))} sobre 5, DE ${coma(r2(mejor.de))}; ${coma(pct(mejor.favorable))} de valoraciones favorables) ` +
      `y la peor, **${peor.nombre.toLowerCase()}** (media ${coma(r2(peor.media))}, DE ${coma(r2(peor.de))}). ` +
      `Los ítems peor valorados fueron el ${lista(r.masBajos.map(String))} (${r.masBajos.map((n) => `«${ITEMS[n]}»`).join("; ")}).` : "", "",
    (() => { const x = r.dimensiones.find((d) => d.id === "xai")!; return `Sobre la explicabilidad, la dimensión de comprensión de las explicaciones obtuvo una media de ${coma(r2(x.media))} (IC 95 %: ${coma(r2(x.ic[0]))}–${coma(r2(x.ic[1]))}), con un ${coma(pct(x.favorable))} de participantes en valoración favorable.`; })() +
    (r.contraste && r.sistema?.valoradas ? ` Durante el uso, el ${coma(pct(r.contraste.clara))} de las ${r.sistema.valoradas} valoraciones registradas en la aplicación calificó la explicación como «clara». ${r.contraste.aviso}` : ""), "",
    r.sistema ? `En la aplicación se registraron ${r.sistema.n} decisiones; se aprobó el ${coma(pct(r.sistema.aprobadas / r.sistema.n))} de las propuestas y el ${coma(pct(r.sistema.primeraAprobadas / Math.max(1, r.sistema.primeraN)))} de las que el modelo situó en primer lugar.` : "", "",
    kwSig.length ? `Se observaron diferencias entre perfiles en ${kwSig.map((d) => `${d.nombre.toLowerCase()} (Kruskal–Wallis H = ${coma(r2(d.kw!.H))}, p = ${coma(r3(d.kw!.p))})`).join(" y ")}; dado el tamaño de los grupos, se interpretan como indicios.`
      : "No se observaron diferencias significativas entre perfiles (Kruskal–Wallis, p ≥ 0,05), aunque el tamaño de los grupos limita la potencia de la prueba.", "",
    `En los ítems de control, ${r.control.ambosAltos} de ${r.control.n} participantes mostraron una confianza coherente (18 y 19 ≥ 4) y ${r.control.confiaCuandoPropone} confiaron en el sistema cuando propone pero no cuando no propone nada.`, "",
    "**Limitaciones que deben acompañar a estas cifras:** muestra de conveniencia de un solo centro; los participantes conocen el propósito académico; una sola sesión por persona; los casos de la sesión son registros históricos del centro (enero–junio de 2026) y no la operación del día.", "",
  ];
  return out.filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n");
}

// ---------------------------------------------------------------------
async function principal() {
  const args = process.argv.slice(2);
  const archivo = args.find((a) => !a.startsWith("--")) ?? "validacion/respuestas.csv";
  const salida = args.find((a) => a.startsWith("--salida="))?.slice(9) ?? "evidencias/4-analisis-resultados/validacion";
  let decArchivo = args.find((a) => a.startsWith("--decisiones="))?.slice(13);
  if (!decArchivo && fs.existsSync("validacion/decisiones.csv")) decArchivo = "validacion/decisiones.csv";
  if (!fs.existsSync(archivo)) {
    console.error(`\n  No existe ${archivo}.`);
    console.error("  Copie validacion/respuestas-plantilla.csv a validacion/respuestas.csv y transcriba los cuestionarios,");
    console.error("  o exporte las respuestas del formulario en línea a CSV. Para ver el análisis con datos de ejemplo:");
    console.error("  npm run validacion:probar\n");
    process.exit(2);
  }
  const { participantes, avisos } = leerRespuestas(fs.readFileSync(archivo, "utf8"));
  if (!participantes.length) { console.error(`\n  ${archivo}: ${avisos.join(" ")}\n`); process.exit(2); }
  const decisiones = decArchivo ? leerDecisiones(fs.readFileSync(decArchivo, "utf8")) : null;
  const r = analizar(participantes, decisiones);
  const texto = escribirInformes(r, salida, { origen: archivo, decisiones: decArchivo, avisos, simulado: args.includes("--simulado") });
  console.log(texto);
  console.log(`  Informes en ${salida}/ (informe.txt, por-item.csv, por-dimension.csv, por-perfil.csv, abiertas.md, resultados-articulo.md)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  principal().catch((e) => { console.error("\n  No se pudo analizar:", e.message, "\n"); process.exit(1); });
}
