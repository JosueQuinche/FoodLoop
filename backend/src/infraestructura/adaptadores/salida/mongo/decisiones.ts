/**
 * FoodLoop · Circuito de retroalimentación (Punto 5)
 *
 * Las decisiones de los usuarios viven dentro del documento de la
 * recomendación que deciden. Este módulo hace que sobrevivan y que se
 * puedan usar para calibrar el modelo:
 *
 *   · `archivarDecisiones` copia cada recomendación decidida a la
 *     colección `decisiones_historicas`, con los lotes y la receta por
 *     CÓDIGO (no por identificador interno, que cambia al reimportar).
 *     El importador lo llama antes de vaciar las recomendaciones, de
 *     modo que recargar los datos ya no borra lo que decidió la cocina.
 *     Es idempotente: una decisión ya archivada no se duplica.
 *
 *   · `exportarDecisiones` devuelve una fila por propuesta decidida, de
 *     las dos fuentes y sin repetir, con lo que la calibración necesita:
 *     el valor de cada factor tal como se mostró, la aptitud, el modo,
 *     la versión del modelo, la decisión, quién la tomó y cuándo.
 */
import type { Db } from "mongodb";
import type { DocRecomendacion, DocMerma, DocReceta, DocDecision, DocFeedback } from "./repositorios";

export interface DocDecisionHistorica {
  _id: string;                       // el id de la decisión (UUID)
  recomendacionId: number;           // id en el momento de decidir; puede no existir ya
  generadaEn: Date;
  versionModelo: string;
  modo: "operacion" | "potencial";
  receta: { codigo: string; nombre: string };
  lotes: { codigo: string; cantidadUsada: number; esPrincipal: boolean; conjunto?: string }[];
  posicion: number;
  aptitud: number;
  factores: DocRecomendacion["factores"];
  decision: DocDecision;
  feedback?: DocFeedback[];
  archivadaEn: Date;
}

export async function archivarDecisiones(db: Db): Promise<{ archivadas: number; yaEstaban: number }> {
  const recs = await db.collection<DocRecomendacion>("recomendaciones")
    .find({ decision: { $exists: true } }).toArray();
  if (!recs.length) return { archivadas: 0, yaEstaban: 0 };
  const [mermas, recetas] = await Promise.all([
    db.collection<DocMerma>("mermas").find().toArray(),
    db.collection<DocReceta>("recetas").find().toArray(),
  ]);
  const merPorId = new Map(mermas.map((m) => [m._id, m]));
  const recPorId = new Map(recetas.map((r) => [r._id, r]));
  const hist = db.collection<DocDecisionHistorica>("decisiones_historicas");
  let archivadas = 0, yaEstaban = 0;
  for (const r of recs) {
    const d = r.decision!;
    if (await hist.findOne({ _id: d.id })) { yaEstaban++; continue; }
    const receta = recPorId.get(r.recetaId);
    await hist.insertOne({
      _id: d.id, recomendacionId: r._id, generadaEn: r.generadaEn,
      versionModelo: r.versionModelo, modo: r.modo ?? "operacion",
      receta: { codigo: receta?.codigo ?? `#${r.recetaId}`, nombre: receta?.nombre ?? "—" },
      lotes: r.aportes.map((a) => {
        const m = merPorId.get(a.mermaId);
        return {
          codigo: m?.codigo ?? `#${a.mermaId}`, cantidadUsada: a.cantidadUsada, esPrincipal: a.esPrincipal,
          ...(m?.procedencia ? { conjunto: m.procedencia.conjunto } : {}),
        };
      }),
      posicion: r.posicion, aptitud: r.aptitud, factores: r.factores, decision: d,
      ...(r.feedback?.length ? { feedback: r.feedback } : {}),
      archivadaEn: new Date(),
    });
    archivadas++;
  }
  return { archivadas, yaEstaban };
}

/** Una fila por propuesta decidida, lista para calibrar. */
export interface FilaDecision {
  decisionId: string;
  fuente: "vigente" | "archivo";
  generadaEn: string;
  decididaEn: string;
  versionModelo: string;
  modo: string;
  receta: string;
  lotes: string;
  conjunto: string;
  posicion: number;
  aptitud: number;
  accion: string;
  aprobada: 0 | 1;
  rol: string;
  usuarioId: string;
  usuario: string;
  motivo: string;
  claridad: string;
  /** Valor de cada factor en [0,1], recuperado de su aporte: aporte / (100 · peso). */
  x: Record<string, number>;
  aportes: Record<string, number>;
}

const xDe = (factores: DocRecomendacion["factores"]) => {
  const x: Record<string, number> = {}, aportes: Record<string, number> = {};
  for (const f of factores) {
    aportes[f.nombre] = f.contribucion;
    if (f.peso !== 0) x[f.nombre] = Math.round((f.contribucion / (100 * f.peso)) * 1e6) / 1e6;
  }
  return { x, aportes };
};

export async function exportarDecisiones(db: Db): Promise<FilaDecision[]> {
  const filas = new Map<string, FilaDecision>();
  const hist = await db.collection<DocDecisionHistorica>("decisiones_historicas").find().toArray();
  for (const h of hist) {
    const { x, aportes } = xDe(h.factores);
    filas.set(h._id, {
      decisionId: h._id, fuente: "archivo",
      generadaEn: h.generadaEn.toISOString(), decididaEn: h.decision.decididaEn.toISOString(),
      versionModelo: h.versionModelo, modo: h.modo, receta: h.receta.codigo,
      lotes: h.lotes.map((l) => l.codigo).join(" "),
      conjunto: [...new Set(h.lotes.map((l) => l.conjunto ?? "—"))].join(" "),
      posicion: h.posicion, aptitud: h.aptitud, accion: h.decision.accion,
      aprobada: h.decision.accion === "aprobada" ? 1 : 0,
      rol: h.decision.rol, usuarioId: h.decision.usuarioId, usuario: h.decision.usuario,
      motivo: h.decision.motivo ?? "", claridad: h.feedback?.at(-1)?.claridad ?? "", x, aportes,
    });
  }
  const recs = await db.collection<DocRecomendacion>("recomendaciones")
    .find({ decision: { $exists: true } }).toArray();
  if (recs.length) {
    const [mermas, recetas] = await Promise.all([
      db.collection<DocMerma>("mermas").find().toArray(),
      db.collection<DocReceta>("recetas").find().toArray(),
    ]);
    const merPorId = new Map(mermas.map((m) => [m._id, m]));
    const recPorId = new Map(recetas.map((r) => [r._id, r]));
    for (const r of recs) {
      const d = r.decision!;
      const { x, aportes } = xDe(r.factores);
      const ls = r.aportes.map((a) => merPorId.get(a.mermaId));
      filas.set(d.id, {
        decisionId: d.id, fuente: "vigente",
        generadaEn: r.generadaEn.toISOString(), decididaEn: d.decididaEn.toISOString(),
        versionModelo: r.versionModelo, modo: r.modo ?? "operacion",
        receta: recPorId.get(r.recetaId)?.codigo ?? `#${r.recetaId}`,
        lotes: ls.map((m, i) => m?.codigo ?? `#${r.aportes[i].mermaId}`).join(" "),
        conjunto: [...new Set(ls.map((m) => m?.procedencia?.conjunto ?? "—"))].join(" "),
        posicion: r.posicion, aptitud: r.aptitud, accion: d.accion,
        aprobada: d.accion === "aprobada" ? 1 : 0, rol: d.rol, usuarioId: d.usuarioId,
        usuario: d.usuario, motivo: d.motivo ?? "", claridad: r.feedback?.at(-1)?.claridad ?? "", x, aportes,
      });
    }
  }
  return [...filas.values()].sort((a, b) => a.decididaEn.localeCompare(b.decididaEn) || a.decisionId.localeCompare(b.decisionId));
}

/** CSV de la exportación, una columna por factor. */
export function decisionesCsv(filas: FilaDecision[]): string {
  const factores = [...new Set(filas.flatMap((f) => Object.keys(f.x)))];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const cab = ["decision_id", "fuente", "generada_en", "decidida_en", "version_modelo", "modo", "receta",
    "lotes", "conjunto", "posicion", "aptitud", "accion", "aprobada", "rol", "usuario_id", "usuario",
    "motivo", "claridad", ...factores.map((f) => `x:${f}`)];
  const lineas = filas.map((f) => [f.decisionId, f.fuente, f.generadaEn, f.decididaEn, f.versionModelo, f.modo,
    f.receta, f.lotes, f.conjunto, f.posicion, f.aptitud, f.accion, f.aprobada, f.rol, f.usuarioId, f.usuario,
    f.motivo, f.claridad, ...factores.map((k) => f.x[k] ?? "")].map(esc).join(","));
  return [cab.map(esc).join(","), ...lineas].join("\n") + "\n";
}
