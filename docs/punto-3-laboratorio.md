# Punto 3 · Explicabilidad y laboratorio del modelo

Entrega técnica del Punto 3 de la propuesta de alcance. Explica qué
muestra el laboratorio, dónde está cada cálculo en el código, cómo se
comprueba que lo que enseña es lo que el sistema hace, y qué reveló
sobre el propio modelo.

```bash
npm run prototipo        # interfaz → «Laboratorio» (o «Abrir esta decisión en el laboratorio» desde ¿Por qué?)
npm run lab:demo         # el mismo recorrido por consola + estudio de estabilidad en los 1 577 lotes
npm run modelo:probar    # 112 comprobaciones; el grupo LABORATORIO cubre este punto
```

Evidencias: `evidencias/3-experimentacion/laboratorio/demo.txt`, `estabilidad.csv`,
`resumen.json`. Capturas: `docs/punto-3/`.

---

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Ya implementado: pantalla del modelo y explicación por factores | Se conserva y se enlaza desde el laboratorio | `Modelo.tsx`, `e6-explicacion.ts` |
| **Mejora:** presentación que pueda recorrerse ante un tribunal | Recorrido de 7 pasos con navegación por teclado, qué demuestra cada paso y en qué archivo está | `Laboratorio.tsx` |
| **Nuevo:** alternativas descartadas con la regla concreta y su motivo | Paso 2: agrupadas por regla, con lote, dato observado, motivo y fundamento | `agruparDescartes` |
| **Nuevo:** la seleccionada frente a la siguiente, lado a lado | Paso 5: los 8 aportes de cada una, diferencias y resumen en una frase | `compararAlternativas` |
| **Nuevo:** dónde interviene el componente aprendido y con qué aporte | Paso 4: barras experto + aprendido por candidata, qué pasaría sin aprendizaje, los 10 términos del logit | `intervencionAprendida` |
| **Nuevo:** simulador de pesos y condiciones | Paso 7: 7 pesos, α y, por lote, vida útil, temperatura, dictamen y estado | `analizarLaboratorio`, `compararEscenarios` |
| Además: cuánto aguanta la decisión | Paso 6: puntos de quiebre de cada peso y de α | `puntosDeQuiebre` |
| Además: evidencia reproducible fuera de la pantalla | `npm run lab:demo` y estudio sobre todos los lotes | `herramientas/laboratorio/demo.ts` |

**Criterio de cierre de la propuesta:** «una pantalla que se recorre
paso a paso y demuestra cómo decide el sistema, qué descarta, por qué, y
qué sucede al alterar los parámetros». Se cumple.

---

## 2. Principio de diseño: el laboratorio no es otro modelo

Todo lo que se ve lo calcula el **mismo motor** que hace las
recomendaciones:

- descartes, comparación y simulador ejecutan `ejecutarModelo` tal cual,
  con pesos, α o lotes alterados (`ejecutarEscenario`);
- los puntos de quiebre aplican **la fórmula exacta de la etapa 4** a
  los vectores que midió la etapa 3, con **los mismos desempates de la
  etapa 5** (aptitud, valor, kilos, ventana y código);
- la pantalla no recalcula ninguna cifra: todo llega de
  `POST /api/laboratorio`.

Dos comprobaciones automáticas garantizan esa coincidencia:
- «la primera calculada con la fórmula de la etapa 4 coincide con la
  del motor». `lab:demo` lo comprueba sobre todo el histórico:
  **1 395 de 1 395 lotes**;
- «sin aprendizaje (α = 0) es exactamente el orden del criterio
  experto».

El simulador trabaja sobre **copias** de los lotes y nunca escribe en
la base (también está comprobado).

---

## 3. Los siete pasos

Caso de demostración: el lote vigente con más recetas admisibles en el
instante de revisión (23-jun-2026, 14:00). Es `MER-20260620-03`,
zanahoria, con 53 recetas admisibles en modo de operación. Lo elige
`casoDemostracion`; si el usuario venía de una recomendación, el
laboratorio analiza esa selección.

| Paso | Qué muestra | Qué demuestra | Código |
|---|---|---|---|
| 1 · Qué entra | Lotes con vida útil, temperatura, dictamen y qué campos son derivados; las 6 etapas con su salida y sus ms | Todo entra como argumento; misma entrada, misma salida | `e1-entrada.ts` |
| 2 · Qué se descarta | Recetas evaluadas, sin ingrediente común (R0), descartadas por regla con lote y dato, admisibles; reglas aplazadas | Las reglas actúan **antes** de puntuar | `e2-restricciones.ts` · `agruparDescartes` |
| 3 · Qué mide | Matriz de las 12 primeras: 7 características y 3 señales del historial | La etapa 3 solo mide; no hay pesos | `e3-caracteristicas.ts` |
| 4 · Cómo puntúa | Barras apiladas experto + aprendido; qué propondría el sistema con α = 0 y con α = 1; los 10 términos del logit de la candidata elegida | Dónde interviene el aprendizaje y con cuánto | `e4-puntuacion.ts` · `intervencionAprendida` |
| 5 · Esta y no la siguiente | Los 8 factores de la primera y la segunda: observado, aporte y diferencia | Qué factores deciden y cuáles juegan en contra; las columnas suman la aptitud | `compararAlternativas` |
| 6 · Cuánto aguanta | Para cada peso y para α, el valor en que cambia la primera propuesta y cuál pasaría a ser | Estabilidad de la decisión; qué parámetro es el más sensible | `puntosDeQuiebre` |
| 7 · Simulador | Deslizadores de los 7 pesos y de α; vida útil, temperatura, dictamen y estado de cada lote; orden antes y después, recetas que las reglas pasan a descartar o a admitir, τ de Kendall | Qué sucede al alterar parámetros o condiciones | `analizarLaboratorio` · `compararEscenarios` |

Los colores de las gráficas son dos series fijas: azul para el criterio
experto y naranja para el componente aprendido. Se validaron para
daltonismo y contraste en los temas claro y oscuro. Todas las barras
llevan su cifra escrita y tienen información al pasar el ratón.

### Lo que el caso de demostración enseña (`evidencias/3-experimentacion/laboratorio/demo.txt`)

- **Paso 4:** en «Sopa oriental de pollo», 50,0 de sus 67,4 puntos
  vienen del componente aprendido (74 %). Con α = 0 el sistema
  propondría «Polvo de zanahoria deshidratada»: **aquí el aprendizaje
  cambia la decisión**.
- **Paso 5:** supera a «Locro de papa» por 4,5 puntos, y toda la
  diferencia está en la cobertura. Las dos saturan la afinidad
  aprendida (100 %), así que entre ellas decide el criterio experto.
- **Paso 6:** ningún peso experto salvo la cobertura cambia la decisión
  en su rango, y la cobertura tendría que bajar a ~0. **α tendría que
  bajar de 0,50 a 0,245.**
- **Paso 7, con tres escenarios:**
  - α = 0: la primera pasa a «Polvo de zanahoria deshidratada».
  - Vida útil de 1,5 h: la regla R5 descarta 51 de las 53 recetas y la
    primera pasa a «Ensalada rusa con pollo».
  - Dictamen desfavorable: no queda ninguna receta (R1).

---

## 4. Estudio de estabilidad sobre todos los lotes

Fuente: `npm run lab:demo`, sección C. Se evaluaron los 1 577 lotes,
cada uno en su momento (registro + 2 h), en modo potencial. Los 1 395
lotes con al menos dos candidatas dan:

| Medida | Resultado |
|---|---|
| Cuota media del componente aprendido en la aptitud de la primera | 72,6 % |
| Lotes en que el aprendizaje **cambia** la primera propuesta (con α = 0 sería otra) | **1 339 (96,0 %)** |
| Lotes en que solo la **refuerza** | 56 (4,0 %) |
| α en que cambia la decisión al bajarlo (mediana) | 0,315; en el 90 % de los lotes, por debajo de 0,46 |
| Lotes en que **ningún** peso experto, por sí solo, cambia la primera en [−0,5; 1] | 158 (11,3 %) |
| Peso experto más sensible cuando alguno la cambia | cobertura (548 lotes), aporte de merma (488), absorción (135), urgencia (41), aceptación (21) |
| Coherencia del cálculo de quiebres con el motor | 1 395 de 1 395 lotes |
| Cambio mínimo de ese peso para alterar la decisión (mediana) | 0,200, con pesos que van de 0,06 a 0,30 |

**Lectura para la defensa:**
- La decisión es robusta frente a cambios razonables del criterio
  experto: hay que mover un peso del orden de su propio valor para
  alterarla.
- Quien la sostiene es sobre todo el componente aprendido. Esto
  confirma, lote a lote, la «influencia efectiva» del 71,5 % medida en
  el Punto 1.
- El α desplegado (0,5) deja margen hasta el punto de quiebre típico
  (0,315).

Este estudio alimenta directamente las métricas de sensibilidad y
estabilidad del Punto 4.

---

## 5. Lo que el laboratorio descubrió: corrección 4.0.1

Al simular un dictamen desfavorable en modo potencial apareció un
fallo de semántica sanitaria. El modo potencial aplaza las reglas que
dependen de una medición que falta (dictamen y temperatura), pero
aplazaba R1 **también para los lotes examinados y rechazados**: 182
lotes del histórico. Esos lotes salían como «no autorizable: el
dictamen no se midió», cuando el dictamen sí se midió y fue
desfavorable.

- **Corrección** (`e2-restricciones.ts`): en modo potencial R1 solo se
  aplaza si el dictamen está **pendiente**. Un dictamen desfavorable
  bloquea siempre.
- **Pruebas permanentes:** «modo potencial: un lote SIN dictamen se
  puntúa pero sale no autorizable» y «un lote con dictamen
  DESFAVORABLE no se aplaza nunca».
- **Consecuencias, ya regeneradas** (versión del modelo 4.0.1):
  - el conjunto de aprendizaje pasa de 66 375 a 58 139 ejemplos;
  - la validación del Punto 1 descarta ahora la señal «absorción
    histórica»;
  - la diferencia en kilos frente a la popularidad deja de ser
    significativa;
  - en el Punto 2 los porcentajes de merma aprovechable bajan y la
    ventaja de la optimización se mantiene (+14 %).

  Los documentos de los Puntos 1 y 2 están actualizados y llevan la
  nota de revisión.

Es un buen ejemplo para la sustentación de **para qué sirve la
explicabilidad**: el instrumento hecho para explicar el modelo
encontró un error que las métricas no mostraban.

---

## 6. Archivos

| Archivo | Contenido |
|---|---|
| `dominio/src/servicios/laboratorio/index.ts` | **Nuevo.** Escenarios, descartes agrupados, comparación, intervención del aprendizaje, puntos de quiebre, comparación de escenarios, análisis completo |
| `dominio/src/aplicacion/index.ts` | Caso de uso `LaboratorioModeloUC` (análisis y caso de demostración) |
| `dominio/src/puertos/entrada/casos-uso.ts` | Puerto `LaboratorioModelo` |
| `dominio/src/servicios/motor/e2-restricciones.ts` | Corrección 4.0.1 de R1 en modo potencial |
| `dominio/src/servicios/motor/e3-caracteristicas.ts` | La observación de cobertura dice también cuántos ingredientes salen de bodega |
| `dominio/src/servicios/motor/e6-explicacion.ts` | Explica las entradas que el modelo no usa (coeficiente 0) |
| `dominio/src/servicios/motor/index.ts`, `tipos.ts` | La traza guarda por candidata los kilos y la ventana (desempates de E5) |
| `backend/.../http/rutas.ts` | `POST /api/laboratorio` (con saneado de números) y `GET /api/laboratorio/caso` |
| `frontend/src/ui/componentes/Laboratorio.tsx` | **Nuevo.** Pantalla de 7 pasos |
| `frontend/src/estilos.css` | Estilos del laboratorio y las dos series validadas |
| `frontend/src/ui/paginas/App.tsx` | Navegación y acceso «Abrir esta decisión en el laboratorio» |
| `herramientas/laboratorio/demo.ts` | **Nuevo.** Demostración por consola y estudio de estabilidad |
| `herramientas/probar-etapas.ts` | 101 → 112 comprobaciones |

---

## 7. Limitaciones

1. **Un parámetro cada vez.** Los puntos de quiebre mueven un solo
   parámetro con los demás fijos. Combinaciones de cambios se exploran
   en el simulador, pero no se buscan de forma exhaustiva.
2. **Temperatura en modo potencial.** Como el histórico no midió la
   temperatura, en modo potencial la regla de cadena de frío (R4) se
   aplaza y cambiar la temperatura en el simulador no descarta
   recetas. Para verla actuar hay que usar un lote con dictamen
   favorable en modo de operación; la pantalla lo indica.
3. **Saturación de la afinidad.** Varias recetas llegan a afinidad 100 %
   (limitación 5 del Punto 1); el paso 5 lo hace visible.

---

## 8. Guion de demostración (≈ 5 minutos)

1. **Laboratorio → paso 1:** «el motor recibe esto y nada más; lo que
   ven es la ejecución real, de unas decenas de milisegundos».
2. **Paso 2:** «208 recetas: 155 no comparten ingrediente, 53 pasan las
   reglas; las que no, se ven aquí con su regla y su dato».
3. **Paso 4:** pulsar la primera barra. «De estos 67 puntos, 50 los pone
   el aprendizaje; sin él, el sistema propondría un polvo deshidratado
   que el centro nunca prepara».
4. **Paso 5:** «la diferencia con la segunda es la cobertura: el resto
   empata».
5. **Paso 6:** «ningún peso experto razonable cambia esta decisión; α
   tendría que bajar a 0,245».
6. **Paso 7:** bajar α a 0 y verlo cambiar; restablecer y poner la vida
   útil en 1,5 h para ver actuar la regla R5 sobre 51 recetas.
7. Si preguntan por la robustez en general: `evidencias/3-experimentacion/laboratorio/demo.txt`,
   sección C (96 % de los lotes).

### Preguntas probables

- **¿El laboratorio es una simulación aparte?** No: ejecuta el mismo
  motor. Las pruebas comprueban que su cálculo coincide con el del
  motor.
- **¿Entonces la decisión la toma el aprendizaje automático?** El
  orden entre recetas admisibles, en gran parte sí (96 % de los lotes),
  y está medido y a la vista. Lo que nunca decide es la admisibilidad:
  las reglas sanitarias actúan antes.
- **¿Qué pasa si el chef no está de acuerdo con un peso?** Puede verlo
  en el simulador: con este caso, ningún cambio razonable de un peso
  experto altera la propuesta.
