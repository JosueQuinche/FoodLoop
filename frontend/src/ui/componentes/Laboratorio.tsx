/**
 * FoodLoop · Laboratorio del modelo (Punto 3)
 *
 * Un recorrido de siete pasos para demostrar, delante de un tribunal,
 * cómo decide el sistema: qué entra, qué descarta y con qué regla, qué
 * mide, cómo puntúa (y dónde interviene el aprendizaje), por qué gana
 * la primera frente a la segunda, cuánto aguanta la decisión y qué pasa
 * al alterar pesos o condiciones.
 *
 * Todo lo calcula el servidor con el mismo motor que hace las
 * recomendaciones (`POST /api/laboratorio` → `servicios/laboratorio`).
 * Esta pantalla no recalcula ninguna cifra: si mostrara algo distinto de
 * lo que el motor hace, dejaría de ser una demostración.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AnalisisLaboratorio, CandidataLab, CondicionLote, Escenario, SalidaRecomendacion,
} from "@foodloop/dominio";
import { api } from "../../infraestructura/adaptadores/salida/http/repositorios";
import { Distintivo, Icono, fmt, useUnidad } from "./UI";

const PASOS = [
  { t: "Qué entra", codigo: "dominio/src/servicios/motor/e1-entrada.ts",
    demuestra: "El motor recibe los lotes, el catálogo y el instante; no lee el reloj ni la base. Misma entrada, misma salida." },
  { t: "Qué se descarta", codigo: "dominio/src/servicios/motor/e2-restricciones.ts",
    demuestra: "Las reglas sanitarias actúan ANTES de puntuar: lo descartado no llega a tener puntuación que lo rescate." },
  { t: "Qué mide", codigo: "dominio/src/servicios/motor/e3-caracteristicas.ts",
    demuestra: "Cada receta admisible se convierte en siete números en [0,1] y tres señales del historial: eso es lo que se puntúa." },
  { t: "Cómo puntúa", codigo: "dominio/src/servicios/motor/e4-puntuacion.ts",
    demuestra: "Aptitud = (1 − α)·valor experto + α·100·afinidad aprendida. Se ve, para cada candidata, cuánto pone cada parte." },
  { t: "Esta y no la siguiente", codigo: "dominio/src/servicios/laboratorio/index.ts · compararAlternativas",
    demuestra: "Los ocho aportes de la primera y la segunda, lado a lado: qué factores deciden y cuáles juegan en contra." },
  { t: "Cuánto aguanta", codigo: "dominio/src/servicios/laboratorio/index.ts · puntosDeQuiebre",
    demuestra: "Para cada peso y para α, el valor a partir del cual la primera propuesta dejaría de serlo." },
  { t: "Simulador", codigo: "dominio/src/servicios/laboratorio/index.ts · analizarLaboratorio",
    demuestra: "Cambia un peso, α o una condición de un lote y observa cómo cambia el orden y qué reglas entran en juego." },
] as const;

const DICTAMEN: Record<string, { t: string; tipo: "ok" | "aviso" | "critico" }> = {
  apto: { t: "Dictamen favorable", tipo: "ok" },
  pendiente: { t: "Dictamen sin medir", tipo: "aviso" },
  no_apto: { t: "Dictamen desfavorable", tipo: "critico" },
};
const EJES_CORTOS: Record<string, string> = {
  cobertura: "cobertura", aporteMerma: "aporte", urgencia: "urgencia", absorcion: "absorción",
  jerarquia: "jerarquía", aceptacion: "aceptación", cargaArea: "carga",
  frecuenciaMenu: "frecuencia", recenciaMenu: "recencia", absorcionHistorica: "abs. hist.",
};

/* ------------------------------------------------------------------ */

interface Tip { x: number; y: number; contenido: React.ReactNode }

function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const mostrar = (e: React.MouseEvent, contenido: React.ReactNode) =>
    setTip({ x: e.clientX + 14, y: e.clientY + 14, contenido });
  const ocultar = () => setTip(null);
  const nodo = tip
    ? <div className="lab-tip" role="tooltip" style={{ left: Math.min(tip.x, window.innerWidth - 300), top: tip.y }}>{tip.contenido}</div>
    : null;
  return { mostrar, ocultar, nodo };
}

/** Barras apiladas: puntos del criterio experto + puntos del componente aprendido. */
function BarrasAptitud({ candidatas, seleccion, onSeleccion }: {
  candidatas: CandidataLab[]; seleccion: string | null; onSeleccion: (c: string) => void;
}) {
  const { mostrar, ocultar, nodo } = useTip();
  const max = Math.max(100, ...candidatas.map((c) => c.aptitud));
  return (
    <div>
      <div className="lab-leyenda" aria-hidden="true">
        <span><i style={{ background: "var(--serie-experto)" }} />Criterio experto · (1 − α) × valor</span>
        <span><i style={{ background: "var(--serie-aprendido)" }} />Componente aprendido · α × 100 × afinidad</span>
      </div>
      <div role="list">
        {candidatas.map((c) => {
          const ancho = (v: number) => `${(100 * v) / max}%`;
          const tip = (
            <>
              <b>{c.posicion}. {c.nombre}</b><br />
              Experto: {fmt(c.aporteExperto, 1)} (valor {fmt(c.valor, 1)})<br />
              Aprendido: {fmt(c.aporteAprendido, 1)} (afinidad {fmt(c.afinidad * 100, 0)} %, P {fmt(c.probabilidad * 100, 1)} %)<br />
              Aptitud: <b>{fmt(c.aptitud, 1)}</b>
            </>
          );
          return (
            <div key={c.codigo} role="listitem" className="lab-fila-barra" aria-pressed={seleccion === c.codigo}
              onClick={() => onSeleccion(c.codigo)} onMouseMove={(e) => mostrar(e, tip)} onMouseLeave={ocultar}
              aria-label={`${c.nombre}: experto ${fmt(c.aporteExperto, 1)}, aprendido ${fmt(c.aporteAprendido, 1)}, aptitud ${fmt(c.aptitud, 1)}`}>
              <div className="pequeno" style={{ minWidth: 0 }}>
                <span className="mono apagado">{c.posicion}.</span> {c.nombre}
                {!c.autorizable && <span className="apagado"> · falta medir</span>}
              </div>
              <div className="lab-pista">
                <div className={`lab-seg experto ${c.aporteAprendido < 0.05 ? "sola" : ""}`} style={{ width: ancho(c.aporteExperto) }}>
                  {c.aporteExperto >= 6 ? fmt(c.aporteExperto, 1) : ""}
                </div>
                {c.aporteAprendido >= 0.05 && (
                  <div className="lab-seg aprendido" style={{ width: ancho(c.aporteAprendido) }}>
                    {c.aporteAprendido >= 6 ? fmt(c.aporteAprendido, 1) : ""}
                  </div>
                )}
              </div>
              <div className="mono fuerte" style={{ textAlign: "right" }}>{fmt(c.aptitud, 1)}</div>
            </div>
          );
        })}
      </div>
      {nodo}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function Laboratorio({ salida, notificar, onFinalizar }: {
  salida: SalidaRecomendacion | null; notificar: (t: string) => void;
  /** Último paso: vuelve al flujo de decisión con la receta que se estaba analizando. */
  onFinalizar?: (codigoReceta: string | null) => void;
}) {
  const { peso } = useUnidad();
  const [paso, setPaso] = useState(0);
  const [seleccion, setSeleccion] = useState<{ loteIds: number[]; modo: "operacion" | "potencial"; motivo: string } | null>(null);
  const [base, setBase] = useState<AnalisisLaboratorio | null>(null);
  const [sim, setSim] = useState<AnalisisLaboratorio | null>(null);
  const [esc, setEsc] = useState<Escenario>({});
  const [elegida, setElegida] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const temporizador = useRef<number | null>(null);

  // --- qué se analiza: la selección actual o un caso de demostración ---
  useEffect(() => {
    if (salida?.lotes.length) {
      setSeleccion({
        loteIds: salida.lotes.map((l) => l.id), modo: salida.modo ?? "operacion",
        motivo: "la selección que estabas analizando en Recomendaciones",
      });
      return;
    }
    api.casoLaboratorio()
      .then((c) => setSeleccion({ ...c, motivo: c.motivo }))
      .catch((e) => notificar(e instanceof Error ? e.message : "No hay caso de demostración."));
  }, [salida, notificar]);

  useEffect(() => {
    if (!seleccion) return;
    setCargando(true); setSim(null); setEsc({});
    api.laboratorio({ loteIds: seleccion.loteIds, modo: seleccion.modo })
      .then((a) => { setBase(a); setElegida(a.candidatas[0]?.codigo ?? null); })
      .catch((e) => notificar(e instanceof Error ? e.message : "No se pudo analizar."))
      .finally(() => setCargando(false));
  }, [seleccion, notificar]);

  // --- simulador: cada cambio se evalúa en el servidor, con un respiro ---
  const hayEscenario = (e: Escenario) =>
    e.alfa !== undefined || Object.keys(e.pesos ?? {}).length > 0 || (e.condiciones ?? []).length > 0;
  const lanzar = useCallback((e: Escenario) => {
    if (!seleccion) return;
    if (temporizador.current) window.clearTimeout(temporizador.current);
    if (!hayEscenario(e)) { setSim(null); return; }
    temporizador.current = window.setTimeout(() => {
      api.laboratorio({ loteIds: seleccion.loteIds, modo: seleccion.modo, escenario: e })
        .then(setSim).catch((x) => notificar(x instanceof Error ? x.message : "No se pudo simular."));
    }, 250);
  }, [seleccion, notificar]);
  const cambiar = (e: Escenario) => { setEsc(e); lanzar(e); };
  const fijarPeso = (k: string, v: number) => {
    const pesos = { ...(esc.pesos ?? {}) } as Record<string, number>;
    if (base && Math.abs(v - (base.parametros.pesosOriginales as Record<string, number>)[k]) < 1e-9) delete pesos[k];
    else pesos[k] = v;
    cambiar({ ...esc, pesos });
  };
  const fijarAlfa = (v: number) =>
    cambiar({ ...esc, alfa: base && Math.abs(v - base.parametros.alfaOriginal) < 1e-9 ? undefined : v });
  const fijarCondicion = (loteId: number, campo: keyof CondicionLote, v: unknown) => {
    const otras = (esc.condiciones ?? []).filter((c) => c.loteId !== loteId);
    const actual = { ...((esc.condiciones ?? []).find((c) => c.loteId === loteId) ?? { loteId }) } as Record<string, unknown>;
    if (v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v))) delete actual[campo];
    else actual[campo] = v;
    const nueva = Object.keys(actual).length > 1 ? [...otras, actual as unknown as CondicionLote] : otras;
    cambiar({ ...esc, condiciones: nueva });
  };
  const reiniciar = () => { setEsc({}); setSim(null); };

  // Flechas del teclado para recorrer los pasos durante la exposición.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName)) return;
      if (e.key === "ArrowRight") setPaso((p) => Math.min(PASOS.length - 1, p + 1));
      if (e.key === "ArrowLeft") setPaso((p) => Math.max(0, p - 1));
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const candidataElegida = useMemo(
    () => base?.candidatas.find((c) => c.codigo === elegida) ?? base?.candidatas[0] ?? null, [base, elegida]);

  if (!base || !seleccion)
    return <div className="tarjeta"><p className="apagado">{cargando ? "Analizando…" : "Preparando el caso…"}</p></div>;

  const p = PASOS[paso];
  const primera = base.candidatas[0];

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Laboratorio del modelo</h1>
          <p>
            Recorre en siete pasos cómo decide FoodLoop sobre un caso real:
            qué entra, qué descarta y por qué, cómo puntúa, dónde interviene el
            aprendizaje automático y qué ocurre al cambiar sus parámetros.
          </p>
        </div>
      </div>

      <div className="lab-meta">
        <span>Caso: <span className="mono">{base.lotes.map((l) => l.codigo).join(", ")}</span> · {seleccion.motivo}</span>
        <span>Modo <span className="mono">{base.modo}</span></span>
        <span>Modelo <span className="mono">v{base.version}</span></span>
        <span>Análisis en <span className="mono">{base.ms} ms</span></span>
      </div>

      <nav className="lab-pasos" aria-label="Pasos del recorrido">
        {PASOS.map((x, i) => (
          <button key={x.t} className="lab-paso" aria-current={i === paso ? "step" : undefined} onClick={() => setPaso(i)}>
            <span className="n">Paso {i + 1}</span>{x.t}
          </button>
        ))}
      </nav>

      <div className="aviso" style={{ marginBottom: 16 }}>
        <Icono n="cerebro" s={16} />
        <div>
          <div>{p.demuestra}</div>
          <div className="lab-codigo" style={{ marginTop: 4 }}>{p.codigo}</div>
        </div>
      </div>

      {/* ---------------- Paso 1 · Qué entra ---------------- */}
      {paso === 0 && (
        <div className="rejilla g2">
          <div className="tarjeta">
            <div className="tarjeta-cab"><h3>Lotes de la selección</h3></div>
            <div className="pila" style={{ gap: 12 }}>
              {base.lotes.map((l) => (
                <div key={l.id}>
                  <div className="fila" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                    <b>{l.ingrediente} · {peso(l.cantidad, 2)}</b>
                    <Distintivo tipo={DICTAMEN[l.dictamen]?.tipo ?? "neutro"}>{DICTAMEN[l.dictamen]?.t ?? l.dictamen}</Distintivo>
                  </div>
                  <div className="mono pequeno apagado">
                    {l.codigo} · {l.estadoProducto} · {fmt(l.temperaturaC, 1)} °C · vence en {fmt(l.horasRestantes, 1)} h
                  </div>
                  {l.derivados.length > 0 && (
                    <div className="pequeno apagado">Derivado por regla, no medido: {l.derivados.join(", ")}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="tarjeta">
            <div className="tarjeta-cab"><h3>Las seis etapas en esta ejecución</h3></div>
            <table className="tabla-modelo">
              <tbody>
                {base.etapas.map((e) => (
                  <tr key={e.codigo}>
                    <td className="mono fuerte">{e.codigo}</td>
                    <td><div className="fuerte">{e.nombre}</div><div className="pequeno apagado">{e.sale}</div></td>
                    <td className="num mono">{e.ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---------------- Paso 2 · Qué se descarta ---------------- */}
      {paso === 1 && (
        <>
          <div className="rejilla g4" style={{ marginBottom: 16 }}>
            <div className="kpi"><div className="l">Recetas evaluadas</div><div className="v">{base.descartes.total}</div><div className="d">todo el catálogo activo</div></div>
            <div className="kpi"><div className="l">Sin ingrediente en común</div><div className="v">{base.descartes.sinCoincidencia}</div><div className="d">regla R0, estructural</div></div>
            <div className="kpi"><div className="l">Descartadas por reglas</div><div className="v">{base.descartes.grupos.reduce((a, g) => a + g.recetas.length, 0)}</div><div className="d">R1–R5, sanitarias y de proceso</div></div>
            <div className="kpi"><div className="l">Admisibles</div><div className="v">{base.descartes.admisibles}</div><div className="d">las únicas que se puntúan</div></div>
          </div>
          {base.descartes.grupos.length === 0 && (
            <div className="tarjeta" style={{ marginBottom: 12 }}>
              <p className="pequeno">Ninguna receta que comparta ingrediente con estos lotes incumple una regla. Para ver una regla en acción,
                ve al simulador (paso 7) y reduce la vida útil o cambia el dictamen o la temperatura de un lote.</p>
            </div>
          )}
          <div className="pila">
            {base.descartes.grupos.map((g) => (
              <div className="tarjeta sin-relleno" key={g.regla}>
                <div className="tarjeta-cab" style={{ padding: "14px 16px 10px", marginBottom: 0 }}>
                  <h3><span className="mono">{g.regla}</span> · {g.titulo} · {g.recetas.length} recetas</h3>
                </div>
                <div style={{ padding: "0 16px 6px" }}>
                  <p className="pequeno">{g.motivo}</p>
                  <p className="pequeno apagado">{g.fundamento}</p>
                </div>
                <table className="tabla-modelo">
                  <thead><tr><th>Receta</th><th>Lote</th><th>Qué se observó</th></tr></thead>
                  <tbody>
                    {g.recetas.slice(0, 8).map((r) => (
                      <tr key={r.codigo}><td>{r.nombre} <span className="lab-codigo">{r.codigo}</span></td><td className="mono">{r.lote || "conjunto"}</td><td>{r.observado}</td></tr>
                    ))}
                  </tbody>
                </table>
                {g.recetas.length > 8 && <p className="pequeno apagado" style={{ padding: "8px 16px" }}>… y {g.recetas.length - 8} más con la misma regla.</p>}
              </div>
            ))}
            {base.descartes.aplazadas.map((a) => (
              <div className="aviso aviso-potencial" key={a.regla}>
                <span><b>{a.regla} aplazada</b> en {a.recetas} propuestas: {a.motivo}. Se puntúan y se explican, pero salen como no autorizables
                  hasta que se mida. Un lote con dictamen desfavorable no se aplaza nunca.</span>
              </div>
            ))}
          </div>
        </>
      )}

      {/* ---------------- Paso 3 · Qué mide ---------------- */}
      {paso === 2 && (
        <div className="tarjeta sin-relleno">
          <div className="tarjeta-cab" style={{ padding: "14px 16px 10px", marginBottom: 0 }}>
            <h3>Matriz de características · las {base.matriz.length} primeras de {base.descartes.admisibles} admisibles</h3>
          </div>
          <table className="tabla-modelo">
            <thead>
              <tr>
                <th>Receta</th>
                {Object.keys(base.matriz[0]?.valores ?? {}).map((k) => <th key={k} className="num">{EJES_CORTOS[k] ?? k}</th>)}
                {Object.keys(base.matriz[0]?.senales ?? {}).map((k) => <th key={k} className="num" style={{ color: "var(--serie-aprendido)" }}>{EJES_CORTOS[k] ?? k}</th>)}
              </tr>
            </thead>
            <tbody>
              {base.matriz.map((m) => (
                <tr key={m.codigo}>
                  <td>{m.nombre}</td>
                  {[...Object.values(m.valores), ...Object.values(m.senales)].map((v, i) => (
                    <td key={i} className="lab-celda"
                      style={{ background: `color-mix(in srgb, var(--serie-experto) ${Math.round(v * 45)}%, transparent)` }}>
                      {fmt(v, 2)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pequeno apagado" style={{ padding: "10px 16px" }}>
            Las siete primeras columnas son las características del valor experto; las tres en naranja, las señales del
            historial que solo usa el componente aprendido. Todas en [0,1]; el tono más intenso indica un valor más alto.
            Aquí no hay pesos: esta etapa solo mide.
          </p>
        </div>
      )}

      {/* ---------------- Paso 4 · Cómo puntúa ---------------- */}
      {paso === 3 && (
        <div className="rejilla" style={{ gridTemplateColumns: "1.5fr 1fr" }}>
          <div className="tarjeta">
            <div className="tarjeta-cab"><h3>De dónde sale la aptitud de cada candidata</h3></div>
            <BarrasAptitud candidatas={base.candidatas} seleccion={candidataElegida?.codigo ?? null} onSeleccion={setElegida} />
            <p className="pequeno apagado" style={{ marginTop: 10 }}>
              α = {fmt(base.parametros.alfaOriginal, 2)} (cota de diseño {fmt(base.parametros.alfaMaximo, 2)}). Pulsa una barra para ver
              cómo se formó su afinidad aprendida.
            </p>
          </div>
          <div className="pila">
            <div className="tarjeta">
              <div className="tarjeta-cab"><h3>Dónde interviene el aprendizaje</h3></div>
              <p className="pequeno">{base.intervencion.resumen}</p>
              {base.intervencion.primeraSoloAprendizaje && (
                <p className="pequeno apagado" style={{ marginTop: 8 }}>
                  Solo con el componente aprendido (α = 1) la primera sería «{base.intervencion.primeraSoloAprendizaje.nombre}».
                </p>
              )}
            </div>
            {candidataElegida && (
              <div className="tarjeta sin-relleno">
                <div className="tarjeta-cab" style={{ padding: "14px 16px 10px", marginBottom: 0 }}>
                  <h3>Afinidad de «{candidataElegida.nombre}»</h3>
                </div>
                <table className="tabla-modelo">
                  <thead><tr><th>Entrada</th><th className="num">coef.</th><th className="num">log-odds</th></tr></thead>
                  <tbody>
                    <tr><td>Intercepto</td><td /><td className="num mono">{fmt(candidataElegida.interceptoEjecucion, 2)}</td></tr>
                    {candidataElegida.factoresEjecucion.map((f) => (
                      <tr key={f.nombre}>
                        <td><div>{f.nombre}</div><div className="pequeno apagado">{f.valorObservado}</div></td>
                        <td className="num mono">{fmt(f.peso, 2)}</td>
                        <td className="num mono fuerte">{f.contribucion >= 0 ? "+" : ""}{fmt(f.contribucion, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="pequeno apagado" style={{ padding: "10px 16px" }}>
                  Suma = logit → probabilidad {fmt(candidataElegida.probabilidad * 100, 1)} % → afinidad {fmt(candidataElegida.afinidad * 100, 0)} %
                  → aporte {fmt(candidataElegida.aporteAprendido, 1)} puntos.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- Paso 5 · Esta y no la siguiente ---------------- */}
      {paso === 4 && (base.comparacion ? (
        <div className="tarjeta sin-relleno">
          <div className="tarjeta-cab" style={{ padding: "14px 16px 10px", marginBottom: 0 }}>
            <h3>«{base.comparacion.a.nombre}» ({fmt(base.comparacion.a.aptitud, 1)}) frente a «{base.comparacion.b.nombre}» ({fmt(base.comparacion.b.aptitud, 1)})</h3>
          </div>
          <p style={{ padding: "4px 16px 12px" }}>{base.comparacion.resumen}</p>
          <table className="tabla-modelo">
            <thead>
              <tr><th>Factor</th><th className="num">peso</th><th>1.ª · observado</th><th className="num">aporte</th><th>2.ª · observado</th><th className="num">aporte</th><th className="num">diferencia</th></tr>
            </thead>
            <tbody>
              {base.comparacion.filas.map((f) => (
                <tr key={f.factor}>
                  <td>
                    <i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, marginRight: 6,
                      background: f.aprendido ? "var(--serie-aprendido)" : "var(--serie-experto)" }} aria-hidden="true" />
                    {f.factor}
                  </td>
                  <td className="num mono">{fmt(f.peso, 3)}</td>
                  <td className="pequeno">{f.observadoA}</td>
                  <td className="num mono">{fmt(f.aporteA, 1)}</td>
                  <td className="pequeno">{f.observadoB}</td>
                  <td className="num mono">{fmt(f.aporteB, 1)}</td>
                  <td className="num mono fuerte">
                    {Math.abs(f.diferencia) < 0.05 ? "=" : `${f.diferencia > 0 ? "▲ +" : "▼ "}${fmt(f.diferencia, 1)}`}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="fuerte">Aptitud</td><td /><td />
                <td className="num mono fuerte">{fmt(base.comparacion.a.aptitud, 1)}</td><td />
                <td className="num mono fuerte">{fmt(base.comparacion.b.aptitud, 1)}</td>
                <td className="num mono fuerte">{base.comparacion.diferencia >= 0 ? "+" : ""}{fmt(base.comparacion.diferencia, 1)}</td>
              </tr>
            </tbody>
          </table>
          <p className="pequeno apagado" style={{ padding: "10px 16px" }}>
            ▲ a favor de la primera, ▼ a favor de la segunda. En azul los factores expertos y en naranja el componente aprendido.
            Los ocho aportes de cada columna suman exactamente su aptitud.
          </p>
        </div>
      ) : <div className="tarjeta"><p>Hace falta al menos dos candidatas para comparar.</p></div>)}

      {/* ---------------- Paso 6 · Cuánto aguanta ---------------- */}
      {paso === 5 && (
        <div className="rejilla" style={{ gridTemplateColumns: "1.5fr 1fr" }}>
          <div className="tarjeta sin-relleno">
            <div className="tarjeta-cab" style={{ padding: "14px 16px 10px", marginBottom: 0 }}>
              <h3>Puntos de quiebre de «{primera?.nombre}»</h3>
            </div>
            <table className="tabla-modelo">
              <thead><tr><th>Parámetro</th><th className="num">actual</th><th className="num">cambia si baja a</th><th className="num">cambia si sube a</th><th>nueva primera</th></tr></thead>
              <tbody>
                {base.quiebres.map((q) => (
                  <tr key={q.parametro}>
                    <td style={q.parametro === "alfa" ? { fontWeight: 600 } : undefined}>{q.etiqueta}</td>
                    <td className="num mono">{fmt(q.actual, 3)}</td>
                    <td className="num mono">{q.bajando ? fmt(q.bajando.valor, 3) : "—"}</td>
                    <td className="num mono">{q.subiendo ? fmt(q.subiendo.valor, 3) : "—"}</td>
                    <td className="pequeno">{q.bajando?.nuevaPrimera ?? q.subiendo?.nuevaPrimera ?? <span className="apagado">ninguna en el rango</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="pequeno apagado" style={{ padding: "10px 16px" }}>
              Cada fila mueve un solo parámetro, con los demás fijos, en pasos de 0,005 (pesos en [−0,5; 1], α en [0; 1]).
              «—» significa que en ese sentido la primera propuesta no cambia en todo el rango.
            </p>
          </div>
          <div className="pila">
            <div className="tarjeta">
              <div className="tarjeta-cab"><h3>Lectura</h3></div>
              <p className="pequeno">
                {(() => {
                  const pesosQueCambian = base.quiebres.filter((q) => q.parametro !== "alfa" && Number.isFinite(q.margen));
                  const alfa = base.quiebres.find((q) => q.parametro === "alfa");
                  return pesosQueCambian.length === 0
                    ? `Ningún peso experto, por sí solo, cambia la primera propuesta en su rango: la decisión es estable frente al criterio experto. `
                      + (alfa?.bajando ? `Sí cambia al bajar α a ${fmt(alfa.bajando.valor, 3)}: aquí lo que sostiene la decisión es el componente aprendido.` : "")
                    : `El parámetro más sensible es «${[...pesosQueCambian, ...(alfa && Number.isFinite(alfa.margen) ? [alfa] : [])]
                      .sort((a, b) => a.margen - b.margen)[0].etiqueta}»: basta moverlo ${fmt(Math.min(...pesosQueCambian.map((q) => q.margen),
                      alfa?.margen ?? Infinity), 3)} para cambiar la decisión.`;
                })()}
              </p>
            </div>
            {primera && (
              <div className="tarjeta">
                <div className="tarjeta-cab"><h3>Contrafactual de la propuesta</h3></div>
                <div className="contra">{primera.contrafactual}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- Paso 7 · Simulador ---------------- */}
      {paso === 6 && (
        <div className="rejilla" style={{ gridTemplateColumns: "340px 1fr" }}>
          <div className="pila">
            <div className="tarjeta">
              <div className="tarjeta-cab">
                <h3>Parámetros</h3>
                <button className="btn btn-sm" onClick={reiniciar} disabled={!hayEscenario(esc)}>
                  <Icono n="refrescar" s={14} /> Restablecer
                </button>
              </div>
              {(() => {
                const a = esc.alfa ?? base.parametros.alfaOriginal;
                return (
                  <div className="lab-control">
                    <label htmlFor="lab-alfa" className="fuerte">α · peso del componente aprendido</label>
                    <span className={`valor ${esc.alfa !== undefined ? "cambiado" : ""}`}>{fmt(a, 2)}</span>
                    <input id="lab-alfa" type="range" min={0} max={1} step={0.01} value={a}
                      onChange={(e) => fijarAlfa(Number(e.target.value))} />
                  </div>
                );
              })()}
              <p className="pequeno apagado" style={{ margin: "-4px 0 12px" }}>
                0 = solo criterio experto; 1 = solo aprendido. La cota de diseño es {fmt(base.parametros.alfaMaximo, 2)}.
              </p>
              {Object.entries(base.parametros.pesosOriginales).map(([k, orig]) => {
                const v = (esc.pesos as Record<string, number> | undefined)?.[k] ?? orig;
                return (
                  <div className="lab-control" key={k}>
                    <label htmlFor={`lab-${k}`}>{(base.parametros.etiquetas as Record<string, string>)[k]}</label>
                    <span className={`valor ${Math.abs(v - orig) > 1e-9 ? "cambiado" : ""}`}>{fmt(v, 2)}</span>
                    <input id={`lab-${k}`} type="range" min={-0.5} max={1} step={0.01} value={v}
                      onChange={(e) => fijarPeso(k, Number(e.target.value))} />
                  </div>
                );
              })}
            </div>
            <div className="tarjeta">
              <div className="tarjeta-cab"><h3>Condiciones de los lotes</h3></div>
              {base.lotes.map((l) => {
                const c = (esc.condiciones ?? []).find((x) => x.loteId === l.id);
                return (
                  <div key={l.id} className="pila" style={{ gap: 8, marginBottom: 14 }}>
                    <div className="pequeno fuerte">{l.ingrediente} <span className="lab-codigo">{l.codigo}</span></div>
                    <div className="rejilla g2" style={{ gap: 8 }}>
                      <label className="pila" style={{ gap: 4 }}>
                        <span className="rotulo">Vida útil (h)</span>
                        <input className="entrada" type="number" step={0.5} placeholder={fmt(l.horasRestantes, 1)}
                          value={c?.horasVidaUtil ?? ""} onChange={(e) => fijarCondicion(l.id, "horasVidaUtil", e.target.value === "" ? undefined : Number(e.target.value))} />
                      </label>
                      <label className="pila" style={{ gap: 4 }}>
                        <span className="rotulo">Temperatura (°C)</span>
                        <input className="entrada" type="number" step={0.5} placeholder={fmt(l.temperaturaC, 1)}
                          value={c?.temperaturaC ?? ""} onChange={(e) => fijarCondicion(l.id, "temperaturaC", e.target.value === "" ? undefined : Number(e.target.value))} />
                      </label>
                      <label className="pila" style={{ gap: 4 }}>
                        <span className="rotulo">Dictamen</span>
                        <select className="selector entrada" value={c?.dictamen ?? ""} onChange={(e) => fijarCondicion(l.id, "dictamen", e.target.value || undefined)}>
                          <option value="">= {DICTAMEN[l.dictamen]?.t.replace("Dictamen ", "") ?? l.dictamen}</option>
                          <option value="apto">favorable</option>
                          <option value="no_apto">desfavorable</option>
                          <option value="pendiente">sin medir</option>
                        </select>
                      </label>
                      <label className="pila" style={{ gap: 4 }}>
                        <span className="rotulo">Estado</span>
                        <select className="selector entrada" value={c?.estadoProducto ?? ""} onChange={(e) => fijarCondicion(l.id, "estadoProducto", e.target.value || undefined)}>
                          <option value="">= {l.estadoProducto}</option>
                          <option value="crudo">crudo</option>
                          <option value="cocido">cocido</option>
                        </select>
                      </label>
                    </div>
                  </div>
                );
              })}
              {base.modo === "potencial" && (
                <p className="pequeno apagado">
                  En modo potencial la temperatura y un dictamen sin medir no bloquean (se aplazan). Para ver la regla de
                  cadena de frío en acción, analiza un lote con dictamen favorable en modo de operación.
                </p>
              )}
            </div>
          </div>

          <div className="pila">
            {!sim?.simulacion ? (
              <div className="tarjeta">
                <div className="tarjeta-cab"><h3>Mueve un parámetro o cambia una condición</h3></div>
                <p className="pequeno apagado">
                  Cada cambio se evalúa con el motor completo en el servidor. Prueba, por ejemplo, a bajar α a 0 para ver
                  qué propondría solo el criterio experto, o a dejar un lote con 1 h de vida útil para ver la regla R5.
                </p>
              </div>
            ) : (
              <>
                <div className={`aviso ${sim.simulacion.cambios.primeraCambia ? "aviso-potencial" : ""}`}>
                  <Icono n={sim.simulacion.cambios.primeraCambia ? "alerta" : "check"} s={16} />
                  <span>{sim.simulacion.cambios.resumen}</span>
                </div>
                <div className="tarjeta sin-relleno">
                  <div className="tarjeta-cab" style={{ padding: "14px 16px 10px", marginBottom: 0 }}>
                    <h3>El orden antes y después</h3>
                    <span className="pequeno apagado">admisibles {sim.simulacion.cambios.admisiblesBase} → {sim.simulacion.cambios.admisiblesSim}</span>
                  </div>
                  <table className="tabla-modelo">
                    <thead><tr><th>Receta</th><th className="num">antes</th><th className="num">después</th><th className="num">aptitud</th><th>movimiento</th></tr></thead>
                    <tbody>
                      {sim.simulacion.cambios.filas.map((f) => {
                        const mov = f.posBase === null ? "entra" : f.posSim === null ? "sale del top" : f.posBase - f.posSim;
                        return (
                          <tr key={f.codigo}>
                            <td>{f.nombre}</td>
                            <td className="num mono">{f.posBase ?? "—"}</td>
                            <td className="num mono fuerte">{f.posSim ?? "—"}</td>
                            <td className="num mono">{f.aptBase !== null ? fmt(f.aptBase, 1) : "—"} → {f.aptSim !== null ? fmt(f.aptSim, 1) : "—"}</td>
                            <td className="lab-flecha">
                              {typeof mov === "string" ? mov : mov > 0 ? `▲ sube ${mov}` : mov < 0 ? `▼ baja ${-mov}` : "="}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {sim.simulacion.cambios.nuevasDescartadas.length > 0 && (
                  <div className="tarjeta sin-relleno">
                    <div className="tarjeta-cab" style={{ padding: "14px 16px 10px", marginBottom: 0 }}>
                      <h3>Recetas que ahora descartan las reglas · {sim.simulacion.cambios.nuevasDescartadas.length}</h3>
                    </div>
                    <table className="tabla-modelo">
                      <thead><tr><th>Receta</th><th>Regla</th><th>Qué se observó</th></tr></thead>
                      <tbody>
                        {sim.simulacion.cambios.nuevasDescartadas.slice(0, 8).map((d) => (
                          <tr key={d.codigo}><td>{d.nombre}</td><td className="mono pequeno">{d.regla}</td><td className="pequeno">{d.observado}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {sim.simulacion.cambios.rescatadas.length > 0 && (
                  <div className="tarjeta">
                    <div className="tarjeta-cab"><h3>Recetas que vuelven a ser admisibles · {sim.simulacion.cambios.rescatadas.length}</h3></div>
                    <p className="pequeno">{sim.simulacion.cambios.rescatadas.slice(0, 10).map((r) => r.nombre).join(" · ")}</p>
                  </div>
                )}
                {sim.simulacion.candidatas.length > 0 && (
                  <div className="tarjeta">
                    <div className="tarjeta-cab"><h3>Composición de la aptitud en el escenario</h3></div>
                    <BarrasAptitud candidatas={sim.simulacion.candidatas} seleccion={null} onSeleccion={() => {}} />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="fila" style={{ justifyContent: "space-between", marginTop: 18 }}>
        <button className="btn" disabled={paso === 0} onClick={() => setPaso(paso - 1)}>
          <Icono n="flecha-izq" s={15} /> {paso > 0 ? PASOS[paso - 1].t : "Anterior"}
        </button>
        <span className="pequeno apagado">Paso {paso + 1} de {PASOS.length} · también con ← y →</span>
        {paso < PASOS.length - 1 ? (
          <button className="btn btn-primario" onClick={() => setPaso(paso + 1)}>
            {PASOS[paso + 1].t} <Icono n="flecha" s={15} />
          </button>
        ) : (
          <button className="btn btn-primario" onClick={() => onFinalizar?.(candidataElegida?.codigo ?? null)}>
            Finalizar <Icono n="check" s={15} />
          </button>
        )}
      </div>
    </>
  );
}
