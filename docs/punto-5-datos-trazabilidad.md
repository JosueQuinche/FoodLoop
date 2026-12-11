# Punto 5 · Datos históricos y trazabilidad

Entrega técnica del Punto 5 de la propuesta de alcance. Explica **qué se
implementó, dónde está, qué datos usa, cómo calcula y cómo se reproduce
cada cifra**, e incluye la integración de los 12 000 eventos sintéticos
que entregó el centro el 14-nov-2026.

```bash
npm run datos:probar             # 28 pruebas de base de datos, ≈ 10 s
npm run datos:procedencia        # informe de procedencia de toda la base, ≈ 5 s
npm run datos:origen -- MER-20260620-03   # de dónde viene un registro
npm run datos:pruebas            # pruebas técnicas con los sintéticos, ≈ 1 min
npm run datos:retroalimentacion  # circuito de decisiones y calibración, ≈ 20 s
npm run prototipo:sinteticos     # la aplicación con real + sintético
```

Salidas (organizadas por fase metodológica desde el Punto 8):
`evidencias/1-requerimientos/procedencia/` (`procedencia.txt|json`,
`procedencia-registros.csv`, una fila por registro),
`evidencias/3-experimentacion/sinteticos/` (`sinteticos.txt|json`) y
`evidencias/4-analisis-resultados/retroalimentacion/`
(`retroalimentacion.txt|json`, `decisiones-simuladas.csv`).

---

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Importación y normalización (3 891 de 3 902 filas) | Ya existía; ahora se informa que las 11 descartadas son todas de receta–ingredientes | §3 |
| Documentar la procedencia | Hecho: manifiesto por carpeta y catálogo de 18 reglas | §2 |
| **Nuevo:** marcado registro a registro: documental, transformado, reconstruido, simulado | Hecho, en cada documento de MongoDB, con validador que lo exige; se añade «registrado» para lo capturado en la aplicación | §2 |
| **Nuevo:** informe reproducible | `npm run datos:procedencia` | §3 |
| **Nuevo:** circuito completo de retroalimentación verificado | 13 comprobaciones; las decisiones sobreviven a la reimportación y se exportan para calibrar | §6 |
| Integrar los 12 000 eventos sintéticos del centro | Hecho, separados del conjunto real | §4, §5 |

**Criterio de cierre:** «puede preguntarse por cualquier dato y el
sistema indica de dónde procede y qué transformación recibió; y las
decisiones de los usuarios quedan conservadas y utilizables». Se cumple
por línea de comandos (`datos:origen`), por API
(`GET /api/procedencia/:codigo`) y en la pantalla **Procedencia**.

---

## 2. Cómo se marca la procedencia

Cada documento de `ingredientes`, `recetas`, `mermas`,
`operacion_diaria` (y cada producción dentro de él), `areas` y
`servicios` lleva:

```json
"procedencia": {
  "clase": "reconstruido",
  "conjunto": "real",
  "fuente": "datos/mermas.csv",
  "fila": 924,
  "origen": "FoodLoop_Dataset_6_Meses_…xlsx · hoja Lotes_Merma y Trazabilidad_Lotes",
  "transformaciones": [
    { "campo": "temperaturaC", "regla": "D-TEMP-ALMACEN" },
    { "campo": "dictamen", "regla": "D-DICTAMEN-CONDICION" },
    { "campo": "registradoEn", "regla": "D-HORA-REGISTRO" },
    { "campo": "venceEn", "regla": "D-VENCE-CATALOGO" }
  ]
}
```

| Clase | Significado | Dónde aparece |
|---|---|---|
| documental | Copiado de un documento del centro sin alterarlo | carpetas sin reglas declaradas |
| transformado | Documental con campos convertidos o derivados | ingredientes, recetas, áreas |
| reconstruido | Serie que el centro declara «reconstrucción referencial» | mermas, producción y asistencia reales |
| simulado | Generado para pruebas | los 12 000 eventos, su asistencia y producción; datos de desarrollo |
| registrado | Capturado en FoodLoop por un usuario | lotes creados desde la aplicación |

**Dónde está.**
- `datos/procedencia.json` y `datos-sinteticos/procedencia.json`: el
  manifiesto de cada carpeta (conjunto, clase de cada archivo, reglas
  fijas y reglas por fila con su condición).
- `backend/.../mongo/procedencia.ts`: el catálogo de las 18 reglas
  (código, tipo, explicación y archivo donde está escrita), la consulta
  y el informe.
- `backend/.../mongo/importar.ts`: aplica el manifiesto fila a fila.
- `backend/.../mongo/conexion.ts`: el validador `$jsonSchema` **exige**
  `procedencia` en las cuatro colecciones de datos; un documento sin
  ella se rechaza.

Dos reglas se calculan sobre los datos y no se copian del manifiesto:
`N-BALANCE-MASA` (recetas cuya suma de ingredientes es 1,15 veces el
plato: 113; el conversor declaró 112, y la diferencia se atribuye a una
receta que coincide con el balance sin haberse normalizado) y las de
vencimiento y hora de registro, que aplica el importador.

---

## 3. Informe de procedencia (`npm run datos:procedencia`)

| Colección | Conjunto | Clase | Registros |
|---|---|---|---:|
| areas | real | transformado | 5 |
| servicios | real / sintético | reconstruido / simulado | 11 / 2 |
| ingredientes | real | transformado | 127 |
| recetas | real | transformado | 208 |
| mermas | real | reconstruido | 1 577 |
| mermas | sintético | simulado | 12 000 |
| operación diaria | real / sintético | reconstruido / simulado | 751 / 852 |
| producción | real / sintético | reconstruido / simulado | 290 / 300 |
| **Total** | | | **16 123** |

Comprobaciones del informe: los 370 lotes reales con ingrediente
supuesto (lo que declara `datos/LEEME.md`), los 2 812 sintéticos con
ingrediente supuesto, las 113 recetas normalizadas, cero registros sin
procedencia, ningún lote que mezcle conjuntos y los 12 000 sintéticos
con dictamen pendiente.

Filas de entrada: 3 902 leídas y 3 891 importadas. Las 11 descartadas
son todas de `receta_ingredientes.csv` (1 157 leídas, 1 146 importadas)
por **cantidad no válida**, y ninguna se sustituyó por una estimación.

---

## 4. Los 12 000 eventos sintéticos: ¿sirven?

**Sí, para lo que el centro propuso** —volumen, rendimiento, filtros
sanitarios y explicaciones—, **y no para validar el modelo**. Se
integraron así:

1. `herramientas/dataset/convertir_sinteticos.py` convierte el libro a
   `datos-sinteticos/` con **las mismas reglas** que los datos reales
   (las importa de `convertir.py`). El ingrediente asignado coincide en
   los 12 000 eventos con el del lote real que el libro cita como patrón.
2. El libro no trae producción, y sin ella el modelo no tiene historial
   de menú en julio–diciembre. Se generó una **producción simulada por
   remuestreo semanal** de la real (cada día copia el mismo día de la
   semana del periodo real; sin azar) y una asistencia como mediana de
   los comensales de cada servicio. Las dos quedan marcadas como
   simuladas.
3. El importador los carga **solo** con `--sinteticos=./datos-sinteticos`
   y sobre el mismo catálogo real. El entrenamiento y la evaluación del
   modelo desplegado (Puntos 1 a 4) siguen usando solo `datos/`: sus
   cifras no cambian.

Hallazgos de compatibilidad, que conviene comentar con el centro:

| Hallazgo | Cifra | Consecuencia |
|---|---|---|
| Volumen | 64,9 lotes/día frente a 8,7 reales (7,4 veces) | Es un escenario de estrés, no la continuación del real |
| Receta candidata inexistente | 1 086 eventos (9,0 %), 21 códigos (DIE-*, SOP-033…) | El motor no la usa; propone sobre el recetario real |
| Comensales | distintos dentro del mismo servicio en 555 de 555 casos | Se toma la mediana |
| Servicios nuevos | Cena y Desayuno | Se crean como servicios simulados |
| Dictamen | «NO VERIFICADO - NO AUTORIZADO» en todos | Ningún lote sintético es autorizable |
| **Pan** | 933 de 934 lotes de pan descartados por R4 en las recetas de panadería | Ver §5 |

---

## 5. Pruebas técnicas con los sintéticos (`npm run datos:pruebas`)

**Filtros sanitarios.** En operación (seis reglas), 0 de 12 000 lotes
reciben una propuesta autorizable, que es lo correcto. Con el dictamen
forzado a favorable para auditar las demás reglas: 505 767 pares lote ×
receta, 95,5 % admisibles; R4 actúa en los 4 784 cocidos por encima de
5 °C, rescata 195 512 pares mediante recetas de reproceso a 74 °C y
descarta 22 074; los 23 cocidos con 4 h o más de exposición se desechan
siempre (829 pares).

> **Cambio en R4.** Los sintéticos traen medido el tiempo de exposición.
> R4 desecha ahora un cocido con **4 h o más fuera de frío aunque la
> receta lo recaliente** (FDA Food Code 2022, 3-501.19), y para los lotes
> con la temperatura medida ya no se aplaza en el modo potencial. Los
> registros reales no traen ese dato y su comportamiento no cambia (lo
> comprueban las pruebas del motor). Responde además a la observación del
> artículo: el recalentamiento no autoriza un lote cuya conservación
> previa se desconoce.

> **Hallazgo sin cambio de regla: el pan.** El libro lo registra como
> «Preparado» a 5–55 °C y el conversor lo trata como cocido. R4 solo
> reconoce como rescate el «reproceso térmico», de modo que descarta el
> pan en las recetas de panadería aunque el horneado supera los 74 °C. El
> pan no exige cadena de frío; decidir si queda fuera de R4 corresponde
> al centro (control de calidad). No se modificó la regla.

**Explicaciones.** 35 931 propuestas (hasta 3 por lote, modo
potencial): en todas los aportes suman la aptitud (diferencia máxima
0,05 por el redondeo), los aportes aprendidos reproducen la probabilidad
y hay contrafactual; ninguna sale como autorizable.

**Rendimiento** (en memoria, este equipo): importación de 16 757 filas
en ≈ 1 s; motor por lote 0,2 ms de mediana en operación y 0,4 ms en
potencial (≈ 2 000 lotes/s); el plan del día con 65 lotes se resuelve
con **óptimo demostrado** en 1,3–4 s en los 10 días probados, sin
violaciones.

**El modelo con más datos.** Con los sintéticos el conjunto de
aprendizaje pasa de 58 139 a 541 003 ejemplos lote × receta (3,1 % de
positivos en los sintéticos, 3,2 % en los reales).

| Modelo | HR@1 | HR@3 | NDCG@3 |
|---|---:|---:|---:|
| *Desplegado (solo datos reales), sobre los 12 000 lotes sintéticos* | | | |
| Popularidad | 0,257 | 0,551 | 0,302 |
| Motor experto (v2) | 0,005 | 0,015 | 0,008 |
| **Híbrido desplegado (v4)** | **0,289** | **0,571** | **0,317** |
| *Reentrenamiento de prueba: entrena ene–oct (real + sintético), prueba nov–ene* | | | |
| Popularidad | 0,287 | 0,547 | 0,310 |
| Híbrido desplegado (v4) | 0,293 | 0,563 | 0,315 |
| Reentrenado real + sintético | 0,316 | 0,563 | 0,325 |

El modelo desplegado se comporta en el periodo sintético igual que en el
real: supera a la popularidad y al motor experto. El reentrenamiento con
378 278 ejemplos converge en 13 iteraciones (≈ 3 s) y conserva el signo
de 7 de sus 8 coeficientes; solo cambia la recencia, que es la señal más
débil. **No se escribe en el modelo**: la producción sintética es un
remuestreo de la real y los lotes copian patrones reales, así que estas
cifras demuestran que el método escala y es estable con 10 veces más
datos, no que acierte mejor en la realidad.

---

## 6. Circuito de retroalimentación (`npm run datos:retroalimentacion`)

El centro aún no ha registrado decisiones, así que la prueba usa un
**chef simulado** con preferencias ocultas conocidas y hace pasar sus
decisiones por los **mismos casos de uso que la API**.

| Comprobación | Resultado |
|---|---|
| Todas las decisiones en la base (RF-10) | 214 de 214 |
| Atribuidas a la cuenta y al rol (RF-11) | 214 de 214 |
| Segunda decisión sobre la misma propuesta (RNF-03) | rechazada, YA_DECIDIDA |
| Perfil administrativo aprobando (RNF-02) | rechazado, SIN_ATRIBUCION |
| **Aprobar una propuesta no autorizable** | **rechazado, NO_AUTORIZABLE** (nuevo) |
| Descartarla | admitido |
| Valoraciones de la explicación (RF-08) | 15 de 15 |
| Aceptación ajustada con encogimiento (RF-07) | 17 de 17 recetas ¹ |
| Tras **reimportar**, decisiones en `decisiones_historicas` | 214 de 214 |
| Exportación con aportes que suman la aptitud | 214 de 214 |
| Lotes y recetas por código, no por id interno | 214 de 214 |

¹ Eran 14 antes del Punto 6 y 16 tras él: con la variedad de las
recomendaciones, las mismas 214 decisiones reparten aceptación entre más
recetas distintas; y desde el Punto 8 el inventario de bodega ya no
cuenta lotes registrados después del instante evaluado, lo que cambia
algunas propuestas (17).

Dos correcciones salieron de esta verificación:

1. **Se podía aprobar una propuesta no autorizable.** Ni el servidor ni
   la pantalla impedían aprobar una propuesta calculada en modo potencial
   (sin dictamen favorable). Ahora el repositorio lo rechaza en la misma
   operación atómica que impide decidir dos veces (`NO_AUTORIZABLE`,
   HTTP 409), y el botón queda deshabilitado con el motivo.
2. **Reimportar borraba las decisiones.** El importador vaciaba
   `recomendaciones`, y con ellas lo decidido. Ahora, antes de vaciar,
   archiva cada decisión en `decisiones_historicas` (validada por
   esquema, idempotente), con lotes y receta por código.

**Calibración.** La exportación (`decisiones-simuladas.csv`) trae, por
cada propuesta decidida, el valor de cada factor tal como se mostró y la
decisión. Con ella se estiman los pesos que explican las decisiones:

- Con los 213 lotes reales, solo **2 de 6 factores varían** (cobertura y
  proporción): la urgencia vale 0 porque cada lote se evalúa 2 h después
  de registrarse, y absorción, jerarquía y carga son casi constantes.
  Ninguna cantidad de decisiones podría calibrar un factor que no varía:
  hay que registrar decisiones en momentos y con lotes variados.
- Con el mismo chef sobre los lotes sintéticos, los signos de los 5
  factores que varían se recuperan desde 100 decisiones, y el orden se
  estabiliza (ρ ≥ 0,9) a partir de **unas 5 000 decisiones**.

Es la calibración de pesos que el artículo deja pendiente: el
procedimiento está listo; faltan las decisiones reales.

---

## 7. Dónde está cada cosa

| Archivo | Qué hace |
|---|---|
| `herramientas/dataset/convertir_sinteticos.py` | Libro de eventos → `datos-sinteticos/` |
| `datos/procedencia.json`, `datos-sinteticos/procedencia.json` | Manifiestos de procedencia |
| `backend/.../mongo/procedencia.ts` | Catálogo de reglas, consulta e informe |
| `backend/.../mongo/importar.ts` | Marca cada documento; `--sinteticos`; archiva decisiones |
| `backend/.../mongo/decisiones.ts` | Archivo y exportación de decisiones |
| `backend/.../mongo/conexion.ts` | Validadores con `procedencia` obligatoria y `decisiones_historicas` |
| `backend/.../http/rutas.ts` | `GET /api/procedencia` y `GET /api/procedencia/:codigo` |
| `frontend/src/ui/componentes/Procedencia.tsx` | Pantalla Procedencia; los lotes simulados se marcan en el panel |
| `dominio/src/servicios/motor/e2-restricciones.ts` | R4 con exposición medida |
| `herramientas/db-memoria.mjs`, `validar-jsonschema.mjs` | La base en memoria aplica los validadores y los índices únicos de MongoDB |
| `herramientas/datos/*.ts` | Informe, pruebas, sintéticos y retroalimentación |
| `datos/imagenes/`, `backend/.../mongo/imagenes.ts` | Imágenes de los platos en la colección `imagenes`, cada una con procedencia «transformado» (`C-IMAGEN-RECORTE`) y declarada ilustrativa; no entran en el informe de registros ni en el modelo |

---

## 8. Limitaciones

- No hubo un servidor MongoDB real en el entorno de desarrollo (su
  descarga está bloqueada). La base en memoria aplica los mismos
  validadores `$jsonSchema` (subconjunto que usa el proyecto) y los mismos
  índices únicos; conviene repetir `npm run importar` contra MongoDB o
  Atlas en el despliegue (Punto 7).
- Las 600 filas documentales frente a 562 complementarias de
  receta–ingredientes no se pueden distinguir registro a registro: el CSV
  no conserva esa marca y el libro de origen no está en el proyecto.
- Las imágenes de los platos (`datos/imagenes/`) son ilustrativas: no
  son fotografías del centro. Así consta en la procedencia de cada una.
- La producción simulada repite el menú real; cualquier resultado del
  modelo sobre el periodo sintético refleja ese supuesto.
- La calibración se demostró con decisiones simuladas; con decisiones
  reales hará falta, además, acordar con el centro cómo se traducen a
  pesos del valor.
