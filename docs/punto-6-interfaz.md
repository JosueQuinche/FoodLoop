# Punto 6 · Interfaz, unidades, indicadores y variedad de las recomendaciones

Entrega técnica del Punto 6 de la propuesta de alcance. Explica **qué se
mejoró en la aplicación, por qué, dónde está y cómo se comprueba**, y
documenta la corrección del sesgo que concentraba las recomendaciones,
con la variedad medida antes y después.

```bash
npm run interfaz:variedad   # variedad y acierto antes/después, margen por regla, ≈ 15 s
npm run interfaz:revisar    # 10 pantallas × escritorio, móvil y oscuro, ≈ 1,5 min (Playwright)
npm run modelo:probar       # incluye el grupo «INTERFAZ · Punto 6» (14 comprobaciones)
npm run prototipo           # la aplicación, para verla
```

Salidas en `evidencias/3-experimentacion/interfaz/`: `variedad.txt|json`, `revision.txt` y
las capturas de cada pantalla en `capturas/` (no se versionan; se
regeneran).

---

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Pantallas esenciales | Ya existían; revisadas una por una en escritorio, móvil y modo oscuro | §6 |
| Presentación visual y facilidad de uso | Corregidos los defectos encontrados en la revisión (desbordes en móvil, cifras con punto decimal, plurales, lotes vencidos contados como disponibles…) | §6 |
| Unidades: kilogramos, gramos y libras | Hecho en toda la aplicación; se almacena siempre en kg | §2 |
| Información de las recetas | Ficha ampliada con lo que la receta aporta a la merma y el control sanitario de su proceso | §3 |
| Indicadores de aprovechamiento, desperdicio evitado y aceptación | Hecho, en el Panel, calculados a partir de las decisiones registradas | §4 |
| **Nuevo:** variedad de las recomendaciones, corregir el sesgo y medir antes y después | Hecho: diagnóstico, corrección con pérdida acotada y medición reproducible | §5 |
| Sin funcionalidades añadidas que no se hayan pedido | Se retiró el botón «Editar estándar» de la ficha de receta, que no estaba en el alcance y no hacía nada | §3 |

**Criterio de cierre:** «la aplicación se presenta terminada y
profesional, con las unidades solicitadas y sin funcionalidades añadidas
que no se hayan pedido». Se comprueba con `npm run interfaz:revisar`
(38 comprobaciones) y forma parte de `npm run verificar:entrega`.

---

## 2. Unidades de medida: kg, g y lb

| Pieza | Archivo |
|---|---|
| Conversión y formato (dominio, sin dependencias) | `dominio/src/servicios/unidades.ts` |
| Selector siempre visible en la barra superior | `frontend/src/ui/componentes/UI.tsx` (`SelectorUnidad`) |
| Campo de cantidad del registro de merma | `frontend/src/ui/paginas/App.tsx` (pantalla Registrar merma) |

- **Una sola aritmética.** La interfaz no convierte por su cuenta: el
  número que se muestra y el que se teclea pasan por `enUnidad` /
  `desdeUnidad` del dominio. Así el campo de registro y la cifra del
  panel no pueden descuadrar por redondeo.
- **Se guarda siempre en kilogramos.** MongoDB, el motor y las
  evidencias trabajan en kg; la unidad es solo de presentación. Si el
  usuario registra 380 g, se guarda 0,38 kg y el resumen muestra la
  equivalencia antes de enviar.
- **Gramos sin decimales** (la balanza de cocina no da décimas de
  gramo); kilogramos y libras con uno. Factor de la libra:
  1 kg = 2,20462262 lb (libra internacional de 1959).
- **Formato es-EC en toda la aplicación**: coma decimal y punto de
  miles («1.648,4 kg»). Se corrigieron los textos del motor que salían
  con punto (aptitudes, temperaturas, horas, α).
- La elección se recuerda durante la sesión del navegador.

Pruebas: 4 comprobaciones de conversión y formato en
`npm run modelo:probar`, y el recorrido de `interfaz:revisar` cambia la
unidad en el Panel (85,2 kg = 85.250 g = 187,9 lb) y en el registro
(el campo pasa a «Cantidad (g)»).

---

## 3. Información de las recetas

La ficha de receta (botón **Ver receta** en cada recomendación) muestra
ahora, además del rendimiento, el tiempo y los ingredientes escalados:

| Bloque | Qué dice | De dónde sale |
|---|---|---|
| Distintivos | categoría (Sopa, Plato fuerte, Adicional…), área y tipo de proceso | prefijo del código del recetario y la receta |
| Resultado esperado | gramos por porción, temperatura de servicio y nº de ingredientes principales | la receta estandarizada |
| **La receta en el centro** | aceptación (de 5), producciones en los últimos 90 días y la última, porción estándar y receta base, y cuánto del plato final es merma | colecciones `recetas` y `operacion_diaria` |
| Ingredientes | escalados a las porciones que salen del lote; el que proviene de merma, marcado como *principal* y con su lote | motor (E3) |
| Procedimiento | los pasos de la receta y, debajo, **los puntos de control sanitario** del tipo de proceso (recalentar a ≥ 74 °C en el centro, enfriar en menos de 2 h, mantener en frío…) | `pasosDeControl` en `App.tsx` |

**Enviar a producción** no envía nada cuando la propuesta no es
autorizable (lote sin dictamen sanitario favorable, posible en modo
potencial): avisa «Propuesta no autorizable: falta el dictamen sanitario
favorable».

Se retiró **Editar estándar**: no forma parte del alcance (el recetario
se edita en el sistema del centro) y el botón no tenía función.

---

## 4. Indicadores de aprovechamiento, desperdicio evitado y aceptación

Tarjeta **Indicadores de aprovechamiento** del Panel. Se calculan en el
servidor (`ConsultarEstadisticasUC` → `RepositorioEstadisticas.actividad()`),
a partir de lo que de verdad decidieron los usuarios:

| Indicador | Cálculo |
|---|---|
| Aprovechamiento | kg de merma usados en recomendaciones **aprobadas** ÷ kg registrados |
| Desperdicio evitado | kg de merma que fueron a una preparación en lugar de a descarte; para quien ve costos, el valor de materia prima recuperada |
| Aceptación de las recomendaciones | aprobadas ÷ decididas (aprobadas, modificadas y descartadas) |
| Explicaciones comprendidas | valoraciones «clara» ÷ valoraciones registradas en la pantalla de explicación |

Mientras no haya decisiones, la tarjeta dice «aún no hay decisiones
registradas» en lugar de mostrar un 0 % engañoso; si lo aprovechado no
llega a una décima, muestra «< 0,1 %».

Otros ajustes del Panel encontrados en la revisión:

- **Merma disponible** cuenta solo los lotes vigentes; los vencidos se
  muestran aparte («85 lotes vigentes · 1.563,1 kg ya vencidos»). Antes
  se sumaban como si aún pudieran usarse.
- Nuevo KPI **Pendientes de medir**: lotes sin dictamen sanitario
  evaluado (75 en los datos del centro), que el modo operación no puede
  autorizar.
- La gráfica de los últimos 7 días usa el reloj de la aplicación, de
  modo que en la revisión histórica muestra la semana revisada y no la
  de hoy.

Comprobado de punta a punta: al aprobar una recomendación desde la
pantalla, el Panel pasa a «1 aprobada de 1 decisión · 100 %» y el
desperdicio evitado suma los kilos del lote.

---

## 5. Variedad de las recomendaciones

### 5.1 Diagnóstico

La propuesta lo anticipaba: **la repetición no viene del tamaño del
recetario (208 recetas)** sino de cómo se reparten los lotes. Los 1 577
lotes del centro corresponden a solo **10 ingredientes**, y los cinco
primeros reúnen el 60 % de los lotes. Con el mismo ingrediente, el
motor propone —con razón— las mismas recetas. Sobre esa base había dos
sesgos que sí eran del sistema:

1. **Categoría.** En el 72,4 % de las listas las tres propuestas eran de
   la misma categoría (por ejemplo, tres sopas), porque recetas parecidas
   puntúan parecido.
2. **Desempate alfabético.** El 17 % de los puestos del top 3
   (723 de 4 185) se decidía por empate de aptitud, y el último
   desempate era el orden alfabético del código: ante un empate ganaban
   siempre los mismos códigos (SOP-001 antes que SOP-029).

Resultado: de 208 recetas, solo 38 llegaban alguna vez al primer puesto y
77 al top 3; las cinco recetas más repetidas ocupaban el 50 % de los
primeros puestos.

### 5.2 Corrección

En `dominio/src/servicios/motor/e5-ordenamiento.ts`, opción
`diversidad` del ordenamiento (E5), activa solo en la aplicación
(`DIVERSIDAD_APLICACION`):

- **El primer puesto es siempre el de mayor aptitud.** La diversidad no
  cambia la mejor propuesta.
- El segundo y el tercero se ceden a una receta de **otra categoría**
  solo si su aptitud no es más de **2 puntos** (de 100) menor que la que
  desplaza. Si no la hay, se sigue el orden.
- El último desempate pasa a ser una **rotación determinista por lote**
  (hash FNV-1a de los lotes y la receta): la misma entrada sigue dando
  la misma salida (RNF-05), pero los empates ya no caen siempre del
  mismo lado.
- **La aptitud no se toca.** Cuando una receta sube por variedad, la
  tarjeta lo dice: «En este puesto para ofrecer otra categoría: cede 0,5
  puntos de aptitud frente a SOP-029…». Así ver una aptitud menor encima
  de otra no parece un error.
- Las herramientas de los Puntos 1 a 4 miden el **orden puro**: sus
  cifras no cambian.

### 5.3 Medición antes y después (`npm run interfaz:variedad`)

Sobre los lotes reales (1 395 listas con propuestas) y, para el acierto,
el periodo de prueba de mayo y junio con el objetivo v4 del Punto 1
(308 lotes evaluables):

| | Antes (orden puro) | Después (margen 2) |
|---|---:|---:|
| Recetas distintas en el top 3 | 77 | **91** |
| Cobertura del recetario | 37,0 % | **43,8 %** |
| Recetas distintas en el 1.er puesto | 38 | 39 |
| Cuota de las 5 recetas más repetidas | 50,1 % | 47,6 % |
| Listas con las tres de una categoría | 72,4 % | **56,2 %** |
| Categorías por lista | 1,28 | 1,46 |
| Recetas distintas por ingrediente | 12,3 | 13,3 |
| HR@1 en prueba | 0,269 | 0,282 |
| HR@3 en prueba | 0,490 | 0,487 |
| NDCG@3 en prueba | 0,280 | 0,285 |
| Pérdida media de aptitud de los puestos cedidos | — | 0,8 puntos |

**Cómo se eligió el margen.** No a ojo: el script prueba 0, 1, 2, 3, 4,
5, 10 y 20 puntos y aplica una regla fijada de antemano —el mayor margen
cuyo HR@3 de prueba no baja más de 0,01—. Con 3 puntos el HR@3 ya cae a
0,468; con 2 se queda en 0,487. Si la regla y la aplicación dejaran de
coincidir, el script termina con error y la verificación de entrega lo
marca.

**Lo que no resuelve.** La variedad del primer puesto apenas cambia
(38 → 39) porque la mejor receta para un ingrediente sigue siendo la
mejor; forzarla empeoraría el acierto. La causa de fondo —diez
ingredientes— es de los datos, no del motor: con lotes de más
ingredientes la variedad aumentará sola.

---

## 6. Revisión visual y de uso (`npm run interfaz:revisar`)

Se recorrieron las 10 pantallas en escritorio (1440 px), móvil (390 px)
y modo oscuro. Defectos encontrados y corregidos:

| Defecto | Corrección |
|---|---|
| En móvil, la barra superior y las rejillas de dos columnas fijas ensanchaban la página (desplazamiento horizontal en 6 pantallas) | La columna de contenido ya no crece con su contenido; la barra se reparte en dos líneas; las rejillas se apilan; las tablas anchas se desplazan dentro de su tarjeta |
| En móvil, la aptitud de cada recomendación se salía de la tarjeta | La aptitud baja a su propia línea |
| Cifras con punto decimal («67.4», «α = 0.5», «3.2 °C») | Formato es-EC en todos los textos del motor y la interfaz |
| «1 lotes», «1 aprobadas de 1 decididas» | Plurales correctos |
| Al pasar los textos del motor a formato es-EC, el motor se volvió 5 veces más lento (se creaba un formateador por cifra) | Un formateador por número de decimales, reutilizado; tiempos de vuelta a los de antes |
| Lotes vencidos sumados como merma disponible | Solo vigentes; los vencidos, aparte |
| La gráfica de 7 días usaba el reloj del sistema en la revisión histórica | Usa el reloj de la aplicación |
| En modo oscuro, el marcador de foto de receta deslumbraba | Se atenúa en oscuro |
| «a partir de la lote», «ingrediente principales» | Corregida la redacción |

La revisión automática comprueba en cada pantalla y modo: sin errores
de JavaScript, sin desborde horizontal, sin «NaN» / «undefined», sin
cifras con punto decimal, y el selector de unidad en kg, g y lb.
Resultado: **38 comprobaciones, todas pasan**
(`evidencias/3-experimentacion/interfaz/revision.txt`). Necesita Playwright con Chromium;
sin él, `verificar:entrega` marca ese paso como omitido y dice qué
instalar.

---

## 7. Dónde está cada cosa

| Qué | Archivo |
|---|---|
| Diversidad en el ordenamiento | `dominio/src/servicios/motor/e5-ordenamiento.ts` |
| Diversidad en la aplicación | `dominio/src/aplicacion/index.ts` (`ObtenerRecomendacionesUC`) |
| Unidades | `dominio/src/servicios/unidades.ts` |
| Indicadores | `dominio/src/aplicacion/index.ts` (`ConsultarEstadisticasUC`), `backend/.../mongo/repositorios.ts` (`actividad`) |
| Pantallas | `frontend/src/ui/paginas/App.tsx`, `frontend/src/ui/componentes/*` |
| Estilos (móvil, oscuro) | `frontend/src/estilos.css` |
| Medición de variedad | `herramientas/interfaz/variedad.ts` |
| Revisión automática | `herramientas/interfaz/revisar.ts` |
| Pruebas | `herramientas/probar-etapas.ts`, grupo «INTERFAZ · Punto 6» |

---

## 8. Limitaciones

- Los indicadores parten de cero: miden lo que se decida desde ahora en
  la aplicación. Las decisiones históricas del centro no existen como
  registro y no se inventan.
- La revisión automática detecta defectos objetivos (errores,
  desbordes, formatos); la valoración de uso por personas sigue siendo
  la del instrumento de evaluación.
- Las fotos de los platos se muestran cuando el centro aporte los
  archivos: se dejan en `fotos-originales/` con el código de la receta
  como nombre y `python herramientas/fotos/preparar-fotos.py
  ./fotos-originales` genera los recortes en `frontend/public/recetas/`.
  Mientras falte, se muestra un marcador con el nombre del archivo
  esperado.
