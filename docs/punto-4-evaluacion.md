# Punto 4 · Evaluación experimental

Entrega técnica del Punto 4 de la propuesta de alcance. Una evaluación
**unificada y reproducible** de los cuatro contendientes —motor experto,
modelo híbrido corregido, referencias y motor optimizado—, con las
métricas que antes no se medían: sensibilidad, estabilidad y tiempos
de respuesta.

```bash
npm run evaluacion                # completa, ≈ 1,5 min (incluye tiempos HTTP)
npm run evaluacion -- --rapido    # sin HTTP y con menos remuestreos, ≈ 40 s
npm run evaluacion:informe        # regenera solo el informe HTML desde resumen.json
```

Salidas en `evidencias/4-analisis-resultados/evaluacion/`:
- `informe.html`: informe visual para proyectar;
- `informe.txt`: la salida íntegra;
- `resumen.json`: todas las cifras;
- 11 CSV, uno por tabla;
- `huella.json`: SHA-256 de los datos y del modelo evaluados.

**La evaluación no reentrena ni escribe el modelo**: evalúa
exactamente el desplegado (`modelo-aprendido.ts`, versión 4.0.1).

---

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Rehacer la comparación tras los Puntos 1 y 2 | Hecho, sobre el objetivo corregido y el modelo 4.0.1 | §3, §4 |
| Incorporar el motor optimizado como cuarto contendiente | Hecho, en la misma tarea que los demás (plan del día) | §4 |
| Métricas de desempeño | HR@1, HR@3, NDCG@3, MRR, AUC, con IC 95 % y diferencias pareadas | §3 |
| Aprovechamiento potencial | kg, % de merma, kg ponderados, urgentes y verificables | §4 |
| **Nuevo:** sensibilidad del ordenamiento a los pesos | Uno a uno (±5–50 %), conjunta Monte Carlo (200 sorteos) y α | §5 |
| **Nuevo:** estabilidad de los resultados | Temporal, por remuestreo del entrenamiento (30 reentrenamientos) y determinismo | §6 |
| **Nuevo:** tiempos de respuesta | Del dominio y de extremo a extremo por HTTP | §7 |
| Verificable desde el código | Un comando, huella SHA-256, CSV y JSON | §8 |

**Criterio de cierre:** «una comparación reproducible entre el motor
experto, el modelo híbrido corregido, las referencias y el motor
optimizado, con todas las métricas verificables desde el código». Se
cumple.

---

## 2. Diseño: por qué dos niveles

Los contendientes no hacen lo mismo:
- el motor experto, el híbrido y las referencias **ordenan recetas para
  un lote**;
- el motor optimizado **reparte un día entero** con límite de capacidad.

Meterlos en una sola tabla mezclaría tareas distintas. Por eso:

- **Nivel A · ordenamiento por lote.** Compara todos los métodos que
  ordenan, sin capacidad, en el periodo de prueba (mayo–junio), que el
  modelo no vio.
- **Nivel B · plan del día.** Cada método de ordenamiento se convierte
  en un plan **con el mismo procedimiento** (lote a lote, 120 min por
  área, mismas reglas sanitarias), y se compara con el motor optimizado.
  Así los cuatro contendientes resuelven **la misma tarea**. Para eso
  el planificador acepta un criterio de ordenamiento configurable
  (`OpcionesPlan.ordenar`), probado en `modelo:probar`.

Contendientes:

| | Nivel A | Nivel B |
|---|---|---|
| Referencias | aleatorio, popularidad, absorción histórica | aleatorio, popularidad |
| Motor experto | v2 (solo pesos expertos) | v2 · lote a lote |
| Modelo híbrido | v3 (anterior), v4 solo ML, **v4 corregido** | v3 · lote a lote, **v4 · lote a lote**, v4 · selección conjunta |
| Motor optimizado | — (no ordena lotes) | **v4 + programación entera** |

---

## 3. A · Calidad del ordenamiento por lote

Periodo de prueba: 474 lotes, 253 con alguna receta reaprovechable.
IC 95 % por bootstrap.

| Contendiente | HR@1 | HR@3 | NDCG@3 [IC 95 %] | MRR | AUC | kg reapr. |
|---|---|---|---|---|---|---|
| Aleatorio | 0,032 | 0,075 | 0,035 [0,020; 0,052] | 0,112 | 0,471 | 3,8 |
| Popularidad | 0,312 | 0,577 | 0,329 [0,288; 0,370] | 0,474 | 0,796 | **70,5** |
| Absorción histórica | 0,316 | 0,593 | 0,329 [0,287; 0,371] | 0,483 | 0,811 | 62,7 |
| Motor experto (v2) | 0,000 | 0,004 | 0,002 [0,000; 0,005] | 0,053 | 0,361 | 0,0 |
| Híbrido anterior (v3) | 0,312 | 0,565 | 0,324 [0,283; 0,366] | 0,474 | 0,775 | 70,4 |
| Solo ML (afinidad v4) | 0,312 | **0,601** | 0,329 [0,289; 0,368] | 0,482 | **0,846** | 64,4 |
| **Híbrido corregido (v4)** | **0,324** | 0,597 | **0,335** [0,295; 0,375] | **0,488** | 0,817 | 67,6 |

Diferencias pareadas (v4 menos cada otro):
- **significativas a favor del v4:**
  - frente al aleatorio y al experto, en todas las métricas;
  - en HR@3 frente a la popularidad (+0,020) y la v3 (+0,032);
  - en kg frente a la absorción histórica (+0,010 kg/lote);
- **no significativas:** las demás (HR@1 y NDCG@3 frente a popularidad,
  v3 y solo ML; kg frente a popularidad y v3).

---

## 4. B · Aprovechamiento potencial del día

Capacidad de 120 min por área. Verificador independiente:
**1 267 planes, 0 violaciones**.

**Periodo de prueba** (61 días, 579,3 kg de merma):

| Contendiente | kg aprov. | % merma | kg ponderados | kg urgentes | kg verificables |
|---|---|---|---|---|---|
| Aleatorio · lote a lote | 292,8 | 50,5 % | 148,4 | 143,0 | 7,5 |
| Popularidad · lote a lote | 268,6 | 46,4 % | 182,3 | 161,9 | 25,1 |
| Motor experto (v2) · lote a lote | 406,9 | 70,2 % | 223,0 | 219,6 | **1,1** |
| Híbrido anterior (v3) · lote a lote | 292,5 | 50,5 % | 199,3 | 173,6 | 26,1 |
| Híbrido corregido (v4) · lote a lote | 405,7 | 70,0 % | 263,9 | 221,0 | 23,5 |
| Híbrido corregido (v4) · selección conjunta | 344,4 | 59,5 % | 233,4 | 185,1 | **34,7** |
| **Motor optimizado** | **446,8** | **77,1 %** | **284,5** | **238,3** | 12,5 |

En los seis meses (181 días) el orden se mantiene: optimizado 77,6 %,
experto 71,9 %, v4 lote a lote 68,2 % (tabla completa en `plan-dia.csv`).

Bootstrap pareado por día, optimizado frente a cada contendiente:
- **kg y kg ponderados:** significativos a favor del optimizado frente a
  **todos** (p. ej. +0,673 kg/día frente al v4 lote a lote y +0,654
  frente al experto).
- **kg verificables:**
  - a favor frente al experto (+0,186/día);
  - no significativos frente al aleatorio y al v4 lote a lote;
  - en contra frente a la popularidad, la v3 y la selección conjunta.

### Lectura honesta

1. **El motor optimizado es el que más aprovecha**, frente a cualquier
   método, con significación y sin violar ninguna restricción.
2. **El motor experto aprovecha casi tanto como el v4 (70,2 % frente a
   70,0 %), pero casi nada verificable (1,1 kg frente a 23,5).** Llena
   recetas de aprovechamiento (deshidratados, polvos) que el centro no
   produce. Es la mejor ilustración de por qué hacía falta el
   componente aprendido: los kilos sin realismo no son aprovechamiento.
3. **Popularidad y v3 aprovechan poco** con capacidad limitada (unas 266
   y 269 preparaciones frente a 301 del v4). Lo más probable es que
   propongan platos del menú de proceso largo (sopas de ~60 min), que
   agotan antes los minutos del área.
4. **Kilos verificables:** el optimizado gana en cobertura y pierde
   algo de verificabilidad frente a los métodos que concentran el lote
   en recetas del menú. Es el mismo compromiso documentado en el Punto 2.

---

## 5. C · Sensibilidad a los pesos

474 lotes de prueba con al menos dos candidatas.

**Conjunta, Monte Carlo:** 200 sorteos; los 7 pesos se multiplican a la
vez por 1 + U(−δ, δ).

| δ | 1.ª cambia · v4 | 1.ª cambia · experto | NDCG@3 del v4 [p5; p95] | τ de Kendall · v4 |
|---|---|---|---|---|
| ±10 % | 1,8 % | 3,7 % | 0,339 [0,336; 0,341] | 0,976 |
| ±25 % | 3,3 % | 5,3 % | 0,339 [0,336; 0,341] | 0,960 |
| ±50 % | 8,9 % | 9,6 % | 0,339 [0,335; 0,343] | 0,919 |

**Uno a uno**, el peso y signo que más cambia la primera propuesta:
- v4: ±5 % → 2,3 % de los lotes; ±25 % → 9,7 %; ±50 % → 15,2 %;
- experto: 8,0 % / 11,2 % / 17,5 %.

**α** (con los pesos fijos):

| α | 0,30 | 0,40 | 0,45 | 0,55 | 0,60 |
|---|---|---|---|---|---|
| 1.ª cambia | 60,3 % | 23,2 % | 13,7 % | 4,0 % | 3,6 % |

**Lectura:**
- **El desempeño no depende de afinar los pesos subjetivos.** Con ±50 %
  en todos a la vez, el NDCG@3 del v4 apenas se mueve (0,335–0,343).
- **El v4 es menos sensible a los pesos que el motor solo experto**,
  sobre todo con perturbaciones pequeñas.
- **El parámetro sensible es α:** bajarlo de 0,5 a 0,3 cambia la
  primera propuesta en el 60 % de los lotes y cuesta 0,094 de NDCG@3.
  Coincide con el estudio de estabilidad del laboratorio (Punto 3).

---

## 6. D · Estabilidad

**Temporal** (origen móvil, 4 cortes, α elegido en cada corte):

| Contendiente | NDCG@3 media ± DE | Coef. de variación | Peor corte |
|---|---|---|---|
| Popularidad | 0,333 ± 0,091 | 27,4 % | 0,231 |
| Híbrido anterior (v3) | 0,332 ± 0,093 | 28,1 % | 0,225 |
| **Híbrido corregido (v4)** | **0,340 ± 0,077** | **22,6 %** | **0,241** |

El v4 tiene la mejor media, la menor variación y el mejor peor caso.

**Del modelo aprendido** (30 reentrenamientos sobre remuestreos por
lote del entrenamiento, con las entradas y el α desplegados):
- **NDCG@3 en prueba:** 0,336, con intervalo 0,331–0,341.
- **Misma primera propuesta que el modelo desplegado:** en el 95,4 % de
  los lotes (mínimo 83,8 %).
- **Coeficientes:** los 8 estimables conservan su signo en el 100 % de
  los remuestreos, salvo la recencia en el menú (90 %, el más débil:
  IC −0,13 a 0,37).

**Determinismo:**
- motor: 60 de 60 lotes con salida idéntica;
- plan óptimo: 10 de 10 días idénticos;
- entrenamiento: dos ajustes dan coeficientes idénticos y reproducen
  los desplegados.

---

## 7. E · Tiempos de respuesta

Máquina: Intel Xeon 2,10 GHz, 4 núcleos, Node 22.

| Componente | p50 ms | p95 ms | máx ms |
|---|---|---|---|
| Motor · 1 lote, catálogo completo (208 recetas) | 0,7 | 1,7 | 2,8 |
| Motor · selección de 3 lotes | 1,1 | 1,9 | 2,3 |
| Laboratorio · análisis completo + escenario | 20,7 | 50,4 | 64,7 |
| Plan óptimo del día (181 días) | 20,6 | 61,3 | 123 |
| Plan óptimo · todos los lotes vigentes (29) | 647 | 951 | 951 |
| Entrenamiento del modelo (38 089 ejemplos) | 252 | 393 | 393 |
| HTTP · `GET /api/lotes` | 53,8 | 83,8 | 84,6 |
| HTTP · `POST /api/recomendaciones` | 60,1 | 88,7 | 111 |
| HTTP · `POST /api/laboratorio` | 57,9 | 97,2 | 99,2 |
| HTTP · `POST /api/plan` (todos los vigentes) | 862 | 935 | 937 |

En el percentil 95, todo lo interactivo responde por debajo de 0,1 s. El
plan de todo el excedente pendiente tarda menos de 1 s.

Medición actualizada con el Punto 7: cada petición HTTP lleva ya la
sesión firmada y el servidor la verifica (firma, caducidad, sesión
abierta y cuenta activa). Esa verificación cuesta unos 0,3 ms por
petición; el resto de la diferencia con la medición anterior es
variación de la máquina entre ejecuciones.

Los tiempos HTTP se miden levantando el servidor de revisión real en
un puerto aparte, iniciando sesión y llamándolo con `fetch`.

---

## 8. Reproducibilidad

- **Un comando** genera todas las cifras: `npm run evaluacion`.
- **Huella** (`huella.json`): SHA-256 de cada CSV de datos y de los
  archivos del modelo (`modelo-aprendido.ts`, `modelo-v3-referencia.ts`,
  `pesos.ts`), más el commit y la versión. Si alguien obtiene otra
  cifra, la huella dice si evaluó lo mismo.
- **Semillas fijas** en todos los procesos aleatorios (bootstrap, Monte
  Carlo, remuestreo del entrenamiento, referencia aleatoria). Fuera de
  los tiempos, dos ejecuciones dan las mismas cifras.
- **Sin efectos colaterales:** no escribe el modelo ni la base; los
  datos se cargan en memoria.

---

## 9. Archivos

| Archivo | Contenido |
|---|---|
| `herramientas/evaluacion/ejecutar.ts` | **Nuevo.** Las cinco secciones, la síntesis y la escritura de evidencias |
| `herramientas/evaluacion/informe-html.ts` | **Nuevo.** Informe HTML autocontenido con gráficas SVG |
| `herramientas/evaluacion/informe.ts` | **Nuevo.** Regenera el HTML desde `resumen.json` |
| `dominio/src/servicios/optimizacion/planificador.ts` | `OpcionesPlan.ordenar`: plan del día con cualquier criterio de ordenamiento |
| `herramientas/ml/evaluacion.ts` | Selección de α compartida por el entrenamiento y la evaluación (sin cambio de resultados) |
| `herramientas/probar-etapas.ts` | 112 → 114 comprobaciones |

---

## 10. Limitaciones

1. **Un solo centro y datos reconstruidos.** Todas las cifras son sobre
   el histórico de un centro (Punto 5); no se evaluó la generalización
   a otros.
2. **Aprovechamiento potencial, no ejecutado.** Sin decisiones reales,
   los «kg verificables» son la mejor aproximación disponible al
   aprovechamiento real.
3. **Periodo de prueba corto.** Dos meses (474 lotes) dan intervalos de
   confianza anchos para diferencias de ~1 punto.
4. **Capacidad declarada.** Los 120 min por área son un parámetro; el
   Punto 2 muestra la sensibilidad a 60, 240 o sin límite.
5. **Tiempos en un solo equipo.** Dependen de la máquina; el informe la
   identifica.

---

## 11. Guion de demostración

1. `npm run evaluacion -- --rapido` en directo (≈ 40 s) o abrir
   `evidencias/4-analisis-resultados/evaluacion/informe.html` ya generado.
2. **Síntesis**, después **A** (barras con intervalo), **B** (el
   optimizado arriba y la columna de kg verificables del experto),
   **C** (la curva v4 frente a experto y la tabla de α) y **D** (la
   tabla temporal y el gráfico de coeficientes).
3. Señalar la huella al pie: «si regeneran con estos datos, obtienen
   estas cifras».

### Preguntas probables

- **¿Por qué el optimizado no aparece en la tabla A?** Porque no ordena
  recetas para un lote: reparte el día. Se compara con todos en la
  tabla B, en la misma tarea.
- **¿El experto aprovecha casi tanto como el v4: entonces para qué el
  aprendizaje?** Porque casi ninguno de esos kilos es verificable: 0,6
  frente a 23,5. El experto propone recetas que el centro no produce.
- **¿Los pesos expertos son arbitrarios?** Su elección afecta poco: con
  ±50 % en todos, el NDCG@3 del v4 se mantiene entre 0,335 y 0,343.
- **¿Es reproducible?** Un comando, semillas fijas y huella SHA-256 de
  datos y modelo.
