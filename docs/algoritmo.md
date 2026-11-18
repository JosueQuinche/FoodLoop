# Descripción formal del algoritmo de FoodLoop

Este documento describe con notación matemática lo que el código
ejecuta. Cada definición indica el archivo donde vive, y cada constante
tiene el valor desplegado (modelo **4.0.1**). Los diagramas de
arquitectura están en [`arquitectura.md`](arquitectura.md).

Contenido:

1. [Notación y datos](#1-notación-y-datos)
2. [E1 · Entrada](#2-e1--entrada)
3. [E2 · Restricciones duras](#3-e2--restricciones-duras)
4. [E3 · Características](#4-e3--características)
5. [E4 · Puntuación: criterio experto + componente aprendido](#5-e4--puntuación)
6. [E5 · Ordenamiento y diversidad](#6-e5--ordenamiento-y-diversidad)
7. [E6 · Explicación](#7-e6--explicación)
8. [Entrenamiento del componente aprendido](#8-entrenamiento-del-componente-aprendido)
9. [Plan conjunto del día (programación entera mixta)](#9-plan-conjunto-del-día)
10. [Algoritmo completo en pseudocódigo](#10-algoritmo-completo-en-pseudocódigo)
11. [Propiedades garantizadas y cómo se comprueban](#11-propiedades-garantizadas-y-cómo-se-comprueban)
12. [Complejidad](#12-complejidad)

---

## 1. Notación y datos

| Símbolo | Significado | Origen |
|---|---|---|
| $t$ | instante de evaluación (reloj inyectado; nunca se lee dentro del motor) | `e1-entrada.ts` |
| $\mathcal{L}$ | lotes de excedente; $S \subseteq \mathcal{L}$ la selección del usuario | colección `mermas` |
| $\ell = (i_\ell, q_\ell, e_\ell, \theta_\ell, d_\ell, \tau^{reg}_\ell, \tau^{venc}_\ell)$ | ingrediente, cantidad (kg), estado (crudo/cocido), temperatura (°C), dictamen, registro y vencimiento | `Lote` en `modelo/tipos.ts` |
| $\mathcal{R}$ | recetas activas del recetario (208) | colección `recetas` |
| $r = (Q_r, p_r, g_r, m_r, \pi_r, T_r, a_r, \text{área}_r)$ | requisitos, porciones base, gramos por porción, minutos, tipo de proceso, temperatura de proceso, aceptación (1–5) y área | `ItemCatalogo` |
| $Q_r = \{(i, c_{ri}, \text{princ}_{ri}, \text{admite}_{ri})\}$ | ingrediente, cantidad por receta base, si es principal y estado admitido | requisitos embebidos |
| $B(i)$ | existencias en bodega del ingrediente $i$ en $t$ | `inventarioDisponible(t)` |
| $\rho(a)$ | carga del área $a$, en $[0,1]$ | `cargasPorArea()` |

Vida útil restante de un lote y ventana de un conjunto (`e1-entrada.ts`):

$$h_\ell(t) = \frac{\tau^{venc}_\ell - t}{1\,\text{h}}, \qquad H_S(t) = \min_{\ell \in S} h_\ell(t)$$

La ventana de un conjunto la fija el lote más comprometido: tomar la
media permitiría planificar algo que el lote más urgente no aguanta.

Inventario en $t$ (`LotesMongo.inventarioDisponible`): un lote cuenta si
es apto, existe y no ha vencido,
$B(i) = \sum \{ q_\ell : i_\ell = i,\ d_\ell = \text{apto},\ \tau^{reg}_\ell \le t < \tau^{venc}_\ell \} + B_0(i)$,
con $B_0$ las existencias fijas de economato. *(La condición
$\tau^{reg}_\ell \le t$ se añadió en el Punto 8: antes, al evaluar con
un reloj pasado, contaban lotes registrados después de $t$.)*

---

## 2. E1 · Entrada

`normalizarEntrada` (`e1-entrada.ts`) recibe $(S, \mathcal{R}, B, \rho, t)$
y devuelve la entrada depurada más la lista de rechazos (lotes sin
cantidad, recetas sin requisitos). Es una función pura: misma entrada,
misma salida.

---

## 3. E2 · Restricciones duras

Para cada receta $r$, los lotes que puede usar son
$U_r = \{\ell \in S : \exists (i_\ell, \cdot) \in Q_r\}$. La receta es
**admisible** si y solo si se cumplen todas las reglas
(`e2-restricciones.ts`):

| Regla | Alcance | Predicado | Fundamento |
|---|---|---|---|
| R0 | conjunto | $U_r \neq \emptyset$ | estructural |
| R1 | lote | $d_\ell = \text{apto}\quad \forall \ell \in U_r$ | APPCC |
| R2 | lote | $h_\ell(t) > 0\quad \forall \ell \in U_r$ | APPCC |
| R3 | lote | $\text{admite}_{r,i_\ell} \in \{e_\ell, \text{ambos}\}$ | APPCC |
| R4 | lote | $e_\ell = \text{cocido} \wedge \theta_\ell > 5\,°\text{C} \Rightarrow \big(\pi_r = \text{reproceso térmico} \wedge T_r \ge 74\,°\text{C} \wedge \text{exp}_\ell < 240\,\text{min}\big)$ | APPCC, FDA Food Code 3-501.19 |
| R5 | conjunto | $\dfrac{m_r}{60} + 1 \le H_{U_r}(t)$ | APPCC (margen de 1 h) |

$$\text{admisible}(r) \iff \text{R0} \wedge \bigwedge_{\ell \in U_r} (\text{R1} \wedge \text{R2} \wedge \text{R3} \wedge \text{R4})(\ell, r) \wedge \text{R5}(U_r)$$

Las reglas son binarias: ninguna puntuación las compensa, porque E2 va
**antes** de puntuar. La regla decisiva es la primera que falla en el
orden R1, R2, R3, R4 (luego R5).

**Modo potencial.** Con `modo = potencial`, R1 (solo si el dictamen está
*pendiente*, no si es desfavorable) y R4 (solo si no hay exposición
medida) se **aplazan**: la receta se puntúa pero queda marcada
`autorizable = false` y no puede aprobarse. Sirve para estimar lo que se
aprovecharía si se midiera lo que falta.

---

## 4. E3 · Características

Para cada receta admisible se calcula primero la **escala** $s_r$ (veces
la receta base) y el reparto de los lotes (`e3-caracteristicas.ts`):

$$s_r = \operatorname{clip}_{[0{,}25;\ 4]}\Big( \min\big\{ \min_{i \in \text{merma}} \tfrac{M_i}{c_{ri}},\ \min_{i \in \text{bodega},\, B(i)>0} \tfrac{B(i)}{c_{ri}} \big\}\Big), \qquad M_i = \sum_{\ell \in U_r,\ i_\ell = i} q_\ell$$

Los lotes de cada ingrediente se consumen del más urgente al menos
($h_\ell$ creciente) hasta cubrir $c_{ri} \cdot s_r$; $u_\ell$ es lo que
se usa de cada uno y $K_r = \sum_\ell u_\ell$ los kilos aprovechados.

El vector de **siete características** $x_r \in [0,1]^7$:

| $j$ | Característica | Definición |
|---|---|---|
| 1 | cobertura | $\dfrac{\sum_{(i,\cdot) \in Q_r} \omega_i \cdot \big[\mathbb{1}(M_i \ge c_{ri}s_r) + 0{,}6 \cdot \mathbb{1}(M_i < c_{ri}s_r \le B(i))\big]}{\sum \omega_i}$, con $\omega_i = 2$ si es principal y $1$ si no |
| 2 | aporteMerma | $\min\Big(1,\ \dfrac{K_r}{p_r \cdot g_r/1000 \cdot s_r}\Big)$ — fracción del peso del plato que es merma |
| 3 | urgencia | $\operatorname{clip}_{[0,1]}\Big(\dfrac{48 - H_{U_r}(t)}{48}\Big)$ |
| 4 | absorcion | $\min\Big(1,\ \dfrac{K_r}{\sum_{\ell \in U_r} q_\ell}\Big)$ — fracción de lo seleccionado que se consume |
| 5 | jerarquia | $J(\pi_r)$: reproceso térmico y ensamblaje en frío 1,0; panadería 0,9; conservación 0,35 (Papargyropoulou et al., 2014) |
| 6 | aceptacion | $(a_r - 1)/4$ |
| 7 | cargaArea | $\rho(\text{área}_r)$ |

Y **tres señales de operación** $z_r \in [0,1]^3$, calculadas solo con
producciones de días **anteriores** al de $t$ (evita filtrar la
respuesta), en una ventana de 90 días:

| Señal | Definición |
|---|---|
| frecuenciaMenu | $\min\big(1, \ln(1+n_{90}) / \ln 21\big)$, $n_{90}$ = producciones en 90 días |
| recenciaMenu | $\exp(-\Delta_{\text{días}} / 14)$ desde la última producción; 0 si no hubo |
| absorcionHistorica | $\min\big(1, \ln(1+n^{abs}) / \ln 21\big)$, $n^{abs}$ = producciones que habrían absorbido $\ge 50\,\%$ de **este** excedente |

E3 no tiene pesos: separa la medición de la ponderación.

---

## 5. E4 · Puntuación

**Valor de aprovechamiento (criterio experto).** Pesos $w$ declarados en
`pesos.ts`, con su justificación:

| | cobertura | aporteMerma | urgencia | absorcion | jerarquia | aceptacion | cargaArea |
|---|---|---|---|---|---|---|---|
| $w_j$ | 0,30 | 0,22 | 0,20 | 0,12 | 0,12 | 0,10 | −0,06 |

$$V_r = \operatorname{clip}_{[0,100]}\Big(100 \sum_{j=1}^{7} w_j\, x_{rj}\Big)$$

**Componente aprendido.** Regresión logística sobre las diez entradas
$\phi_r = (x_r, z_r) \in [0,1]^{10}$ (`modelo-aprendido.ts`):

$$\eta_r = \beta_0 + \sum_{k=1}^{10} \beta_k \phi_{rk}, \qquad P_r = \sigma(\eta_r) = \frac{1}{1+e^{-\eta_r}}$$

La afinidad lleva el logit a $[0,1]$ con un rango fijo (percentiles 1 y
99 del logit en entrenamiento):

$$A_r = \operatorname{clip}_{[0,1]}\Big(\frac{\eta_r - \eta_{\min}}{\eta_{\max} - \eta_{\min}}\Big), \qquad \eta_{\min} = -9{,}171,\ \eta_{\max} = -1{,}153$$

**Aptitud (combinación aditiva, v4):**

$$\boxed{\ \text{apt}_r = (1-\alpha)\, V_r + \alpha \cdot 100 \cdot A_r, \qquad \alpha = 0{,}5 \le \alpha_{\max} = 0{,}5\ }$$

redondeada a una décima. $\alpha_{\max}$ es una decisión de diseño: el
componente aprendido puede pesar como mucho la mitad, de modo que el
criterio declarado nunca queda subordinado a lo que el histórico repite.

Coeficientes desplegados ($\beta_0 = -9{,}847$):

| cobertura | aporteMerma | urgencia | absorcion | jerarquia | aceptacion | cargaArea | frecuenciaMenu | recenciaMenu | absorcionHistorica |
|---|---|---|---|---|---|---|---|---|---|
| −2,751 | −2,276 | −1,140 | 4,345 | 0,441 | 0 † | 1,730 | 3,838 | 0,187 | 0 † |

† Sin variación en el conjunto de entrenamiento: el coeficiente se fija
en 0 en lugar de estimarse.

---

## 6. E5 · Ordenamiento y diversidad

**Orden puro** (`e5-ordenamiento.ts`): orden lexicográfico por

$$\big(-\text{apt}_r,\ -V_r,\ -K_r,\ H_{U_r},\ \text{código}_r\big)$$

y corte en las $N = 3$ primeras. Es el orden que miden las evaluaciones
de los Puntos 1 a 4.

**Diversidad (Punto 6, solo en la aplicación).** Sea $c(r)$ la categoría
de la receta (prefijo del código: SOP, PLA, ADIC…), $\delta = 2$ puntos el
margen y $C$ las categorías ya elegidas. Para cada puesto $k \ge 2$, con
$r^*$ la mejor restante en orden puro:

$$r_k = \begin{cases} r^* & \text{si } c(r^*) \notin C \\ \text{la primera } r' \text{ con } c(r') \notin C \text{ y } \text{apt}_{r^*} - \text{apt}_{r'} \le \delta & \text{si existe} \\ r^* & \text{en otro caso} \end{cases}$$

El primer puesto es siempre el de mayor aptitud. El último desempate deja
de ser alfabético y pasa a ser
$\text{FNV-1a}(\text{lotes} \,\|\, \text{código}_r)$: determinista por
selección, pero sin favorecer siempre los mismos códigos. $\delta$ se
eligió con una regla fijada antes de medir: el mayor margen cuyo HR@3
de prueba no baje más de 0,01 (`npm run interfaz:variedad`).

---

## 7. E6 · Explicación

La explicación no se reconstruye: son los términos de la suma de E4
(`e6-explicacion.ts`). Con $\kappa_j = (1-\alpha)\cdot 100\, w_j\, x_{rj}$
y $\kappa_8 = \alpha \cdot 100 \cdot A_r$:

$$\text{apt}_r = \sum_{j=1}^{8} \kappa_j \qquad\text{(salvo recorte de } V_r \text{ a } [0,100] \text{ y redondeo)}$$

y las diez contribuciones del componente aprendido $\beta_k \phi_{rk}$
suman, con $\beta_0$, el logit $\eta_r$. Las dos identidades se
comprueban en `modelo:probar`, en la Fase 1 (RF-06) y en la prueba
integrada, que lee los factores de la pantalla y los de la base.

**Contrafactual.** Una frase con la consecuencia concreta. Con
$\text{holgura} = H_{U_r} - (m_r/60 + 1)$: si la holgura es menor de 3 h,
el aviso sanitario (qué lote y cuántas horas); si faltan ingredientes de
merma, cuántos y qué haría subir la receta; si la holgura es menor de 8 h,
el aviso sanitario; si hay varios lotes, que la combinación es la que la
hace posible; en otro caso, qué añadiría otro lote compatible.

---

## 8. Entrenamiento del componente aprendido

`npm run ml:entrenar` (`herramientas/ml/entrenar.ts`).

- **Ejemplos:** parejas (lote, receta admisible) del histórico,
  partición **temporal**: entrenamiento enero–abril 2026 (38 089
  ejemplos, 1 159 positivos), prueba mayo–junio.
- **Variable objetivo** (reaprovechamiento):
  $y_{\ell r} = 1$ si alguna producción real de $r$ dentro de la vida
  útil de $\ell$ habría absorbido $\ge 50\,\%$ del excedente
  ($\text{kgAbsorbibles} \ge 0{,}5 \cdot q$).
- **Estimación:** regresión logística con penalización L2
  ($\lambda = 1$) por mínimos cuadrados reponderados iterativamente
  (IRLS), sin dependencias (`dominio/src/servicios/aprendizaje`):
  $$\hat\beta = \arg\min_\beta\ -\sum \big[y \ln P + (1-y)\ln(1-P)\big] + \tfrac{\lambda}{2}\lVert \beta_{1..10} \rVert^2$$
- **Elección de $\alpha$:** validación temporal (se entrena con lo
  anterior al mes de validación y se evalúa cada $\alpha$ en ese mes)
  sobre la rejilla $\{0; 0{,}05; \dots; 0{,}5\}$; se toma el de mayor
  NDCG@3 con relevancia graduada (`elegirAlfa` en
  `herramientas/ml/evaluacion.ts`). Detalle en
  [`punto-1-motor-aprendizaje.md`](punto-1-motor-aprendizaje.md).

---

## 9. Plan conjunto del día

Responde a «¿cómo reparto **todo** el excedente del día?»
(`optimizacion/planificador.ts`). Programación lineal entera mixta.

**Conjuntos.** $L$ lotes vigentes en $t$; $R$ recetas candidatas (las
$K = 6$ mejores de cada lote según el motor, solo parejas admisibles en
E2); $A$ áreas.

**Variables.** $x_{\ell r} \ge 0$ kg del lote $\ell$ en la receta $r$;
$s_r \ge 0$ escala; $y_r \in \{0,1\}$ se prepara hoy.

**Objetivo.**

$$\max \sum_{\ell, r} \omega_{\ell r}\, x_{\ell r} - \kappa \sum_r y_r, \qquad \omega_{\ell r} = \frac{\text{apt}_{\ell r}}{100}\big(1 + \beta\, \text{urg}_\ell\big),\quad \beta = 0{,}5,\ \kappa = 0{,}05$$

**Restricciones.**

$$\begin{aligned}
&(1)\ \textstyle\sum_r x_{\ell r} \le q_\ell && \forall \ell &&\text{disponibilidad}\\
&(2)\ \textstyle\sum_{\ell:\, i_\ell = i} x_{\ell r} \le c_{ri}\, s_r && \forall r, i &&\text{receta}\\
&(3)\ s_r \le 4\, y_r && \forall r &&\text{escala}\\
&(3b)\ x_{\ell r} \le \min(q_\ell, 4 c_{r i_\ell})\, y_r && \forall \ell, r &&\text{refuerzo}\\
&(4)\ \textstyle\sum_{r \in a} m_r\, y_r \le C_a && \forall a &&\text{capacidad (120 min)}\\
&(5)\ \textstyle\sum_r c_{rj}\, s_r \le B(j) && \forall j \text{ de bodega} &&\text{existencias}\\
&(6)\ x_{\ell r} \text{ existe solo si } (\ell, r) \text{ es admisible en E2} && &&\text{sanidad}
\end{aligned}$$

(6) es exacta: R1–R4 son reglas por lote y R5 depende del lote más
urgente, de modo que si cada lote cumple por separado el conjunto
también cumple.

**Resolución.** Símplex (`simplex.ts`) dentro de ramificación y
acotamiento (`ramificacion.ts`), con el plan del motor lote a lote como
incumbente inicial: el óptimo nunca es peor en el objetivo, y la brecha
$(\text{cota} - \text{incumbente})/\text{cota}$ declara cuánto podría
faltar. Un **verificador independiente** (`verificarPlan`) revisa cada
plan contra todas las restricciones sin usar nada del resolvedor.

---

## 10. Algoritmo completo en pseudocódigo

```
RECOMENDAR(S, 𝓡, B, ρ, t, modo, N = 3, δ = 2):
  E ← NORMALIZAR(S, 𝓡, B, ρ, t)                                  ▹ E1
  A ← ∅ ; D ← ∅
  para cada r ∈ 𝓡:                                               ▹ E2
      U ← { ℓ ∈ S : i_ℓ ∈ Q_r }
      v ← REGLAS(U, r, t, aplazar = (modo = potencial ? {R1,R4} : ∅))
      si v.bloqueantes ≠ ∅:  D ← D ∪ {(r, v.decisiva)} ; continuar
      x, z, s, reparto ← CARACTERÍSTICAS(U, r, B, ρ, t)           ▹ E3
      V ← clip(100·Σ wⱼ xⱼ)
      η ← β₀ + Σ βₖ (x,z)ₖ ;  A_r ← clip((η − η_min)/(η_max − η_min))
      apt ← round₁((1 − α)·V + α·100·A_r)                          ▹ E4
      A ← A ∪ {(r, apt, V, x, z, reparto, autorizable = v.aplazadas = ∅)}
  P ← ORDENAR(A) por (−apt, −V, −K, H, desempate)                  ▹ E5
  si diversidad: P ← DIVERSIFICAR(P, δ)   (primer puesto intacto)
  P ← P[1..N]
  para cada p ∈ P:                                                 ▹ E6
      p.factores ← (κ₁..κ₈) ; p.ejecucion ← (βₖ φₖ) ; p.contrafactual ← CF(p)
  devolver P, D, traza(E1..E6)
```

---

## 11. Propiedades garantizadas y cómo se comprueban

| Propiedad | Enunciado | Comprobación |
|---|---|---|
| Inocuidad | ninguna propuesta autorizable incumple R0–R5 | Fase 2 (V1: 0 violaciones en 213 propuestas), verificador del plan (0 en 1 267 y 2 922 planes), `datos:pruebas` (0 en 35 931 propuestas sintéticas) |
| Determinismo | misma entrada ⇒ misma salida (el reloj se inyecta) | Fase 2 (V3), evaluación (60/60 lotes, 10/10 días) |
| Explicación exacta | $\text{apt}_r = \sum \kappa_j$ y $\eta_r = \beta_0 + \sum \beta_k\phi_k$ | `modelo:probar`, Fase 1 (RF-06), prueba integrada (pantalla = base) |
| Separación | E2 antes de E4: un peso alto no rescata una receta inviable | `modelo:probar` (grupo E2) |
| Óptimo no peor | objetivo(plan óptimo) ≥ objetivo(plan lote a lote) | `opt:experimento` (181 días), `pruebas:casos-uso` |
| Primer puesto | la diversidad no cambia la mejor propuesta (salvo empates) | `modelo:probar` (400 listas al azar) |
| Coherencia de capas | pantalla = servidor = motor = base | `pruebas:integracion` |

---

## 12. Complejidad

Con $|S|$ lotes seleccionados, $|\mathcal{R}|$ recetas y $q$ requisitos
por receta (media ≈ 6):

- E2 y E3: $O(|\mathcal{R}| \cdot (|S| + q))$; las señales de operación,
  $O(|\mathcal{R}| \cdot p)$ con $p$ producciones en 90 días.
- E4: $O(|\mathcal{R}|)$ (10 productos por receta). E5:
  $O(|\mathcal{R}| \log |\mathcal{R}|)$.
- Medido: mediana 0,7 ms para un lote contra las 208 recetas
  ([`punto-4-evaluacion.md`](punto-4-evaluacion.md), sección E).
- Plan del día: problema NP-difícil en general (incluye una mochila con
  la capacidad por área); en los datos del centro (6–35 lotes, ≤ 252
  variables) se demuestra el óptimo en el 100 % de los días, en decenas
  de milisegundos.
