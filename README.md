# FoodLoop

Modelo de aprovechamiento de mermas alimentarias para operaciones de catering
industrial. A partir de las mermas disponibles, recomienda recetas de
reaprovechamiento y explica en qué se basa cada propuesta.

El modelo es **híbrido**: restricciones sanitarias duras, un valor de
aprovechamiento de criterio experto y un componente de **aprendizaje
automático supervisado** (regresión logística) entrenado con el
histórico de producción. Desde la versión 4 el componente aprendido es
un factor más de la puntuación:

    aptitud = (1 − α) · valor experto + α · 100 · afinidad aprendida,   α ≤ 0,5

donde la afinidad estima la probabilidad de **reaprovechamiento
verificable** (una producción real, dentro de la vida útil del lote,
capaz de absorber al menos la mitad del excedente). Las restricciones
sanitarias siguen siendo reglas duras que ningún coeficiente puede
saltarse. Detalle en
[Componente de aprendizaje automático](#componente-de-aprendizaje-automático)
y en [`docs/punto-1-motor-aprendizaje.md`](docs/punto-1-motor-aprendizaje.md).

Frontend en React, backend en Express y MongoDB como base de datos no
relacional, con un núcleo de dominio compartido por ambos extremos.

---

## Verificar la entrega

```bash
npm install
npm run verificar:entrega   # ≈ 10 min · comprueba los Puntos 1 a 9 y termina con una lista ✓ / ✗
```

Guía completa, comando por comando y con el resultado esperado de cada
uno: [`docs/VERIFICACION.md`](docs/VERIFICACION.md).

---

## Probarlo sin instalar nada

Si solo quieres ver funcionando el prototipo, hay una versión publicada en
Vercel. Pide el enlace a quien te compartió este repositorio.

La primera carga tras un rato sin uso tarda uno o dos segundos más,
mientras se abre la conexión con la base de datos.

---

## Ejecutarlo en tu computadora

### 0. Requisitos

- **Node.js 18 o superior** (nodejs.org, versión LTS).
- **MongoDB**, de una de estas dos formas:
  - **Local:** MongoDB Community Server instalado y MongoDB Compass para
    ver los datos. La cadena de conexión es `mongodb://localhost:27017`.
  - **En la nube:** un clúster gratuito M0 en MongoDB Atlas. La cadena
    se obtiene en Connect → Drivers → Node.js.

### 1. Clonar el proyecto

```bash
git clone https://github.com/JosueQuinche/FoodLoop.git
cd FoodLoop
```

### 2. Configurar la conexión

Copia `backend/.env.example` a `backend/.env` y pon tu cadena de
conexión, la misma con la que te conectas en Compass:

```
MONGODB_URI=mongodb://localhost:27017
MONGODB_DB=foodloop
PORT=3001
```

Si la contraseña de Atlas contiene `@`, `#`, `/`, `:` o `%`, hay que
codificarla: la arroba se escribe `%40`.

La base `foodloop` no hay que crearla: se crea sola al sembrar.

### 3. Instalar y sembrar

```bash
npm install
npm run semilla
```

La semilla crea las colecciones con sus validadores e índices, y carga el
catálogo, seis meses de operación, 42 lotes y el historial de
recomendaciones. Debe imprimir el número de documentos de cada colección.
Después, en Compass, pulsa el botón de recargar y aparecerá la base
`foodloop`.

### 4. Arrancar

```bash
npm run dev
```

Levanta backend y frontend a la vez. Abre `http://localhost:5173`.

Si prefieres verlos por separado, en dos terminales:
`npm run dev:backend` y `npm run dev:frontend`.

---

## Si algo falla

| Mensaje | Qué significa |
|---|---|
| `ECONNREFUSED 127.0.0.1:27017` | El servidor de MongoDB local no está iniciado |
| `bad auth : authentication failed` | Usuario o contraseña de Atlas incorrectos |
| `querySrv ENOTFOUND` | La cadena de Atlas está mal copiada |
| `Server selection timed out` | En Atlas, falta permitir tu IP en Network Access |
| `Missing script: "dev"` | Estás en una subcarpeta; debes estar en la raíz del proyecto |
| `EADDRINUSE :3001` | Otro proceso ocupa el puerto; ciérralo o cambia `PORT` en el `.env` |

---

## Cuentas de ejemplo

La semilla y el importador crean una cuenta por perfil. En local la
contraseña es `foodloop2026` en todas (o la de `CLAVE_INICIAL` si se
define); publicado, el servidor no arranca con esa contraseña (Punto 7):

| Correo | Perfil |
|---|---|
| m.calderon@cateringandes.ec | Chef ejecutivo |
| l.ordonez@cateringandes.ec | Jefa de producción |
| k.jimenez@cateringandes.ec | Analista administrativa |
| a.vega@cateringandes.ec | Supervisor de calidad |

En local también se pueden crear cuentas desde la pestaña **Crear
cuenta**; publicado, el alta está cerrada (o por código de invitación) y
las cuentas se administran con `npm run usuarios`. Las contraseñas se
guardan cifradas con bcrypt, nunca en claro.

## Qué probar

1. Entra como **chef ejecutivo**. Verás el panel con cuatro gráficas y la
   tabla de lotes pendientes.
2. Pulsa **Registrar merma**, captura un lote y guárdalo. Aparecerá en la
   tabla del panel.
3. Pulsa **Analizar** en cualquier lote. El modelo evalúa el catálogo y
   devuelve hasta tres alternativas ordenadas por aptitud.
4. Pulsa **¿Por qué?** para ver los siete factores con su contribución y los
   contrafactuales.
5. Abre **Mi perfil** desde el avatar de la barra superior y cambia a
   **analista administrativa**. Verás aparecer los costos y quedar
   bloqueado el botón de aprobar.

Casos que conviene mirar, incluidos a propósito en los datos de ejemplo:

- Un lote de **crema de leche a 8,4 °C** solo recibe reprocesos térmicos: la
  cadena de frío rota descarta el resto del catálogo.
- Un lote **sin dictamen sanitario** no recibe ninguna recomendación, y el
  sistema explica por qué.

---

## Estructura

```
FoodLoop/
  dominio/      @foodloop/dominio — núcleo compartido, sin dependencias
  backend/      Express + MongoDB
  frontend/     React + Vite
  vercel.json   despliegue en Vercel (Punto 7)
  render.yaml   alternativa: despliegue en Render
  validacion/   cuestionario, plantilla y ejemplo de la evaluación con usuarios (Punto 9)
```

El dominio contiene entidades, motor de recomendación, política de
permisos, puertos y casos de uso. No importa React, ni Express, ni SQL.
Ambos extremos consumen el mismo paquete, de modo que la lógica del modelo
existe una sola vez y no puede divergir entre cliente y servidor.

El motor vive en `dominio/src/servicios/motor/`, una etapa por archivo:

```
motor/
  index.ts              la tubería: encadena las seis etapas y arma la traza
  pesos.ts              los siete pesos de valor y la definición del componente aprendido
  modelo-aprendido.ts   coeficientes y α estimados (generado por npm run ml:entrenar)
  modelo-v3-referencia.ts  la versión 3 congelada, para comparar
  ficha.ts              qué hace cada etapa y por qué está separada
  e1-entrada.ts         E1 · entrada de datos
  e2-restricciones.ts   E2 · seis reglas binarias, cinco sanitarias
  e3-caracteristicas.ts E3 · la situación de cocina medida en siete ejes
  e4-puntuacion.ts      E4 · (1−α)·valor (7 pesos) + α·afinidad aprendida (10 coeficientes)
  e5-ordenamiento.ts    E5 · aptitud y tres desempates declarados
  e6-explicacion.ts     E6 · descomposición, resumen y contrafactual
```

Tres separaciones hacen el trabajo. **E1 no consulta la base ni lee el
reloj**: todo entra como argumento, y por eso la misma entrada produce
siempre la misma salida. **E2 va antes de medir y de puntuar**, de modo
que ninguna puntuación alta puede rescatar una propuesta que incumple una
restricción sanitaria: estructuralmente no llega a puntuarse. **E3 no
conoce los pesos**, solo mide, lo que permite revisar qué mide el modelo
sin discutir a la vez cómo lo combina, y sustituir los pesos por unos
ajustados sobre datos sin tocar el código que mide.

---

## Tecnologías y por qué

Cada capa usa lo que necesita y nada más. La distinción que suele
preguntarse: **sí hay frameworks en el proyecto** —Express y React—, pero
la capa de datos no usa ninguno.

| Capa | Herramienta | Versión |
| --- | --- | --- |
| Núcleo de dominio | TypeScript, **cero dependencias** | 5.6 |
| Base de datos | MongoDB, controlador oficial `mongodb` | 6.10 |
| Servidor | Express | 4.21 |
| Contraseñas | bcryptjs | 2.4 |
| Configuración | dotenv | 16.4 |
| Ejecución de TypeScript | tsx | 4.19 |
| Interfaz | React | 18.3 |
| Rutas de la interfaz | React Router | 6.26 |
| Empaquetado | Vite | 5.4 |
| Monorepo | npm workspaces, 3 paquetes | — |

### Lo que no se usó, y por qué

**Sin ODM ni ORM** (ni Mongoose, ni Prisma, ni TypeORM). Un ODM valida en
la aplicación, de modo que la regla solo se cumple mientras la escritura
pase por ella: una inserción desde MongoDB Compass o desde la consola se
la salta. Aquí la validación vive dentro del servidor de base de datos,
con validadores `$jsonSchema` por colección, y rechaza un documento mal
formado venga de donde venga. Con criterios sanitarios de por medio
—temperatura, estado del producto, caducidad— esa diferencia importa.

Hay un segundo motivo, arquitectónico: un ODM impone sus propias clases de
modelo y esos objetos se filtran al resto del programa. Sin él, el
adaptador traduce entre documentos y los tipos del dominio, y el dominio
no sabe qué base de datos hay debajo. No es teórico: **el proyecto ya
migró de PostgreSQL a MongoDB** y solo se reescribió la carpeta de
adaptadores.

**Sin framework de backend pesado** (ni NestJS, ni Fastify). La API expone
pocos endpoints y la lógica vive en el dominio; un framework con
inyección de dependencias y decoradores añadiría estructura sin resolver
ningún problema que el proyecto tenga.

**Sin framework de CSS ni biblioteca de componentes** (ni Tailwind, ni
Bootstrap, ni Material UI). La interfaz es CSS propio sobre variables, con
tokens de color, espaciado y movimiento declarados en `:root`.

**Sin biblioteca de animación** (ni Framer Motion, ni GSAP). El movimiento
son transiciones y animaciones CSS, que se ejecutan fuera del hilo
principal y no pierden fotogramas mientras el navegador carga.

---

## Modelo de datos

Base de datos no relacional orientada a documentos (MongoDB).

| Colección | Contenido |
|---|---|
| `areas`, `servicios`, `ingredientes` | Catálogos |
| `recetas` | Cada receta con sus ingredientes requeridos embebidos y, si la tiene, la referencia a su imagen |
| `imagenes` | Imágenes de los platos (binarias, con su procedencia), servidas por `GET /api/imagenes/:id` |
| `mermas` | Un documento por lote |
| `recomendaciones` | La propuesta con los **lotes que consume**, los factores de la explicación, la **decisión** y el **feedback**, todo en un documento |
| `operacion_diaria` | Producción y asistencia por fecha y servicio |
| `usuarios` | Cuentas, con la contraseña cifrada con bcrypt |

La colección clave es `recomendaciones`. Una receta hecha con varios
lotes de merma se representa con un arreglo `aportes`, y la decisión y
las valoraciones se guardan dentro del mismo documento. Guardarla es
atómico sin necesidad de transacciones.

La integridad se declara de forma explícita, porque MongoDB no la impone
por defecto:

- **Validadores `$jsonSchema`** en cada colección: tipos, campos
  obligatorios, valores permitidos y rangos. La base rechaza un documento
  que no los cumpla.
- **Índices únicos** en el código de lote y el correo de usuario.
- **Reglas en el código** para lo que un esquema no puede expresar: que
  un lote no venza antes de registrarse, o que una recomendación se
  decida una sola vez (con una actualización condicionada, que es
  atómica).

## Endpoints

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/api/salud` | Comprobación de estado |
| GET | `/api/operacion` | Resumen del turno |
| GET | `/api/estadisticas` | Series para las gráficas |
| GET | `/api/maestros` | Ingredientes, áreas y servicios |
| GET | `/api/lotes` | Lotes pendientes |
| POST | `/api/lotes` | Registra una merma |
| GET | `/api/lotes/:id/recomendaciones` | Evalúa el catálogo |
| POST | `/api/decisiones` | Registra la decisión |
| POST | `/api/plan` | Plan conjunto del día (optimización multi-lote y multi-receta) |
| POST | `/api/laboratorio` | Análisis paso a paso de una selección y, si se da, de un escenario alterado |
| GET | `/api/laboratorio/caso` | Caso de demostración para el laboratorio |
| GET | `/api/imagenes/:id` | Imagen de un plato guardada en la base (caché privada inmutable) |
| GET | `/api/permisos/:rol` | Atribuciones del rol |

Todas las rutas exigen sesión (Punto 7). `POST /api/sesion` comprueba
correo y contraseña y entrega un token firmado en una cookie HttpOnly;
`GET /api/sesion` devuelve la cuenta abierta y `DELETE /api/sesion` la
cierra. El perfil sale de la cuenta, no de lo que declare el navegador.
Públicas solo `/api/salud`, `/api/entorno` y el alta (según la política
de registro).

---

## Reglas que el servidor aplica siempre

La vida útil se deriva del ingrediente y del estado del producto; no la
escribe el usuario. Un dictamen favorable se anula si la causa es defecto de
calidad o si la temperatura supera el máximo del ingrediente con margen. Y
aprobar exige atribución: un perfil administrativo recibe 403 aunque
manipule la petición, porque la comprobación vive en el dominio y no en la
interfaz.

---

## Las cuatro fases de la metodología

Cada fase tiene su propio comando. Se ejecutan en orden.

```bash
npm run fase1    # Definición y validación de requerimientos
npm run importar -- ./datos    # Fase 2 · preparación de datos reales
npm run fase2    # Fase 2 · evaluación del modelo construido
npm run fase3    # Experimentación: pruebas del prototipo y demostración XAI
npm run fase4    # Análisis de resultados
```

**Fase 1.** Verifica quince requerimientos, diez funcionales y cinco no
funcionales, ejecutando el comportamiento contra la base en lugar de
inspeccionar el código. Cada uno declara su origen: el objetivo del
trabajo, la normativa sanitaria o una observación recogida en las
sesiones.

**Fase 2.** Se compone de dos pasos. El primero, `importar`, carga los
registros reales del centro de producción desde archivos CSV y emite un
informe de preparación con cuántas filas entraron, cuántas se
descartaron y por qué motivo; ninguna fila descartada se sustituye por
un valor estimado. El segundo, `fase2`, evalúa el modelo construido
verificando cinco propiedades: inocuidad, cobertura, determinismo,
monotonía al combinar lotes y sensibilidad a los pesos.

El formato de los CSV está en `datos-plantilla/`, con un archivo de
ejemplo por cada uno. Mientras no se carguen datos reales, `npm run
semilla` genera un conjunto de ejemplo que permite recorrer el
prototipo, pero la fase de preparación de datos no queda cumplida con
él.

**Fase 3.** Ejecuta el recorrido completo del prototipo integrado, el
mismo que realizan los participantes en las sesiones, y demuestra el
componente XAI sobre un caso real en seis pasos: qué se descartó por
filtros sanitarios, cómo se compone la puntuación factor a factor, por
qué esa alternativa y no la siguiente, qué tendría que cambiar para otra
salida, la explicación en lenguaje natural y lo que queda registrado.

**Fase 4.** Reúne los indicadores de operación, modelo y explicabilidad,
y muestra cómo la aceptación de cada receta se recalcula a partir de las
decisiones reales.

La parte cualitativa está en `INSTRUMENTO-EVALUACION.md`: recorrido de
la sesión, cuestionario de 24 ítems en escala de Likert, preguntas
abiertas y el análisis previsto.

---

## Recorrer el prototipo con los datos del centro

```bash
npm run prototipo
```

Levanta el backend con los datos de `datos/` cargados en memoria y el
frontend en `http://localhost:5173`. No hace falta instalar MongoDB.

El conjunto del centro va de enero a junio de 2026, de modo que con el
reloj del sistema todos los lotes aparecen vencidos y el panel sale
vacío. El servidor de revisión se sitúa por eso en una fecha del propio
conjunto —la del último lote con dictamen favorable— y la interfaz lo
avisa en una banda sobre cada pantalla. Para situarse en otro día:

```bash
npx tsx herramientas/servidor-memoria.ts ./datos --fecha=2026-03-15
```

Esto no falsea la fecha de los registros, que conservan la suya: lo que
se mueve es el instante desde el que se los mira, que es el parámetro
que el motor ya recibía por la etapa 1.

### Con MongoDB

El prototipo en memoria reconstruye los datos en cada arranque, de modo
que las cuentas que se creen se guardan aparte, en `datos/.usuarios.json`.
Para que todo viva en la base de verdad:

1. Instala MongoDB Community Server (incluye Compass).
2. Copia `backend/.env.example` a `backend/.env`. Ya trae
   `MONGODB_URI=mongodb://localhost:27017`.
3. Descomenta `REVISION_FECHA=2026-06-23` en ese `.env`. Sin eso, los
   registros del centro —de enero a junio— aparecen todos vencidos y el
   panel sale vacío.
4. `npm run importar -- ./datos` carga los 1 577 lotes.
5. `npm run dev`.

El importador no borra la colección de usuarios, así que los datos se
pueden recargar sin perder cuentas. `REVISION_FECHA` es opcional y va
comentada por defecto: una instalación real no tiene que hacer nada para
usar el reloj del sistema.

**Dónde se ve cada cosa**

| Pantalla | Qué muestra |
| --- | --- |
| Panel | Los 1 577 lotes con su vida útil, su estado y el valor en riesgo |
| Recomendaciones | Las tres propuestas del modelo para la selección |
| Explicación | Los siete factores con su peso, su valor observado y su aporte |
| **El modelo** | Las seis etapas de esa ejecución, lo descartado con su regla, la matriz de características, la aritmética completa y los parámetros con su procedencia |

Un lote cuyo dictamen no se midió aparece como **«falta medir»**, no como
rechazado, y el prototipo ofrece ver su potencial de aprovechamiento con
las reglas sanitarias aplazadas: la propuesta sale marcada como no
autorizable y dice qué habría que medir.

---

## Ver el modelo por dentro

La interfaz muestra el resultado del modelo, pero no el modelo. Estos
comandos sirven para lo segundo.

```bash
npm run modelo           # las seis etapas de una ejecución, una por una
npm run modelo MRM-261007-0005          # sobre un lote concreto
npm run modelo MRM-261007-0005 MRM-261007-0012   # sobre un conjunto
npm run modelo:todos     # una línea por lote: admitidas, descartadas, aptitud
npm run modelo:probar    # 114 comprobaciones: etapas, aprendizaje, optimización y laboratorio
```

`npm run modelo` imprime, de una ejecución real: los lotes que entraron
con su vida útil y su dictamen; las recetas descartadas con la regla que
lo decidió y el lote que la incumplió; la matriz de siete
características por receta admisible; la tabla de pesos con la
procedencia de cada uno; la aritmética completa de la propuesta ganadora,
eje por eje; el ranking con sus desempates; y la explicación tal como la
ve el usuario, con la comprobación de que las siete contribuciones suman
la aptitud publicada.

Requiere un caso congelado, que se genera una vez:

```bash
npm run modelo:caso      # congela lotes, catálogo y fechas en un JSON
```

Congelar el caso es lo que permite demostrar que un cambio del motor no
alteró ninguna salida: `npm run modelo:volcar antes.json`, el cambio, y
`npm run modelo:volcar despues.json` producen dos archivos comparables
carácter a carácter. La reestructuración en seis etapas se verificó así,
sobre 91 evaluaciones y 133 propuestas.

Lo mismo está expuesto en el backend, para que la trazabilidad viva en
el sistema y no en un documento aparte:

| Ruta | Qué devuelve |
| --- | --- |
| `GET /modelo` | La ficha del modelo: etapas, reglas, parámetros con su procedencia y lo que no hace todavía |
| `POST /modelo/traza` | Para una selección de lotes, qué hizo cada etapa y con qué cifras |

La ficha se construye de las mismas tablas que el motor usa para
decidir, no de una descripción escrita aparte: si una etapa cambia de
responsabilidad y nadie actualiza su descripción, la discrepancia
aparece en la pantalla que la muestra.

## Componente de aprendizaje automático

```bash
npm run ml:diagnostico  # por qué la versión 3 se comportaba como una regla de popularidad
npm run ml:entrenar     # construye el conjunto, elige α, entrena, evalúa y escribe el modelo
npm run ml:comparar     # opcional, Python: bosque aleatorio, gradient boosting, red neuronal
```

**Qué aprende.** Para cada pareja (lote, receta admisible) predice si
una producción real de la receta, entre el día del lote y su
vencimiento, habría absorbido al menos el 50 % del excedente. La
versión 3 predecía si la receta salía en el menú en ≤ 48 h; ese
objetivo lo resolvía casi solo la frecuencia en el menú y por eso la v3
igualaba a una regla de popularidad (diagnóstico completo en
`evidencias/2-evaluacion-modelo/ml/diagnostico-v3.txt`).

**Con qué.** Diez entradas en [0,1]: las siete características de la
etapa 3 y tres señales del histórico de producción (frecuencia,
recencia y **absorción histórica**: cuántas producciones recientes
habrían absorbido este excedente). Las señales solo miran días
anteriores al lote. La validación temporal decide qué entradas se usan;
en la versión 4.0.1 descarta la absorción histórica (coeficiente 0).

**Cómo.** Regresión logística L2 por Newton-Raphson (IRLS) en
TypeScript, sin dependencias (`dominio/src/servicios/aprendizaje/`);
scikit-learn reproduce sus coeficientes. El peso α y la inclusión de la
señal nueva se eligen por validación temporal interna (entrena
enero–marzo, valida abril).

**Evaluación.** Entrena enero–abril, prueba mayo–junio (474 lotes con
candidatas), más validación con origen móvil en cuatro cortes.

| Modelo (prueba mayo–junio, objetivo v4) | HR@1 | HR@3 | NDCG@3 | AUC | kg reapr. |
|---|---|---|---|---|---|
| Aleatorio | 0,032 | 0,075 | 0,035 | 0,471 | 3,8 |
| Modelo 2 · pesos expertos | 0,000 | 0,004 | 0,002 | 0,361 | 0,0 |
| Heurística de popularidad (sin ML) | 0,312 | 0,577 | 0,329 | 0,796 | 70,5 |
| Modelo 3 · P × valor (anterior) | 0,312 | 0,565 | 0,324 | 0,775 | 70,4 |
| **Modelo 4 · híbrido aditivo** | **0,324** | **0,597** | **0,335** | **0,817** | 67,6 |

El modelo 4 mejora de forma significativa el HR@3 frente a la v3 y a la
popularidad (bootstrap pareado) y es el más estable en la validación
con origen móvil; en kilos de la primera propuesta la diferencia con
la popularidad no es significativa. Lectura completa, limitaciones y
guion de demostración en `docs/punto-1-motor-aprendizaje.md`; cifras en
`evidencias/2-evaluacion-modelo/ml/`.

## Optimización multi-lote y multi-receta

```bash
npm run opt:experimento   # compara la optimización conjunta con el motor actual
```

Reparte todo el excedente del día entre varias recetas a la vez con
**programación lineal entera** (símplex y ramificación y acotamiento,
escritos en el dominio sin dependencias): disponibilidad de cada lote,
escala máxima de cada receta, las seis reglas sanitarias, minutos de
reproceso por área y existencias de bodega. El plan del motor actual
entra como punto de partida, de modo que el óptimo nunca es peor, y un
verificador independiente revisa cada plan.

En 181 días, con 120 min por área, aprovecha **1 280 kg (77,6 %)**
frente a 1 124 kg (68,2 %) del motor lote a lote (+14 %, bootstrap
pareado significativo). Todos los días se resuelven con óptimo
demostrado, con una mediana de 15 ms, y hay 0 violaciones en 2 922 planes.
En la interfaz: **Plan del día**. Formulación, resultados y limitaciones
en [`docs/punto-2-optimizacion.md`](docs/punto-2-optimizacion.md).

## Laboratorio del modelo

```bash
npm run lab:demo   # el recorrido del laboratorio por consola + estabilidad en los 1 577 lotes
```

Pantalla **Laboratorio**: un recorrido de siete pasos sobre un caso
real, pensado para proyectarse:
1. qué entra;
2. qué descarta cada regla sanitaria y con qué dato;
3. la matriz de características;
4. cuánto aporta a cada candidata el criterio experto y cuánto el
   componente aprendido;
5. la primera frente a la segunda, factor a factor;
6. los puntos de quiebre de cada peso y de α;
7. un simulador para mover pesos, α o las condiciones de un lote y ver
   cómo cambian el orden y las reglas.

Todo lo calcula el servidor con el mismo motor
(`dominio/src/servicios/laboratorio/`). En los 1 577 lotes, el
componente aprendido cambia la primera propuesta en el 96 % de los
casos. Detalle en
[`docs/punto-3-laboratorio.md`](docs/punto-3-laboratorio.md).

## Evaluación experimental

```bash
npm run evaluacion   # evaluación unificada → evidencias/4-analisis-resultados/evaluacion/ (informe.html, informe.txt, CSV, huella)
```

Una sola ejecución compara los cuatro contendientes en dos niveles:
- **ordenamiento por lote:** aleatorio, popularidad, absorción, motor
  experto, v3 y v4;
- **plan del día con capacidad:** los mismos métodos convertidos en
  plan, frente al motor optimizado.

Mide además:
- la sensibilidad a los pesos (uno a uno y Monte Carlo);
- la estabilidad (temporal, por remuestreo del entrenamiento y
  determinismo);
- los tiempos de respuesta, incluidos los de extremo a extremo por HTTP.

No reentrena ni escribe el modelo, y deja una huella SHA-256 de los
datos y del modelo evaluados. Resultados y lectura en
[`docs/punto-4-evaluacion.md`](docs/punto-4-evaluacion.md).

## Datos y trazabilidad

```bash
npm run datos:procedencia                  # procedencia de toda la base → evidencias/1-requerimientos/procedencia/
npm run datos:origen -- MER-20260620-03    # de dónde viene un registro y qué se le hizo
npm run datos:pruebas                      # pruebas técnicas con los 12 000 eventos sintéticos
npm run datos:retroalimentacion            # circuito de decisiones: conservación y calibración
npm run datos:probar                       # 26 pruebas de base de datos
npm run prototipo:sinteticos               # la aplicación con datos reales + sintéticos
```

Cada documento de la base dice de qué archivo y de qué línea procede,
si es documental, transformado, reconstruido, simulado o registrado, y
qué regla escrita produjo cada campo que no se copió tal cual. Los
12 000 eventos sintéticos del centro viven en `datos-sinteticos/`, se
cargan aparte y nunca entrenan ni evalúan el modelo desplegado. Detalle
en [`docs/punto-5-datos-trazabilidad.md`](docs/punto-5-datos-trazabilidad.md).

## Interfaz, unidades e indicadores

```bash
npm run interfaz:variedad   # variedad de las recomendaciones antes y después → evidencias/3-experimentacion/interfaz/
npm run interfaz:revisar    # 10 pantallas en escritorio, móvil y oscuro (requiere Playwright)
```

Las cantidades se muestran en kilogramos, gramos o libras (selector de
la barra superior) y se guardan siempre en kilogramos. El Panel muestra
el aprovechamiento, el desperdicio evitado y la aceptación de las
recomendaciones a partir de las decisiones registradas. Las
recomendaciones ofrecen recetas de categorías distintas cuando cuesta
como máximo 2 puntos de aptitud: de 208 recetas, las que llegan al top 3
pasan de 77 a 91 sin perder acierto. Detalle en
[`docs/punto-6-interfaz.md`](docs/punto-6-interfaz.md).

Cada recomendación muestra la **imagen del plato**, guardada en MongoDB
(colección `imagenes`). Las tarjetas entran una tras otra y la imagen se
descubre despacio. Hoy hay 80 imágenes para 93 recetas; se añaden más en
[`datos/imagenes/`](datos/imagenes/LEEME.md) y entran en la base con
`npm run importar -- ./datos`. Una receta sin imagen muestra una carátula
de color.

## Despliegue y seguridad

```bash
npm run seguridad:probar                    # 69 pruebas del control de acceso
npm run vercel:probar                       # ensayo local del despliegue en Vercel (36 comprobaciones)
npm run despliegue:verificar -- https://…   # certifica la dirección publicada
npm run usuarios -- listar                  # cuentas de la base de MONGODB_URI
```

Sesión con token firmado (HS256) en cookie HttpOnly, caducidad de 8 h,
cierre de sesión con efecto inmediato y atribuciones comprobadas en el
servidor, incluido que los costos no lleguen a quien no debe verlos.

Se publica en **Vercel + MongoDB Atlas** con HTTPS y, si se quiere,
dominio propio. La interfaz se sirve como archivos estáticos y la API
como una función Node que ejecuta la misma aplicación Express, en la
misma dirección. Guía paso a paso en [`DESPLIEGUE.md`](DESPLIEGUE.md);
detalle en
[`docs/punto-7-despliegue-seguridad.md`](docs/punto-7-despliegue-seguridad.md).

## Validación con usuarios y cierre académico

```bash
npm run validacion:probar       # 32 comprobaciones: estadística, lectura, circuito de la sesión y análisis
npm run validacion:formulario   # validacion/cuestionario.html (imprimible) y la plantilla de respuestas
npm run validacion:exportar     # decisiones y valoraciones de las sesiones → validacion/decisiones.csv
npm run validacion:analizar -- validacion/respuestas.csv   # análisis completo → evidencias/4-analisis-resultados/validacion/
```

Cuestionario de 24 ítems en 8 dimensiones. El análisis da:
- media, IC 95 % y alfa de Cronbach por dimensión;
- comparación entre perfiles con Kruskal–Wallis;
- los ítems de control;
- el contraste del cuestionario con lo que cada participante hizo en la
  aplicación;
- un borrador del párrafo de resultados.

El prototipo local conserva ya las decisiones entre reinicios. La tabla
de correspondencia entre el artículo y el código, y las limitaciones
reales, están en
[`docs/punto-9-validacion-cierre.md`](docs/punto-9-validacion-cierre.md).

## Pruebas, algoritmo y evidencias

```bash
npm run pruebas:casos-uso     # los 13 casos de uso, contra la base
npm run pruebas:api           # las 27 rutas HTTP, cobertura de rutas 100 %
npm run pruebas:cobertura     # cobertura de código de cinco baterías (97,8 % de líneas)
npm run pruebas:integracion   # interfaz ⇄ servidor ⇄ modelo ⇄ base, con navegador real
npm run evidencias:indice     # evidencias organizadas por fase metodológica
```

La descripción formal del algoritmo está en
[`docs/algoritmo.md`](docs/algoritmo.md) y los diagramas de arquitectura
en [`docs/arquitectura.md`](docs/arquitectura.md). Las evidencias se
organizan por las cuatro fases de la metodología: índice en
[`evidencias/LEEME.md`](evidencias/LEEME.md). Detalle en
[`docs/punto-8-pruebas-documentacion.md`](docs/punto-8-pruebas-documentacion.md).

## Verificar la arquitectura

```bash
npm run verificar
```

Comprueba que el dominio no importe paquetes externos ni frameworks, y que
las capas de backend y frontend apunten hacia adentro. Está enganchado al
`build`, de modo que romper la arquitectura rompe la compilación.
