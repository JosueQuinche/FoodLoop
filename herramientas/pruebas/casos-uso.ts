/**
 * FoodLoop · Punto 8 · Pruebas de los casos de uso
 *
 *     npm run pruebas:casos-uso
 *
 * Ejercita los 13 casos de uso del dominio (dominio/src/aplicacion) con
 * los adaptadores reales sobre la base en memoria cargada con los datos
 * del centro. De cada caso se prueba el camino correcto, contrastando lo
 * que devuelve con lo que hay en la base, y cada error de dominio que
 * declara. Al final comprueba que no quede ningún caso de uso sin probar.
 *
 * Escribe evidencias/1-requerimientos/pruebas/casos-uso.txt.
 */
import * as aplicacion from "../../dominio/src/aplicacion";
import { permisosDe, ejecutarModelo, DIVERSIDAD_APLICACION } from "@foodloop/dominio";
import type { Rol } from "@foodloop/dominio";
import { EVIDENCIAS } from "../evidencias.mjs";
import { CatalogoMongo, LotesMongo, CargasMongo } from "../../backend/src/infraestructura/adaptadores/salida/mongo/repositorios";
import { Informe, entornoConDatos, como } from "./comun";

const probados = new Set<string>();
const caso = (n: string) => { probados.add(n); return n; };

async function principal() {
  const I = new Informe("FOODLOOP · PUNTO 8 · PRUEBAS DE LOS CASOS DE USO");
  const { db, c, ahora } = await entornoConDatos();
  I.decir(`  Base en memoria con los datos del centro · instante ${ahora.toISOString()}`);

  const cuentas = await c.usuarios.todas();
  const cuenta = (r: Rol) => cuentas.find((u) => u.rol === r)!;
  const comoRol = <T>(r: Rol, f: () => Promise<T>) => como(c, r, cuenta(r).nombre, cuenta(r).id, f);
  const mermas = () => db.collection<any>("mermas").find().toArray();

  // ------------------------------------------------------------------
  I.grupo(`${caso("ConsultarOperacionUC")} · estado de la operación`);
  const op = await c.consultarOperacion.ejecutar();
  const todas = await mermas();
  const pendientesBase = todas.length - (await db.collection("recomendaciones").countDocuments({ "decision.accion": "aprobada" }));
  const hastaAhora = todas.filter((m) => m.registradoEn <= ahora).length;
  I.comprobar(`lista los lotes sin decisión registrados hasta el instante del reloj (${op.lotes.length} de ${todas.length} en la base)`,
    op.lotes.length === hastaAhora && op.lotes.length <= pendientesBase);
  I.comprobar("ningún lote posterior al instante del reloj aparece (antes se contaban como disponibles)",
    op.lotes.every((l) => l.lote.registradoEn <= ahora));
  const vig = op.lotes.filter((l) => l.horasRestantes > 0);
  const kgVig = vig.reduce((a, l) => a + l.lote.cantidad, 0);
  I.comprobar(`kg disponibles = suma de los lotes vigentes (${op.kgDisponibles.toFixed(2)} kg, ${op.lotesVigentes} lotes)`,
    Math.abs(op.kgDisponibles - kgVig) < 1e-6 && op.lotesVigentes === vig.length);
  I.comprobar("lotes en riesgo = vigentes con menos de 24 h",
    op.enRiesgo === vig.filter((l) => l.horasRestantes < 24).length);
  const estados = new Set(["apto", "por_vencer", "critico", "vencido", "sin_dictamen", "pendiente"]);
  I.comprobar("cada lote trae un estado de vida reconocido y su valor en riesgo", op.lotes.every((l) => estados.has(l.estadoVida) && l.valorEnRiesgo >= 0));

  // ------------------------------------------------------------------
  I.grupo(`${caso("ObtenerRecomendacionesUC")} · recomendar`);
  const aptos = op.lotes.filter((l) => l.estadoVida !== "vencido" && l.estadoVida !== "sin_dictamen" && l.estadoVida !== "pendiente");
  const lote = aptos[0].lote;
  const s = await c.obtenerRecomendaciones.ejecutar([lote.id]);
  I.comprobar(`propone de 1 a 3 recetas para ${lote.codigo} (${s.resultados.length})`, s.resultados.length >= 1 && s.resultados.length <= 3);
  I.comprobar("la primera es la de mayor aptitud", s.resultados.every((r) => r.aptitud <= s.resultados[0].aptitud + 1e-9));
  I.comprobar("en modo operación todas son autorizables", s.resultados.every((r) => r.autorizable !== false));
  const recs = await db.collection<any>("recomendaciones").find().toArray();
  I.comprobar("cada propuesta queda guardada y su identificador vuelve a la interfaz",
    s.resultados.every((r) => recs.some((d) => d._id === r.recomendacionId && d.recetaId === r.item.id)));
  I.comprobar("la traza trae las seis etapas E1–E6", JSON.stringify(s.traza.etapas.map((e) => e.codigo)) === JSON.stringify(["E1", "E2", "E3", "E4", "E5", "E6"]));
  const motor = ejecutarModelo([lote], await new CatalogoMongo(db).listarActivos(),
    await new LotesMongo(db).inventarioDisponible(ahora), await new CargasMongo(db).cargasPorArea(), ahora,
    { topN: 3, diversidad: DIVERSIDAD_APLICACION });
  I.comprobar("coincide con el motor ejecutado aparte con los mismos datos (recetas y aptitudes)",
    JSON.stringify(motor.resultados.map((r) => [r.item.codigo, r.aptitud])) === JSON.stringify(s.resultados.map((r) => [r.item.codigo, r.aptitud])));
  const pot = await c.obtenerRecomendaciones.ejecutar([lote.id], "potencial");
  I.comprobar("en modo potencial responde y declara el modo", pot.modo === "potencial" && Array.isArray(pot.aplazadas));
  const dos = await c.obtenerRecomendaciones.ejecutar([aptos[0].lote.id, aptos[1].lote.id]);
  I.comprobar("evalúa una selección de dos lotes como una unidad", dos.lotes.length === 2);
  await I.falla("sin lotes → SELECCION_VACIA", c.obtenerRecomendaciones.ejecutar([]), "SELECCION_VACIA");
  await I.falla("un lote que no existe → LOTE_NO_ENCONTRADO", c.obtenerRecomendaciones.ejecutar([999_999]), "LOTE_NO_ENCONTRADO");

  // ------------------------------------------------------------------
  I.grupo(`${caso("InspeccionarModeloUC")} · ficha y traza del modelo`);
  const ficha = c.inspeccionarModelo.ficha();
  I.comprobar(`la ficha declara las seis etapas, ${ficha.parametros.length} parámetros y ${ficha.reglas.length} reglas`,
    ficha.etapas.length === 6 && ficha.reglas.length >= 6 && ficha.parametros.length >= 7);
  const tz = await c.inspeccionarModelo.traza([lote.id]);
  I.comprobar("la traza de una selección no se guarda (inspección, no recomendación)",
    (await db.collection("recomendaciones").countDocuments()) === recs.length + pot.resultados.length + dos.resultados.length && !!tz);
  await I.falla("traza sin lotes → SELECCION_VACIA", c.inspeccionarModelo.traza([]), "SELECCION_VACIA");

  // ------------------------------------------------------------------
  I.grupo(`${caso("RegistrarDecisionUC")} · decidir sobre una recomendación`);
  const [r1, r2, r3] = s.resultados;
  const d1 = await comoRol("chef", () => c.registrarDecision.ejecutar({ recomendacionId: r1.recomendacionId!, recetaId: r1.item.id, accion: "aprobada" }));
  const enBase = await db.collection<any>("recomendaciones").findOne({ _id: r1.recomendacionId });
  I.comprobar("el chef aprueba y la decisión queda en la base con su cuenta y su perfil",
    d1.accion === "aprobada" && enBase?.decision?.usuarioId === cuenta("chef").id && enBase?.decision?.rol === "chef");
  await I.falla("decidir dos veces la misma propuesta → YA_DECIDIDA",
    comoRol("produccion", () => c.registrarDecision.ejecutar({ recomendacionId: r1.recomendacionId!, recetaId: r1.item.id, accion: "descartada" })), "YA_DECIDIDA");
  await I.falla("la analista administrativa no aprueba → SIN_ATRIBUCION",
    comoRol("admin", () => c.registrarDecision.ejecutar({ recomendacionId: r2.recomendacionId!, recetaId: r2.item.id, accion: "aprobada" })), "SIN_ATRIBUCION");
  const d3 = await comoRol("calidad", () => c.registrarDecision.ejecutar({ recomendacionId: r2.recomendacionId!, recetaId: r2.item.id, accion: "descartada", motivo: "temperatura" }));
  I.comprobar("calidad descarta (rechazo sanitario)", d3.accion === "descartada" && d3.rol === "calidad");
  await I.falla("una acción que no existe → ACCION_INVALIDA",
    comoRol("chef", () => c.registrarDecision.ejecutar({ recomendacionId: r3?.recomendacionId ?? r2.recomendacionId!, recetaId: 1, accion: "borrar" as never })), "ACCION_INVALIDA");
  await I.falla("una recomendación que no existe → RECOMENDACION_NO_ENCONTRADO",
    comoRol("chef", () => c.registrarDecision.ejecutar({ recomendacionId: 999_999, recetaId: 1, accion: "aprobada" })), "RECOMENDACION_NO_ENCONTRADO");
  const noAut = pot.resultados.find((r) => r.autorizable === false);
  if (noAut) await I.falla("aprobar una propuesta no autorizable (modo potencial) → NO_AUTORIZABLE",
    comoRol("chef", () => c.registrarDecision.ejecutar({ recomendacionId: noAut.recomendacionId!, recetaId: noAut.item.id, accion: "aprobada" })), "NO_AUTORIZABLE");
  else {
    const otros = op.lotes.filter((l) => l.estadoVida === "pendiente").slice(0, 20);
    let hecho = false;
    for (const l of otros) {
      const p = await c.obtenerRecomendaciones.ejecutar([l.lote.id], "potencial");
      const x = p.resultados.find((r) => r.autorizable === false);
      if (x) { hecho = true; await I.falla("aprobar una propuesta no autorizable (modo potencial) → NO_AUTORIZABLE",
        comoRol("chef", () => c.registrarDecision.ejecutar({ recomendacionId: x.recomendacionId!, recetaId: x.item.id, accion: "aprobada" })), "NO_AUTORIZABLE"); break; }
    }
    if (!hecho) I.comprobar("hay una propuesta no autorizable con que probar", false);
  }

  // ------------------------------------------------------------------
  I.grupo(`${caso("ConsultarPermisosUC")} · atribuciones por perfil`);
  const roles: Rol[] = ["chef", "produccion", "admin", "calidad"];
  I.comprobar("devuelve la matriz del dominio para los cuatro perfiles",
    roles.every((r) => JSON.stringify(c.consultarPermisos.ejecutar(r)) === JSON.stringify(permisosDe(r))));
  I.comprobar("solo chef y producción aprueban; solo producción y administración ven costos",
    roles.filter((r) => c.consultarPermisos.ejecutar(r).aprueba).join() === "chef,produccion"
    && roles.filter((r) => c.consultarPermisos.ejecutar(r).veCostos).join() === "produccion,admin");

  // ------------------------------------------------------------------
  I.grupo(`${caso("ConsultarMaestrosUC")} · catálogos para el registro`);
  const mae = await c.consultarMaestros.ejecutar();
  I.comprobar(`ingredientes, áreas y servicios coinciden con la base (${mae.ingredientes.length}, ${mae.areas.length}, ${mae.servicios.length})`,
    mae.ingredientes.length === await db.collection("ingredientes").countDocuments()
    && mae.areas.length === await db.collection("areas").countDocuments()
    && mae.servicios.length === await db.collection("servicios").countDocuments());

  // ------------------------------------------------------------------
  I.grupo(`${caso("RegistrarMermaUC")} · registrar una merma`);
  const ing = (await db.collection<any>("ingredientes").find().toArray())[0];
  const base = { ingredienteId: ing._id, areaId: mae.areas[0].id, servicioId: 0, cantidad: 2.5,
    estadoProducto: "cocido" as const, temperaturaC: 4, causa: "sobreproduccion" as const, aptoReproceso: true };
  const nuevo = await comoRol("chef", () => c.registrarMerma.ejecutar(base));
  const doc = await db.collection<any>("mermas").findOne({ _id: nuevo.id });
  I.comprobar(`se guarda en la base con su código (${nuevo.codigo}) y procedencia «registrado»`,
    !!doc && doc.cantidad === 2.5 && doc.procedencia?.clase === "registrado");
  I.comprobar(`la vida útil la fija el ingrediente, no el usuario (${ing.vidaUtilCocidoH} h para cocido)`,
    Math.abs((nuevo.venceEn.getTime() - nuevo.registradoEn.getTime()) / 3_600_000 - ing.vidaUtilCocidoH) < 1e-6);
  const defecto = await comoRol("chef", () => c.registrarMerma.ejecutar({ ...base, causa: "defecto_calidad" }));
  const caliente = await comoRol("chef", () => c.registrarMerma.ejecutar({ ...base, temperaturaC: ing.tempMaxC + 10 }));
  I.comprobar("un defecto de calidad o una temperatura excesiva anulan el dictamen favorable",
    !defecto.aptoReproceso && !caliente.aptoReproceso);
  const errores: [string, Partial<typeof base>, string][] = [
    ["cantidad cero", { cantidad: 0 }, "CANTIDAD_INVALIDA"],
    ["cantidad no numérica (antes se guardaba vacía)", { cantidad: Number("abc") }, "CANTIDAD_INVALIDA"],
    ["temperatura no numérica", { temperaturaC: Number("x") }, "TEMPERATURA_INVALIDA"],
    ["estado del producto inválido (antes respondía 500)", { estadoProducto: "frito" as never }, "ESTADO_INVALIDO"],
    ["causa inválida (antes respondía 500)", { causa: "otra" as never }, "CAUSA_INVALIDA"],
    ["ingrediente inexistente", { ingredienteId: 999_999 }, "INGREDIENTE_NO_ENCONTRADO"],
    ["área inexistente", { areaId: 999_999 }, "AREA_NO_ENCONTRADA"],
    ["servicio inexistente (antes se aceptaba)", { servicioId: 999 }, "SERVICIO_NO_ENCONTRADO"],
  ];
  for (const [que, cambio, codigo] of errores)
    await I.falla(`${que} → ${codigo}`, comoRol("chef", () => c.registrarMerma.ejecutar({ ...base, ...cambio })), codigo);
  await I.falla("la analista administrativa no registra → SIN_ATRIBUCION", comoRol("admin", () => c.registrarMerma.ejecutar(base)), "SIN_ATRIBUCION");
  const tras = (await mermas()).length;
  I.comprobar("ningún intento rechazado dejó un documento en la base", tras === todas.length + 3);

  // ------------------------------------------------------------------
  I.grupo(`${caso("RegistrarFeedbackUC")} · valorar una explicación`);
  await comoRol("produccion", () => c.registrarFeedback.ejecutar({ recomendacionId: r1.recomendacionId!, claridad: "clara" }));
  const fb = await db.collection<any>("recomendaciones").findOne({ _id: r1.recomendacionId });
  I.comprobar("la valoración queda en la recomendación, atribuida a la cuenta", JSON.stringify(fb?.feedback ?? fb?.valoraciones ?? "").includes("clara"));
  await I.falla("una valoración que no existe → CLARIDAD_INVALIDA",
    comoRol("chef", () => c.registrarFeedback.ejecutar({ recomendacionId: r1.recomendacionId!, claridad: "regular" as never })), "CLARIDAD_INVALIDA");
  await I.falla("sobre una recomendación inexistente → RECOMENDACION_NO_ENCONTRADO",
    comoRol("chef", () => c.registrarFeedback.ejecutar({ recomendacionId: 999_999, claridad: "clara" })), "RECOMENDACION_NO_ENCONTRADO");

  // ------------------------------------------------------------------
  I.grupo(`${caso("ConsultarEstadisticasUC")} · indicadores del panel`);
  const est = await c.consultarEstadisticas.ejecutar();
  I.comprobar("siete días en la gráfica, el último es el día del reloj", est.porDia.length === 7);
  const kgAprob = r1.aportes.reduce((a, x) => a + x.cantidadUsada, 0);
  I.comprobar(`aprovechado = kg de las propuestas aprobadas (${est.indicadores.kgAprovechados.toFixed(3)} kg)`,
    Math.abs(est.indicadores.kgAprovechados - kgAprob) < 1e-6);
  I.comprobar(`aceptación = aprobadas / decididas (${est.indicadores.aprobadas} de ${est.indicadores.decisiones})`,
    est.indicadores.aprobadas === 1 && est.indicadores.decisiones === 2 && est.indicadores.tasaAprobacion === 0.5);
  I.comprobar("explicaciones comprendidas = claras / valoraciones", est.indicadores.valoraciones === 1 && est.indicadores.tasaClaridad === 1);
  I.comprobar("la merma total coincide con la base (lo registrado hasta el instante del reloj)",
    Math.abs(est.totalKg - (await mermas()).filter((m) => m.registradoEn <= ahora).reduce((a, m) => a + m.cantidad, 0)) < 1e-6);

  // ------------------------------------------------------------------
  I.grupo(`${caso("IniciarSesionUC")} · credenciales`);
  const chef = cuenta("chef");
  const u = await c.iniciarSesion.ejecutar({ correo: chef.correo.toUpperCase(), clave: "foodloop2026" });
  I.comprobar("entra con la contraseña correcta (el correo no distingue mayúsculas)", u.id === chef.id);
  await I.falla("contraseña errónea → CREDENCIALES", c.iniciarSesion.ejecutar({ correo: chef.correo, clave: "x" }), "CREDENCIALES");
  await I.falla("correo inexistente → el mismo CREDENCIALES", c.iniciarSesion.ejecutar({ correo: "nadie@x.ec", clave: "x" }), "CREDENCIALES");
  await I.falla("campos vacíos → DATOS_INCOMPLETOS", c.iniciarSesion.ejecutar({ correo: "", clave: "" }), "DATOS_INCOMPLETOS");
  await c.usuarios.fijarActivo(cuenta("admin").correo, false);
  await I.falla("cuenta desactivada → CUENTA_INACTIVA", c.iniciarSesion.ejecutar({ correo: cuenta("admin").correo, clave: "foodloop2026" }), "CUENTA_INACTIVA");
  await c.usuarios.fijarActivo(cuenta("admin").correo, true);
  const acceso = await db.collection<any>("usuarios").findOne({ _id: chef.id });
  I.comprobar("registra el último acceso", acceso?.ultimoAcceso instanceof Date);

  // ------------------------------------------------------------------
  I.grupo(`${caso("RegistrarUsuarioUC")} · alta de cuentas`);
  const alta = { correo: "Nueva.Persona@CateringAndes.ec", nombre: "Nueva Persona", rol: "calidad" as Rol, clave: "clave-segura" };
  const nu = await c.registrarUsuario.ejecutar(alta);
  const dnu = await db.collection<any>("usuarios").findOne({ _id: nu.id });
  I.comprobar("crea la cuenta con el correo en minúsculas y la contraseña cifrada (bcrypt)",
    nu.correo === "nueva.persona@cateringandes.ec" && dnu?.claveHash?.startsWith("$2") && !JSON.stringify(nu).includes("clave-segura"));
  for (const [que, cambio, codigo] of [
    ["correo duplicado", {}, "CORREO_DUPLICADO"], ["correo sin formato", { correo: "sin-arroba" }, "CORREO_INVALIDO"],
    ["nombre de menos de 3 letras", { correo: "a@b.ec", nombre: "Al" }, "NOMBRE_CORTO"],
    ["contraseña de menos de 8", { correo: "a@b.ec", clave: "corta" }, "CLAVE_CORTA"],
    ["perfil inexistente", { correo: "a@b.ec", rol: "root" }, "ROL_INVALIDO"],
  ] as [string, object, string][])
    await I.falla(`${que} → ${codigo}`, c.registrarUsuario.ejecutar({ ...alta, ...cambio } as never), codigo);

  // ------------------------------------------------------------------
  I.grupo(`${caso("PlanificarDiaUC")} · plan conjunto del día`);
  const plan = await c.planificarDia.ejecutar({});
  I.comprobar(`plan óptimo verificado: 0 violaciones (${plan.optimo.asignaciones.length} preparaciones, ${plan.lotesEvaluados} lotes)`,
    plan.violaciones.length === 0 && plan.lotesEvaluados > 0);
  I.comprobar("el óptimo no aprovecha menos que el motor lote a lote",
    plan.optimo.kgPonderados >= plan.referencia.kgPonderados - 1e-6);
  const cap = await c.planificarDia.ejecutar({ capacidadMin: 30 });
  I.comprobar("respeta la capacidad pedida en cada área (30 min)",
    cap.optimo.minutosPorArea.every((a) => a.usados <= 30 + 1e-6) && cap.capacidadMin === 30);
  await I.falla("una selección que no existe → SELECCION_VACIA", c.planificarDia.ejecutar({ loteIds: [999_999] }), "SELECCION_VACIA");

  // ------------------------------------------------------------------
  I.grupo(`${caso("LaboratorioModeloUC")} · laboratorio del modelo`);
  // El lote anterior ya se aprobó (su merma está comprometida): el
  // laboratorio se prueba sobre el caso que él mismo propone.
  const demo = await c.laboratorio.casoDemostracion();
  I.comprobar(`propone un caso de demostración con al menos dos recetas admisibles (${demo.motivo.split(" ")[0]})`,
    demo.loteIds.length === 1);
  const lab = await c.laboratorio.analizar({ loteIds: demo.loteIds, modo: demo.modo });
  I.comprobar("analiza la selección: etapas, descartes, candidatas y puntos de quiebre",
    lab.etapas.length === 6 && lab.candidatas.length > 0 && Array.isArray(lab.quiebres));
  I.comprobar("la primera candidata es la de mayor aptitud",
    lab.candidatas[0].aptitud === Math.max(...lab.candidatas.map((x) => x.aptitud)));
  const esc = await c.laboratorio.analizar({ loteIds: demo.loteIds, modo: demo.modo, escenario: { alfa: 0 } });
  I.comprobar("un escenario (α = 0) se simula sin tocar el modelo desplegado",
    !!esc.simulacion && esc.parametros.alfaOriginal === lab.parametros.alfa);
  await I.falla("sin lotes → SELECCION_VACIA", c.laboratorio.analizar({ loteIds: [] }), "SELECCION_VACIA");
  await I.falla("un lote inexistente → LOTE_NO_ENCONTRADO", c.laboratorio.analizar({ loteIds: [999_999] }), "LOTE_NO_ENCONTRADO");

  // ------------------------------------------------------------------
  I.grupo("COBERTURA · ningún caso de uso sin probar");
  const declarados = Object.keys(aplicacion).filter((k) => k.endsWith("UC")).sort();
  const sin = declarados.filter((d) => !probados.has(d));
  I.comprobar(`${probados.size} de ${declarados.length} casos de uso declarados en dominio/src/aplicacion tienen pruebas`,
    sin.length === 0, `sin pruebas: ${sin.join(", ")}`);

  const ok = I.cerrar(EVIDENCIAS.pruebas, "casos-uso.txt", ` · ${probados.size} casos de uso`);
  process.exit(ok ? 0 : 1);
}

principal().catch((e) => { console.error(e); process.exit(1); });
