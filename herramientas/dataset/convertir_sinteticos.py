"""
FoodLoop · Conversión de los eventos sintéticos complementarios

    python3 herramientas/dataset/convertir_sinteticos.py <eventos.xlsx> ./datos-sinteticos

Lee el libro «FoodLoop_12000_Eventos_Sinteticos_Complementarios.xlsx»
que entregó el centro y escribe tres CSV con el MISMO formato que los
registros reales, en una carpeta APARTE. No toca `datos/`: los registros
reales siguen intactos y se cargan por separado.

QUÉ ES ESTE CONJUNTO

El propio libro lo declara en cada fila (PROCEDENCIA =
SINTETICO_SIMULACION_NO_REAL): son 12 000 escenarios de merma simulados
a partir de los patrones del conjunto real, entre el 1-jul-2026 y el
1-ene-2027. Sirven para pruebas técnicas —volumen, rendimiento, filtros
sanitarios, explicaciones— y NO para validar el modelo frente a la
realidad. Por eso todo lo que sale de aquí queda marcado como
`simulado` y en el conjunto `sintetico`.

QUÉ SE ESCRIBE

  mermas.csv       12 000 lotes, uno por evento. Mismas columnas que
                   datos/mermas.csv y además las que el libro trae y el
                   real no tenía: tiempo de exposición, patrón de
                   referencia, receta candidata del generador, destino
                   propuesto y comensales del evento.

  asistencia.csv   una fila por fecha y servicio. El libro repite los
                   comensales en cada evento y con valores distintos
                   dentro del mismo servicio; se toma la MEDIANA de los
                   eventos de ese servicio (regla S-ASISTENCIA-MEDIANA).

  produccion.csv   el libro no trae producción, y sin ella el modelo no
                   tiene historial de menú en el periodo simulado. Se
                   genera por REMUESTREO SEMANAL de la producción real
                   (regla S-PRODUCCION-REMUESTREO): cada día simulado
                   copia la producción del día real del mismo día de la
                   semana, recorriendo las 25 semanas reales en ciclo.
                   No hay azar: el resultado es siempre el mismo.

Las reglas de traducción del producto, del estado y de la causa son las
MISMAS que `convertir.py` aplica a los registros reales; se importan de
ahí para que no puedan divergir.
"""
import csv
import statistics
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convertir import PRODUCTO_A_INGREDIENTE, CAUSA, clave, norm, numero, openpyxl  # noqa: E402

RAIZ = Path(__file__).resolve().parents[2]
REALES = RAIZ / "datos"

# Estado del alimento del libro -> estado del modelo. «Preparado» solo
# aparece en el pan no servido, que el conversor real ya trata como
# producto cocido: se mantiene la misma traducción.
ESTADO = {"crudo": "crudo", "cocido": "cocido", "preparado": "cocido"}

# El dictamen del libro es «NO VERIFICADO - NO AUTORIZADO» en las 12 000
# filas: nadie examinó esos lotes. Es el estado `pendiente` del modelo,
# que nunca se autoriza en operación.
DICTAMEN = {"no verificado - no autorizado": "pendiente",
            "apto": "si", "no apto": "no"}

# Ciclo de remuestreo de la producción: 25 semanas completas del periodo
# real, empezando el jueves 1-ene-2026. El primer jueves simulado es el
# 2-jul-2026, de modo que cada día simulado cae en el mismo día de la
# semana que el día real que copia.
INICIO_REAL = date(2026, 1, 1)
ANCLA_SIMULADA = date(2026, 7, 2)
CICLO_DIAS = 175
# La producción se genera dos días más allá del último evento, que es el
# horizonte que necesitan las variables objetivo del aprendizaje.
HORIZONTE_EXTRA = 2


def leer_csv(ruta):
    with open(ruta, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def escribir(ruta, filas, columnas):
    with open(ruta, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=columnas)
        w.writeheader()
        w.writerows(filas)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    libro, destino = sys.argv[1], Path(sys.argv[2])
    destino.mkdir(parents=True, exist_ok=True)
    lineas = []

    def decir(s=""):
        print(s)
        lineas.append(s)

    # --- catálogo real: el puente producto -> ingrediente usa los mismos
    #     códigos que los registros reales
    ingredientes = leer_csv(REALES / "ingredientes.csv")
    recetas = {r["codigo"] for r in leer_csv(REALES / "recetas.csv")}
    codigos = {i["codigo"] for i in ingredientes}
    por_nombre = {}
    for i in ingredientes:
        por_nombre.setdefault(clave(i["nombre"]), i["codigo"])

    def ingrediente_de(producto):
        destino_ing, estado, supuesto = PRODUCTO_A_INGREDIENTE[clave(producto)]
        if destino_ing.startswith("ING-"):
            return (destino_ing if destino_ing in codigos else None), supuesto
        dk = clave(destino_ing)
        if dk in por_nombre:
            return por_nombre[dk], supuesto
        for nom, cod in por_nombre.items():
            if nom.startswith(dk):
                return cod, supuesto
        return None, supuesto

    wb = openpyxl.load_workbook(libro, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    it = ws.iter_rows(values_only=True)
    cab = [norm(c) for c in next(it)]
    eventos = [dict(zip(cab, r)) for r in it if any(v is not None for v in r)]

    decir("\n  CONVERSIÓN DE LOS EVENTOS SINTÉTICOS COMPLEMENTARIOS")
    decir(f"  Origen:  {Path(libro).name} · hoja {ws.title}")
    decir(f"  Destino: {destino}/")
    decir("  " + "=" * 70)

    mermas, descartes = [], []
    por_servicio = defaultdict(list)
    conteo = defaultdict(Counter)
    for n, e in enumerate(eventos, start=2):
        prod = norm(e.get("PRODUCTO"))
        if clave(prod) not in PRODUCTO_A_INGREDIENTE:
            descartes.append((n, f"producto sin puente: {prod}"))
            continue
        ing, supuesto = ingrediente_de(prod)
        estado = ESTADO.get(clave(e.get("ESTADO_ALIMENTO")))
        kg = numero(e.get("CANTIDAD_KG"))
        temp = numero(e.get("TEMPERATURA_C"))
        expo = numero(e.get("TIEMPO_EXPOSICION_MIN"))
        fch = norm(e.get("FECHA_SIMULADA"))[:10]
        if ing is None:
            descartes.append((n, f"ingrediente no encontrado para {prod}"))
            continue
        if estado is None:
            descartes.append((n, f"estado no reconocido: {e.get('ESTADO_ALIMENTO')}"))
            continue
        if kg is None or kg <= 0:
            descartes.append((n, "cantidad no válida"))
            continue
        dictamen = DICTAMEN.get(clave(e.get("DICTAMEN_SANITARIO")), "pendiente")
        receta = norm(e.get("CODIGO_RECETA_CANDIDATA"))
        causa = CAUSA.get(clave(e.get("CAUSA")), "sobreproduccion")
        servicio = norm(e.get("SERVICIO")) or "Sin servicio"
        mermas.append({
            "codigo": norm(e.get("ID_LOTE_SIMULADO")),
            "fecha": fch,
            "servicio": servicio,
            "ingrediente_codigo": ing,
            "cantidad": kg,
            "estado_producto": estado,
            "temperatura_c": "" if temp is None else temp,
            "causa": causa,
            "apto_reproceso": dictamen,
            "area": norm(e.get("AREA")),
            "vida_util_h": "",
            "tiempo_exposicion_min": "" if expo is None else int(expo),
            "evento": norm(e.get("ID_EVENTO")),
            "fila_origen": n,
            "producto_original": prod,
            "estado_original": norm(e.get("ESTADO_ALIMENTO")),
            "supuesto_ingrediente": "si" if supuesto else "no",
            "patron_referencia": norm(e.get("ID_PATRON_REFERENCIA")),
            "receta_candidata": receta,
            "receta_candidata_existe": "si" if receta in recetas else "no",
            "destino_propuesto": norm(e.get("DESTINO_PROPUESTO")),
            "comensales_planificados": e.get("COMENSALES_PLANIFICADOS") or "",
            "comensales_atendidos": e.get("COMENSALES_ATENDIDOS") or "",
            "procedencia_declarada": norm(e.get("PROCEDENCIA")),
        })
        por_servicio[(fch, servicio)].append(
            (numero(e.get("COMENSALES_PLANIFICADOS")), numero(e.get("COMENSALES_ATENDIDOS"))))
        conteo["producto"][prod] += 1
        conteo["estado"][f"{e.get('ESTADO_ALIMENTO')} -> {estado}"] += 1
        conteo["dictamen"][f"{e.get('DICTAMEN_SANITARIO')} -> {dictamen}"] += 1

    escribir(destino / "mermas.csv", mermas, list(mermas[0].keys()))

    # --- asistencia: mediana de los eventos de cada fecha y servicio
    asistencia, incoherentes = [], 0
    for (fch, serv), vals in sorted(por_servicio.items()):
        prev = [v[0] for v in vals if v[0] is not None]
        real = [v[1] for v in vals if v[1] is not None]
        if not prev or not real:
            continue
        if len(set(prev)) > 1 or len(set(real)) > 1:
            incoherentes += 1
        asistencia.append({
            "fecha": fch, "servicio": serv,
            "comensales_previstos": round(statistics.median(prev)),
            "comensales_reales": round(statistics.median(real)),
            "eventos": len(vals),
        })
    escribir(destino / "asistencia.csv", asistencia, list(asistencia[0].keys()))

    # --- producción: remuestreo semanal de la producción real
    prod_real = defaultdict(list)
    for p in leer_csv(REALES / "produccion.csv"):
        prod_real[p["fecha"]].append(p)
    fechas = sorted({m["fecha"] for m in mermas})
    desde = date.fromisoformat(fechas[0])
    hasta = date.fromisoformat(fechas[-1]) + timedelta(days=HORIZONTE_EXTRA)
    produccion = []
    d = desde
    while d <= hasta:
        origen = INICIO_REAL + timedelta(days=(d - ANCLA_SIMULADA).days % CICLO_DIAS)
        assert origen.weekday() == d.weekday()
        for p in prod_real.get(origen.isoformat(), []):
            produccion.append({
                "fecha": d.isoformat(), "servicio": p["servicio"],
                "receta_codigo": p["receta_codigo"],
                "porciones_producidas": p["porciones_producidas"],
                "fecha_origen": origen.isoformat(),
            })
        d += timedelta(days=1)
    escribir(destino / "produccion.csv", produccion, list(produccion[0].keys()))

    # --- informe de compatibilidad
    total = len(eventos)
    sup = sum(m["supuesto_ingrediente"] == "si" for m in mermas)
    sin_receta = Counter(m["receta_candidata"] for m in mermas
                         if m["receta_candidata_existe"] == "no")
    reales = leer_csv(REALES / "mermas.csv")
    patrones = {r["codigo"] for r in reales}
    con_patron = sum(m["patron_referencia"] in patrones for m in mermas)
    kg_sint = sum(float(m["cantidad"]) for m in mermas)
    kg_real = sum(float(r["cantidad"]) for r in reales)
    dias_sint = (date.fromisoformat(fechas[-1]) - desde).days + 1
    cocidos = [m for m in mermas if m["estado_producto"] == "cocido"]
    calientes = [m for m in cocidos if m["temperatura_c"] != "" and float(m["temperatura_c"]) > 5]
    largos = [m for m in mermas if m["tiempo_exposicion_min"] != ""
              and int(m["tiempo_exposicion_min"]) >= 240]

    decir(f"\n  {'Eventos leídos':48} {total:>8}")
    decir(f"  {'Lotes convertidos':48} {len(mermas):>8}")
    decir(f"  {'Eventos descartados':48} {len(descartes):>8}")
    for n, motivo in descartes[:10]:
        decir(f"     fila {n}: {motivo}")
    decir(f"  {'Periodo':48} {fechas[0]} a {fechas[-1]} ({dias_sint} días)")
    decir(f"  {'Asistencia (fecha y servicio)':48} {len(asistencia):>8}")
    decir(f"  {'Producción simulada (filas)':48} {len(produccion):>8}")

    decir("\n  COMPATIBILIDAD CON LA ESTRUCTURA EXISTENTE")
    decir("  " + "-" * 70)
    decir(f"  Productos con puente al catálogo real            {len(conteo['producto'])} de {len(conteo['producto'])}")
    decir(f"  Lotes con ingrediente asignado por supuesto      {sup} ({sup / len(mermas):.1%})")
    decir(f"  Patrón de referencia presente en datos/          {con_patron} de {len(mermas)}")
    decir(f"  Receta candidata del generador inexistente       {sum(sin_receta.values())} "
          f"({sum(sin_receta.values()) / len(mermas):.1%}) · {len(sin_receta)} códigos")
    decir(f"     más citados: {', '.join(f'{c} ({n})' for c, n in sin_receta.most_common(6))}")
    decir(f"  Fecha y servicio con comensales distintos        {incoherentes} de {len(asistencia)}")
    decir(f"  Servicios nuevos frente al real                  "
          f"{', '.join(sorted({m['servicio'] for m in mermas} - {r['servicio'] for r in reales}))}")
    decir(f"  Dictamen                                         "
          f"{'; '.join(f'{k} ({v})' for k, v in conteo['dictamen'].items())}")
    decir(f"  Volumen diario simulado frente al real           "
          f"{len(mermas) / dias_sint:.1f} lotes/día frente a {len(reales) / 181:.1f} "
          f"({len(mermas) / dias_sint / (len(reales) / 181):.1f} veces)")
    decir(f"  Kilos simulados frente a reales                  {kg_sint:,.1f} kg frente a {kg_real:,.1f} kg")
    decir(f"  Cocidos por encima de 5 °C                       {len(calientes)} de {len(cocidos)}")
    decir(f"  Exposición de 240 min (4 h) o más                {len(largos)}")

    decir("\n  TRADUCCIONES APLICADAS")
    decir("  " + "-" * 70)
    for k in ("estado", "producto"):
        for v, n in conteo[k].most_common():
            decir(f"  {k:9} {v:58} {n:>6}")
    decir("\n  Ningún valor del libro se modificó: las columnas que el modelo no")
    decir("  usa se conservan en mermas.csv para que cada lote pueda rastrearse")
    decir("  hasta su evento (columna `evento`) y su fila (`fila_origen`).\n")

    (destino / "informe-conversion.txt").write_text("\n".join(lineas) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
