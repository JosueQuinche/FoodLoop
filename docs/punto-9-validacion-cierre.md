# Punto 9 · Validación con usuarios y cierre académico

```bash
npm run validacion:probar        # 32 comprobaciones de todo lo de abajo (≈ 30 s)
npm run validacion:formulario    # cuestionario imprimible y plantilla de respuestas
npm run validacion:exportar      # decisiones y valoraciones de las sesiones → CSV
npm run validacion:analizar -- validacion/respuestas.csv   # análisis completo
```

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Elementos técnicos para la evaluación con usuarios | Hecho: cuestionario de 24 ítems generado desde una sola definición, formulario imprimible con consentimiento y plantilla de respuestas | §2 · `herramientas/validacion/cuestionario.ts`, `validacion/` |
| Que las sesiones dejen datos analizables | Hecho: las decisiones y valoraciones se conservan en Atlas y, **desde ahora, también en el prototipo local** (antes se perdían al cerrarlo). Se exportan con quién decidió, en qué posición estaba la propuesta y cómo valoró la explicación | §2.3 · `herramientas/validacion/conservar.ts`, `exportar.ts` |
| Analizar los resultados | Hecho: análisis por ítem, dimensión y perfil; alfa de Cronbach; IC 95 % por bootstrap; Kruskal–Wallis; ítems de control; contraste del cuestionario con lo que cada participante hizo en la aplicación; borrador del párrafo de resultados con las cifras | §3 · `herramientas/validacion/analizar.ts` |
| Comprobar que el análisis es correcto antes de usarlo | Hecho: estadística contra valores de libro de texto y un ensayo completo con datos **simulados marcados como tales** | §3.3 · `npm run validacion:probar` |
| Que el artículo corresponda con lo implementado | Tabla de correspondencia afirmación → cifra → código → evidencia → comando | §4 |
| Limitaciones reales del modelo y de los datos | Reunidas de los Puntos 1 a 8 en un solo lugar, para copiar al artículo | §5 |
| Instrumento al día | `INSTRUMENTO-EVALUACION.md` actualizado al modelo 4: recorrido con Plan del día y Laboratorio, 3 ítems nuevos y notas obsoletas retiradas | `INSTRUMENTO-EVALUACION.md` |

**Lo que no puede hacer el código: realizar las sesiones.** Las respuestas
de 15 a 20 participantes las recoge usted. Todo lo demás está preparado
para que, terminadas las sesiones, el análisis sea un solo comando.

---

## 2. La sesión con usuarios, paso a paso

### 2.1 Antes

1. **Dónde.** Lo recomendable es la dirección publicada en Vercel
   (`DESPLIEGUE.md`), porque todo queda en Atlas. Como respaldo, sirve
   `npm run prototipo` en una computadora del aula, y las decisiones se
   guardan en `datos/.decisiones-sesiones.json`.
2. **Una cuenta por participante.** Así cada decisión queda atribuida y
   se puede contrastar con su cuestionario:
   - publicado:
     `npm run usuarios -- crear p01@foodloop.ec chef "Participante 01" --generar`
     (con `MONGODB_URI` apuntando a Atlas);
   - en local: pestaña **Crear cuenta** de la pantalla de acceso.

   El nombre de la cuenta no debe identificar a la persona: use códigos
   P01, P02…
3. **El cuestionario.** `npm run validacion:formulario` genera
   `validacion/cuestionario.html`. Ábralo en el navegador e imprímalo,
   una copia por participante. Incluye el consentimiento informado.

   Si prefiere un formulario en línea, copie las preguntas con su número
   delante («7. Las preparaciones…»). El analizador reconoce las columnas
   del CSV exportado.
4. **El día de la revisión.** Con `REVISION_FECHA=2026-06-23` la
   aplicación muestra el último día de los registros del centro: hay
   lotes vigentes, críticos y sin dictamen. Es el escenario de la sesión.

### 2.2 Durante (≈ 25 min por persona)

El recorrido está en `INSTRUMENTO-EVALUACION.md`:
- panel, selección, recomendaciones, «¿Por qué?» y receta;
- valoración de la explicación en la propia aplicación;
- decisión (aprobar o descartar);
- **Plan del día** y **Laboratorio** (nuevo en la v4);
- cuestionario.

Anote los momentos de duda: son los datos cualitativos más ricos.

### 2.3 Después

1. Transcriba los cuestionarios: copie
   `validacion/respuestas-plantilla.csv` a `validacion/respuestas.csv`, una
   fila por participante. Las columnas son participante, perfil, cuenta,
   fecha, i1 a i24 y a1 a a4. En «cuenta» va el correo o el nombre de la
   cuenta que usó la persona.
2. Exporte lo que hicieron en la aplicación:
   - prototipo local: `npm run validacion:exportar`;
   - publicado: `MONGODB_URI="mongodb+srv://…" npm run validacion:exportar`.

   Se escribe `validacion/decisiones.csv`.
3. Ejecute el análisis:
   `npm run validacion:analizar -- validacion/respuestas.csv`.

`validacion/respuestas.csv` y `validacion/decisiones.csv` contienen
datos de personas y **no se versionan** (`.gitignore`). En el artículo
solo van cifras agregadas y citas con el perfil, nunca con el nombre.

---

## 3. El análisis

### 3.1 Reglas fijadas de antemano

Están en el código y se aplican igual a cualquier conjunto, antes de
mirar los datos:
- se excluye a quien deja más del 20 % de los ítems sin responder;
- la puntuación de una dimensión es la media de sus ítems respondidos,
  si respondió al menos la mitad;
- «favorable» es una puntuación ≥ 4;
- una dimensión con alfa < 0,7 no se interpreta como escala: se
  comentan sus ítems uno a uno.

### 3.2 Qué produce

`evidencias/4-analisis-resultados/validacion/`:

| Archivo | Contenido | Para qué sirve en el artículo |
|---|---|---|
| `informe.txt` | Todo el análisis, legible | Fuente de cada cifra |
| `por-dimension.csv` | 8 dimensiones: n, media, DE, mediana, IC 95 % (bootstrap, 2 000 remuestreos, semilla fija), % favorable, alfa de Cronbach | La tabla de resultados |
| `por-item.csv` | 24 ítems con distribución 1–5 | Gráfico de barras apiladas; ítems peor valorados |
| `por-perfil.csv` | Cada dimensión por perfil, Kruskal–Wallis con corrección por empates | ¿Difiere la comprensión entre cocina y escritorio? |
| `abiertas.md` | Respuestas abiertas textuales, por pregunta | Análisis temático y citas |
| `resultados-articulo.md` | Borrador del párrafo de resultados con las cifras puestas | Punto de partida para redactar |
| `resumen.json` | Todo lo anterior | Reproducibilidad |

Además del cuestionario:
- **Ítems de control.** Compara el 18 («aprobaría sin verificar») con el
  19 («si no propone nada, hay una razón»), con prueba de signos exacta.
- **Contraste con la aplicación.** Compara la dimensión XAI favorable del
  cuestionario con el porcentaje de valoraciones «clara» registradas
  durante el uso, y persona a persona si se rellenó «cuenta». Señala
  quien valora bien en el cuestionario y mal en el momento: es la
  discrepancia que el instrumento pide reportar.
- **Aceptación real.** Porcentaje de propuestas aprobadas, en total, por
  rol y entre las que el modelo situó en primer lugar.

### 3.3 Cómo se ha comprobado (`npm run validacion:probar`)

**32 comprobaciones, todas pasan.**

| Grupo | Qué se comprueba |
|---|---|
| Estadística | Media, DE y mediana de un ejemplo de libro. El alfa de Cronbach coincide con la fórmula alternativa de covarianzas medias. Kruskal–Wallis da H = 7,2 y p = e^(−3,6) en el ejemplo clásico, y aplica la corrección por empates (3,048 → 3,333). La cola de χ² da 0,05 en los valores críticos. Prueba de signos 8 a 2: p = 0,109. El bootstrap es reproducible |
| Lectura | Plantilla y formulario en línea: el número o el texto del ítem en la cabecera, separador «;», respuestas escritas como texto y saltos de línea. Los valores no válidos se avisan y cuentan como vacíos. Se aplica la regla del 20 % |
| Circuito de la sesión | Un participante entra en la aplicación, valora una explicación y aprueba. Se reinicia la base (como el prototipo) y la decisión se recupera con su última valoración, sin duplicarse |
| Análisis completo | 18 participantes **simulados**, con dos casos plantados que el análisis debe encontrar: un cuestionario incompleto (se excluye) y una discrepancia entre cuestionario y uso (P03, se detecta). Los siete archivos se generan, el análisis es determinista y **cada archivo advierte que los datos son simulados** |

El ejemplo queda en `evidencias/4-analisis-resultados/validacion-ejemplo/`.
Sirve para ver cómo quedarán los resultados. **No son resultados y no
se reportan.**

---

## 4. Correspondencia entre el artículo y lo implementado

Cada afirmación que el artículo puede hacer, con la cifra que la
respalda, dónde está el código y cómo se reproduce. Revise el artículo
contra esta tabla: si una cifra del texto no coincide con la de aquí, la
correcta es la de aquí, porque sale del código.

| Afirmación | Cifra | Código | Evidencia · comando |
|---|---|---|---|
| El motor es una tubería de seis etapas y las restricciones sanitarias van antes de puntuar | 6 reglas binarias, 5 sanitarias; 0 violaciones en todas las pruebas | `dominio/src/servicios/motor/e1…e6` | `fase2.txt` · `npm run evidencias` |
| La aptitud es una suma exacta de 8 términos | aptitud = (1 − α)·valor + α·100·afinidad, α = 0,5 | `e4-puntuacion.ts` | `npm run modelo` |
| El componente aprendido es una regresión logística L2 entrenada por IRLS, sin dependencias | 10 entradas en [0,1]; 38 089 ejemplos | `dominio/src/servicios/aprendizaje/regresion-logistica.ts` | `entrenamiento.txt` · `npm run ml:entrenar` |
| La variable objetivo es el reaprovechamiento verificable | Una producción real dentro de la vida útil que absorbe ≥ 50 % del excedente | `herramientas/ml/conjunto.ts` | `punto-1-motor-aprendizaje.md` §4.1 |
| α y las entradas se eligen por validación temporal, sin mirar la prueba | Entrena enero–marzo, valida abril; prueba mayo–junio | `herramientas/ml/entrenar.ts` | `seleccion-alfa.csv` |
| La v3 se comportaba como una regla de popularidad | Misma 1.ª propuesta en el 81,2 % de 474 lotes | `herramientas/ml/diagnostico.ts` | `diagnostico-v3.txt` · `npm run ml:diagnostico` |
| El v4 ordena mejor que las referencias | HR@1 0,324 · HR@3 0,597 · NDCG@3 0,335 · AUC 0,817. Supera significativamente a la popularidad (+0,020) y a la v3 (+0,032) en HR@3 | `herramientas/evaluacion/ejecutar.ts` | `informe.txt` (sección A) · `npm run evaluacion` |
| **…pero no en kilos de la primera propuesta** | 67,6 kg frente a 70,5 de la popularidad (diferencia no significativa) | ídem | ídem — **debe decirse** |
| El v4 es el más estable en el tiempo | NDCG@3 0,340 ± 0,077, CV 22,6 % (popularidad 27,4 %) | ídem | `estabilidad-temporal.csv` |
| La optimización conjunta aprovecha más que el motor lote a lote | 181 días, 120 min/área: 1 279,5 kg (77,6 %) frente a 1 123,5 kg (68,2 %), +13,9 %, bootstrap pareado significativo | `dominio/src/servicios/optimizacion/` (símplex + ramificación y acotamiento) | `experimento.txt` · `npm run opt:experimento` |
| La optimización respeta todas las restricciones y es exacta | Óptimo demostrado en 181 de 181 días; 0 violaciones en 2 922 planes (verificador independiente) | `planificador.ts` | ídem |
| En el periodo de prueba, el optimizado supera a todos los contendientes | 446,8 kg (77,1 %) frente a 405,7 (v4) y 406,9 (experto) | `herramientas/evaluacion/ejecutar.ts` | `plan-dia.csv` |
| El motor experto aprovecha kilos poco realistas | 70,2 % de la merma, pero 1,1 kg verificables frente a 23,5 del v4 | ídem | ídem — argumento a favor del aprendizaje |
| El aprendizaje participa de verdad en la decisión | Cambia la 1.ª propuesta en 1 339 de 1 395 lotes (96,0 %); cuota media del 72,6 % en la aptitud de la primera | `dominio/src/servicios/laboratorio/` | `demo.txt` · `npm run lab:demo` |
| El laboratorio calcula con el mismo motor | Coincide en 1 395 de 1 395 lotes | ídem | ídem |
| El desempeño no depende de afinar los pesos expertos | ±50 % en los 7 a la vez: NDCG@3 0,335–0,343. El parámetro sensible es α | `herramientas/evaluacion/ejecutar.ts` | `sensibilidad-montecarlo.csv` |
| Responde en tiempo interactivo | p95 < 0,1 s en todo lo interactivo; plan de todo el excedente < 1 s | ídem | `tiempos.csv` (dependen de la máquina) |
| Procedencia de cada registro | 16 123 registros: 1 577 lotes reales **reconstruidos**, 12 000 simulados; ninguno sin origen | `herramientas/datos/procedencia.ts` | `procedencia.txt` · `npm run datos:procedencia` |
| Los sintéticos nunca entrenan ni evalúan el modelo desplegado | 0 de 12 000 autorizables sin dictamen; 35 931 propuestas y 0 violaciones | `herramientas/datos/sinteticos.ts` | `sinteticos.txt` |
| Las decisiones de los usuarios se conservan y permiten calibrar | 13 de 13 comprobaciones; sobreviven a reimportar y a reiniciar el prototipo | `backend/.../mongo/decisiones.ts`, `herramientas/validacion/conservar.ts` | `retroalimentacion.txt`, `validacion-ejemplo/pruebas.txt` |
| Arquitectura hexagonal: el dominio no depende de frameworks | 61 archivos verificados en cada compilación | `herramientas/verificar-arquitectura.mjs` | `npm run verificar` |
| Pruebas | 140 del motor; 13 de 13 casos de uso (72); 27 de 27 rutas (50); 25 de integración con navegador; 97,8 % de cobertura de líneas | `herramientas/pruebas/` | `npm run verificar:entrega` |
| Acceso controlado | Sesión firmada HS256 en cookie HttpOnly/Secure/SameSite=Strict, 8 h, revocable; atribuciones comprobadas en el servidor (69 pruebas) | `backend/.../http/acceso.ts`, `dominio/src/servicios/autorizacion.ts` | `npm run seguridad:probar` |
| Despliegue en internet | Vercel (interfaz estática + función Node con la misma aplicación) y MongoDB Atlas, HTTPS. Ensayo local en 36 comprobaciones; la dirección publicada se certifica aparte | `backend/src/vercel.ts`, `herramientas/vercel/` | `vercel.txt` · `npm run vercel:probar`; `npm run despliegue:verificar -- <url>` |

Las cifras de tiempo cambian de una máquina a otra. Todas las demás se
reproducen idénticas, porque los procesos aleatorios usan semillas fijas
(`evidencias/4-analisis-resultados/evaluacion/huella.json`).

### Lo que conviene revisar en el texto del artículo

- **«Datos reales».** Los 1 577 lotes proceden de los registros del
  centro, pero su clase es **reconstruido**: hora de registro,
  temperatura, dictamen y vencimiento se derivan por reglas escritas, y
  370 lotes (23 %) tienen el ingrediente asignado por convención. Diga
  «registros del centro reconstruidos» o equivalente, nunca «mediciones
  reales».
- **«El modelo supera a la popularidad».** Solo en HR@3 (y es el más
  estable). En HR@1 y NDCG@3 la diferencia no es significativa, y en
  kilos de la primera propuesta la popularidad saca más (no
  significativo). La contribución principal en kilos es la **optimización
  conjunta**, no el reordenamiento.
- **«Validado con usuarios».** Solo después de las sesiones, y con las
  cifras de `validacion/`. Mientras tanto: «se diseñó y probó el
  instrumento de evaluación».
- **«Aprende de las decisiones».** La aceptación de cada receta se
  recalcula con encogimiento (peso previo de 8 observaciones). La
  calibración de los pesos con decisiones solo se ha demostrado con un
  chef simulado: hay que decirlo así.
- **La v4 tiene 24 ítems en el cuestionario**, no 21. Si el artículo
  describe el instrumento, actualícelo.
- **Despliegue.** Vercel + Atlas, no Render, si se publica en Vercel.

---

## 5. Limitaciones reales (para el artículo)

**Del modelo**
1. La variable objetivo es un sustituto: no hay decisiones reales sobre
   los lotes históricos. Mide si una producción registrada habría
   absorbido el excedente, no si un chef lo habría elegido.
2. α quedó en su cota superior (0,5). Sin esa cota de diseño, los datos
   habrían dado más peso al componente aprendido.
3. Las 53 recetas de aprovechamiento (APR) no tienen historial de
   producción. Ningún objetivo las valida y el componente aprendido les
   asigna afinidad baja.
4. La aceptación es 3,5 en las 208 recetas: su coeficiente no es
   estimable y se fija en 0.
5. Frente a la popularidad, solo HR@3 mejora significativamente; en
   kilos de la primera propuesta no hay diferencia significativa.

**De la optimización**
6. Aprovecha más kilos a costa de algo de verificabilidad: reparte
   también hacia recetas sin historial en el centro.
7. La capacidad por área (120 min) es un supuesto declarado
   (`D-CAPACIDAD-AREA`), no una medición del centro.

**De los datos**
8. Las mermas y la producción son reconstrucciones referenciales de los
   registros del centro. El 23 % de los lotes tiene el ingrediente
   asignado por convención.
9. Los 12 000 eventos sintéticos repiten el menú real. Solo sirven para
   pruebas técnicas y nunca entran en el entrenamiento ni en la
   evaluación.
   Las imágenes de los platos (25 imágenes, 35 recetas) son
   ilustrativas, no fotografías del centro: hay que declarar su origen
   (y su licencia, si son de terceros). El modelo no las usa.

**De la evaluación con usuarios**
10. La muestra es de conveniencia y de un solo centro, y los
    participantes conocen el propósito académico.
11. Hay una sola sesión por persona, sobre registros históricos y no
    sobre la operación del día.
12. Con grupos de 2 a 8 personas por perfil, las diferencias entre
    perfiles son indicios.

**Del despliegue**
13. En el plan gratuito de Vercel y Atlas, la primera petición tras un
    rato sin uso tarda más.
14. El límite de intentos de inicio de sesión vive en la memoria de cada
    instancia de la función: con varias instancias a la vez, el límite
    efectivo es mayor.
15. No hay segundo factor de autenticación ni recuperación de contraseña
    por correo.

---

## 6. Cronograma hasta la sustentación (15 de diciembre)

| Día | Qué | Comando o entregable |
|---|---|---|
| 10–11 dic | Publicar en Vercel + Atlas, crear las cuentas de los participantes, certificar la dirección | `DESPLIEGUE.md` · `npm run despliegue:verificar -- https://…` |
| 11–12 dic | Sesiones con usuarios (15 a 20 personas, ≈ 25 min cada una) | `validacion/cuestionario.html` |
| 12–13 dic | Transcribir, exportar y analizar; redactar resultados y limitaciones | `validacion:exportar`, `validacion:analizar` |
| 13–14 dic | Revisar el artículo contra §4 y §5; ensayar la demostración (§7) | `npm run verificar:entrega` con `FOODLOOP_URL` |
| 15 dic | Sustentación, con el respaldo local preparado | `npm run prototipo` |

---

## 7. Guion de demostración (≈ 12 minutos)

1. **El problema y la arquitectura** (1 min): `docs/diagramas/1-arquitectura-hexagonal.png`
   y la tubería E1–E6.
2. **Una recomendación explicada** (2 min): Panel → Analizar → ¿Por qué?
   Muestre que los 8 aportes suman la aptitud. Para que se vean las
   imágenes de los platos, analice un lote de zanahoria, papa o pollo:
   las propuestas (sopa oriental, viche, locro, arroz con pollo,
   estofado, pollo al horno) traen su imagen desde la base.
3. **Cómo interviene el aprendizaje** (3 min): Laboratorio, pasos 4 a 7.
   Ponga α = 0 en el simulador y muestre cómo cambia la primera
   propuesta. Ese es el 96 %.
4. **La optimización** (2 min): Plan del día. Muestre «Óptimo
   demostrado», 0 violaciones y la cifra de +13,9 %.
5. **Los resultados, desde el código** (2 min):
   `npm run evaluacion` (o abra `informe.html`) y `npm run opt:experimento`.
6. **La evaluación con usuarios** (2 min): `informe.txt` de `validacion/`.

### Preguntas probables

- *¿Por qué la popularidad casi iguala al modelo?* Porque el centro
  repite su menú: la frecuencia ya predice bien qué se produce. El v4
  añade el criterio experto (seguridad, cobertura, urgencia) sin perder
  ese acierto, y es más estable. La mejora en kilos viene de optimizar
  el día completo (Punto 2).
- *¿Cómo sé que el análisis del cuestionario es correcto?* Por
  `npm run validacion:probar`: cada estadístico se compara con valores
  de libro y el análisis encuentra los casos plantados.
- *¿Qué pasa si los usuarios valoran mal las explicaciones?* Se reporta.
  El análisis compara el cuestionario con la valoración en el momento de
  uso precisamente para no quedarse con la respuesta más benévola.

---

## 8. Archivos

| Qué | Dónde |
|---|---|
| Definición única del cuestionario | `herramientas/validacion/cuestionario.ts` |
| Formulario imprimible y plantilla | `herramientas/validacion/formulario.ts` → `validacion/cuestionario.html`, `validacion/respuestas-plantilla.csv` |
| Conservación de decisiones en el prototipo local | `herramientas/validacion/conservar.ts` (usado por `herramientas/servidor-memoria.ts`) |
| Exportación de decisiones | `herramientas/validacion/exportar.ts` |
| Estadística | `herramientas/validacion/estadistica.ts` |
| Análisis e informes | `herramientas/validacion/analizar.ts` |
| Pruebas | `herramientas/validacion/probar.ts` |
| Ejemplo con datos simulados | `validacion/ejemplo/`, `evidencias/4-analisis-resultados/validacion-ejemplo/` |
| Instrumento | `INSTRUMENTO-EVALUACION.md` |
