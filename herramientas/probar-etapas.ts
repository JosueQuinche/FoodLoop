/**
 * FoodLoop · Pruebas de las seis etapas del modelo
 *
 * Cada etapa se prueba por separado, con datos construidos para el caso
 * que se quiere comprobar y no con el conjunto completo. Es lo que
 * justifica haber partido el motor: antes, comprobar que la regla de
 * cadena de frío funcionaba exigía encontrar en los datos un lote cocido
 * fuera de temperatura y mirar el resultado final; ahora se le pasa un
 * lote a la regla y se mira lo que devuelve.
 *
 *     npx tsx herramientas/probar-etapas.ts
 *
 * Sin dependencias de prueba: un comparador de ocho líneas basta y
 * mantiene el proyecto sin añadir un marco más a la defensa.
 */
import {
  normalizarEntrada, aplicarRestricciones, REGLAS_LOTE,
  extraerCaracteristicas, puntuar, ordenar,
  descomponer, descomponerEjecucion, resumir, contrafactual, senalesOperacion,
  CARACTERISTICAS, PESOS, cotaSuperior, ejecutarModelo, MODELO_APRENDIDO,
  ajustarLogistica, sigmoide, auc, metricasLista, ENTRADAS_APRENDIDAS,
  MODELO_V3_REFERENCIA, ALFA_MAXIMO, afinidadDesdeLogit, kgAbsorbibles,
  NOMBRE_FACTOR_APRENDIDO,
  resolverLP, resolverMIP, planOptimo, planLoteALote, planSeleccionConjunta, verificarPlan,
  azarSemilla,
  analizarLaboratorio, aplicarCondiciones, compararAlternativas, puntosDeQuiebre, primeraCon,
  intervencionAprendida, compararEscenarios, ejecutarEscenario,
  categoriaDe, nombreCategoria, DIVERSIDAD_APLICACION,
  enUnidad, desdeUnidad, formatear, numero, UNIDADES_PESO,
  permisosDe, puedeDecidir, sinCostos, CAMPOS_DE_COSTO,
} from "@foodloop/dominio";
import type {
  Lote, ItemCatalogo, EntradaModelo, Candidata, Caracteristica, ModeloAprendido,
} from "@foodloop/dominio";

/** Señales nulas, para los vectores construidos a mano. */
const SIN_SENALES = {
  senales: { frecuenciaMenu: 0, recenciaMenu: 0, absorcionHistorica: 0 },
  observacionesSenales: { frecuenciaMenu: "", recenciaMenu: "", absorcionHistorica: "" },
};

let hechas = 0, fallos = 0;
const grupos: string[] = [];

function grupo(nombre: string) {
  grupos.push(nombre);
  console.log(`\n  ${nombre}`);
  console.log("  " + "─".repeat(70));
}

function comprobar(que: string, condicion: boolean, detalle = "") {
  hechas++;
  if (condicion) {
    console.log(`  ✓ ${que}`);
  } else {
    fallos++;
    console.log(`  ✗ ${que}${detalle ? `\n      ${detalle}` : ""}`);
  }
}

const igual = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

// =====================================================================
// Datos de prueba, construidos a mano
// =====================================================================

const AHORA = new Date("2026-10-07T10:00:00Z");
const enHoras = (h: number) => new Date(AHORA.getTime() + h * 3_600_000);

const lote = (p: Partial<Lote> = {}): Lote => ({
  id: 1, codigo: "L-1", ingredienteId: 10, ingrediente: "Pollo",
  cantidad: 6, unidad: "kg", costoUnitario: 5,
  estadoProducto: "cocido", temperaturaC: 3, aptoReproceso: true,
  registradoEn: AHORA, venceEn: enHoras(20),
  areaId: 1, area: "Cocina caliente", servicio: "Almuerzo",
  causa: "sobreproduccion", ...p,
});

const receta = (p: Partial<ItemCatalogo> = {}): ItemCatalogo => ({
  id: 100, codigo: "R-1", nombre: "Salteado", areaId: 1,
  area: "Cocina caliente", porcionesBase: 20, pesoPorcionG: 250,
  minutos: 45, tipoProceso: "reproceso_termico", tempProcesoC: 80,
  aceptacion: 4, pasos: [],
  requisitos: [
    { ingredienteId: 10, cantidad: 3, esPrincipal: true, admiteEstado: "ambos" },
  ],
  ...p,
});

const entradaDe = (lotes: Lote[], item: ItemCatalogo): EntradaModelo => ({
  lotes, catalogo: [item],
  inventario: new Map(), cargaPorArea: new Map([[1, 0.5]]), ahora: AHORA,
});

// =====================================================================
grupo("E1 · ENTRADA DE DATOS");

{
  const r = normalizarEntrada(
    [lote(), lote({ id: 2, codigo: "L-0", cantidad: 0 })],
    [receta()], new Map(), new Map(), AHORA);
  comprobar("descarta el lote de cantidad cero y dice por qué",
    r.entrada.lotes.length === 1
    && r.rechazos.some((x) => x.que === "L-0" && /cantidad/.test(x.motivo)));
}
{
  const r = normalizarEntrada(
    [lote()], [receta(), receta({ id: 101, codigo: "R-0", requisitos: [] })],
    new Map(), new Map(), AHORA);
  comprobar("descarta la receta sin ingredientes declarados",
    r.entrada.catalogo.length === 1
    && r.rechazos.some((x) => x.que === "R-0"));
}
{
  const r = normalizarEntrada(
    [lote()], [receta({ porcionesBase: 0 })], new Map(), new Map(), AHORA);
  comprobar("descarta la receta sin rendimiento declarado",
    r.entrada.catalogo.length === 0);
}
{
  const r = normalizarEntrada([lote()], [receta()], new Map(), new Map(), AHORA);
  comprobar("no toca una entrada correcta",
    r.rechazos.length === 0 && r.entrada.lotes.length === 1);
}

// =====================================================================
grupo("E2 · RESTRICCIONES DURAS · una regla a la vez");

comprobar("R1 rechaza el lote sin dictamen favorable",
  REGLAS_LOTE.R1(lote({ aptoReproceso: false }), receta(), AHORA) !== null);
comprobar("R1 acepta el lote con dictamen favorable",
  REGLAS_LOTE.R1(lote(), receta(), AHORA) === null);

comprobar("R2 rechaza el lote vencido",
  REGLAS_LOTE.R2(lote({ venceEn: enHoras(-1) }), receta(), AHORA) !== null);
comprobar("R2 acepta el lote vigente",
  REGLAS_LOTE.R2(lote(), receta(), AHORA) === null);

comprobar("R3 rechaza el cocido en receta que exige crudo",
  REGLAS_LOTE.R3(lote({ estadoProducto: "cocido" }), receta({
    requisitos: [{ ingredienteId: 10, cantidad: 3, esPrincipal: true, admiteEstado: "crudo" }],
  }), AHORA) !== null);
comprobar("R3 acepta cualquier estado cuando la receta admite ambos",
  REGLAS_LOTE.R3(lote({ estadoProducto: "crudo" }), receta(), AHORA) === null
  && REGLAS_LOTE.R3(lote({ estadoProducto: "cocido" }), receta(), AHORA) === null);

comprobar("R4 rechaza el cocido fuera de frío si la receta no alcanza 74 °C",
  REGLAS_LOTE.R4(lote({ temperaturaC: 12 }),
    receta({ tipoProceso: "ensamblaje_frio", tempProcesoC: 0 }), AHORA) !== null);
comprobar("R4 rescata el cocido fuera de frío con reproceso a 80 °C",
  REGLAS_LOTE.R4(lote({ temperaturaC: 12 }), receta(), AHORA) === null);
comprobar("R4 no se aplica al producto crudo",
  REGLAS_LOTE.R4(lote({ estadoProducto: "crudo", temperaturaC: 12 }),
    receta({ tipoProceso: "ensamblaje_frio", tempProcesoC: 0 }), AHORA) === null);

{
  // 45 min de proceso + 1 h de margen = 1,75 h; la ventana es de 1 h
  const v = aplicarRestricciones([lote({ venceEn: enHoras(1) })], receta(), AHORA);
  comprobar("R5 rechaza cuando el proceso no cabe en la ventana",
    !v.admisible && v.decisiva === "R5");
}
{
  const v = aplicarRestricciones([lote({ ingredienteId: 99 })], receta(), AHORA);
  comprobar("R0 rechaza cuando no hay ingrediente en común",
    !v.admisible && v.decisiva === "R0");
}
{
  const v = aplicarRestricciones([], receta(), AHORA);
  comprobar("R0 rechaza la selección vacía",
    !v.admisible && v.decisiva === "R0");
}
{
  const v = aplicarRestricciones([lote()], receta(), AHORA);
  comprobar("admite el caso correcto, sin incumplimientos",
    v.admisible && v.incumplimientos.length === 0 && v.usables.length === 1);
}
{
  // Un lote sin dictamen y vencido hace cinco horas incumple tres
  // reglas, no dos: al estar vencido tampoco le queda ventana sanitaria
  // en la que quepa el proceso, de modo que R5 cae con R1 y R2. Se
  // recogen las tres y decide R1, que es la primera del orden.
  const v = aplicarRestricciones(
    [lote({ aptoReproceso: false, venceEn: enHoras(-5) })], receta(), AHORA);
  const reglas = v.incumplimientos.map((i) => i.regla);
  comprobar("recoge todos los incumplimientos y decide el primero en orden",
    v.decisiva === "R1" && igual(reglas, ["R1", "R2", "R5"]),
    `decisiva=${v.decisiva} reglas=${reglas.join(",")}`);
}
{
  const v = aplicarRestricciones(
    [lote(), lote({ id: 2, codigo: "L-2", aptoReproceso: false })], receta(), AHORA);
  comprobar("un solo lote incumplidor descarta la receta entera",
    !v.admisible && v.incumplimientos[0].lote === "L-2");
}

// =====================================================================
grupo("E3 · EXTRACCIÓN DE CARACTERÍSTICAS");

{
  const l = lote();
  const r = receta();
  const c = extraerCaracteristicas([l], r, entradaDe([l], r));
  comprobar("las siete características quedan en [0,1]",
    CARACTERISTICAS.every((k) => c.valores[k] >= 0 && c.valores[k] <= 1),
    JSON.stringify(c.valores));
  comprobar("la escala respeta el tope de 4",
    c.escala <= 4 && c.escala >= 0.25, `escala=${c.escala}`);
  comprobar("la etapa no aplica pesos: ningún valor coincide con su contribución",
    !("contribuciones" in c));
}
{
  // 6 kg disponibles para un requisito de 3 kg → escala 2
  const l = lote({ cantidad: 6 });
  const r = receta();
  const c = extraerCaracteristicas([l], r, entradaDe([l], r));
  comprobar("la escala sale del ingrediente limitante", c.escala === 2,
    `escala=${c.escala}`);
  comprobar("el reparto consume lo que la receta escalada necesita",
    c.kgUsados === 6, `kgUsados=${c.kgUsados}`);
  comprobar("absorción 1 cuando la receta consume todo lo seleccionado",
    c.valores.absorcion === 1);
}
{
  // dos lotes del mismo ingrediente: se consume primero el más urgente
  const a = lote({ id: 1, codigo: "L-viejo", cantidad: 2, venceEn: enHoras(6) });
  const b = lote({ id: 2, codigo: "L-nuevo", cantidad: 10, venceEn: enHoras(40) });
  const r = receta();
  const c = extraerCaracteristicas([a, b], r, entradaDe([a, b], r));
  comprobar("reparte empezando por el lote que vence antes",
    c.aportes[0].lote.codigo === "L-viejo",
    c.aportes.map((x) => x.lote.codigo).join(" → "));
  comprobar("la ventana del conjunto la fija el lote más comprometido",
    Math.round(c.horasConjunto) === 6 && c.masUrgente?.codigo === "L-viejo");
}
{
  // el ingrediente principal pesa el doble en la cobertura
  const r = receta({
    requisitos: [
      { ingredienteId: 10, cantidad: 3, esPrincipal: true, admiteEstado: "ambos" },
      { ingredienteId: 11, cantidad: 1, esPrincipal: false, admiteEstado: "ambos" },
    ],
  });
  const l = lote();
  const c = extraerCaracteristicas([l], r, entradaDe([l], r));
  comprobar("el principal cubierto y el secundario no dan cobertura 2/3",
    Math.abs(c.valores.cobertura - 2 / 3) < 1e-9,
    `cobertura=${c.valores.cobertura}`);
  comprobar("el requisito no cubierto aparece en faltantes",
    c.faltantes.length === 1 && c.faltantes[0].ingredienteId === 11);
}
{
  // urgencia: 48 h o más → 0; vencimiento inmediato → 1
  const r = receta({ minutos: 0 });
  const lejos = lote({ venceEn: enHoras(48) });
  const cerca = lote({ venceEn: enHoras(0.01) });
  comprobar("urgencia 0 a 48 h de la caducidad",
    extraerCaracteristicas([lejos], r, entradaDe([lejos], r)).valores.urgencia === 0);
  comprobar("urgencia cercana a 1 al borde del vencimiento",
    extraerCaracteristicas([cerca], r, entradaDe([cerca], r)).valores.urgencia > 0.999);
}
{
  const r = receta({ tipoProceso: "conservacion" });
  const l = lote();
  comprobar("la conservación puntúa más bajo que la reutilización en jerarquía",
    extraerCaracteristicas([l], r, entradaDe([l], r)).valores.jerarquia === 0.35);
}

// =====================================================================
grupo("E4 · PUNTUACIÓN");

{
  const l = lote();
  const r = receta();
  const c = extraerCaracteristicas([l], r, entradaDe([l], r));
  const p = puntuar(c);
  const suma = CARACTERISTICAS.reduce((a, k) => a + p.contribuciones[k], 0);
  comprobar("las contribuciones suman el bruto",
    Math.abs(suma - p.bruto) < 1e-9, `${suma} vs ${p.bruto}`);
  comprobar("el valor es el bruto recortado y redondeado",
    p.valor === Math.round(Math.max(0, Math.min(100, p.bruto)) * 10) / 10);
  comprobar("la probabilidad es σ del logit y está en (0,1)",
    Math.abs(p.probabilidad - sigmoide(p.logit)) < 1e-12
    && p.probabilidad > 0 && p.probabilidad < 1);
  const sumaEj = ENTRADAS_APRENDIDAS.reduce((a, k) => a + p.contribucionesEjecucion[k], 0);
  comprobar("intercepto + contribuciones aprendidas = logit",
    Math.abs(p.intercepto + sumaEj - p.logit) < 1e-9);
  comprobar("la aptitud es (1 − α)·valor + α·100·afinidad",
    p.combinacion === "aditiva"
    && Math.abs(p.aptitud - ((1 - p.alfa) * p.valor + p.alfa * 100 * p.afinidad)) <= 0.1,
    `${p.aptitud} vs ${((1 - p.alfa) * p.valor + p.alfa * 100 * p.afinidad).toFixed(2)}`);
  comprobar("la afinidad es el logit llevado a [0,1] con el rango fijo del modelo",
    p.afinidad >= 0 && p.afinidad <= 1
    && Math.abs(p.afinidad - afinidadDesdeLogit(p.logit, MODELO_APRENDIDO)) < 1e-12);
  comprobar("aporte experto + aporte aprendido = aptitud",
    Math.abs(p.aporteExperto + p.aporteAprendido - p.aptitud) <= 0.05);
  comprobar(`α del modelo desplegado dentro de la cota de diseño (≤ ${ALFA_MAXIMO})`,
    MODELO_APRENDIDO.alfa >= 0 && MODELO_APRENDIDO.alfa <= ALFA_MAXIMO,
    `α = ${MODELO_APRENDIDO.alfa}`);
  const p3 = puntuar(c, PESOS, MODELO_V3_REFERENCIA);
  comprobar("el modelo 3 congelado reproduce su fórmula: aptitud = P × valor",
    p3.combinacion === "multiplicativa"
    && Math.abs(p3.aptitud - Math.round(p3.probabilidad * p3.valor * 10) / 10) <= 0.1);
  comprobar("el modo experto reproduce el modelo 2: aptitud = valor",
    puntuar(c, PESOS, MODELO_APRENDIDO, "experta").aptitud === p.valor);
  comprobar("no se recorta en un caso normal", p.recortada === false);
}
{
  // vector perfecto con área descargada: el bruto supera 100 y se recorta
  const c = {
    escala: 1, aportes: [], kgUsados: 0, pesoRecetaKg: 1,
    valores: Object.fromEntries(CARACTERISTICAS.map((k) =>
      [k, k === "cargaArea" ? 0 : 1])) as Record<Caracteristica, number>,
    observaciones: Object.fromEntries(
      CARACTERISTICAS.map((k) => [k, ""])) as Record<Caracteristica, string>,
    horasConjunto: 1, masUrgente: undefined,
    porIngrediente: new Map(), faltantes: [],
    costoRecuperado: 0, valorEnRiesgo: 0, ...SIN_SENALES,
  };
  const p = puntuar(c);
  comprobar("el bruto máximo es la cota declarada, 106",
    Math.abs(p.bruto - cotaSuperior()) < 1e-9, `bruto=${p.bruto}`);
  comprobar("el recorte actúa y queda registrado",
    p.valor === 100 && p.recortada === true);
}
{
  const c = {
    escala: 1, aportes: [], kgUsados: 0, pesoRecetaKg: 1,
    valores: Object.fromEntries(
      CARACTERISTICAS.map((k) => [k, 0])) as Record<Caracteristica, number>,
    observaciones: Object.fromEntries(
      CARACTERISTICAS.map((k) => [k, ""])) as Record<Caracteristica, string>,
    horasConjunto: 1, masUrgente: undefined,
    porIngrediente: new Map(), faltantes: [],
    costoRecuperado: 0, valorEnRiesgo: 0, ...SIN_SENALES,
  };
  // Con todo a cero el valor experto es 0; lo único que puede quedar es
  // el aporte del componente aprendido, y nada más.
  const p0 = puntuar(c);
  comprobar("vector nulo da valor 0 y aptitud = solo el aporte aprendido",
    p0.valor === 0 && Math.abs(p0.aptitud - Math.round(p0.aporteAprendido * 10) / 10) < 1e-9);
  comprobar("con α = 0 el vector nulo da aptitud 0",
    puntuar(c, PESOS, { ...MODELO_APRENDIDO, alfa: 0 }).aptitud === 0);
}
{
  const l = lote();
  const r = receta();
  const c = extraerCaracteristicas([l], r, entradaDe([l], r));
  const dobles = Object.fromEntries(
    CARACTERISTICAS.map((k) => [k, PESOS[k] * 2])) as Record<Caracteristica, number>;
  comprobar("los pesos entran por argumento: duplicarlos duplica el bruto",
    Math.abs(puntuar(c, dobles).bruto - puntuar(c).bruto * 2) < 1e-9);
}

// =====================================================================
grupo("E5 · ORDENAMIENTO");

const candidata = (codigo: string, aptitud: number, kg: number, horas: number) => ({
  item: receta({ codigo }),
  caracteristicas: { kgUsados: kg, horasConjunto: horas } as Candidata["caracteristicas"],
  puntuacion: { aptitud } as Candidata["puntuacion"],
});

{
  const o = ordenar([
    candidata("B", 50, 1, 10),
    candidata("A", 80, 1, 10),
    candidata("C", 65, 1, 10),
  ], 3);
  comprobar("ordena por aptitud descendente",
    igual(o.ranking.map((c) => c.item.codigo), ["A", "C", "B"]));
}
{
  const o = ordenar([
    candidata("pocos", 70, 2, 10),
    candidata("muchos", 70, 9, 10),
  ], 2);
  comprobar("empate en aptitud: gana la que aprovecha más merma",
    o.ranking[0].item.codigo === "muchos");
}
{
  const o = ordenar([
    candidata("holgada", 70, 5, 30),
    candidata("urgente", 70, 5, 4),
  ], 2);
  comprobar("empate en aptitud y kilos: gana la de ventana más corta",
    o.ranking[0].item.codigo === "urgente");
}
{
  const o = ordenar([
    candidata("Z", 70, 5, 10),
    candidata("A", 70, 5, 10),
  ], 2);
  comprobar("empate total: desempata el código, de forma reproducible",
    o.ranking[0].item.codigo === "A");
}
{
  const o = ordenar([
    candidata("A", 90, 1, 1), candidata("B", 80, 1, 1),
    candidata("C", 70, 1, 1), candidata("D", 60, 1, 1),
  ], 2);
  comprobar("el corte deja constancia de cuántas quedaron fuera",
    o.ranking.length === 2 && o.fueraDeCorte === 2);
}

// =====================================================================
grupo("E6 · EXPLICACIÓN");

{
  const l = lote();
  const r = receta();
  const c = extraerCaracteristicas([l], r, entradaDe([l], r));
  const p = puntuar(c);
  const f = descomponer(c, p, PESOS);
  comprobar("devuelve ocho factores: los siete expertos en orden canónico y la afinidad",
    f.length === 8 && f[7].nombre === NOMBRE_FACTOR_APRENDIDO);
  comprobar("los ocho aportes mostrados suman la aptitud publicada",
    Math.abs(f.reduce((a, x) => a + x.contribucion, 0) - p.aptitud) <= 0.05,
    `${f.reduce((a, x) => a + x.contribucion, 0).toFixed(2)} vs ${p.aptitud}`);
  comprobar("el peso mostrado de cada factor experto es pesoᵢ·(1 − α); el aprendido, α",
    CARACTERISTICAS.every((k, i) => Math.abs(f[i].peso - PESOS[k] * (1 - p.alfa)) < 1e-12)
    && f[7].peso === p.alfa);
  const fx = descomponer(c, puntuar(c, PESOS, MODELO_APRENDIDO, "experta"), PESOS);
  comprobar("en modo experto: siete factores que suman el valor",
    fx.length === 7 && Math.round(fx.reduce((a, x) => a + x.contribucion, 0) * 10) / 10 === p.valor);
  const fe = descomponerEjecucion(c, p);
  comprobar(`la parte aprendida da un factor por cada una de las ${ENTRADAS_APRENDIDAS.length} entradas`,
    fe.length === ENTRADAS_APRENDIDAS.length && fe.every((x) => x.valorObservado.length > 0));
  comprobar("intercepto + factores de ejecución reproducen la probabilidad",
    Math.abs(sigmoide(p.intercepto + fe.reduce((a, x) => a + x.contribucion, 0))
      - p.probabilidad) < 1e-12);
  comprobar("cada factor trae su valor observado, su peso y su justificación",
    f.every((x) => x.valorObservado.length > 0 && x.porQue.length > 0
      && typeof x.peso === "number"));
  comprobar("el resumen nombra la receta y cabe en una frase",
    resumir(c, r).includes(r.nombre) && resumir(c, r).split(". ").length <= 4);
  comprobar("el contrafactual es una sola frase",
    contrafactual(c, r, [l]).length === 1);
}
{
  // las cuatro ramas del contrafactual, una a una
  const r = receta();

  // 1 · margen sanitario ajustado (holgura < 3 h)
  const ajustado = lote({ venceEn: enHoras(2.5) });
  const c1 = extraerCaracteristicas([ajustado], r, entradaDe([ajustado], r));
  comprobar("rama 1 · avisa del margen sanitario cuando está cerca",
    /ya no se propondría/.test(contrafactual(c1, r, [ajustado])[0]));

  // 2 · falta un ingrediente, que es lo que el usuario puede resolver
  const r2 = receta({
    requisitos: [
      { ingredienteId: 10, cantidad: 3, esPrincipal: true, admiteEstado: "ambos" },
      { ingredienteId: 11, cantidad: 1, esPrincipal: false, admiteEstado: "ambos" },
    ],
  });
  const holgado = lote({ venceEn: enHoras(30) });
  const c2 = extraerCaracteristicas([holgado], r2, entradaDe([holgado], r2));
  comprobar("rama 2 · señala el ingrediente que sale de bodega",
    /sale de bodega/.test(contrafactual(c2, r2, [holgado])[0]));

  // 3 · todo cubierto, holgura intermedia (3 h ≤ holgura < 8 h)
  const medio = lote({ venceEn: enHoras(7) });
  const c3 = extraerCaracteristicas([medio], r, entradaDe([medio], r));
  comprobar("rama 3 · con holgura intermedia vuelve al aviso sanitario",
    /ya no se propondría/.test(contrafactual(c3, r, [medio])[0]));

  // 4 · combinación de lotes, con holgura amplia
  const a = lote({ id: 1, codigo: "L-a", cantidad: 2, venceEn: enHoras(30) });
  const b = lote({ id: 2, codigo: "L-b", ingredienteId: 11, cantidad: 2, venceEn: enHoras(30) });
  const r4 = receta({
    requisitos: [
      { ingredienteId: 10, cantidad: 1, esPrincipal: true, admiteEstado: "ambos" },
      { ingredienteId: 11, cantidad: 1, esPrincipal: false, admiteEstado: "ambos" },
    ],
  });
  const c4 = extraerCaracteristicas([a, b], r4, entradaDe([a, b], r4));
  comprobar("rama 4 · explica que es la combinación la que hace posible la receta",
    /combinación/.test(contrafactual(c4, r4, [a, b])[0]),
    contrafactual(c4, r4, [a, b])[0]);

  // 5 · un solo lote, todo cubierto, holgura amplia
  const solo = lote({ venceEn: enHoras(30) });
  const c5 = extraerCaracteristicas([solo], r, entradaDe([solo], r));
  comprobar("rama 5 · invita a añadir otro lote compatible",
    /añades otro lote/.test(contrafactual(c5, r, [solo])[0]),
    contrafactual(c5, r, [solo])[0]);
}

// =====================================================================
grupo("APRENDIZAJE · regresión logística, señales y métricas");

{
  // datos sintéticos con coeficientes conocidos: el ajuste debe recuperarlos
  let s = 12345;
  const azar = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const X: number[][] = [], y: number[] = [];
  for (let i = 0; i < 4000; i++) {
    const x = [azar(), azar(), 0.5];
    X.push(x);
    y.push(azar() < sigmoide(-1 + 3 * x[0] - 2 * x[1]) ? 1 : 0);
  }
  const m = ajustarLogistica(X, y, { lambda: 0.01 });
  comprobar("recupera coeficientes conocidos (−1, +3, −2) con error < 0,4",
    Math.abs(m.intercepto + 1) < 0.4 && Math.abs(m.coeficientes[0] - 3) < 0.4
    && Math.abs(m.coeficientes[1] + 2) < 0.4,
    `${m.intercepto.toFixed(2)} ${m.coeficientes.map((c) => c.toFixed(2))}`);
  comprobar("una columna constante no se estima: se fija en 0 y se declara",
    m.coeficientes[2] === 0 && m.sinVariacion.includes(2));
  comprobar("converge y es determinista",
    m.convergio && igual(m, ajustarLogistica(X, y, { lambda: 0.01 })));
}
{
  comprobar("AUC: orden perfecto = 1, invertido = 0, empate total = 0,5",
    auc([0.1, 0.2, 0.8, 0.9], [0, 0, 1, 1]) === 1
    && auc([0.9, 0.8, 0.2, 0.1], [0, 0, 1, 1]) === 0
    && auc([0.5, 0.5, 0.5, 0.5], [0, 1, 0, 1]) === 0.5);
  const m = metricasLista([
    { puntuacion: 0.9, relevante: 0, kg: 1, clave: "a" },
    { puntuacion: 0.8, relevante: 1, kg: 2, clave: "b" },
    { puntuacion: 0.1, relevante: 0, kg: 3, clave: "c" },
  ]);
  comprobar("métricas de lista: relevante en 2.º puesto → HR@1 0, HR@3 1, MRR 0,5",
    "hr1" in m && m.hr1 === 0 && m.hr3 === 1 && m.mrr === 0.5 && m.kgPrimera === 0);
}
{
  const r = receta({ producciones: ["2026-10-01", "2026-10-06", "2026-10-07", "2026-10-08"] });
  const sn = senalesOperacion(r, AHORA);
  comprobar("las señales solo cuentan producciones de días anteriores (sin fuga)",
    sn.observaciones.frecuenciaMenu.startsWith("2 ") && sn.observaciones.recenciaMenu === "última hace 1 día");
  comprobar("sin historial, las tres señales valen 0",
    igual(senalesOperacion(receta(), AHORA, [lote()]).valores,
      { frecuenciaMenu: 0, recenciaMenu: 0, absorcionHistorica: 0 }));
}
{
  // Receta base de 20 porciones que pide 3 kg del ingrediente 10.
  const r = receta();
  const merma = new Map([[10, 2]]);
  comprobar("kgAbsorbibles: una producción de 20 porciones absorbe min(3 kg, 2 kg) = 2 kg",
    kgAbsorbibles(r, 20, merma) === 2);
  comprobar("kgAbsorbibles: 5 porciones piden 0,75 kg y absorben 0,75 kg",
    Math.abs(kgAbsorbibles(r, 5, merma) - 0.75) < 1e-12);
  comprobar("kgAbsorbibles: un ingrediente que la receta no usa no absorbe nada",
    kgAbsorbibles(r, 20, new Map([[99, 2]])) === 0);

  // Lote de 2 kg: cuenta la producción que habría absorbido ≥ 1 kg.
  const l = lote({ cantidad: 2 });
  const conDetalle = receta({ produccionesDetalle: [
    { fecha: "2026-09-20", porciones: 20 },   // 3 kg → absorbe 2 kg  ✓
    { fecha: "2026-09-25", porciones: 5 },    // 0,75 kg → no llega a 1 kg
    { fecha: "2026-10-07", porciones: 20 },   // el mismo día: no cuenta (fuga)
    { fecha: "2026-10-09", porciones: 20 },   // futuro: no cuenta
  ] });
  const sa = senalesOperacion(conDetalle, AHORA, [l]);
  comprobar("absorción histórica: cuenta solo producciones PASADAS con volumen suficiente",
    sa.observaciones.absorcionHistorica.startsWith("1 de 2 "),
    sa.observaciones.absorcionHistorica);
  const lGrande = lote({ cantidad: 10 });
  comprobar("absorción histórica: con un lote mayor, la misma producción ya no basta",
    senalesOperacion(conDetalle, AHORA, [lGrande]).valores.absorcionHistorica === 0);
}
{
  // NDCG con relevancia graduada: el orden ideal da 1; el inverso, menos.
  const items = [
    { puntuacion: 3, relevante: 1 as const, kg: 1, clave: "a", ganancia: 1 },
    { puntuacion: 2, relevante: 1 as const, kg: 1, clave: "b", ganancia: 0.6 },
    { puntuacion: 1, relevante: 0 as const, kg: 1, clave: "c", ganancia: 0.2 },
  ];
  const ideal = metricasLista(items);
  const inverso = metricasLista(items.map((x) => ({ ...x, puntuacion: -x.puntuacion })));
  comprobar("NDCG graduado: orden ideal = 1, orden inverso < 1",
    "ndcg3" in ideal && "ndcg3" in inverso && Math.abs(ideal.ndcg3 - 1) < 1e-12 && inverso.ndcg3 < 1);
}
{
  // ningún coeficiente aprendido rescata lo que una regla descartó
  const enorme: ModeloAprendido = {
    ...MODELO_APRENDIDO, intercepto: 50,
    coeficientes: Object.fromEntries(ENTRADAS_APRENDIDAS.map((k) => [k, 50])) as ModeloAprendido["coeficientes"],
  };
  const s = ejecutarModelo([lote({ aptoReproceso: false })], [receta()],
    new Map(), new Map(), AHORA, { modelo: enorme });
  comprobar("ningún coeficiente aprendido rescata lo que una regla sanitaria descartó",
    s.resultados.length === 0);
}

// =====================================================================
grupo("MODELO COMPLETO · propiedades de la tubería");

{
  const l = lote();
  const r = receta();
  const s = ejecutarModelo([l], [r], new Map(), new Map([[1, 0.5]]), AHORA);
  comprobar("la traza registra las seis etapas, en orden",
    igual(s.traza.etapas.map((e) => e.codigo), ["E1", "E2", "E3", "E4", "E5", "E6"]));
  comprobar("la traza guarda los pesos con que se puntuó",
    igual(s.traza.pesos, PESOS));
  comprobar("la traza guarda un vector por candidata admitida",
    s.traza.vectores.length === 1 && s.traza.vectores[0].receta === "R-1");
}
{
  const l = lote();
  const r = receta();
  const a = ejecutarModelo([l], [r], new Map(), new Map([[1, 0.5]]), AHORA);
  const b = ejecutarModelo([l], [r], new Map(), new Map([[1, 0.5]]), AHORA);
  comprobar("la misma entrada produce la misma salida",
    igual(a.resultados, b.resultados));
}
{
  // una receta descartada por restricciones nunca llega a puntuarse
  const vencido = lote({ venceEn: enHoras(-1) });
  const s = ejecutarModelo([vencido], [receta()], new Map(), new Map(), AHORA);
  comprobar("lo que la etapa 2 descarta no se puntúa ni se propone",
    s.resultados.length === 0 && s.traza.vectores.length === 0
    && s.traza.descartesDetallados[0].decisiva === "R2");
}
{
  // un peso alto no puede rescatar una propuesta insegura
  const sinDictamen = lote({ aptoReproceso: false });
  const enormes = Object.fromEntries(
    CARACTERISTICAS.map((k) => [k, 10])) as Record<Caracteristica, number>;
  const s = ejecutarModelo(
    [sinDictamen], [receta()], new Map(), new Map(), AHORA, { pesos: enormes });
  comprobar("ningún peso rescata lo que una restricción sanitaria descartó",
    s.resultados.length === 0);
}

// =====================================================================
grupo("OPTIMIZACIÓN · símplex, ramificación y plan conjunto del día");

{
  // Problema de libro (Hillier y Lieberman): óptimo en (2, 6) con valor 36.
  const s = resolverLP({ c: [3, 5], A: [[1, 0], [0, 2], [3, 2]], b: [4, 12, 18] });
  comprobar("símplex: resuelve el problema de libro → x = (2, 6), valor 36",
    s.estado === "optimo" && Math.abs(s.valor - 36) < 1e-6
    && Math.abs(s.x[0] - 2) < 1e-6 && Math.abs(s.x[1] - 6) < 1e-6);
  const f1 = resolverLP({ c: [-1, -2], A: [[-1, -1]], b: [-2] });
  comprobar("símplex: con lado derecho negativo (fase 1) → x = (2, 0)",
    f1.estado === "optimo" && Math.abs(f1.x[0] - 2) < 1e-6 && Math.abs(f1.valor + 2) < 1e-6);
  comprobar("símplex: detecta un problema infactible",
    resolverLP({ c: [1], A: [[1], [-1]], b: [1, -2] }).estado === "infactible");
}
{
  // 60 mochilas aleatorias (semilla fija) frente a fuerza bruta.
  const azar = azarSemilla(11);
  let iguales = 0;
  for (let t = 0; t < 60; t++) {
    const n = 9;
    const v = Array.from({ length: n }, () => 1 + Math.floor(azar() * 20));
    const w = Array.from({ length: n }, () => 1 + Math.floor(azar() * 10));
    const cap = Math.round(w.reduce((a, b) => a + b, 0) / 2);
    let mejor = 0;
    for (let m = 0; m < 1 << n; m++) {
      let sv = 0, sw = 0;
      for (let i = 0; i < n; i++) if ((m >> i) & 1) { sv += v[i]; sw += w[i]; }
      if (sw <= cap && sv > mejor) mejor = sv;
    }
    const s = resolverMIP({ c: v, A: [w], b: [cap], binarias: [...Array(n).keys()] }, { tolerancia: 1e-9 });
    if (s.estado === "optimo" && Math.abs(s.valor - mejor) < 1e-6) iguales++;
  }
  comprobar("ramificación y acotamiento: 60 de 60 mochilas coinciden con la fuerza bruta",
    iguales === 60, `${iguales} de 60`);
}
{
  // Un día pequeño: dos lotes y tres recetas, con capacidad para una sola
  // preparación por área.
  const l1 = lote({ id: 1, codigo: "L-A", ingredienteId: 10, cantidad: 6 });
  const l2 = lote({ id: 2, codigo: "L-B", ingredienteId: 20, ingrediente: "Arroz", cantidad: 3, venceEn: enHoras(10) });
  const vencido = lote({ id: 3, codigo: "L-V", ingredienteId: 10, cantidad: 2, venceEn: enHoras(-2) });
  const r1 = receta({ id: 101, codigo: "R-1", minutos: 45 });
  const r2 = receta({ id: 102, codigo: "R-2", nombre: "Arroz con pollo", minutos: 60, requisitos: [
    { ingredienteId: 10, cantidad: 2, esPrincipal: true, admiteEstado: "ambos" },
    { ingredienteId: 20, cantidad: 1, esPrincipal: false, admiteEstado: "ambos" },
  ] });
  const r3 = receta({ id: 103, codigo: "R-3", nombre: "Arroz salteado", areaId: 2, area: "Cocina fría", minutos: 30,
    requisitos: [{ ingredienteId: 20, cantidad: 1.5, esPrincipal: true, admiteEstado: "ambos" }] });
  const cat = [r1, r2, r3];
  const o = { capacidadMin: 60 };
  const lotes = [l1, l2, vencido];
  const opt = planOptimo(lotes, cat, new Map(), new Map(), AHORA, o);
  const lal = planLoteALote(lotes, cat, new Map(), new Map(), AHORA, o);
  const sel = planSeleccionConjunta(lotes, cat, new Map(), new Map(), AHORA, o);
  comprobar("plan óptimo: el verificador independiente no encuentra violaciones",
    verificarPlan(opt, lotes, AHORA, o).length === 0, verificarPlan(opt, lotes, AHORA, o).join("; "));
  comprobar("planes del motor actual: tampoco violan ninguna restricción",
    verificarPlan(lal, lotes, AHORA, o).length === 0 && verificarPlan(sel, lotes, AHORA, o).length === 0);
  comprobar("plan óptimo: valor ≥ el del motor lote a lote (que entra como incumbente)",
    opt.solver!.valor >= opt.solver!.valorReferencia - 1e-9,
    `${opt.solver!.valor.toFixed(3)} vs ${opt.solver!.valorReferencia.toFixed(3)}`);
  comprobar("plan óptimo: óptimo demostrado (brecha 0)",
    opt.solver!.estado === "optimo" && opt.solver!.brecha === 0);
  comprobar("un lote vencido no entra en ninguna receta",
    !opt.asignaciones.some((a) => a.lotes.some((f) => f.lote.codigo === "L-V")));
  comprobar("la capacidad por área se respeta (≤ 60 min)",
    opt.minutosPorArea.every((m) => m.usados <= m.capacidad));
  const sinCap = planOptimo(lotes, cat, new Map(), new Map(), AHORA, { capacidadMin: 10 });
  comprobar("sin minutos disponibles no se abre ninguna preparación",
    sinCap.asignaciones.length === 0 && sinCap.lotesSinAsignar.length === 2);
  const otra = planOptimo(lotes, cat, new Map(), new Map(), AHORA, o);
  comprobar("misma entrada, mismo plan (determinismo)",
    igual(otra.asignaciones.map((a) => [a.item.codigo, a.lotes.map((f) => [f.lote.codigo, f.kg])]),
      opt.asignaciones.map((a) => [a.item.codigo, a.lotes.map((f) => [f.lote.codigo, f.kg])])));
  // El verificador no se fía del resolvedor: un plan manipulado se detecta.
  const trucado = { ...opt, asignaciones: opt.asignaciones.map((a, i) => i === 0
    ? { ...a, lotes: a.lotes.map((f) => ({ ...f, kg: f.kg + 50 })) } : a) };
  comprobar("el verificador detecta un plan manipulado (más kg que los del lote)",
    verificarPlan(trucado, lotes, AHORA, o).length > 0);
  const conVencido = { ...opt, asignaciones: [{ ...opt.asignaciones[0], lotes: [{ lote: vencido, kg: 1 }] }] };
  comprobar("el verificador detecta un lote vencido metido a mano en una receta",
    verificarPlan(conVencido, lotes, AHORA, o).some((v) => v.includes("R2")));
  // Evaluación (Punto 4): el plan lote a lote puede construirse con otro
  // criterio de ordenamiento sin tocar las restricciones.
  const inverso = planLoteALote(lotes, cat, new Map(), new Map(), AHORA, { ...o, ordenar: (_l, v) => -v.aptitud });
  comprobar("planificador: otro criterio de ordenamiento cambia la elección y sigue sin violaciones",
    inverso.asignaciones.map((x) => x.item.codigo).join() !== lal.asignaciones.map((x) => x.item.codigo).join()
    && verificarPlan(inverso, lotes, AHORA, o).length === 0);
  const optIgual = planOptimo(lotes, cat, new Map(), new Map(), AHORA, { ...o, ordenar: (_l, v) => -v.aptitud });
  comprobar("planificador: con otro criterio de ordenamiento el plan óptimo no empeora",
    Math.abs(optIgual.solver!.valor - opt.solver!.valor) < 1e-9 || optIgual.solver!.valor > opt.solver!.valor - 1e-9);
}

// =====================================================================
grupo("LABORATORIO · descartes, comparación, quiebres y simulador");

{
  // Catálogo pequeño: cuatro recetas que usan el ingrediente 10, con
  // tiempos de proceso distintos para que la ventana sanitaria las separe.
  const l = lote({ id: 1, codigo: "L-A", ingredienteId: 10, cantidad: 4, venceEn: enHoras(30) });
  const cat = [
    receta({ id: 201, codigo: "Q-1", nombre: "Guiso", minutos: 50 }),
    receta({ id: 202, codigo: "Q-2", nombre: "Salteado rápido", minutos: 15, tipoProceso: "ensamblaje_frio" }),
    receta({ id: 203, codigo: "Q-3", nombre: "Croquetas", minutos: 90, requisitos: [
      { ingredienteId: 10, cantidad: 1, esPrincipal: true, admiteEstado: "ambos" },
      { ingredienteId: 30, cantidad: 0.5, esPrincipal: false, admiteEstado: "ambos" }] }),
    receta({ id: 204, codigo: "Q-4", nombre: "Polvo deshidratado", minutos: 240, tipoProceso: "conservacion" }),
  ];
  const a = analizarLaboratorio([l], cat, new Map(), new Map(), AHORA, "operacion");
  comprobar("sin escenario no hay simulación; con las cuatro recetas admisibles",
    !a.simulacion && a.descartes.admisibles === 4 && a.candidatas.length === 4);

  const r = ejecutarModelo([l], cat, new Map(), new Map(), AHORA, { topN: 10 }).resultados;
  const comp = compararAlternativas(r[0], r[1]);
  comprobar("comparación: los ocho aportes de cada columna suman su aptitud",
    Math.abs(comp.filas.reduce((s2, f) => s2 + f.aporteA, 0) - r[0].aptitud) < 0.06
    && Math.abs(comp.filas.reduce((s2, f) => s2 + f.aporteB, 0) - r[1].aptitud) < 0.06);
  comprobar("comparación: la diferencia de aptitudes es la suma de las diferencias por factor",
    Math.abs(comp.filas.reduce((s2, f) => s2 + f.diferencia, 0) - (r[0].aptitud - r[1].aptitud)) < 0.12);

  const salida = ejecutarModelo([l], cat, new Map(), new Map(), AHORA, { topN: 1000 });
  comprobar("la primera calculada con la fórmula de la etapa 4 coincide con la del motor",
    primeraCon(salida.traza.vectores, PESOS, MODELO_APRENDIDO.alfa) === salida.resultados[0].item.codigo);
  const experta = ejecutarModelo([l], cat, new Map(), new Map(), AHORA, { topN: 1, puntuacion: "experta" });
  const inter = intervencionAprendida(salida, cat, PESOS, MODELO_APRENDIDO.alfa);
  comprobar("«sin aprendizaje» (α = 0) es exactamente el orden del criterio experto",
    inter.primeraSinAprendizaje?.codigo === experta.resultados[0].item.codigo);

  const qs = puntosDeQuiebre(salida, cat, PESOS, MODELO_APRENDIDO.alfa);
  const base1 = salida.resultados[0].item.codigo;
  const coherentes = qs.every((q) => {
    for (const lado of [q.subiendo, q.bajando]) {
      if (!lado) continue;
      const con = (x: number) => q.parametro === "alfa"
        ? primeraCon(salida.traza.vectores, PESOS, x)
        : primeraCon(salida.traza.vectores, { ...PESOS, [q.parametro]: x }, MODELO_APRENDIDO.alfa);
      const antes = Math.round((lado.valor - Math.sign(lado.valor - q.actual) * 0.005) * 1000) / 1000;
      if (con(lado.valor) === base1 || con(antes) !== base1) return false;
    }
    return true;
  });
  comprobar("puntos de quiebre: en el valor hallado cambia la primera; un paso antes, no",
    coherentes && qs.length === 8);

  const copia = { ...l };
  aplicarCondiciones([l], [{ loteId: 1, horasVidaUtil: 1, temperaturaC: 9 }], AHORA);
  comprobar("las condiciones del simulador no alteran los lotes originales", igual(copia, l));

  const corto = ejecutarEscenario([l], cat, new Map(), new Map(), AHORA, "operacion",
    { condiciones: [{ loteId: 1, horasVidaUtil: 1.5 }] });
  const cambios = compararEscenarios(salida, corto.salida, cat);
  comprobar("simulador: con 1,5 h de vida útil, R5 (proceso + 1 h de margen) deja solo la receta rápida",
    cambios.nuevasDescartadas.length === 3 && cambios.nuevasDescartadas.every((d) => d.regla.startsWith("R5"))
    && corto.salida.resultados.length === 1 && corto.salida.resultados[0].item.codigo === "Q-2");
  const rechazado = ejecutarEscenario([l], cat, new Map(), new Map(), AHORA, "potencial",
    { condiciones: [{ loteId: 1, dictamen: "no_apto" }] });
  comprobar("simulador: un dictamen desfavorable descarta todas las recetas, también en modo potencial",
    rechazado.salida.resultados.length === 0);
}
{
  // Corrección 4.0.1: en modo potencial solo se aplaza lo que falta medir.
  const pendiente = lote({ id: 7, codigo: "L-P", dictamen: "pendiente", aptoReproceso: false });
  const rechazado = lote({ id: 8, codigo: "L-R", dictamen: "no_apto", aptoReproceso: false });
  const sp = ejecutarModelo([pendiente], [receta()], new Map(), new Map(), AHORA, { modo: "potencial" });
  const sr = ejecutarModelo([rechazado], [receta()], new Map(), new Map(), AHORA, { modo: "potencial" });
  comprobar("modo potencial: un lote SIN dictamen se puntúa pero sale no autorizable",
    sp.resultados.length === 1 && sp.resultados[0].autorizable === false);
  comprobar("modo potencial: un lote con dictamen DESFAVORABLE no se aplaza nunca",
    sr.resultados.length === 0 && sr.traza.descartesDetallados[0].decisiva === "R1");
}

// =====================================================================
grupo("DATOS · Punto 5 · R4 con la exposición medida");
{
  const expuesto = lote({ temperaturaC: 12, exposicionMin: 240 });
  const breve = lote({ temperaturaC: 12, exposicionMin: 120 });
  comprobar("R4: un cocido 4 h fuera de frío se desecha aunque la receta lo recaliente a 80 °C",
    (REGLAS_LOTE.R4(expuesto, receta(), AHORA) ?? "").includes("240 min"));
  comprobar("R4: con 2 h de exposición, el recalentamiento a 80 °C sigue rescatándolo",
    REGLAS_LOTE.R4(breve, receta(), AHORA) === null);
  comprobar("R4: la exposición no afecta al producto crudo",
    REGLAS_LOTE.R4(lote({ estadoProducto: "crudo", temperaturaC: 12, exposicionMin: 300 }), receta(), AHORA) === null);
  comprobar("R4: sin exposición medida la regla es la de siempre (registros reales sin cambios)",
    REGLAS_LOTE.R4(lote({ temperaturaC: 12 }), receta(), AHORA) === null
    && REGLAS_LOTE.R4(lote({ temperaturaC: 12 }), receta({ tipoProceso: "ensamblaje_frio", tempProcesoC: 0 }), AHORA) !== null);
  const frio = receta({ tipoProceso: "ensamblaje_frio", tempProcesoC: 0 });
  const medido = lote({ temperaturaC: 12, exposicionMin: 60, dictamen: "pendiente", aptoReproceso: false });
  const deducido = lote({ temperaturaC: 12, dictamen: "pendiente", aptoReproceso: false });
  const sm = ejecutarModelo([medido], [frio], new Map(), new Map(), AHORA, { modo: "potencial" });
  const sd = ejecutarModelo([deducido], [frio], new Map(), new Map(), AHORA, { modo: "potencial" });
  comprobar("modo potencial: con la temperatura medida (exposición presente) R4 no se aplaza",
    sm.resultados.length === 0);
  comprobar("modo potencial: con la temperatura deducida, R4 se aplaza como antes",
    sd.resultados.length === 1 && sd.resultados[0].autorizable === false);
  comprobar("lote con procedencia: el motor la conserva sin alterar el resultado",
    ejecutarModelo([lote({ procedencia: { clase: "simulado", conjunto: "sintetico" } })], [receta()],
      new Map(), new Map(), AHORA).resultados[0]?.aptitud
    === ejecutarModelo([lote()], [receta()], new Map(), new Map(), AHORA).resultados[0]?.aptitud);
}

// =====================================================================
grupo("INTERFAZ · Punto 6 · variedad de las propuestas y unidades");

{
  const c = (codigo: string, aptitud: number) => candidata(codigo, aptitud, 1, 10);
  const lista = [c("SOP-001", 80), c("SOP-002", 79), c("PLA-001", 78.5), c("SOP-003", 60)];
  const puro = ordenar(lista, 3);
  const div = ordenar(lista, 3, { margen: 2 });
  comprobar("sin diversidad el orden es el puro (el que miden los Puntos 1 a 4)",
    igual(puro.ranking.map((x) => x.item.codigo), ["SOP-001", "SOP-002", "PLA-001"])
    && puro.desplazamientos.every((d) => d === null));
  comprobar("con diversidad la primera propuesta sigue siendo la de mayor aptitud",
    div.ranking[0].item.codigo === "SOP-001" && div.desplazamientos[0] === null);
  comprobar("otra categoría dentro del margen sube al segundo puesto y queda anotado cuánto cede",
    igual(div.ranking.map((x) => x.item.codigo), ["SOP-001", "PLA-001", "SOP-002"])
    && igual(div.desplazamientos[1], { desplazada: "SOP-002", perdida: 0.5 }));
  const lejos = ordenar([c("SOP-001", 80), c("SOP-002", 79), c("PLA-001", 70)], 3, { margen: 2 });
  comprobar("fuera del margen no se cambia nada: la variedad no compra propuestas peores",
    igual(lejos.ranking.map((x) => x.item.codigo), ["SOP-001", "SOP-002", "PLA-001"])
    && lejos.desplazamientos.every((d) => d === null));
  comprobar("la categoría sale del prefijo del código del recetario",
    categoriaDe({ codigo: "ADIC-014" }) === "ADIC" && nombreCategoria({ codigo: "PLA-003" }) === "Plato fuerte"
    && categoriaDe({ codigo: "R1" }) === "R1");
}
{
  const azar = azarSemilla(6);
  const cats = ["SOP", "PLA", "ADIC", "JUG"];
  let peor = 0, malos = 0;
  for (let k = 0; k < 400; k++) {
    const lista = Array.from({ length: 4 + Math.floor(azar() * 10) }, (_, i) =>
      candidata(`${cats[Math.floor(azar() * cats.length)]}-${String(i).padStart(3, "0")}`,
        Math.round(azar() * 400) / 10 + 50, 1, 10));
    const m = 1 + Math.floor(azar() * 4);
    const o = ordenar(lista, 3, { margen: m });
    const p = ordenar(lista, 3);
    if (o.ranking[0].puntuacion.aptitud !== p.ranking[0].puntuacion.aptitud || o.ranking.length !== p.ranking.length
      || new Set(o.ranking).size !== o.ranking.length) malos++;
    o.desplazamientos.forEach((d) => { if (d) peor = Math.max(peor, d.perdida - m); });
  }
  comprobar("400 listas al azar: la primera es siempre la de aptitud máxima, sin repetidas, y ninguna cesión supera el margen",
    malos === 0 && peor <= 0.05, `malos ${malos}, exceso ${peor}`);
}
{
  const empatadas = ["SOP-001", "SOP-002", "SOP-003", "SOP-004", "SOP-005"]
    .map((k) => candidata(k, 70, 5, 10));
  const primera = (semilla: string) => ordenar(empatadas, 3, { margen: 2, semilla }).ranking[0].item.codigo;
  const distintas = new Set(Array.from({ length: 30 }, (_, i) => primera(`MER-${i}`)));
  comprobar("empate total con diversidad: el desempate rota entre lotes (no siempre gana el mismo código)",
    distintas.size >= 3, `${distintas.size} primeras distintas en 30 lotes`);
  comprobar("… y es reproducible: el mismo lote da siempre la misma lista (RNF-05)",
    igual(ordenar(empatadas, 3, { margen: 2, semilla: "MER-7" }).ranking.map((x) => x.item.codigo),
      ordenar([...empatadas].reverse(), 3, { margen: 2, semilla: "MER-7" }).ranking.map((x) => x.item.codigo)));
}
{
  const sopas = [1, 2, 3].map((i) => receta({ id: 200 + i, codigo: `SOP-00${i}`, nombre: `Sopa ${i}` }));
  const plato = receta({ id: 300, codigo: "PLA-001", nombre: "Plato", aceptacion: 3.9 });
  const cat = [...sopas, plato];
  const puro = ejecutarModelo([lote()], cat, new Map(), new Map(), AHORA, { topN: 3 });
  const div = ejecutarModelo([lote()], cat, new Map(), new Map(), AHORA,
    { topN: 3, diversidad: DIVERSIDAD_APLICACION });
  const cambio = div.resultados.find((r) => r.diversidad);
  comprobar("motor completo: con la diversidad de la aplicación aparece otra categoría y el resultado lo explica",
    puro.resultados.every((r) => categoriaDe(r.item) === "SOP")
    && div.resultados.some((r) => categoriaDe(r.item) === "PLA")
    && !!cambio && cambio.diversidad!.categoria === "PLA" && cambio.diversidad!.perdida <= DIVERSIDAD_APLICACION.margen,
    JSON.stringify(div.resultados.map((r) => [r.item.codigo, r.aptitud, r.diversidad])));
  const todas = ejecutarModelo([lote()], cat, new Map(), new Map(), AHORA, { topN: 4 }).resultados;
  comprobar("motor completo: la diversidad no toca la aptitud de ninguna receta y la primera es de aptitud máxima",
    div.resultados[0].aptitud === puro.resultados[0].aptitud
    && div.resultados.every((r) => r.aptitud === todas.find((x) => x.item.codigo === r.item.codigo)!.aptitud));
}
{
  comprobar("unidades disponibles: kilogramos, gramos y libras",
    igual(UNIDADES_PESO, ["kg", "g", "lb"]));
  comprobar("gramos: 1,25 kg son 1 250 g y 380 g tecleados se guardan como 0,38 kg",
    enUnidad(1.25, "g") === 1250 && desdeUnidad(380, "g") === 0.38);
  comprobar("libras: 1 lb son 0,45359 kg y la ida y vuelta no pierde precisión",
    Math.abs(desdeUnidad(1, "lb") - 0.45359237) < 1e-6
    && Math.abs(desdeUnidad(enUnidad(3.7, "lb"), "lb") - 3.7) < 1e-12);
  comprobar("formato es-EC: coma decimal, punto de miles y gramos sin decimales",
    numero(1648.4, 1) === "1.648,4" && formatear(0.3456, "g") === "346 g"
    && formatear(2, "lb") === "4,4 lb" && formatear(85.2, "kg") === "85,2 kg");
}

// =====================================================================
grupo("ACCESO · Punto 7 · política de atribuciones del dominio");

{
  const roles = ["chef", "produccion", "admin", "calidad"] as const;
  const tabla = roles.map((r) => [r, puedeDecidir(r, "aprobada"), puedeDecidir(r, "modificada"), puedeDecidir(r, "descartada")]);
  comprobar("aprobar y modificar: solo chef y producción",
    igual(tabla.map((t) => [t[1], t[2]]), [[true, true], [true, true], [false, false], [false, false]]));
  comprobar("descartar: también calidad (rechazo sanitario); la analista administrativa nunca decide",
    igual(tabla.map((t) => t[3]), [true, true, false, true]));
  comprobar("registrar mermas: todos menos la analista administrativa (perfil de consulta)",
    igual(roles.map((r) => permisosDe(r).registraMerma), [true, true, false, true]));
  const dato = {
    lote: { costoUnitario: 2, cantidad: 3, registradoEn: new Date("2026-06-01") },
    valorEnRiesgo: 5, totalValor: 9, resultados: [{ costoRecuperado: 1, puntuacion: { valor: 0.7 } }],
    indicadores: { valorRegistrado: 3, kgAprovechados: 1 },
  };
  const limpio = sinCostos(dato);
  comprobar("sinCostos retira los importes a cualquier profundidad y conserva el resto",
    JSON.stringify(limpio) === JSON.stringify({ lote: { cantidad: 3, registradoEn: new Date("2026-06-01") },
      resultados: [{ puntuacion: { valor: 0.7 } }], indicadores: { kgAprovechados: 1 } })
    && limpio.lote.registradoEn instanceof Date);
  comprobar("… sin tocar el original y con campos propios de una ruta (el `valor` del inventario)",
    dato.lote.costoUnitario === 2 && igual(sinCostos([{ valor: 4, lotes: 2 }], ["valor"]), [{ lotes: 2 }])
    && CAMPOS_DE_COSTO.has("costoUnitario") && !CAMPOS_DE_COSTO.has("valor"));
}

// =====================================================================
console.log("\n  " + "═".repeat(70));
console.log(`  ${hechas} comprobaciones · ${grupos.length} grupos · `
  + `${fallos === 0 ? "todas pasan" : `${fallos} FALLAN`}`);
console.log();
process.exit(fallos === 0 ? 0 : 1);
