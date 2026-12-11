import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode, CSSProperties } from "react";
import {
  enUnidad, formatear, formatearCantidad, numero, decimalesDe,
} from "@foodloop/dominio";
import type { UnidadPeso, ImagenReceta } from "@foodloop/dominio";
import { urlImagen } from "../../infraestructura/adaptadores/salida/http/repositorios";

/**
 * Isotipo del cliente.
 *
 * Se usan dos representaciones según el tamaño, y no por capricho: el
 * logotipo completo incluye frutas de pocos píxeles que a 30 px se
 * convierten en manchas de color ilegibles. Por encima de 64 px se
 * muestra la imagen original; por debajo, una reducción vectorial del
 * bucle que conserva la forma y los dos colores de marca.
 *
 * La variante clara del archivo lleva el texto en oscuro, de modo que
 * sobre fondo oscuro se sustituye por la versión aclarada.
 */
export function Logo(
  { tam = 34, mono = false, completo = false }:
  { tam?: number; mono?: boolean; completo?: boolean },
) {
  const [oscuro, setOscuro] = useState(
    () => document.documentElement.dataset.tema === "oscuro");

  useEffect(() => {
    const obs = new MutationObserver(() =>
      setOscuro(document.documentElement.dataset.tema === "oscuro"));
    obs.observe(document.documentElement, {
      attributes: true, attributeFilter: ["data-tema"],
    });
    return () => obs.disconnect();
  }, []);

  if (completo || tam >= 64) {
    return (
      <img
        src={oscuro ? "./foodloop-oscuro.png" : "./foodloop.png"}
        alt="FoodLoop"
        width={tam}
        style={{ height: "auto", display: "block", flex: "none" }}
      />
    );
  }

  // Reducción vectorial: el bucle y la punta de flecha, sin las frutas.
  const v = mono ? "currentColor" : "var(--verde)";
  const n = mono ? "currentColor" : "var(--naranja)";
  return (
    <svg viewBox="0 0 66 40" width={tam} aria-hidden="true" style={{ flex: "none" }}>
      <path d="M33 20 C27 8, 10 8, 8 20 C6 32, 27 32, 33 20" fill="none"
        stroke={v} strokeWidth="5.5" strokeLinecap="round" />
      <path d="M33 20 C39 32, 56 32, 58 20 C59.5 11, 50 6, 42 9.5" fill="none"
        stroke={n} strokeWidth="5.5" strokeLinecap="round" />
      <polygon points="36,10 47,4 47,16" fill={n} />
    </svg>
  );
}

/**
 * Logotipo en horizontal: el icono del cliente, con sus frutas, y el
 * nombre al lado. Es el formato del boceto para la barra de navegación,
 * donde el logotipo vertical quedaría demasiado pequeño para leerse.
 */
export function MarcaHorizontal({ alto = 40 }: { alto?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <img src="./foodloop-icono.png" alt="" height={alto}
        style={{ height: alto, width: "auto", display: "block" }} />
      <span style={{
        fontFamily: "Archivo, system-ui, sans-serif", fontWeight: 700,
        fontSize: alto * 0.62, letterSpacing: "-0.03em", lineHeight: 1,
      }}>
        <span style={{ color: "var(--marca-texto)" }}>Food</span>
        <span style={{ color: "var(--naranja)" }}>Loop</span>
      </span>
    </span>
  );
}

/**
 * Imagen de una preparación.
 *
 * Desde la versión 5 la imagen sale de la base de datos: cada receta
 * puede llevar `imagen` ({ id, mini, alt }), que apunta a dos documentos
 * de la colección `imagenes` servidos por GET /api/imagenes/:id:
 *
 *   id     panorámica 21:9, para la ficha de la receta
 *   mini   cuadrada, para la tarjeta de la recomendación
 *
 * Son dos porque los encuadres no son intercambiables: recortando un
 * cuadrado de una imagen 21:9, del plato quedaría una franja central.
 * Si la receta no tiene imagen en la base se prueban los archivos de
 * `public/recetas` (REC-005.jpg y REC-005-mini.jpg), y si tampoco están
 * se dibuja una carátula con un color estable por receta y el icono de
 * su tipo de proceso: la interfaz nunca muestra un hueco ni una imagen
 * rota.
 *
 * ENTRADA LENTA. La imagen no aparece de golpe a medio cargar: espera a
 * estar descargada y entonces se descubre despacio (opacidad, un leve
 * acercamiento y un desenfoque que se disipa, ~1,6 s). `retardo` la
 * escalona por tarjeta, de modo que las propuestas aparecen una tras
 * otra en el orden del modelo. Con «reducir movimiento» el sistema
 * operativo acorta la transición (ver estilos.css).
 *
 * En la lista se mantiene en un tamaño contenido: sirve para reconocer
 * el plato de un vistazo, no para persuadir. Una imagen que dominara la
 * tarjeta competiría con los factores que el modelo expone.
 */
export function FotoReceta({
  codigo, nombre, tipoProceso, imagen, tam = 76, ancho, panoramica = false, retardo = 0,
}: {
  codigo: string; nombre: string; tipoProceso?: string;
  /** Imagen guardada en la base, si la receta la tiene. */
  imagen?: ImagenReceta;
  tam?: number; ancho?: number | string;
  /** Formato ancho, para mostrar el plato terminado en la ficha. */
  panoramica?: boolean;
  /** Milisegundos antes de empezar la entrada, para escalonar tarjetas. */
  retardo?: number;
}) {
  // Orden de intentos: la imagen de la base en el recorte que
  // corresponde, luego el otro recorte, luego los archivos estáticos y
  // por último la carátula generada.
  const deBase = imagen
    ? panoramica ? [urlImagen(imagen.id)] : [urlImagen(imagen.mini), urlImagen(imagen.id)]
    : [];
  const fuentes = [...deBase, ...(panoramica
    ? [`./recetas/${codigo}.jpg`]
    : [`./recetas/${codigo}-mini.jpg`, `./recetas/${codigo}.jpg`])];
  const [intento, setIntento] = useState(0);
  const [cargada, setCargada] = useState(false);
  const falla = intento >= fuentes.length;
  // Se espera a que el navegador pinte la imagen oculta antes de
  // descubrirla: si ya estaba en caché, sin esta espera aparecería de
  // golpe, sin transición.
  const mostrar = () => requestAnimationFrame(() => requestAnimationFrame(() => setCargada(true)));
  // Otra receta en el mismo componente: se vuelve a empezar.
  useEffect(() => { setIntento(0); setCargada(false); }, [codigo, imagen?.id]);

  // Tono estable por receta: el mismo código produce siempre el mismo
  // color. Se multiplica por 31 en lugar de sumar los caracteres porque
  // los códigos del recetario se diferencian en pocos dígitos y una
  // suma simple los agruparía todos en el mismo rango de color.
  let semilla = 0;
  for (const c of codigo) semilla = (semilla * 31 + c.charCodeAt(0)) % 100_000;
  const tono = (semilla * 47) % 360;
  const glifo = tipoProceso === "conservacion" ? "copo"
    : tipoProceso === "panaderia" ? "pan"
    : tipoProceso === "ensamblaje_frio" ? "hoja" : "olla";

  const estilo: CSSProperties = panoramica
    ? { width: "100%", height: "100%", display: "block" }
    : {
        width: ancho ?? tam, height: tam, flex: "none",
        borderRadius: "var(--r)", display: "block",
      };

  if (!falla)
    return (
      <span className={`foto-marco${panoramica ? " foto-panoramica" : ""}`} style={estilo}>
        <img key={fuentes[intento]} src={fuentes[intento]}
          alt={imagen?.alt ? `${nombre}: ${imagen.alt}` : nombre}
          className={`foto-entrada${cargada ? " visible" : ""}`}
          style={{ transitionDelay: cargada ? `${retardo}ms` : "0ms" }}
          ref={(el) => { if (el?.complete && el.naturalWidth > 0 && !cargada) mostrar(); }}
          onLoad={mostrar}
          onError={() => { setCargada(false); setIntento((i) => i + 1); }}
          loading={panoramica ? "eager" : "lazy"} decoding="async" />
      </span>
    );

  return (
    <div style={{
      ...estilo,
      display: "grid", placeItems: "center", textAlign: "center",
      background: `linear-gradient(135deg, hsl(${tono} 42% 88%), hsl(${(tono + 40) % 360} 50% 78%))`,
      color: `hsl(${tono} 45% 32%)`,
      border: panoramica ? "none" : "1px solid var(--borde)",
    }} className="foto-vacia" role="img" aria-label={`Sin fotografía de ${nombre}`}>
      <div>
        <Icono n={glifo} s={panoramica ? 56 : Math.round(tam * 0.34)} />
        {panoramica && (
          <div style={{
            marginTop: 12, fontSize: 12.5, opacity: .75, maxWidth: "30ch",
            lineHeight: 1.45,
          }}>
            Sin imagen del plato. Se muestra al añadirla en{" "}
            <b style={{ fontFamily: "IBM Plex Mono, monospace" }}>datos/imagenes/</b>
          </div>
        )}
      </div>
    </div>
  );
}

export function Marca({ claro = false }: { claro?: boolean }) {
  return (
    <>
      <Logo tam={30} />
      <span>Food<span style={{ color: claro ? "#FBC490" : "var(--naranja)" }}>Loop</span></span>
    </>
  );
}

const trazos: Record<string, string> = {
  panel: "M3 10.5 12 3l9 7.5M5 10v10h14V10",
  chispa: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z",
  receta: "M4 4.5h6a2.5 2.5 0 0 1 2 2v13a2 2 0 0 0-2-1.5H4zM20 4.5h-6a2.5 2.5 0 0 0-2 2v13a2 2 0 0 1 2-1.5h6z",
  check: "m5 12.5 4.5 4.5L19 7",
  alerta: "M12 4.5 21 19H3zM12 10v4M12 16.5v.01",
  flecha: "M5 12h14M13 6l6 6-6 6",
  salir: "M14 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h8M17 8.5 20.5 12 17 15.5M20 12H9.5",
  sol: "M12 2v2M12 20v2M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5M2 12h2M20 12h2M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5",
  luna: "M20 13.5A8.2 8.2 0 0 1 10.5 4a8.5 8.5 0 1 0 9.5 9.5z",
  plus: "M12 5v14M5 12h14",
  refrescar: "M20 11.5A8 8 0 1 0 18 17M20 6v5.5h-5.5",
  x: "M6 6l12 12M18 6L6 18",
  buscar: "M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4 4",
  box: "M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5 12 12l9-4.5M12 12v9",
  reloj: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7.5V12l3 2",
  hoja: "M5 19c0-8 5-14 15-14 0 10-6 15-14 15zM5 19l8-8",
  olla: "M4 10h16v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM4 10H2.5M20 10h1.5M9 6.5c0-1.2 1-1.6 1-2.8M12 6.5c0-1.2 1-1.6 1-2.8M15 6.5c0-1.2 1-1.6 1-2.8",
  copo: "M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M12 7l2.5-2.5M12 7L9.5 4.5M12 17l2.5 2.5M12 17l-2.5 2.5",
  pan: "M5 10.5c0-2.5 3.1-4.5 7-4.5s7 2 7 4.5v5c0 1.4-1.1 2.5-2.5 2.5h-9A2.5 2.5 0 0 1 5 15.5zM9 6.6V18M15 6.6V18",
  globo: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9M12 3c-2.5 2.6-3.8 5.6-3.8 9s1.3 6.4 3.8 9",
  grupo: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M17.5 13.4a6.5 6.5 0 0 1 4 6.6",
  "flecha-izq": "M19 12H5M11 6l-6 6 6 6",
  usuario: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0",
  escudo: "M12 3l7 3v5.5c0 4.2-2.9 7.6-7 8.5-4.1-.9-7-4.3-7-8.5V6z",
  // Matraz: el laboratorio del modelo.
  matraz: "M9.5 3.5h5M10.5 3.5v5.5L5.2 18.4A1.5 1.5 0 0 0 6.5 20.5h11a1.5 1.5 0 0 0 1.3-2.1L13.5 9V3.5M7.6 14.5h8.8",
  // Capas: las etapas del modelo, una sobre otra.
  capas: "M12 3.5 4 7l8 3.5L20 7zM4 12l8 3.5L20 12M4 16.5 12 20l8-3.5",
};

export function Icono({ n, s = 17 }: { n: keyof typeof trazos | "cerebro" | "sol"; s?: number }) {
  if (n === "cerebro")
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="6" r="2.4" /><circle cx="6.5" cy="16" r="2.4" />
        <circle cx="17.5" cy="16" r="2.4" />
        <path d="M10.6 7.9 7.9 13.9M13.4 7.9l2.7 6M8.9 16h6.2" />
      </svg>
    );
  if (n === "sol")
    return (
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" /><path d={trazos.sol} />
      </svg>
    );
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={trazos[n]} />
    </svg>
  );
}

/** Distintivo de estado. El color nunca va solo: siempre lleva texto. */
export function Distintivo(
  { tipo, children }: { tipo: "ok" | "aviso" | "critico" | "neutro"; children: ReactNode },
) {
  const clase = { ok: "d-ok", aviso: "d-aviso", critico: "d-critico", neutro: "d-neutro" }[tipo];
  return (
    <span className={`distintivo ${clase}`}>
      {tipo !== "neutro" && <span className="punto" />}
      {children}
    </span>
  );
}

export function useTema() {
  const [tema, setTema] = useState<"claro" | "oscuro">("claro");
  useEffect(() => { document.documentElement.dataset.tema = tema; }, [tema]);
  return { tema, alternar: () => setTema((t) => (t === "claro" ? "oscuro" : "claro")) };
}

/**
 * Unidad en que se muestran los pesos.
 *
 * Va en un contexto y no en props, a diferencia del tema, porque un peso
 * se pinta en sitios que no comparten camino —el panel, las gráficas, el
 * formulario de registro, la ficha de la receta— y pasarla a mano
 * obligaría a tocar la firma de media interfaz cada vez que aparece una
 * cifra nueva.
 *
 * Se recuerda en `sessionStorage` y no en `localStorage` a propósito: en
 * una cocina el equipo es compartido, de modo que la unidad es
 * preferencia de quien está en el turno, no del navegador.
 */
const CLAVE_UNIDAD = "foodloop.unidad";

interface Pesos {
  unidad: UnidadPeso;
  fijar: (u: UnidadPeso) => void;
  /** Solo la cifra, para los sitios que pintan la unidad en otro elemento. */
  valor: (kg: number, decimales?: number) => string;
  /** Cifra y unidad juntas: «4,5 kg». */
  peso: (kg: number, decimales?: number) => string;
  /** Cantidad con su unidad de almacenamiento: convierte solo si es masa. */
  cantidad: (valor: number, unidadBase?: string, decimales?: number) => string;
  /** El número en la unidad activa, para las gráficas, que escalan. */
  crudo: (kg: number) => number;
}

const CtxUnidad = createContext<Pesos | null>(null);

export function ProveedorUnidad({ children }: { children: ReactNode }) {
  const [unidad, setUnidad] = useState<UnidadPeso>(() => {
    try {
      const u = sessionStorage.getItem(CLAVE_UNIDAD);
      return u === "lb" || u === "g" ? u : "kg";
    }
    catch { return "kg"; }   // modo privado o almacenamiento bloqueado
  });

  const pesos = useMemo<Pesos>(() => ({
    unidad,
    fijar: (u) => {
      setUnidad(u);
      try { sessionStorage.setItem(CLAVE_UNIDAD, u); } catch { /* no crítico */ }
    },
    valor: (kg, d = 1) => numero(enUnidad(kg, unidad), decimalesDe(unidad, d)),
    peso: (kg, d = 1) => formatear(kg, unidad, d),
    cantidad: (v, base, d = 1) => formatearCantidad(v, base, unidad, d),
    crudo: (kg) => enUnidad(kg, unidad),
  }), [unidad]);

  return <CtxUnidad.Provider value={pesos}>{children}</CtxUnidad.Provider>;
}

export function useUnidad(): Pesos {
  const ctx = useContext(CtxUnidad);
  // Fallar aquí es preferible a pintar kilogramos en silencio donde se
  // esperaban libras: es un error de montaje, no una condición de uso.
  if (!ctx) throw new Error("useUnidad se usó fuera de ProveedorUnidad.");
  return ctx;
}

/**
 * Selector de unidad, en la barra superior.
 *
 * Reutiliza `.rolbar` y `.selector`, que ya están estilados: el
 * desplegable del sistema pinta sus `<option>` fuera de la página y solo
 * se leen en tema oscuro por el token `--solido` que esas clases ya
 * aplican. Inventar un estilo nuevo aquí volvería a traer el gris sobre
 * gris que se arregló una vez.
 */
export function SelectorUnidad() {
  const { unidad, fijar } = useUnidad();
  return (
    <label className="rolbar" title="Unidad en que se muestran las cantidades">
      <span className="pequeno apagado">Unidad</span>
      <select className="selector" value={unidad}
        aria-label="Unidad en que se muestran las cantidades"
        onChange={(e) => fijar(e.target.value as UnidadPeso)}>
        <option value="kg">kg</option>
        <option value="g">g</option>
        <option value="lb">lb</option>
      </select>
    </label>
  );
}

export function Aviso({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return <div className="aviso-flotante" role="status" aria-live="polite">{texto}</div>;
}

/**
 * Formato numérico de toda la interfaz.
 *
 * Delega en el dominio en lugar de repetir la llamada a `toLocaleString`:
 * las cantidades convertidas a libras se formatean allí, y dos copias del
 * mismo formateador acabarían separándose en los decimales.
 */
export const fmt = numero;
