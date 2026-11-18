# Punto 1 · Motor de recomendación y aprendizaje automático

Entrega técnica del Punto 1 de la propuesta de alcance (22-oct-2026).
Este documento explica **qué se cambió, dónde está en el código, qué
datos usa, cómo calcula y cómo se reproduce cada cifra**, para que el
proyecto pueda defenderse sin depender de nadie más.

Todas las cifras de este documento salen de tres comandos y pueden
regenerarse en el momento:

```bash
npm run ml:diagnostico   # por qué la v3 se comportaba como una regla de popularidad
npm run ml:entrenar      # entrena, elige α, compara y escribe el modelo v4
npm run ml:comparar      # opcional (Python): bosque, gradient boosting, red neuronal
npm run modelo:probar    # 112 comprobaciones del motor, etapa por etapa
```

Las salidas completas quedan en `evidencias/2-evaluacion-modelo/ml/diagnostico-v3.txt` y
`evidencias/2-evaluacion-modelo/ml/entrenamiento.txt`.

> **Revisión 4.0.1 (5-nov-2026).** Durante el Punto 3, el laboratorio
> del modelo reveló que el modo potencial aplazaba la regla R1 también
> para los 182 lotes **examinados y rechazados** (dictamen
> desfavorable), no solo para los que nunca se midieron. Se corrigió
> en `e2-restricciones.ts` (R1 solo se aplaza si el dictamen está
> pendiente), se volvieron a ejecutar todos los comandos y **todas las
> cifras de este documento son ya las de la versión corregida**. Dos
> conclusiones cambiaron: la validación descarta ahora la señal
> «absorción histórica» (§4.2) y la diferencia en kilos frente a la
> popularidad deja de ser significativa (§5).

---

## 1. Estado frente a la propuesta

| Compromiso de la propuesta | Estado | Dónde |
|---|---|---|
| Revisar arquitectura, variables, entrenamiento y validación temporal | Hecho | §2, §4 |
| Explicar por qué la popularidad igualaba al híbrido v3 | Hecho, con cifras reproducibles | §3 · `herramientas/ml/diagnostico.ts` |
| Redefinir la variable objetivo hacia el reaprovechamiento | Hecho | §4.1 · `herramientas/ml/conjunto.ts` |
| El componente aprendido pasa a ser «una característica más» | Hecho: suma ponderada con α ≤ 0,5 | §4.3 · `e4-puntuacion.ts` |
| Reentrenar y volver a comparar | Hecho: 7 contendientes, bootstrap, origen móvil | §5 · `herramientas/ml/entrenar.ts` |
| Documentar y justificar el objetivo | Este documento y la cabecera de `conjunto.ts` | §4.1 |

**Criterio de cierre de la propuesta:** «el modelo deja de premiar la
repetición del menú, su objetivo está documentado y justificado, y
existe una explicación técnica de por qué la versión anterior se
comportaba como una regla de popularidad». Se cumple; los matices
(qué mejora y qué no) están en §5 y §7.

---

## 2. Arquitectura del motor (sin cambios estructurales)

El motor sigue siendo una tubería de seis etapas, una por archivo, en
`dominio/src/servicios/motor/`:

```
lotes + catálogo + inventario + cargas + instante
        │
 E1  e1-entrada.ts           depura la entrada; no lee el reloj ni la base
        │
 E2  e2-restricciones.ts     6 reglas duras (5 sanitarias). Lo que falla aquí NO SE PUNTÚA
        │
 E3  e3-caracteristicas.ts   7 características en [0,1]  +  3 señales de operación (antes 2)
        │
 E4  e4-puntuacion.ts        aptitud = (1−α)·valor + α·100·afinidad      ← CAMBIA
        │
 E5  e5-ordenamiento.ts      orden por aptitud y desempates declarados
        │
 E6  e6-explicacion.ts       8 factores que suman la aptitud + contrafactual   ← CAMBIA
```

Lo que **no** cambió y conviene decir en la defensa: el aprendizaje
automático no toca las restricciones sanitarias. La etapa 2 va antes de
la 4, de modo que ningún coeficiente aprendido puede rescatar una
propuesta insegura (lo comprueba `npm run modelo:probar`, grupo
«Aprendizaje»).

---

## 3. Diagnóstico: por qué la v3 se comportaba como popularidad

Fuente: `npm run ml:diagnostico` → `evidencias/2-evaluacion-modelo/ml/diagnostico-v3.txt`.
Se usa el modelo v3 **congelado** (`modelo-v3-referencia.ts`), es decir,
exactamente los coeficientes que estaban desplegados.

**La v3 no estaba mal entrenada: aprendió bien una pregunta que no era
la del sistema.** Cinco hechos medidos:

1. **El objetivo medía presencia en el menú.** `y = 1` si la receta se
   produjo en ≤ 48 h, sin mirar si esa producción podía absorber el lote
   ni si el lote seguía vigente. Las recetas de aprovechamiento
   (familia APR: 53 en el recetario, 51 llegan a ser candidatas) **nunca** aparecen en la
   producción registrada: 0 % de positivos, aunque son las que el
   criterio experto valora más (valor medio 36,3).
2. **Solo el historial de menú separaba positivos de negativos.** AUC
   univariado: frecuencia 0,713, recencia 0,707. Cobertura (0,443),
   aporte de merma (0,415) y el valor experto (0,432) quedan **por
   debajo de 0,5**: cuanto mejor es una receta para la merma, menos
   probable es que esté en el menú.
3. **El logit lo dominaban indicadores de menú.** La frecuencia explica
   el 50,4 % de la varianza del logit; la carga del área, el 28,3 %, y
   sale **positiva** (al revés que en el criterio experto) porque el área
   más cargada es la que cocina el menú. Entre ambas, el 79 %.
4. **Al multiplicar, P decidía el orden.** P varía hasta ×1 874 dentro
   de un lote; el valor experto, como mucho ×4,4. Correlación de rangos
   de la aptitud v3 con P: ρ = 0,880; con el valor experto: **ρ = −0,400**.
   La v3 ordenaba en contra del criterio de aprovechamiento.
5. **El resultado era la regla de popularidad.** Misma primera propuesta
   que la popularidad en el 81,2 % de los lotes de prueba; 87,1 % de
   solapamiento en el top-3. Ablación: las 2 señales de historial solas
   dan AUC 0,790, más que el modelo completo de 9 entradas (0,782).

Por eso la popularidad «ganaba ligeramente»: para el objetivo v3, la
frecuencia en el menú es prácticamente la respuesta.

---

## 4. Qué se cambió (modelo 4)

### 4.1 Nueva variable objetivo: reaprovechamiento verificable

`herramientas/ml/conjunto.ts`, función `construirConjunto`:

> **y = 1** si, entre el día del lote y el día en que vence (su vida útil
> real), el centro produjo la receta en un volumen cuyo requisito del
> ingrediente habría absorbido **al menos el 50 %** del excedente.
>
> **ganancia** = fracción del lote que la mayor de esas producciones
> habría absorbido (relevancia graduada, en [0,1]).

El cálculo de «cuánto absorbe una producción» es una sola función del
dominio, `kgAbsorbibles` (`e3-caracteristicas.ts`):

```
kg absorbidos = Σ por ingrediente  min( kg de merma ,  cantidad_requisito × porciones_producidas / porciones_base )
```

Justificación, en una frase para el tribunal: *reaprovechar exige dos
cosas que el objetivo anterior no miraba — que la producción llegue
antes de que venza el lote y que tenga volumen para darle salida.*

Qué sigue siendo un sustituto (se declara): el libro del centro no dice
qué hizo la cocina con cada lote («No autorizada» en las 1 577 filas).
El objetivo v4 dice que el reaprovechamiento **era factible** con la
producción real, no que se ejecutara.

Para que el volumen exista en el modelo, el repositorio ahora entrega
las porciones de cada producción (`produccionesPorReceta` en
`backend/.../mongo/repositorios.ts` → campo `produccionesDetalle` de
`ItemCatalogo`).

### 4.2 Nueva señal: absorción histórica

`senalesOperacion` en `e3-caracteristicas.ts` añade una tercera señal a
frecuencia y recencia:

> **absorcionHistorica** = cuántas producciones de la receta en los
> últimos 90 días habrían absorbido ≥ 50 % de **este** excedente
> (saturada con log, como la frecuencia).

Es la única señal que depende del lote y no solo de la receta: distingue
un plato que se cocina a menudo pero en poca cantidad de uno que da
salida real a la merma. Solo mira días **anteriores** al lote: no hay
fuga de información (comprobado en `modelo:probar`).

La decisión de incluirla se toma **en validación**, no en prueba
(sección «SELECCIÓN DE ENTRADAS» de `entrenamiento.txt`). En la versión
4.0.1 la validación de abril da NDCG@3 0,363 **sin** ella frente a
0,358 con ella, de modo que **el modelo desplegado no la usa**: su
coeficiente es 0 y la explicación lo dice («el modelo no la usa: se
descartó en la validación temporal»). La señal se sigue calculando y
mostrando, y la ablación de la prueba confirma la elección (NDCG 0,335
sin ella frente a 0,333 con ella). Que un procedimiento de selección
descarte una idea propia es justamente lo que lo hace creíble.

### 4.3 Nueva combinación: el componente aprendido como un factor más

`e4-puntuacion.ts`:

```
valor     = Σ pesoᵢ · característicaᵢ · 100           (7 pesos expertos, sin cambios)
logit     = b + Σ wⱼ · xⱼ                              (10 entradas; 9 con coeficiente estimado)
afinidad  = recorte( (logit − ℓmin) / (ℓmax − ℓmin), 0, 1 )   ℓmin, ℓmax = percentiles 1 y 99 del entrenamiento
aptitud   = (1 − α) · valor  +  α · 100 · afinidad    α ≤ 0,5
```

- **α se elige por validación temporal**: entrena enero–marzo, prueba
  α ∈ {0; 0,05; …; 0,5} en abril y toma el de mayor NDCG@3. Resultado:
  **α = 0,5** (0,40 queda prácticamente empatado: 0,363 frente a 0,363). Mayo–junio no interviene en ninguna elección.
- **La cota α ≤ 0,5 es una decisión de diseño**, no un resultado: el
  peso nominal del componente aprendido nunca supera al del criterio
  experto (`ALFA_MAXIMO` en `pesos.ts`).
- **El rango ℓmin–ℓmax es fijo** (se guarda en el modelo): la afinidad
  de una receta no cambia porque se añada otra al catálogo.
- **La explicación sigue siendo exacta**: `descomponer` (E6) devuelve 8
  factores —los 7 expertos con peso pesoᵢ·(1−α) y la afinidad con peso
  α— que **suman la aptitud**. Ejemplo real de la interfaz:
  17,4 (experto) + 50,0 (aprendido) = 67,4.

La v3 se conserva para comparar: un modelo con
`combinacion: "multiplicativa"` reproduce P × valor
(`modelo-v3-referencia.ts`).

### 4.4 Archivos tocados

| Archivo | Cambio |
|---|---|
| `dominio/src/servicios/motor/pesos.ts` | Señal `absorcionHistorica`, `UMBRAL_ABSORCION`, `ALFA_MAXIMO`, campos `alfa`, `normalizacion`, `combinacion`, `objetivoCodigo` |
| `dominio/src/servicios/motor/e3-caracteristicas.ts` | `kgAbsorbibles` y la tercera señal |
| `dominio/src/servicios/motor/e4-puntuacion.ts` | Combinación aditiva, afinidad, aportes experto/aprendido |
| `dominio/src/servicios/motor/e6-explicacion.ts` | 8 factores que suman la aptitud |
| `dominio/src/servicios/motor/modelo-aprendido.ts` | **Generado** por `ml:entrenar` |
| `dominio/src/servicios/motor/modelo-v3-referencia.ts` | **Nuevo**: v3 congelada |
| `dominio/src/servicios/aprendizaje/metricas.ts` | NDCG con relevancia graduada |
| `herramientas/ml/conjunto.ts` | Objetivos v3 y v4 sobre los mismos ejemplos |
| `herramientas/ml/entrenar.ts` | Selección de entradas y α, 7 contendientes, bootstrap, origen móvil, sensibilidad, ablación, influencia efectiva |
| `herramientas/ml/evaluacion.ts` | **Nuevo**: métricas y puntuadores compartidos |
| `herramientas/ml/diagnostico.ts` | **Nuevo**: diagnóstico de la v3 |
| `herramientas/ml/comparar.py` | Nuevo objetivo; cada algoritmo también dentro del híbrido |
| `backend/.../mongo/repositorios.ts` | Porciones por producción |
| `backend/.../mongo/fase1.ts, fase3.ts, fase4.ts` | Nueva aritmética en las fases |
| `frontend/src/ui/paginas/App.tsx`, `componentes/Modelo.tsx` | Muestra experto + aprendido = aptitud |
| `herramientas/probar-etapas.ts` | 74 → 87 comprobaciones (112 tras los Puntos 2 y 3) |

---

## 5. Resultados

Prueba: mayo–junio 2026, 474 lotes con candidatas (253 con alguna
receta reaprovechable). Objetivo v4. Fuente: `evidencias/2-evaluacion-modelo/ml/comparacion.csv`.

| Modelo | HR@1 | HR@3 | NDCG@3 | MRR | AUC | kg reapr. | APR@1 |
|---|---|---|---|---|---|---|---|
| Aleatorio | 0,032 | 0,075 | 0,035 | 0,112 | 0,471 | 3,8 | 30,6 % |
| Popularidad (sin ML) | 0,312 | 0,577 | 0,329 | 0,474 | 0,796 | **70,5** | 11,2 % |
| Absorción histórica (sin ML) | 0,316 | 0,593 | 0,329 | 0,483 | 0,811 | 62,7 | 11,2 % |
| Modelo 2 · experto | 0,000 | 0,004 | 0,002 | 0,053 | 0,361 | 0,0 | 73,0 % |
| Modelo 3 · P×valor (desplegado antes) | 0,312 | 0,565 | 0,324 | 0,474 | 0,775 | 70,4 | 2,1 % |
| Modelo 4 · solo ML | 0,312 | **0,601** | 0,329 | 0,482 | **0,846** | 64,4 | 0,2 % |
| **Modelo 4 · híbrido aditivo** | **0,324** | 0,597 | **0,335** | **0,488** | 0,817 | 67,6 | 0,0 % |

**Significación** (bootstrap pareado por lote, IC 95 %,
`significacion.csv`):

| v4 frente a | HR@1 | HR@3 | NDCG@3 | kg por lote |
|---|---|---|---|---|
| v3 desplegado | +0,012 (ns) | **+0,032 [0,012; 0,055]** | +0,011 (ns) | −0,006 (ns) |
| Popularidad | +0,012 (ns) | **+0,020 [0,004; 0,040]** | +0,006 (ns) | −0,006 (ns) |
| Absorción sin ML | +0,008 (ns) | +0,004 (ns) | +0,005 (ns) | **+0,010 [0,000; 0,021]** |
| Experto v2 | **+0,324** | **+0,593** | **+0,333** | **+0,143** |

**Validación con origen móvil** (4 cortes mensuales, α elegido dentro
de cada corte; media ± desviación):

| Modelo | HR@1 | NDCG@3 | kg/mes |
|---|---|---|---|
| Popularidad | 0,312 ± 0,108 | 0,333 ± 0,091 | 32,0 |
| v3 desplegado | 0,308 ± 0,118 | 0,332 ± 0,093 | 32,0 |
| **v4 híbrido** | **0,347 ± 0,086** | **0,340 ± 0,077** | **32,9** |

El v4 es el mejor en media en las tres métricas y el de menor
dispersión; supera a la popularidad en NDCG@3 en 2 de los 4 cortes.

**Otros algoritmos** (`ml:comparar`): en la partición única el bosque
aleatorio queda en NDCG 0,332, por debajo del híbrido v4 (0,334), y en
la validación con origen móvil cae a 0,290 ± 0,047 frente a
0,341 ± 0,081 del híbrido logístico: no generaliza en el tiempo.
Gradient boosting y la red neuronal quedan por debajo en ambas.
scikit-learn reproduce los coeficientes del dominio al tercer decimal.

### Lectura honesta de los resultados

- **Lo que mejora:** el v4 es el mejor en HR@1, NDCG@3 y MRR y el más
  estable en el tiempo. La mejora en HR@3 frente a v3 y popularidad es
  estadísticamente significativa. El aprendizaje aporta información
  propia: AUC 0,846 frente a 0,796 de la popularidad.
- **Lo que no mejora:** en **kilos reaprovechables de la primera
  propuesta** el v4 recupera 67,6 kg frente a 70,5 de la popularidad en
  dos meses. Con la corrección 4.0.1 la diferencia **ya no es
  significativa** (IC del −0,015 al +0,003 kg por lote).
- **Lo que no es significativo:** HR@1 y NDCG@3 frente a popularidad.
  Con 253 lotes evaluables, diferencias de ~1 punto no se distinguen
  del azar.

Conforme a la propuesta, el resultado se presenta como sale; no se
ajustó nada mirando el periodo de prueba (α y las entradas se eligieron
en abril). La variante de regresión fraccional (etiqueta = fracción
absorbible) se exploró y se descartó porque no mejoraba.

---

## 6. ¿Cuánto decide el aprendizaje y cuánto el criterio experto?

Es la pregunta que más probablemente haga el tribunal, y la respuesta
tiene dos niveles (`entrenamiento.txt`, «¿Quién decide el orden?»):

| | v3 (P × valor) | v4 (aditivo, α = 0,5) |
|---|---|---|
| Spearman aptitud ↔ componente aprendido | 0,888 | 0,974 |
| Spearman aptitud ↔ valor experto | **−0,400** | −0,185 |
| Peso nominal experto / aprendido | — | 50 % / 50 % |
| Influencia efectiva experto / aprendido | — | 28,5 % / 71,5 % |

- **Peso nominal** (α): fijado y acotado por diseño.
- **Influencia efectiva**: cuánto varía, dentro de un mismo lote, cada
  parte de la aptitud. La afinidad varía más entre recetas (8,4 puntos
  de desviación típica media) que el valor experto (3,4), de modo que
  marca más el orden. El laboratorio (Punto 3) lo confirma lote a lote:
  en el 96 % de los lotes, sin el componente aprendido la primera
  propuesta sería otra.

Es un hallazgo, no un fallo: **el histórico del centro no respalda el
orden del criterio experto**, porque el criterio experto prefiere
recetas de aprovechamiento (APR) que la cocina no produce nunca. La v4
deja de invertir el criterio experto con la fuerza de la v3 (−0,40 →
−0,19) y hace explícito el compromiso: la curva de sensibilidad
(`sensibilidad-alfa.csv`) muestra que con α ≤ 0,30 el sistema propone
APR en más de la mitad de los lotes y casi nunca acierta, y con
α ≥ 0,35 acierta pero apenas propone APR. El simulador del laboratorio
(Punto 3) permite mover α en vivo para mostrar ese compromiso.

---

## 7. Limitaciones (para el artículo)

1. **Sustituto de la variable objetivo.** No hay decisiones reales sobre
   los lotes; el objetivo mide factibilidad con la producción registrada.
2. **Datos reconstruidos.** Producción y mermas son
   `RECONSTRUCCIÓN_REFERENCIAL`; las cifras describen el comportamiento
   sobre esos registros (se documentará en el Punto 5).
3. **Recetas sin historial.** Las 53 recetas APR no pueden validarse con ningún
   objetivo tomado del libro de producción; el componente aprendido les
   asigna afinidad baja.
4. **Ingredientes supuestos.** 370 lotes (23 %) tienen el ingrediente
   asignado por convención («verduras cocidas» → zanahoria, etc.). Las
   cifras por ingrediente (sección «IMPACTO» de `entrenamiento.txt`)
   deben leerse con esa reserva.
5. **Saturación de la afinidad.** Al normalizar con el percentil 99,
   varias recetas pueden llegar a afinidad 1; entre ellas decide el
   valor experto (desempate natural).
6. **α en la cota.** La validación eligió α = 0,5, el máximo permitido:
   sin la cota de diseño, el dato habría empujado hacia más peso del
   componente aprendido.
7. **Aceptación sin variación.** Las 208 recetas tienen aceptación 3,5;
   su coeficiente no es estimable (se fija en 0 y se declara).

---

## 8. Cómo demostrarlo en la sustentación

1. `npm run ml:diagnostico` → mostrar las secciones 1 (APR nunca
   positivas), 5 (ρ = −0,40) y 6 (81,2 % igual que la popularidad).
2. `npm run ml:entrenar` → mostrar la elección de α en abril, la tabla
   de prueba, el bootstrap y la validación con origen móvil.
3. `npm run modelo:probar` → 112 comprobaciones, entre ellas «los ocho
   aportes mostrados suman la aptitud publicada» y «ningún coeficiente
   aprendido rescata lo que una regla sanitaria descartó».
4. `npm run prototipo` → Recomendaciones → **¿Por qué?**: la tarjeta
   «Aptitud» muestra experto + aprendido = aptitud, y la sección «Dentro
   del componente aprendido» los 10 términos del logit.

Captura de la pantalla de explicación con el modelo v4:
`docs/punto-1/pantalla-explicacion-v4.png`.

### Preguntas probables y respuesta corta

- **¿Por qué regresión logística y no un bosque?** El bosque gana en una
  partición pero no en el tiempo (origen móvil 0,290 frente a 0,341), y
  la logística da una explicación exacta (términos wⱼ·xⱼ), no una
  aproximación tipo SHAP.
- **¿Por qué α = 0,5?** Lo eligió la validación temporal en abril dentro
  de la cota de diseño; la curva completa está en `seleccion-alfa.csv`.
- **¿El aprendizaje puede autorizar algo inseguro?** No: las
  restricciones van en la etapa 2, antes de puntuar.
- **¿Entonces el ML es mejor que la popularidad?** Acierta más veces y
  es más estable (significativo en HR@3); en kilos de la primera
  propuesta no hay diferencia significativa. Ambas cosas están medidas
  y declaradas.
