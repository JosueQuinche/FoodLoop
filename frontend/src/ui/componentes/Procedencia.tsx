/**
 * FoodLoop · Procedencia de los datos (Punto 5)
 *
 * Responde a una sola pregunta, para cualquier dato del sistema: ¿de
 * dónde viene y qué se le hizo? Muestra cuántos registros hay de cada
 * conjunto (real, sintético, desarrollo, operación) y clase, y permite
 * buscar un registro por su código —un lote, una receta, un ingrediente
 * o un día de operación— para ver su archivo, su fila y cada regla que
 * transformó alguno de sus campos.
 *
 * Los datos vienen de `GET /api/procedencia` y `GET /api/procedencia/:codigo`.
 */
import { useEffect, useState } from "react";
import { api, type InformeProcedenciaVista, type ConsultaProcedencia } from "../../infraestructura/adaptadores/salida/http/repositorios";
import { Icono, Distintivo, fmt } from "./UI";

const CLASES: Record<string, { t: string; d: string; tipo: "ok" | "aviso" | "critico" | "neutro" }> = {
  documental: { t: "Documental", d: "Copiado de un documento del centro sin alterarlo.", tipo: "ok" },
  transformado: { t: "Transformado", d: "De origen documental, con campos convertidos o derivados por reglas declaradas.", tipo: "ok" },
  reconstruido: { t: "Reconstruido", d: "Serie que el propio centro declara reconstruida, no registrada en el momento.", tipo: "aviso" },
  simulado: { t: "Simulado", d: "Generado para pruebas. No describe la operación real.", tipo: "critico" },
  registrado: { t: "Registrado", d: "Capturado en FoodLoop por un usuario.", tipo: "ok" },
};
const CONJUNTOS: Record<string, string> = {
  real: "Registros del centro", sintetico: "Eventos sintéticos", desarrollo: "Datos de desarrollo", operacion: "Capturados en la aplicación",
};

export function Procedencia({ notificar }: { notificar: (m: string) => void }) {
  const [inf, setInf] = useState<InformeProcedenciaVista | null>(null);
  const [codigo, setCodigo] = useState("");
  const [res, setRes] = useState<ConsultaProcedencia[] | null>(null);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    api.procedencia().then(setInf).catch((e) =>
      notificar(e instanceof Error ? e.message : "No se pudo cargar la procedencia."));
  }, [notificar]);

  const buscar = async (c = codigo) => {
    if (!c.trim()) return;
    setBuscando(true); setCodigo(c);
    try { setRes(await api.origen(c.trim())); }
    catch (e) { setRes([]); notificar(e instanceof Error ? e.message : "Sin resultados."); }
    finally { setBuscando(false); }
  };

  const porConjunto = new Map<string, number>();
  for (const f of inf?.filas ?? [])
    if (f.coleccion === "mermas") porConjunto.set(f.conjunto, (porConjunto.get(f.conjunto) ?? 0) + f.registros);

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Procedencia de los datos</h1>
          <p>
            Cada registro dice de qué archivo y de qué fila procede, si es documental,
            transformado, reconstruido, simulado o capturado en la aplicación, y qué
            regla escrita produjo cada valor que no se copió tal cual. Los datos
            sintéticos se guardan aparte y nunca entrenan ni evalúan el modelo desplegado.
          </p>
        </div>
      </div>

      <div className="rejilla g4" style={{ marginBottom: 16 }}>
        {["real", "sintetico", "desarrollo", "operacion"].filter((c) => porConjunto.has(c)).map((c) => (
          <div className="kpi" key={c}>
            <div className="l">{CONJUNTOS[c]}</div>
            <div className="v">{fmt(porConjunto.get(c) ?? 0, 0)}</div>
            <div className="d">lotes de merma</div>
          </div>
        ))}
        <div className="kpi">
          <div className="l">Registros sin procedencia</div>
          <div className="v">{fmt((inf?.sinProcedencia ?? []).reduce((a, s) => a + s.registros, 0), 0)}</div>
          <div className="d">en todas las colecciones</div>
        </div>
      </div>

      <div className="tarjeta" style={{ marginBottom: 16 }}>
        <div className="tarjeta-cab"><h3>¿De dónde viene este dato?</h3></div>
        <div className="fila" style={{ gap: 8, flexWrap: "wrap" }}>
          <input className="entrada" style={{ minWidth: 260 }} value={codigo}
            placeholder="Código de lote, receta, ingrediente o fecha AAAA-MM-DD"
            onChange={(e) => setCodigo(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void buscar(); }} />
          <button className="btn btn-primario" aria-disabled={buscando} onClick={() => void buscar()}>
            <Icono n="buscar" s={16} /> {buscando ? "Buscando…" : "Consultar"}
          </button>
          {(inf?.ejemplos ?? []).map((e) => (
            <button key={e.codigo} className="btn btn-sm" title={e.etiqueta} onClick={() => void buscar(e.codigo)}>
              {e.codigo}
            </button>
          ))}
        </div>

        {res && res.length === 0 && <p className="pequeno apagado" style={{ marginTop: 12 }}>Ningún registro con ese código.</p>}
        {res?.map((r) => {
          const p = r.procedencia;
          const k = p ? CLASES[p.clase] : null;
          return (
            <div key={`${r.coleccion}-${r.codigo}`} style={{ marginTop: 16 }}>
              <div className="fila" style={{ gap: 8, flexWrap: "wrap" }}>
                <b>{r.codigo}</b>
                <span className="pequeno apagado">{r.coleccion} · {r.descripcion}</span>
                {k && <Distintivo tipo={k.tipo}>{k.t}</Distintivo>}
                {p && <Distintivo tipo="neutro">{CONJUNTOS[p.conjunto] ?? p.conjunto}</Distintivo>}
              </div>
              {p ? (
                <>
                  <p className="pequeno" style={{ marginTop: 8 }}>
                    {k?.d} Archivo <span className="mono">{p.fuente}{p.fila ? `, línea ${p.fila}` : ""}</span>
                    {p.origen ? <> · origen: {p.origen}</> : null}
                  </p>
                  <table className="tabla-modelo" style={{ marginTop: 8 }}>
                    <thead><tr><th>Campo</th><th>Regla</th><th>Qué hizo</th></tr></thead>
                    <tbody>
                      {r.reglas.length ? r.reglas.map((t) => (
                        <tr key={`${t.campo}-${t.regla}`}>
                          <td className="mono">{t.campo === "*" ? "todo el registro" : t.campo}</td>
                          <td className="mono">{t.regla}<div className="pequeno apagado">{t.tipo}</div></td>
                          <td className="pequeno"><b>{t.titulo}.</b> {t.descripcion}<div className="apagado">{t.donde}</div></td>
                        </tr>
                      )) : (
                        <tr><td colSpan={3} className="pequeno apagado">Ninguna transformación: los valores se copiaron tal cual.</td></tr>
                      )}
                    </tbody>
                  </table>
                  {p.detalle && (
                    <div className="pequeno" style={{ marginTop: 8 }}>
                      {Object.entries(p.detalle).map(([kk, v]) => (
                        <span key={kk} style={{ marginRight: 14 }}><span className="apagado">{kk.replace(/_/g, " ")}:</span> {v}</span>
                      ))}
                    </div>
                  )}
                  {r.observaciones.map((o) => <p key={o} className="pequeno apagado">{o}</p>)}
                </>
              ) : <p className="pequeno apagado">Registro anterior al marcado de procedencia.</p>}
            </div>
          );
        })}
      </div>

      <div className="rejilla" style={{ gridTemplateColumns: "1.2fr 1fr", marginBottom: 16 }}>
        <div className="tarjeta sin-relleno">
          <div className="tarjeta-cab" style={{ padding: "16px 16px 12px", marginBottom: 0 }}>
            <h3>Registros por colección, conjunto y clase</h3>
          </div>
          <table className="tabla-modelo">
            <thead><tr><th>Colección</th><th>Conjunto</th><th>Clase</th><th className="num">Registros</th></tr></thead>
            <tbody>
              {(inf?.filas ?? []).map((f) => (
                <tr key={`${f.coleccion}-${f.conjunto}-${f.clase}`}>
                  <td>{f.coleccion.replace("operacion_diaria", "operación diaria").replace(".produccion", " · producción")}</td>
                  <td>{CONJUNTOS[f.conjunto] ?? f.conjunto}</td>
                  <td><Distintivo tipo={CLASES[f.clase]?.tipo ?? "neutro"}>{CLASES[f.clase]?.t ?? f.clase}</Distintivo></td>
                  <td className="num mono">{fmt(f.registros, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="tarjeta sin-relleno">
          <div className="tarjeta-cab" style={{ padding: "16px 16px 12px", marginBottom: 0 }}>
            <h3>Reglas aplicadas</h3>
          </div>
          <table className="tabla-modelo">
            <thead><tr><th>Regla</th><th>Conjunto</th><th className="num">Registros</th></tr></thead>
            <tbody>
              {(inf?.reglas ?? []).map((r) => (
                <tr key={`${r.regla}-${r.coleccion}-${r.conjunto}`} title={r.titulo}>
                  <td><span className="mono">{r.regla}</span><div className="pequeno apagado">{r.titulo} · {r.coleccion}</div></td>
                  <td>{r.conjunto}</td>
                  <td className="num mono">{fmt(r.registros, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
