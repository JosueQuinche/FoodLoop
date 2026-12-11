/**
 * FoodLoop · Punto 8 · Pruebas de la interfaz de programación (API HTTP)
 *
 *     npm run pruebas:api
 *
 * Levanta la aplicación HTTP que se despliega (crearApp) sobre la base en
 * memoria con los datos del centro y la llama por HTTP como la interfaz:
 *
 *   · cada ruta, con su respuesta correcta y sus errores (400, 401, 403,
 *     404, 409, 415), comprobando el contenido contra la base;
 *   · el contrato de error: todo error es JSON con `error` y `codigo`;
 *   · robustez: una batería de cuerpos malformados contra cada ruta que
 *     escribe o calcula, que no debe producir ningún 500;
 *   · cobertura: las rutas se descubren del propio servidor (no de una
 *     lista escrita a mano) y la prueba falla si alguna no se ejercitó.
 *
 * Escribe evidencias/1-requerimientos/pruebas/api.txt.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { crearApp } from "../../backend/src/infraestructura/adaptadores/entrada/http/app";
import { leerConfiguracion } from "../../backend/src/infraestructura/seguridad/configuracion";
import { EVIDENCIAS } from "../evidencias.mjs";
import { Informe, entornoConDatos } from "./comun";

interface R { status: number; json: any; cab: Headers }

/** Rutas declaradas en la aplicación, leídas de la pila de Express. */
function rutasDeclaradas(app: any): { metodo: string; ruta: string; patron: RegExp }[] {
  const fuera: { metodo: string; ruta: string; patron: RegExp }[] = [];
  const recorrer = (pila: any[], prefijo: string) => {
    for (const capa of pila) {
      if (capa.route) {
        for (const m of Object.keys(capa.route.methods)) {
          const ruta = prefijo + capa.route.path;
          if (ruta === "*" || ruta.endsWith("*")) continue;
          fuera.push({ metodo: m.toUpperCase(), ruta,
            patron: new RegExp("^" + ruta.replace(/:[^/]+/g, "[^/]+") + "$") });
        }
      } else if (capa.name === "router" && capa.handle?.stack) {
        const montaje = capa.regexp?.source === "^\\/api\\/?(?=\\/|$)" ? "/api" : prefijo;
        recorrer(capa.handle.stack, montaje);
      }
    }
  };
  recorrer(app._router.stack, "");
  return fuera.filter((r, i, a) => a.findIndex((x) => x.metodo === r.metodo && x.ruta === r.ruta) === i);
}

async function principal() {
  const I = new Informe("FOODLOOP · PUNTO 8 · PRUEBAS DE LA API HTTP");
  const { db, c, ahora } = await entornoConDatos();
  const app = crearApp(c, {
    config: leerConfiguracion({}),
    rutasPublicas: (r) => r.get("/revision", (_q, s) => { s.json({ revisando: ahora.toISOString(), origen: "./datos" }); }),
  });
  const servidor: Server = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const declaradas = rutasDeclaradas(app);
  const usadas = new Set<string>();

  const pedir = async (metodo: string, ruta: string, o: { cuerpo?: unknown; crudo?: string; cookie?: string; tipo?: string } = {}): Promise<R> => {
    const d = declaradas.find((x) => x.metodo === metodo && x.patron.test(ruta.split("?")[0]));
    if (d) usadas.add(`${d.metodo} ${d.ruta}`);
    const conCuerpo = o.cuerpo !== undefined || o.crudo !== undefined;
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { ...(conCuerpo ? { "Content-Type": o.tipo ?? "application/json" } : {}), ...(o.cookie ? { Cookie: o.cookie } : {}) },
      body: o.crudo ?? (o.cuerpo !== undefined ? JSON.stringify(o.cuerpo) : undefined),
    });
    const t = await r.text();
    let json: unknown = t; try { json = JSON.parse(t); } catch { /* texto */ }
    return { status: r.status, json, cab: r.headers };
  };
  const entrar = async (correo: string) => {
    const r = await fetch(base + "/api/sesion", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ correo, clave: "foodloop2026" }) });
    return (r.headers.get("set-cookie") ?? "").split(";")[0];
  };
  const errorBienFormado = (r: R) => typeof r.json?.error === "string" && /^[A-Z_]+$/.test(r.json?.codigo ?? "");

  I.decir(`  ${declaradas.length} rutas declaradas en el servidor, descubiertas de la propia aplicación`);

  // ------------------------------------------------------------------
  I.grupo("PÚBLICAS · salud, entorno, revisión");
  const salud = await pedir("GET", "/api/salud");
  I.comprobar("GET /api/salud → 200 {estado: ok}", salud.status === 200 && salud.json.estado === "ok");
  const ent = await pedir("GET", "/api/entorno");
  I.comprobar("GET /api/entorno → 200, política de registro y horas de sesión", ent.status === 200 && ent.json.registro === "abierto" && ent.json.sesionHoras === 8);
  const rev = await pedir("GET", "/api/revision");
  I.comprobar("GET /api/revision → el instante de la revisión histórica", rev.status === 200 && rev.json.revisando === ahora.toISOString());

  // ------------------------------------------------------------------
  I.grupo("SESIÓN · POST, GET y DELETE /api/sesion");
  const mal = await pedir("POST", "/api/sesion", { cuerpo: { correo: "m.calderon@cateringandes.ec", clave: "no" } });
  I.comprobar("credenciales erróneas → 401 CREDENCIALES", mal.status === 401 && mal.json.codigo === "CREDENCIALES" && errorBienFormado(mal));
  const vacio = await pedir("POST", "/api/sesion", { cuerpo: {} });
  I.comprobar("cuerpo vacío → 400 DATOS_INCOMPLETOS", vacio.status === 400 && vacio.json.codigo === "DATOS_INCOMPLETOS");
  const chef = await entrar("m.calderon@cateringandes.ec");
  const prod = await entrar("l.ordonez@cateringandes.ec");
  const admin = await entrar("k.jimenez@cateringandes.ec");
  const cal = await entrar("a.vega@cateringandes.ec");
  const yo = await pedir("GET", "/api/sesion", { cookie: chef });
  I.comprobar("GET /api/sesion con sesión → la cuenta, sin hash", yo.status === 200 && yo.json.rol === "chef" && !("claveHash" in yo.json));
  const nadie = await pedir("GET", "/api/sesion");
  I.comprobar("GET /api/sesion sin sesión → 200 null", nadie.status === 200 && nadie.json === null);
  const temporal = await entrar("m.calderon@cateringandes.ec");
  const salir = await pedir("DELETE", "/api/sesion", { cookie: temporal });
  const tras = await pedir("GET", "/api/operacion", { cookie: temporal });
  I.comprobar("DELETE /api/sesion → 204 y el token deja de valer", salir.status === 204 && tras.status === 401 && tras.json.codigo === "SESION_CERRADA");

  // ------------------------------------------------------------------
  I.grupo("CUENTAS · POST /api/usuarios");
  const alta = await pedir("POST", "/api/usuarios", { cuerpo: { correo: "api.prueba@cateringandes.ec", nombre: "Prueba API", rol: "chef", clave: "una-clave-larga" } });
  I.comprobar("alta válida (registro abierto en local) → 201", alta.status === 201 && alta.json.correo === "api.prueba@cateringandes.ec");
  const dup = await pedir("POST", "/api/usuarios", { cuerpo: { correo: "api.prueba@cateringandes.ec", nombre: "Prueba API", rol: "chef", clave: "una-clave-larga" } });
  I.comprobar("correo repetido → 409 CORREO_DUPLICADO", dup.status === 409 && dup.json.codigo === "CORREO_DUPLICADO");
  const rolX = await pedir("POST", "/api/usuarios", { cuerpo: { correo: "x@y.ec", nombre: "Equis Ye", rol: "root", clave: "una-clave-larga" } });
  I.comprobar("perfil inexistente → 400 ROL_INVALIDO", rolX.status === 400 && rolX.json.codigo === "ROL_INVALIDO");

  // ------------------------------------------------------------------
  I.grupo("LECTURA · operación, lotes, estadísticas, inventario, histórico, maestros");
  const op = await pedir("GET", "/api/operacion", { cookie: prod });
  const nMermas = await db.collection("mermas").countDocuments({ registradoEn: { $lte: ahora } });
  I.comprobar(`GET /api/operacion → ${op.json.lotes?.length} lotes pendientes (base, hasta el instante: ${nMermas})`, op.status === 200 && op.json.lotes.length === nMermas);
  const lotes = await pedir("GET", "/api/lotes", { cookie: chef });
  I.comprobar("GET /api/lotes → la misma lista que la operación", lotes.status === 200 && lotes.json.length === op.json.lotes.length);
  const est = await pedir("GET", "/api/estadisticas", { cookie: prod });
  I.comprobar("GET /api/estadisticas → 7 días y los indicadores", est.status === 200 && est.json.porDia.length === 7 && "tasaAprobacion" in est.json.indicadores);
  const inv = await pedir("GET", "/api/inventario", { cookie: prod });
  I.comprobar(`GET /api/inventario → ${inv.json.length} ingredientes vigentes, ordenados por urgencia`,
    inv.status === 200 && inv.json.every((x: any, i: number, a: any[]) => i === 0 || a[i - 1].horasMinimas <= x.horasMinimas));
  const mae = await pedir("GET", "/api/maestros", { cookie: chef });
  I.comprobar("GET /api/maestros → ingredientes, áreas y servicios", mae.status === 200 && mae.json.ingredientes.length > 0 && mae.json.areas.length > 0 && mae.json.servicios.length > 0);
  const perm = await pedir("GET", "/api/permisos/calidad", { cookie: chef });
  const permX = await pedir("GET", "/api/permisos/root", { cookie: chef });
  I.comprobar("GET /api/permisos/:rol → la matriz; un perfil inexistente → 404", perm.status === 200 && perm.json.dictaminaSanidad === true && permX.status === 404);
  const mod = await pedir("GET", "/api/modelo", { cookie: chef });
  I.comprobar("GET /api/modelo → ficha con 6 etapas", mod.status === 200 && mod.json.etapas.length === 6);

  // ------------------------------------------------------------------
  I.grupo("MODELO · recomendaciones, traza, plan, laboratorio");
  const vigente = op.json.lotes.find((l: any) => l.estadoVida === "apto" || l.estadoVida === "por_vencer" || l.estadoVida === "critico");
  const rec = await pedir("POST", "/api/recomendaciones", { cookie: chef, cuerpo: { loteIds: [vigente.lote.id] } });
  I.comprobar(`POST /api/recomendaciones → ${rec.json.resultados?.length} propuestas con su identificador`,
    rec.status === 200 && rec.json.resultados.length > 0 && rec.json.resultados.every((r: any) => Number.isInteger(r.recomendacionId)));
  const porRuta = await pedir("GET", `/api/lotes/${vigente.lote.id}/recomendaciones`, { cookie: chef });
  I.comprobar("GET /api/lotes/:id/recomendaciones → las mismas recetas",
    porRuta.status === 200 && JSON.stringify(porRuta.json.resultados.map((r: any) => r.item.codigo)) === JSON.stringify(rec.json.resultados.map((r: any) => r.item.codigo)));
  const r404 = await pedir("GET", "/api/lotes/999999/recomendaciones", { cookie: chef });
  const rId = await pedir("GET", "/api/lotes/abc/recomendaciones", { cookie: chef });
  I.comprobar("lote inexistente → 404; identificador no numérico → 400 ID_INVALIDO",
    r404.status === 404 && rId.status === 400 && rId.json.codigo === "ID_INVALIDO");
  const tz = await pedir("POST", "/api/modelo/traza", { cookie: chef, cuerpo: { loteIds: [vigente.lote.id] } });
  I.comprobar("POST /api/modelo/traza → 200", tz.status === 200);
  const plan = await pedir("POST", "/api/plan", { cookie: chef, cuerpo: {} });
  I.comprobar(`POST /api/plan → plan óptimo verificado (${plan.json.violaciones?.length} violaciones)`, plan.status === 200 && plan.json.violaciones.length === 0);
  const caso = await pedir("GET", "/api/laboratorio/caso", { cookie: chef });
  I.comprobar("GET /api/laboratorio/caso → un caso con su lote", caso.status === 200 && caso.json.loteIds.length === 1);
  const lab = await pedir("POST", "/api/laboratorio", { cookie: chef, cuerpo: { loteIds: caso.json.loteIds, modo: caso.json.modo, escenario: { alfa: 0.2, pesos: { cobertura: 0.4 } } } });
  I.comprobar("POST /api/laboratorio con escenario → análisis y simulación", lab.status === 200 && !!lab.json.simulacion);
  const modoRaro = await pedir("POST", "/api/recomendaciones", { cookie: chef, cuerpo: { loteIds: [vigente.lote.id], modo: "relajado" } });
  I.comprobar("un modo mal escrito cae en «operación» (no relaja reglas)", modoRaro.status === 200 && modoRaro.json.modo === "operacion");

  // ------------------------------------------------------------------
  I.grupo("ESCRITURA · mermas, decisiones, valoraciones");
  const ing = mae.json.ingredientes[0];
  const merma = { ingredienteId: ing.id, areaId: mae.json.areas[0].id, servicioId: 0, cantidad: 1.5, estadoProducto: "crudo", temperaturaC: 4, causa: "sobreproduccion" };
  const m1 = await pedir("POST", "/api/lotes", { cookie: chef, cuerpo: merma });
  const enBase = await db.collection<any>("mermas").findOne({ _id: m1.json.id });
  I.comprobar("POST /api/lotes → 201 y el documento está en la base", m1.status === 201 && enBase?.cantidad === 1.5);
  const casos: [string, object, number, string][] = [
    ["cantidad «abc»", { cantidad: "abc" }, 400, "CANTIDAD_INVALIDA"],
    ["estado inválido", { estadoProducto: "frito" }, 400, "ESTADO_INVALIDO"],
    ["causa inválida", { causa: "otra" }, 400, "CAUSA_INVALIDA"],
    ["servicio inexistente", { servicioId: 99 }, 404, "SERVICIO_NO_ENCONTRADO"],
    ["ingrediente inexistente", { ingredienteId: 999999 }, 404, "INGREDIENTE_NO_ENCONTRADO"],
  ];
  for (const [que, cambio, st, cod] of casos) {
    const x = await pedir("POST", "/api/lotes", { cookie: chef, cuerpo: { ...merma, ...cambio } });
    I.comprobar(`${que} → ${st} ${cod}`, x.status === st && x.json.codigo === cod, `${x.status} ${JSON.stringify(x.json)}`);
  }
  const adm = await pedir("POST", "/api/lotes", { cookie: admin, cuerpo: merma });
  I.comprobar("la analista administrativa → 403 SIN_ATRIBUCION", adm.status === 403 && adm.json.codigo === "SIN_ATRIBUCION");
  const [p1, p2] = rec.json.resultados;
  const d1 = await pedir("POST", "/api/decisiones", { cookie: chef, cuerpo: { recomendacionId: p1.recomendacionId, recetaId: p1.item.id, accion: "aprobada" } });
  I.comprobar("POST /api/decisiones → 201, atribuida al chef", d1.status === 201 && d1.json.rol === "chef");
  const d2 = await pedir("POST", "/api/decisiones", { cookie: prod, cuerpo: { recomendacionId: p1.recomendacionId, recetaId: p1.item.id, accion: "aprobada" } });
  I.comprobar("decidir dos veces → 409 YA_DECIDIDA", d2.status === 409 && d2.json.codigo === "YA_DECIDIDA");
  const d3 = await pedir("POST", "/api/decisiones", { cookie: cal, cuerpo: { recomendacionId: p2.recomendacionId, recetaId: p2.item.id, accion: "aprobada" } });
  I.comprobar("calidad aprobando → 403 SIN_ATRIBUCION", d3.status === 403);
  const d4 = await pedir("POST", "/api/decisiones", { cookie: chef, cuerpo: { recomendacionId: p2.recomendacionId, recetaId: p2.item.id, accion: "borrar" } });
  I.comprobar("acción inexistente → 400 ACCION_INVALIDA", d4.status === 400 && d4.json.codigo === "ACCION_INVALIDA");
  const f1 = await pedir("POST", "/api/feedback", { cookie: chef, cuerpo: { recomendacionId: p1.recomendacionId, claridad: "clara" } });
  const f2 = await pedir("POST", "/api/feedback", { cookie: chef, cuerpo: { recomendacionId: p1.recomendacionId, claridad: "regular" } });
  I.comprobar("POST /api/feedback → 201; valoración inexistente → 400 CLARIDAD_INVALIDA", f1.status === 201 && f2.status === 400 && f2.json.codigo === "CLARIDAD_INVALIDA");
  const hist = await pedir("GET", "/api/historial", { cookie: chef });
  const fila = hist.json.find((h: any) => h.recomendacionId === p1.recomendacionId);
  I.comprobar("GET /api/historial → la decisión y la valoración aparecen, con quién decidió",
    hist.status === 200 && fila?.accion === "aprobada" && fila?.usuario === "Mateo Calderón" && fila?.claridad === "clara");
  const est2 = await pedir("GET", "/api/estadisticas", { cookie: chef });
  I.comprobar("las estadísticas reflejan la aprobación", est2.json.indicadores.aprobadas === 1 && est2.json.indicadores.kgAprovechados > 0);

  // ------------------------------------------------------------------
  I.grupo("PROCEDENCIA · GET /api/procedencia y /api/procedencia/:codigo");
  const pr = await pedir("GET", "/api/procedencia", { cookie: chef });
  I.comprobar("informe por colección, conjunto y clase, con ejemplos", pr.status === 200 && pr.json.filas.length > 0 && pr.json.ejemplos.length > 0);
  const po = await pedir("GET", `/api/procedencia/${vigente.lote.codigo}`, { cookie: chef });
  const po404 = await pedir("GET", "/api/procedencia/NO-EXISTE", { cookie: chef });
  I.comprobar("origen de un lote (archivo y fila); un código inexistente → 404",
    po.status === 200 && po.json[0].procedencia.fuente === "datos/mermas.csv" && po404.status === 404);

  // ------------------------------------------------------------------
  I.grupo("IMÁGENES · GET /api/imagenes/:id, guardadas en la base");
  const conImagen = await db.collection("recetas").find({ imagen: { $exists: true } }).toArray() as any[];
  const imgs = await db.collection("imagenes").find({}).toArray() as any[];
  const idsImg = new Set(imgs.map((x) => x._id));
  I.comprobar(`${conImagen.length} recetas con imagen y ${imgs.length} imágenes; toda referencia apunta a una imagen guardada`,
    conImagen.length > 0 && conImagen.every((r) => idsImg.has(r.imagen.id) && idsImg.has(r.imagen.mini) && r.imagen.alt.length > 0));
  const muestra = imgs.find((x) => x._id === conImagen[0]?.imagen.mini);
  const img = await pedir("GET", `/api/imagenes/${muestra?._id}`, { cookie: chef });
  I.comprobar(`la imagen se sirve tal cual: ${img.cab.get("content-type")}, ${img.cab.get("content-length")} bytes, caché privada inmutable`,
    img.status === 200 && img.cab.get("content-type") === "image/jpeg" && Number(img.cab.get("content-length")) === muestra?.bytes
    && /private/.test(img.cab.get("cache-control") ?? "") && /immutable/.test(img.cab.get("cache-control") ?? ""));
  const img404 = await pedir("GET", "/api/imagenes/000000000000000000000000", { cookie: chef });
  const imgMala = await pedir("GET", "/api/imagenes/..%2F..%2Fpackage.json", { cookie: chef });
  I.comprobar("identificador inexistente o mal formado → 404 IMAGEN_NO_ENCONTRADA",
    img404.status === 404 && img404.json.codigo === "IMAGEN_NO_ENCONTRADA" && imgMala.status === 404 && errorBienFormado(imgMala));

  // ------------------------------------------------------------------
  I.grupo("CONTRATO Y ROBUSTEZ · ningún cuerpo malformado produce un 500");
  const malos: unknown[] = [{}, [], null, "texto", 5, { loteIds: "1" }, { loteIds: 5 }, { loteIds: [-1] }, { loteIds: ["x"] },
    { loteIds: [1.5] }, { loteIds: [null] }, { recomendacionId: "x" }, { escenario: "x" }, { escenario: { condiciones: "x", pesos: 5 } },
    { cantidad: -1 }, { capacidadMin: "mucho" }, { claridad: 5 }, { correo: 5, clave: [] }];
  const escritas = declaradas.filter((d) => d.metodo === "POST");
  const quinientos: string[] = []; let errorMal = 0; let n = 0;
  for (const d of escritas) {
    const ruta = d.ruta.replace(/:[^/]+/g, "1");
    for (const cuerpo of malos) {
      const x = await pedir("POST", ruta, { cookie: chef, crudo: JSON.stringify(cuerpo) });
      n++;
      if (x.status >= 500) quinientos.push(`${ruta} ${JSON.stringify(cuerpo)} → ${x.status}`);
      if (x.status >= 400 && !errorBienFormado(x)) errorMal++;
    }
  }
  I.comprobar(`${n} peticiones malformadas a ${escritas.length} rutas POST: ningún 500`, quinientos.length === 0, quinientos.slice(0, 5).join(" | "));
  I.comprobar("todo error responde JSON con «error» y «codigo»", errorMal === 0, `${errorMal} sin formato`);
  const json = await pedir("POST", "/api/recomendaciones", { cookie: chef, crudo: "{roto" });
  const tipo = await pedir("POST", "/api/recomendaciones", { cookie: chef, crudo: "a=1", tipo: "application/x-www-form-urlencoded" });
  const inex = await pedir("GET", "/api/no-existe", { cookie: chef });
  I.comprobar("JSON roto → 400; formulario → 415; ruta inexistente → 404 JSON",
    json.status === 400 && tipo.status === 415 && inex.status === 404 && errorBienFormado(inex));
  const sinSesion: string[] = [];
  for (const d of declaradas.filter((x) => !["/api/salud", "/api/entorno", "/api/revision", "/api/sesion", "/api/usuarios"].includes(x.ruta))) {
    const x = await pedir(d.metodo, d.ruta.replace(/:[^/]+/g, "1"), d.metodo === "POST" ? { cuerpo: {} } : {});
    if (x.status !== 401) sinSesion.push(`${d.metodo} ${d.ruta} → ${x.status}`);
  }
  I.comprobar("sin sesión, todas las rutas protegidas → 401", sinSesion.length === 0, sinSesion.join(", "));

  // ------------------------------------------------------------------
  I.grupo("COBERTURA DE LA API · cada ruta declarada se ejercitó");
  const faltan = declaradas.filter((d) => !usadas.has(`${d.metodo} ${d.ruta}`)).map((d) => `${d.metodo} ${d.ruta}`);
  I.comprobar(`${declaradas.length - faltan.length} de ${declaradas.length} rutas (100 %)`, faltan.length === 0, `sin probar: ${faltan.join(", ")}`);
  for (const d of declaradas) I.decir(`      ${d.metodo.padEnd(7)}${d.ruta}`);

  servidor.close();
  const ok = I.cerrar(EVIDENCIAS.pruebas, "api.txt", ` · ${declaradas.length} rutas`);
  process.exit(ok ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
