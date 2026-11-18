# Punto 2 · Optimización multi-lote y multi-receta

Entrega técnica del Punto 2 de la propuesta de alcance. Explica **qué
problema se formuló, cómo se resuelve, dónde está en el código, cómo se
comprueba que el plan es válido y qué dice el experimento**, con todas
las cifras reproducibles desde el código.

```bash
npm run opt:experimento      # experimento completo (≈ 75 s) → evidencias/3-experimentacion/optimizacion/
npm run modelo:probar        # 112 comprobaciones; el grupo OPTIMIZACIÓN cubre este punto
npm run prototipo            # interfaz → «Plan del día»
```

---

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Formular la asignación conjunta de los excedentes de un día a varias recetas | Hecho | §3 · `planificador.ts` |
| Restricciones: disponibilidad, compatibilidad, 6 reglas sanitarias, capacidad por área | Hecho, y además escala máxima y bodega | §3 |
| Resolver por programación entera, con heurística de respaldo y cotas | Hecho: símplex + ramificación y acotamiento, incumbente del motor actual, brecha declarada | §4 |
| Responder en tiempo de uso | Mediana 15 ms; peor caso real 156 ms | §6 |
| El motor propone combinaciones de varios lotes en varias recetas | Hecho: `POST /api/plan` y pantalla «Plan del día» | §7 |
| Experimento que mida si mejora frente al motor actual, sea cual sea el resultado | Hecho | §6 · `herramientas/optimizacion/experimento.ts` |

---

## 2. La pregunta nueva

El motor de seis etapas responde a **«¿qué hago con estos lotes?»**: el
chef elige una selección y recibe las mejores recetas para ella, lote a
lote o selección a selección. No ve el día completo, así que no puede
decidir cosas como estas:

- dos lotes pequeños de tomate valen más juntos en una lasaña que cada
  uno en una preparación distinta;
- si la cocina caliente solo tiene 120 minutos, conviene abrir la sopa
  que absorbe 8 kg y no el guiso que absorbe 2 kg;
- el lote que vence en 10 horas debe tener prioridad sobre uno de 90
  horas cuando ambos compiten por la misma receta.

El planificador responde a **«¿cómo reparto TODO el excedente del día
entre varias recetas a la vez?»**.

---

## 3. Formulación matemática

Programación lineal entera mixta. Código:
`dominio/src/servicios/optimizacion/planificador.ts`, función `planOptimo`.

**Conjuntos**

- L: lotes vigentes del día
- R: recetas candidatas. Para cada lote, las K = 6 mejores según el
  propio motor v4, más las parejas que use el plan del motor actual
  (§4). Solo entran parejas (lote, receta) que superan la etapa 2.
- A: áreas de cocina

**Variables**

- x(l,r) ≥ 0: kg del lote l que van a la receta r
- s(r) ≥ 0: escala de la receta r (veces la receta base); solo existe si
  la receta pide ingredientes de bodega con existencias registradas
- y(r) ∈ {0,1}: se prepara la receta r hoy

**Objetivo**

```
max  Σ w(l,r)·x(l,r)  −  κ·Σ y(r)

w(l,r) = aptitud(l,r)/100 · (1 + β·urgencia(l))      β = 0,5   κ = 0,05
```

La aptitud es la del motor v4 (criterio experto + componente aprendido),
así que el optimizador persigue **el mismo criterio que el motor**, pero
sobre el día completo. Cada kilo de un lote a punto de vencer vale hasta
un 50 % más. κ es un coste fijo pequeño por abrir una preparación, para
no fragmentar el excedente en muchas recetas mínimas. Con la opción
«kg», w = 1 y se maximizan solo kilos.

**Restricciones**

| # | Restricción | Significado |
|---|---|---|
| 1 | Σ_r x(l,r) ≤ cantidad(l) | Disponibilidad: no se usa más de lo que hay en cada lote |
| 2 | Σ_{l de ingrediente i} x(l,r) ≤ req(r,i)·s(r) | Lo que entra de cada ingrediente cabe en la receta a su escala |
| 3 | s(r) ≤ ESCALA_MAX·y(r) | Escala máxima (×4, la misma del motor) y solo si la receta se prepara |
| 3b | x(l,r) ≤ min(cantidad(l), req·ESCALA_MAX)·y(r) | Refuerzo de la relajación (§4) |
| 4 | Σ_{r del área a} minutos(r)·y(r) ≤ C(a) | Capacidad operativa: minutos de reproceso por área (por defecto 120) |
| 5 | Σ_r req(r,j)·s(r) ≤ inventario(j) | Bodega: ingredientes no excedentes con existencias registradas |
| 6 | x(l,r) existe solo si (l,r) supera R0–R5 | Sanidad y compatibilidad |

**Por qué la restricción 6 es exacta.** R1–R4 son reglas por lote
(dictamen, vida útil, estado admitido, cadena de frío) y R5 depende del
lote más urgente del conjunto. Si cada lote cumple por separado con una
receta, cualquier combinación de esos lotes también cumple. Por eso basta
con no crear la variable x(l,r) para las parejas que la etapa 2 descarta.
El verificador (§5) lo comprueba igualmente sobre cada plan.

Cuando la receta no pide nada a bodega, (2) y (3) se combinan en
Σx ≤ req·ESCALA_MAX·y y desaparece s(r), lo que reduce el problema.

---

## 4. Cómo se resuelve

Todo está escrito en TypeScript dentro del dominio, sin dependencias,
igual que la regresión logística. `npm run verificar` comprueba que el
dominio no importa paquetes externos.

**Símplex de dos fases** (`optimizacion/simplex.ts`). Resuelve cada
problema lineal sobre una tabla densa.
- Usa la regla de Dantzig y cambia a la de Bland ante degeneración, para
  garantizar que no cicla.
- Perturba los lados derechos (Charnes) para salir de los vértices
  degenerados.
- Al terminar, recupera la solución exacta con la base óptima:
  x_B = B⁻¹·b con los lados derechos originales.

**Ramificación y acotamiento** (`optimizacion/ramificacion.ts`).
1. Se resuelve la relajación lineal, con las binarias entre 0 y 1. Su
   valor es una **cota superior**: ningún plan entero la supera.
2. Se ramifica sobre la binaria más fraccionaria y se explora siempre
   el nodo de **mejor cota**, de modo que la cota global baja de forma
   monótona.
3. Se poda todo nodo que no puede superar al mejor plan conocido (el
   **incumbente**).
4. Una **heurística de redondeo** convierte relajaciones en planes
   enteros factibles.

**Respaldo y cotas** (lo que pedía la propuesta):
- El plan del motor actual (lote a lote) entra como **incumbente
  inicial**. Por construcción, el plan óptimo nunca es peor que el del
  motor en el objetivo.
- Si se agotan los límites (4 000 nodos o 4 s), se devuelve el mejor plan
  con su **brecha** = (cota − valor)/cota. Brecha 0 significa óptimo
  demostrado.
- La restricción **3b** (cota variable) refuerza la relajación. Sin ella
  la relajación «abría media receta» para pagar media capacidad, y el
  resolvedor agotaba el tiempo con brechas del 25–37 %. Con ella, todos
  los días del experimento se resuelven con óptimo demostrado.

Para validar el resolvedor, `modelo:probar` lo compara con fuerza bruta
en 60 mochilas aleatorias (60 de 60 iguales) y con un problema de libro
de texto con solución conocida.

---

## 5. Verificación independiente

`verificarPlan` (en `planificador.ts`) revisa cualquier plan **sin usar
nada del resolvedor**:
- reglas sanitarias R0–R5, reevaluadas con la etapa 2 sobre los lotes
  reales de cada preparación;
- disponibilidad de cada lote;
- escala máxima;
- capacidad por área;
- una preparación por receta y día;
- existencias de bodega.

**Ya detectó un error real durante el desarrollo.** Una versión
intermedia suponía que la binaria y(r) nunca superaría 1 en la
relajación y omitía esa cota. El verificador encontró un plan que metía
el doble de zanahoria de la que admite la receta, porque y(r) valía 2,
valor que el algoritmo aceptaba como entero. Se corrigió y quedó como
comprobación permanente en `modelo:probar`. Las pruebas también
comprueban que el verificador detecta planes manipulados a mano.

En el experimento final: **2 922 planes verificados, 0 violaciones.**

---

## 6. Experimento

Fuente: `npm run opt:experimento` → `evidencias/3-experimentacion/optimizacion/experimento.txt`.
Se usan 1 577 lotes de 181 días (enero–junio 2026), en modo potencial
(igual que el Punto 1), con 120 minutos de reproceso por área.

> **Revisión 4.0.1 (5-nov-2026).** Las cifras de esta sección son las de
> la versión corregida del motor: en modo potencial, los 182 lotes con
> dictamen **desfavorable** ya no se consideran aprovechables (antes se
> aplazaba la regla R1 también para ellos; ver el documento del
> Punto 3). Por eso los porcentajes de merma aprovechada bajan respecto
> de la primera entrega; la ventaja de la optimización se mantiene.

**Referencias: el motor actual usado de dos formas realistas**

- **Lote a lote:** el chef analiza cada lote, del más urgente al menos
  urgente, y toma la primera receta que cabe en la capacidad del área.
  Si esa receta ya se prepara hoy, añade el lote a la olla.
- **Selección conjunta:** el chef selecciona todo el excedente, ejecuta
  la primera propuesta del motor y repite con lo que queda.

Las dos referencias respetan la misma capacidad y la misma bodega que
el óptimo.

### A · Días aislados (prueba estadística principal)

Cada día, los lotes registrados ese día, evaluados a las 14:00. Merma
total: 1 648,4 kg.

| Método | kg aprovechados | % merma | kg ponderados | kg urgentes | kg verificables | recetas |
|---|---|---|---|---|---|---|
| Motor actual · lote a lote | 1 123,5 | 68,2 % | 715,7 | 600,6 | 66,7 | 864 |
| Motor actual · selección conjunta | 987,3 | 59,9 % | 639,5 | 510,9 | **94,4** | 923 |
| **Optimización conjunta** | **1 279,5** | **77,6 %** | **800,2** | **645,3** | 50,6 | 884 |
| Optimización (solo kg) | 1 294,4 | 78,5 % | 789,9 | 645,2 | 23,3 | 923 |

Bootstrap pareado por día (2 000 remuestreos, IC 95 %), optimización
frente a lote a lote:

| Métrica | Δ por día | IC 95 % | Veredicto | Días mejor / peor |
|---|---|---|---|---|
| kg ponderados (objetivo) | +0,467 | [0,395; 0,542] | **significativa a favor** | 138 / 7 |
| kg aprovechados | +0,862 | [0,728; 1,006] | **significativa a favor** | 124 / 3 |
| kg urgentes (≤ 24 h) | +0,247 | [0,168; 0,326] | **significativa a favor** | 56 / 4 |
| kg verificables | −0,089 | [−0,227; 0,035] | no significativa | 15 / 16 |

Frente a la selección conjunta, las tres primeras también son
significativas a favor. Los kg verificables son **significativamente
menores** (−0,242 por día).

### B · Sensibilidad a la capacidad

| Capacidad por área | Lote a lote | Optimización | Mejora en kg |
|---|---|---|---|
| 60 min | 845,3 kg | 927,1 kg | +9,7 % |
| 120 min | 1 123,5 kg | 1 279,5 kg | +13,9 % |
| 240 min | 1 268,7 kg | 1 388,3 kg | +9,4 % |
| sin límite | 1 364,6 kg | 1 391,5 kg | +2,0 % |

**La optimización aporta cuando hay que elegir.** Con capacidad escasa
hay que decidir qué preparaciones abrir. Sin límite, casi todo cabe y la
ventaja se reduce a repartir mejor los lotes entre recetas.

### D · Simulación continua de seis meses

Lo que un método no aprovecha hoy sigue disponible mañana mientras no
venza.

| Método | kg aprovechados | % de la merma |
|---|---|---|
| Lote a lote | 1 289,7 | 78,2 % |
| Selección conjunta | 1 082,6 | 65,7 % |
| **Optimización** | **1 362,9** | **82,7 %** |

### Tiempos de respuesta

| Caso | Lotes | Óptimo demostrado | Mediana | p95 | Máximo |
|---|---|---|---|---|---|
| Días aislados | 6–15 | 100 % | 15 ms | 55 ms | 120 ms |
| Simulación continua | 6–17 | 100 % | 24 ms | 90 ms | 156 ms |
| Estrés (todos los vigentes) | 23–35 | 100 % | 353 ms | — | 3 148 ms |

El motor lote a lote tarda unos 6 ms por día; la optimización cuesta
decenas de milisegundos más, lo que es aceptable en tiempo de uso.

### Lectura honesta

- **Lo que mejora:** la optimización conjunta aprovecha un **14 % más de
  kilos** que el uso más eficaz del motor actual (+12 % en el objetivo
  ponderado) y más kilos urgentes. La mejora es significativa y ocurre en
  la gran mayoría de los días.
- **Lo que no mejora:** los **kilos verificables**, los que una
  producción registrada de la receta habría absorbido según el objetivo
  del Punto 1. La optimización reparte el excedente entre más lotes y
  recetas para cubrir más merma, y parte va a recetas que el centro no
  produce. Es un compromiso entre **cobertura** y **verificabilidad
  histórica**. La selección conjunta, que concentra los lotes en las
  recetas de mayor aptitud, obtiene más kilos verificables aunque
  aprovecha mucho menos.
- **Qué se mide:** el **aprovechamiento potencial**, no ejecutado. Las
  cifras dicen qué plan admiten las reglas y la capacidad, no qué
  cocinaría el centro.

---

## 7. En la aplicación

- **API:** `POST /api/plan` con `{ loteIds?, modo, capacidadMin }` →
  plan óptimo, plan del motor lote a lote sobre los mismos lotes y
  violaciones del verificador. Caso de uso `PlanificarDiaUC` en
  `dominio/src/aplicacion/index.ts`. Como en las recomendaciones, un
  `modo` mal escrito cae en «operación», de modo que un parámetro erróneo
  no relaja una regla sanitaria.
- **Pantalla «Plan del día»** (`frontend/src/ui/componentes/PlanDia.tsx`):
  - capacidad por área y modo (solo autorizables / potencial);
  - kilos del plan frente al motor y kilos urgentes;
  - estado del resolvedor: óptimo demostrado o brecha, con milisegundos,
    nodos y tamaño del problema;
  - tabla de preparaciones con los lotes que consume cada una;
  - minutos usados por área;
  - qué garantiza el resultado: valor, cota superior y valor del motor;
  - plan del motor lote a lote para comparar;
  - lotes sin asignar con su motivo concreto.

Captura: `docs/punto-2/pantalla-plan-del-dia.png`. Con los lotes del
23-jun (29 lotes, modo potencial, versión 4.0.1) se obtienen 6
preparaciones con óptimo demostrado en menos de 1 s: 18,9 kg frente a
14,4 kg del motor lote a lote (+28 % en el objetivo ponderado). La
captura es de la primera entrega y sus cifras difieren por la corrección.

---

## 8. Archivos

| Archivo | Contenido |
|---|---|
| `dominio/src/servicios/optimizacion/simplex.ts` | **Nuevo.** Símplex de dos fases |
| `dominio/src/servicios/optimizacion/ramificacion.ts` | **Nuevo.** Ramificación y acotamiento, cotas, brecha |
| `dominio/src/servicios/optimizacion/planificador.ts` | **Nuevo.** Formulación, planes de referencia, verificador |
| `dominio/src/aplicacion/index.ts` | Caso de uso `PlanificarDiaUC` |
| `dominio/src/puertos/entrada/casos-uso.ts` | Tipos `SalidaPlan`, `PlanDiaVista`, `PlanificarDia` |
| `backend/.../http/rutas.ts`, `contenedor.ts`, `herramientas/servidor-memoria.ts` | Ruta `/api/plan` y cableado |
| `frontend/src/ui/componentes/PlanDia.tsx` | **Nuevo.** Pantalla |
| `herramientas/optimizacion/experimento.ts` | **Nuevo.** Experimento A–E |
| `herramientas/probar-etapas.ts` | 87 → 101 comprobaciones (112 tras el Punto 3) |

---

## 9. Limitaciones

1. **Capacidad declarada, no medida.** Los 120 minutos por área son un
   parámetro de diseño. La sensibilidad (§6 B) muestra cómo cambia el
   resultado con 60, 240 o sin límite. Con datos reales del centro se
   sustituirían.
2. **Minutos independientes de la escala.** Preparar una receta a escala
   ×1 o ×4 cuenta los mismos minutos.
3. **Objetivo separable.** La aptitud de cada pareja se calcula con el
   lote solo. La aptitud real de la combinación se recalcula después
   (columna «aptitud» del plan), pero no es lo que se optimiza.
4. **Candidatas acotadas.** Solo entran las 6 mejores recetas de cada
   lote (4 si hay más de 40 lotes), más las del plan del motor. Es una
   cota de diseño para responder a tiempo: el óptimo es óptimo dentro de
   ese conjunto.
5. **Aprovechamiento potencial.** Igual que en el Punto 1, los datos no
   registran qué se cocinó con cada lote.

---

## 10. Guion de demostración y preguntas probables

1. `npm run modelo:probar` → grupo OPTIMIZACIÓN: el libro de texto, las
   60 mochilas frente a fuerza bruta y el verificador que detecta planes
   manipulados.
2. `npm run opt:experimento` → tabla A, bootstrap, sensibilidad y
   «Planes verificados: 2 922 · violaciones: 0».
3. `npm run prototipo` → **Plan del día** → cambiar la capacidad de 120 a
   60 min y ver cómo cambian las preparaciones elegidas y la diferencia
   con el motor.

- **¿Por qué no un solver comercial (CPLEX, Gurobi) o una librería?** El
  dominio no tiene dependencias y debe poder auditarse leyendo el
  código. Con problemas de este tamaño (≤ 252 variables) el resolvedor
  propio demuestra el óptimo en milisegundos, y se valida contra fuerza
  bruta.
- **¿Cómo sé que es el óptimo?** La cota superior de la relajación
  coincide con el valor del plan (brecha 0). Lo muestra la pantalla y
  lo registra el experimento día a día.
- **¿Puede proponer algo insalubre?** No. La variable ni siquiera existe
  para las parejas que la etapa 2 descarta, y el verificador lo
  comprueba de nuevo en cada plan.
- **¿Mejora siempre?** En el objetivo nunca es peor, porque el plan del
  motor es su punto de partida. Ese objetivo incluye el pequeño coste κ
  por preparación; sin él, los kg ponderados quedan ligeramente por
  debajo en 7 de 181 días, cuando el óptimo ahorra una preparación. En
  kilos mejora en 124 días y empeora en 3. En kilos verificables no
  mejora: está medido y explicado en §6.
