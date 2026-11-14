# Eventos sintéticos complementarios (Punto 5)

Datos **simulados** que entregó el centro para probar FoodLoop con más
volumen. No son registros de la operación y **no se usan para entrenar
ni evaluar el modelo desplegado**. Se cargan aparte de `datos/` y cada
documento queda marcado con `procedencia.conjunto = "sintetico"` y
`procedencia.clase = "simulado"`.

Origen: `FoodLoop_12000_Eventos_Sinteticos_Complementarios.xlsx`, hoja
`Eventos_Sinteticos`, 12 000 filas con
`PROCEDENCIA = SINTETICO_SIMULACION_NO_REAL`, del 1-jul-2026 al
1-ene-2027. El libro no se versiona; estos CSV son su conversión exacta.

```bash
# volver a convertir (necesita Python 3 y openpyxl)
npm run datos:sinteticos -- "ruta/al/libro.xlsx" ./datos-sinteticos

# cargar real + sintético en el prototipo
npm run prototipo:sinteticos

# pruebas técnicas con los sintéticos
npm run datos:pruebas
```

## Archivos

| Archivo | Filas | Contenido | Regla de procedencia |
|---|---:|---|---|
| `mermas.csv` | 12 000 | Un lote por evento, mismas columnas que `datos/mermas.csv` y además tiempo de exposición, evento, fila de origen, producto original, lote patrón, receta candidata del libro, destino propuesto y comensales | S-EVENTO-SINTETICO |
| `asistencia.csv` | 555 | Una fila por fecha y servicio: mediana de los comensales de sus eventos | S-ASISTENCIA-MEDIANA |
| `produccion.csv` | 300 | Producción simulada por remuestreo semanal de la real (el libro no trae producción) | S-PRODUCCION-REMUESTREO |
| `procedencia.json` | — | Manifiesto que el importador lee para marcar cada registro | — |
| `informe-conversion.txt` | — | Informe de compatibilidad de la conversión | — |

## Lo que se tradujo y por qué

- **Producto → ingrediente**: con la misma tabla que los datos reales
  (`PRODUCTO_A_INGREDIENTE` de `convertir.py`). El ingrediente asignado
  coincide en los 12 000 eventos con el del lote real que el libro cita
  como patrón. 2 812 lotes (23,4 %) llevan un ingrediente **supuesto**
  («verduras cocidas», «sopa sobrante», «fruta recortada»), igual que en
  el conjunto real.
- **«Preparado» → cocido**: solo el pan no servido; es la traducción del
  conversor real (regla N-ESTADO-PREPARADO).
- **Dictamen «NO VERIFICADO - NO AUTORIZADO» → pendiente**: ningún lote
  sintético se autoriza en operación.
- **Temperatura y tiempo de exposición**: vienen medidos en el libro y se
  conservan. Por eso, para estos lotes, la regla R4 se aplica también en
  el modo potencial y descarta los cocidos con 4 h o más de exposición.

## Lo que hay que saber antes de usarlos

| Hallazgo | Cifra |
|---|---|
| Volumen diario frente al real | 64,9 lotes/día frente a 8,7 (7,4 veces) |
| Receta candidata del libro que no existe en el recetario | 1 086 eventos (9,0 %), 21 códigos (DIE-*, SOP-033, JUG-009…). El motor no la usa |
| Comensales distintos dentro del mismo servicio | 555 de 555 fechas y servicios |
| Servicios nuevos | Cena y Desayuno (el real tiene Almuerzo, Merienda, Servicio en sitio) |
| Cocidos por encima de 5 °C | 4 784 de 4 789 |
| Exposición de 4 h o más | 58 lotes |

Son útiles para lo que el centro propuso —rendimiento, filtros
sanitarios y explicaciones con volumen— y no sustituyen la validación con
datos reales: los lotes copian patrones de lotes reales y la producción
es un remuestreo de la real.
