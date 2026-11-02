/**
 * FoodLoop · Plan del día (Punto 2)
 *
 * El resto de la aplicación responde «¿qué hago con ESTOS lotes?». Esta
 * pantalla responde «¿cómo reparto TODO el excedente pendiente entre
 * varias recetas a la vez?», con la capacidad de cada área como límite.
 *
 * El cálculo vive en el dominio (`servicios/optimizacion/`) y llega por
 * `POST /api/plan`. Aquí solo se pinta: el plan óptimo, el que habría
 * salido usando el motor lote a lote sobre los mismos lotes, y lo que el
 * resolvedor puede afirmar de su solución (óptimo demostrado o brecha).
 */
import { useCallback, useEffect, useState } from "react";
import type { SalidaPlan, PlanDiaVista } from "@foodloop/dominio";
import { api } from "../../infraestructura/adaptadores/salida/http/repositorios";
import { Icono, Distintivo, fmt, useUnidad } from "./UI";

const CAPACIDADES = [
  { v: 60, t: "60 min" }, { v: 120, t: "120 min" }, { v: 240, t: "240 min" }, { v: 1440, t: "Sin límite práctico" },
];

const pctMejora = (a: number, b: number) => (b > 0 ? (a / b - 1) * 100 : 0);

function BarrasArea({ plan }: { plan: PlanDiaVista }) {
  return (
    <div className="pila" style={{ gap: 12 }}>
      {plan.minutosPorArea.map((m) => {
        const cuota = m.capacidad > 0 && Number.isFinite(m.capacidad) ? Math.min(1, m.usados / m.capacidad) : 0;
        return (
          <div key={m.areaId}>
            <div className="fila" style={{ justifyContent: "space-between" }}>
              <span className="pequeno">{m.area}</span>
              <span className="mono pequeno">{m.usados} / {Number.isFinite(m.capacidad) ? m.capacidad : "∞"} min</span>
            </div>
            <div className="pista" style={{ marginTop: 6 }}>
              <div className="relleno" style={{ transform: `scaleX(${cuota})` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TablaPlan({ plan, compacta = false }: { plan: PlanDiaVista; compacta?: boolean }) {
  const { peso } = useUnidad();
  if (!plan.asignaciones.length)
    return <p className="pequeno apagado">Ninguna preparación cabe con estas condiciones.</p>;
  return (
    <table className="tabla-modelo">
      <thead>
        <tr>
          <th>Receta</th>
          {!compacta && <th>Área</th>}
          <th>Lotes que consume</th>
          <th className="num">Merma</th>
          {!compacta && <th className="num">Porciones</th>}
          <th className="num">Aptitud</th>
        </tr>
      </thead>
      <tbody>
        {plan.asignaciones.map((a) => (
          <tr key={a.receta.id}>
            <td>
              <div className="fuerte">{a.receta.nombre}</div>
              <div className="mono pequeno apagado">
                {a.receta.codigo} · {a.receta.minutos} min
                {!a.autorizable && <> · <span title="Falta dictamen o temperatura medidos">no autorizable aún</span></>}
              </div>
            </td>
            {!compacta && <td>{a.receta.area}</td>}
            <td>
              <div className="pila" style={{ gap: 2 }}>
                {a.lotes.map((l) => (
                  <span key={l.id} className="pequeno">
                    <span className="mono">{l.codigo}</span> · {l.ingrediente.toLowerCase()} · {peso(l.kg, 2)}
                    {l.kg < l.cantidad - 0.01 && <span className="apagado"> de {peso(l.cantidad, 2)}</span>}
                    <span className="apagado"> · {l.horasRestantes} h</span>
                  </span>
                ))}
              </div>
            </td>
            <td className="num mono fuerte">{peso(a.kg, 2)}</td>
            {!compacta && <td className="num mono">{a.porciones}</td>}
            <td className="num mono">{fmt(a.aptitud, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PlanDia({ notificar }: { notificar: (t: string) => void }) {
  const { peso, valor, unidad } = useUnidad();
  const [capacidad, setCapacidad] = useState(120);
  const [modo, setModo] = useState<"operacion" | "potencial">("operacion");
  const [salida, setSalida] = useState<SalidaPlan | null>(null);
  const [cargando, setCargando] = useState(false);

  const calcular = useCallback(async (m = modo, c = capacidad) => {
    setCargando(true);
    try { setSalida(await api.plan({ modo: m, capacidadMin: c })); }
    catch (e) { notificar(e instanceof Error ? e.message : "No se pudo calcular el plan."); }
    finally { setCargando(false); }
  }, [modo, capacidad, notificar]);

  // Cambiar el modo o la capacidad recalcula: el plan en pantalla siempre
  // corresponde a los controles que se ven.
  useEffect(() => { void calcular(modo, capacidad); }, [modo, capacidad]);   // eslint-disable-line react-hooks/exhaustive-deps

  const o = salida?.optimo, r = salida?.referencia, s = o?.solver;
  const sinNadaAutorizable = salida && salida.modo === "operacion" && o && o.asignaciones.length === 0;

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Plan del día</h1>
          <p>
            Reparte todo el excedente pendiente entre varias recetas a la vez,
            respetando las reglas sanitarias, la escala de cada receta y los
            minutos que cada área puede dedicar al reproceso. Se resuelve con
            programación entera y se compara con usar el motor lote a lote.
          </p>
        </div>
      </div>

      <div className="tarjeta" style={{ marginBottom: 16 }}>
        <div className="fila" style={{ gap: 16, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label className="pila" style={{ gap: 6 }}>
            <span className="rotulo">Capacidad de reproceso por área</span>
            <select className="selector entrada" value={capacidad}
              onChange={(e) => setCapacidad(Number(e.target.value))}>
              {CAPACIDADES.map((c) => <option key={c.v} value={c.v}>{c.t}</option>)}
            </select>
          </label>
          <div className="pila" style={{ gap: 6 }}>
            <span className="rotulo">Lotes que entran</span>
            <div className="fila" style={{ gap: 6 }}>
              <button className={`btn btn-sm ${modo === "operacion" ? "btn-primario" : ""}`}
                onClick={() => setModo("operacion")}>Solo autorizables</button>
              <button className={`btn btn-sm ${modo === "potencial" ? "btn-primario" : ""}`}
                onClick={() => setModo("potencial")}>Potencial (falta medir)</button>
            </div>
          </div>
          <span className="espacio" />
          <button className="btn btn-primario" aria-disabled={cargando} onClick={() => void calcular()}>
            <Icono n="refrescar" s={16} /> {cargando ? "Calculando…" : "Calcular plan"}
          </button>
        </div>
      </div>

      {sinNadaAutorizable && (
        <div className="aviso aviso-potencial" style={{ marginBottom: 16 }}>
          Ningún lote pendiente tiene dictamen favorable y temperatura medida, de
          modo que no hay nada autorizable que planificar.{" "}
          <button className="btn btn-sm" onClick={() => setModo("potencial")}>
            Ver el plan potencial
          </button>
        </div>
      )}

      {o && r && s && (
        <>
          <div className="rejilla g4" style={{ marginBottom: 16 }}>
            <div className="kpi">
              <div className="l">Merma aprovechada · plan óptimo</div>
              <div className="v">{valor(o.kgAprovechados)} <span className="pequeno apagado">{unidad}</span></div>
              <div className="d">de {peso(o.kgMerma)} · {fmt(o.kgMerma ? (100 * o.kgAprovechados) / o.kgMerma : 0, 0)} %</div>
            </div>
            <div className="kpi">
              <div className="l">Frente al motor lote a lote</div>
              <div className="v">
                {o.kgAprovechados >= r.kgAprovechados ? "+" : ""}{valor(o.kgAprovechados - r.kgAprovechados)}{" "}
                <span className="pequeno apagado">{unidad}</span>
              </div>
              <div className="d">
                {fmt(pctMerma(o.kgAprovechados, r.kgAprovechados), 1)} % kg ·{" "}
                {fmt(pctMerma(o.kgPonderados, r.kgPonderados), 1)} % ponderado
              </div>
            </div>
            <div className="kpi">
              <div className="l">Lotes urgentes (≤ 24 h) aprovechados</div>
              <div className="v">{valor(o.kgUrgentes)} <span className="pequeno apagado">{unidad}</span></div>
              <div className="d">de {peso(o.kgUrgentesTotal)} · motor: {peso(r.kgUrgentes)}</div>
            </div>
            <div className="kpi">
              <div className="l">Resolvedor</div>
              <div className="v" style={{ fontSize: 20 }}>
                {s.estado === "optimo" ? "Óptimo demostrado"
                  : s.estado === "respaldo" ? "Plan de respaldo" : `Brecha ${fmt(100 * s.brecha, 1)} %`}
              </div>
              <div className="d">{o.ms} ms · {s.nodos} nodos · {s.variables} var. · {s.restricciones} restr.</div>
            </div>
          </div>

          <div className="rejilla" style={{ gridTemplateColumns: "1.6fr 1fr", marginBottom: 16 }}>
            <div className="tarjeta sin-relleno">
              <div className="tarjeta-cab" style={{ padding: "16px 16px 12px", marginBottom: 0 }}>
                <h3>Plan óptimo · {o.asignaciones.length} preparaciones</h3>
                <Distintivo tipo={salida.violaciones.length ? "critico" : "ok"}>
                  {salida.violaciones.length ? `${salida.violaciones.length} violaciones` : "0 violaciones · verificado"}
                </Distintivo>
              </div>
              <TablaPlan plan={o} />
            </div>
            <div className="pila">
              <div className="tarjeta">
                <div className="tarjeta-cab"><h3>Minutos por área</h3></div>
                <BarrasArea plan={o} />
              </div>
              <div className="tarjeta">
                <div className="tarjeta-cab"><h3>Qué garantiza el resultado</h3></div>
                <p className="pequeno apagado">
                  {s.estado === "optimo"
                    ? "Ningún otro reparto de estos lotes, con estas reglas y esta capacidad, obtiene un valor mayor: la cota superior coincide con el plan."
                    : `Puede existir un plan mejor, pero como mucho un ${fmt(100 * s.brecha, 1)} % mejor: es la distancia entre el plan y la cota superior demostrada.`}
                </p>
                <div className="separador" />
                <div className="fila" style={{ justifyContent: "space-between" }}>
                  <span className="pequeno">Valor del plan (kg ponderados)</span>
                  <b className="mono">{fmt(s.valor, 2)}</b>
                </div>
                <div className="fila" style={{ justifyContent: "space-between", marginTop: 6 }}>
                  <span className="pequeno">Cota superior</span>
                  <b className="mono">{fmt(s.cota, 2)}</b>
                </div>
                <div className="fila" style={{ justifyContent: "space-between", marginTop: 6 }}>
                  <span className="pequeno">Motor lote a lote</span>
                  <b className="mono">{fmt(s.valorReferencia, 2)}</b>
                </div>
                <p className="pequeno apagado" style={{ marginTop: 10 }}>
                  Cada kilo vale su aptitud (criterio experto + componente
                  aprendido) y un 50 % más si el lote está por vencer.
                </p>
              </div>
            </div>
          </div>

          <div className="rejilla g2" style={{ marginBottom: 16 }}>
            <div className="tarjeta sin-relleno">
              <div className="tarjeta-cab" style={{ padding: "16px 16px 12px", marginBottom: 0 }}>
                <h3>Motor actual, lote a lote · {peso(r.kgAprovechados)}</h3>
              </div>
              <TablaPlan plan={r} compacta />
            </div>
            <div className="tarjeta">
              <div className="tarjeta-cab"><h3>Lotes que quedan sin asignar · {o.lotesSinAsignar.length}</h3></div>
              {o.lotesSinAsignar.length === 0
                ? <p className="pequeno apagado">Todo el excedente queda asignado.</p>
                : (
                  <div className="pila" style={{ gap: 8 }}>
                    {o.lotesSinAsignar.map((l) => (
                      <div key={l.id}>
                        <div className="pequeno">
                          <span className="mono">{l.codigo}</span> · {l.ingrediente.toLowerCase()} · {peso(l.kgRestante, 2)}
                        </div>
                        <div className="pequeno apagado">{l.motivo}</div>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

const pctMerma = pctMejora;
