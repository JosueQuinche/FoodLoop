# Punto 8 · Pruebas y documentación

Entrega técnica del Punto 8 de la propuesta de alcance: **las pruebas
técnicas esenciales que el proyecto no tenía, la comprobación automática
del funcionamiento integrado, la documentación del algoritmo con sus
diagramas y la organización de las evidencias por fase metodológica.**

```bash
npm run pruebas:casos-uso     # los 13 casos de uso, ≈ 10 s
npm run pruebas:api           # las 27 rutas HTTP, ≈ 15 s
npm run pruebas:cobertura     # cobertura de código de cinco baterías, ≈ 30 s
npm run pruebas:integracion   # interfaz ⇄ servidor ⇄ modelo ⇄ base, ≈ 40 s (Playwright)
npm run evidencias:indice     # índice de evidencias por fase y comprobación
npm run docs:diagramas        # diagramas de arquitectura a SVG y PNG (Playwright)
npm run verificar:entrega     # todo, de una vez
```

---

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Ya existía: comprobaciones del motor, aislamiento de la arquitectura y las cuatro fases | Se conservan y crecieron: 140 comprobaciones del motor (eran 60), regla de dependencias sobre 60 archivos (eran 37; 60 con el adaptador de Vercel) | `modelo:probar`, `verificar`, `evidencias` |
| **Se mejora:** evidencias estructuradas por fase metodológica | Hecho: cuatro carpetas, una por fase, con índice generado y comprobado | §2 |
| **Nuevo:** cobertura de los casos de uso | 13 de 13 casos de uso, 72 comprobaciones; cobertura de líneas 99,9 % | §3 |
| **Nuevo:** cobertura de la interfaz de programación | 27 de 27 rutas, 50 comprobaciones, 126 peticiones malformadas sin un solo 500 | §4 |
| **Nuevo:** verificación del funcionamiento integrado interfaz–servidor–modelo–base | 25 comprobaciones con navegador real, cada una contrastada por otro camino | §5 |
| **Nuevo:** documentación del algoritmo con diagramas y descripción formal | [`algoritmo.md`](algoritmo.md) y [`arquitectura.md`](arquitectura.md), seis diagramas | §6 |

**Criterio de cierre:** «existe una comprobación automática del
funcionamiento integrado, y la documentación del algoritmo y las
evidencias quedan organizadas por fase». Se cumple:
`npm run pruebas:integracion` y `npm run evidencias:indice` forman parte
de `npm run verificar:entrega`.

---

## 2. Evidencias por fase metodológica

```
evidencias/
  LEEME.md                    índice generado: qué demuestra cada archivo y cómo se regenera
  indice.json
  1-requerimientos/           Fase 1 · Definición y validación de requerimientos
    fase1.txt|json            16 requerimientos verificados contra la base
    pruebas/                  casos de uso, API y cobertura (Punto 8)
    procedencia/              procedencia de cada registro (Punto 5)
    seguridad/                control de acceso y despliegue (Punto 7)
  2-evaluacion-modelo/        Fase 2 · Evaluación del modelo
    fase2.txt|json            inocuidad, cobertura, determinismo, monotonía, sensibilidad
    ml/                       diagnóstico de la v3 y entrenamiento de la v4 (Punto 1)
  3-experimentacion/          Fase 3 · Experimentación
    fase3.txt|json            recorrido del prototipo y demostración XAI
    integracion/              funcionamiento integrado (Punto 8)
    optimizacion/             optimización multi-lote (Punto 2)
    laboratorio/              laboratorio de explicabilidad (Punto 3)
    interfaz/                 variedad y revisión de pantallas (Punto 6)
    sinteticos/               pruebas con los 12 000 eventos (Punto 5)
  4-analisis-resultados/      Fase 4 · Análisis de resultados
    fase4.txt|json            indicadores de operación, modelo y explicabilidad
    evaluacion/               evaluación unificada e informe HTML (Punto 4)
    retroalimentacion/        circuito de decisiones y calibración (Punto 5)
  resumen.json · verificacion-entrega.txt
```

- La estructura vive en un solo sitio (`herramientas/evidencias.mjs`):
  cada herramienta escribe en la carpeta de su fase y el índice se
  genera de la misma tabla.
- `npm run evidencias:indice` falla si falta una evidencia obligatoria o
  si queda algo en `evidencias/` fuera de las cuatro fases.
- Las salidas de las cuatro fases (`faseN.txt|json`) pasan a
  versionarse; antes se regeneraban pero no quedaban en el repositorio.
- Los archivos se movieron con `git mv`: su historia se conserva.

---

## 3. Pruebas de los casos de uso (`npm run pruebas:casos-uso`)

Los 13 casos de uso de `dominio/src/aplicacion`, con los adaptadores
reales sobre la base en memoria cargada con los datos del centro. De
cada uno se prueba el camino correcto, **contrastado con la base**, y
cada error de dominio que declara. La prueba termina comprobando, a
partir de lo que exporta el módulo, que ningún caso de uso quede sin
probar.

| Caso de uso | Qué se comprueba (resumen) |
|---|---|
| ConsultarOperacion | lotes hasta el instante del reloj, kg disponibles = suma de vigentes, riesgo < 24 h |
| ObtenerRecomendaciones | 1–3 propuestas ordenadas, guardadas con su id, idénticas al motor ejecutado aparte; selección vacía o lote inexistente |
| InspeccionarModelo | ficha con 6 etapas y 6 reglas; la traza no se guarda |
| RegistrarDecision | atribución por perfil, una sola decisión, acción inválida, no autorizable, inexistente |
| ConsultarPermisos | matriz del dominio para los 4 perfiles |
| ConsultarMaestros | catálogos = base |
| RegistrarMerma | documento con procedencia «registrado», vida útil por ingrediente, dictamen anulado por defecto o temperatura, 8 entradas inválidas, perfil sin atribución, ningún rechazo deja documento |
| RegistrarFeedback | valoración atribuida, valoración inválida, recomendación inexistente |
| ConsultarEstadisticas | aprovechado = kg aprobados, aceptación = aprobadas/decididas, comprendidas = claras/valoraciones |
| IniciarSesion | correcta (sin distinguir mayúsculas), errónea, inexistente con el mismo error, vacía, inactiva |
| RegistrarUsuario | hash bcrypt, duplicado, correo, nombre, contraseña, perfil |
| PlanificarDia | 0 violaciones, nunca peor que lote a lote, capacidad respetada |
| LaboratorioModelo | caso de demostración, análisis, escenario simulado sin tocar el modelo, errores |

**72 comprobaciones, todas pasan.**

---

## 4. Pruebas de la API (`npm run pruebas:api`)

La aplicación HTTP que se despliega (`crearApp`), llamada por HTTP como
la llama la interfaz.

- **Cobertura de rutas medida, no declarada.** Las rutas se leen de la
  propia aplicación Express; cada petición de la prueba se anota contra
  ellas, y la prueba falla si alguna ruta no se ejercitó. Resultado:
  **27 de 27 (100 %)**.
- **Contenido contra la base**: lotes pendientes, decisiones con su
  autor, histórico, estadísticas tras aprobar, procedencia por archivo y
  fila.
- **Contrato de error**: todo error es JSON con `error` y `codigo`, con
  el estado HTTP que corresponde (400, 401, 403, 404, 409, 413, 415).
- **Robustez**: 18 cuerpos malformados (listas que no son listas,
  identificadores negativos o decimales, `null`, texto…) contra cada una
  de las 7 rutas POST: **126 peticiones, ningún 500**.
- **Imágenes de las recetas** (`GET /api/imagenes/:id`): cada receta con
  imagen apunta a una imagen guardada en la base; se sirve con su tipo,
  su tamaño exacto y caché privada inmutable; un identificador
  inexistente o con caracteres de ruta responde 404.

**50 comprobaciones, todas pasan.**

---

## 5. Funcionamiento integrado (`npm run pruebas:integracion`)

Un solo proceso con las cuatro capas reales: la base en memoria con los
datos del centro, la aplicación HTTP sirviendo la **interfaz compilada**
(la que se publica) y Chromium guiado por Playwright. Cada acción se
hace en la pantalla, como un usuario, y su efecto se comprueba **por
otro camino**:

| Paso | En pantalla | Se contrasta con |
|---|---|---|
| Acceso | formulario de inicio de sesión | la sesión registrada en la base y el `jti` del token de la cookie |
| Panel | merma disponible, lotes sin decisión | sumas calculadas sobre la base |
| Registro | formulario de merma (2,4 kg de zanahoria, crudo, 4 °C) | el documento en la base: cantidad, estado, vida útil por ingrediente, procedencia |
| Recomendación | las tarjetas (receta y aptitud) | **el motor ejecutado aparte** sobre los mismos datos **y** las propuestas que el servidor guardó |
| Imágenes | la imagen de cada tarjeta, tras la entrada lenta | la referencia `imagen.mini` de la receta en la base: misma imagen, descargada y visible |
| Explicación | las contribuciones de cada factor | los factores guardados, y que sumen la aptitud |
| Valoración y decisión | «Sí, la entiendo», «Aprobar» | la valoración y la decisión en la base, con la cuenta y el perfil |
| Indicadores | aceptación y desperdicio evitado | kg aprobados en la base |
| Unidades | gramos | base × 1000 |
| Perfiles | importes visibles o no | ninguna respuesta de red al chef lleva importes; producción sí los ve |
| Cierre | «Cerrar sesión» | la sesión revocada en la base |

**25 comprobaciones, todas pasan**, sin errores de JavaScript. Capturas
en `evidencias/3-experimentacion/integracion/capturas/`.

---

## 6. Documentación del algoritmo

- [`algoritmo.md`](algoritmo.md) — descripción formal: notación, las
  seis reglas como predicados, las siete características y tres señales
  con sus fórmulas, la puntuación (criterio experto + regresión
  logística + combinación aditiva con α), el ordenamiento con
  diversidad, la identidad de la explicación, el entrenamiento, la
  formulación entera mixta del plan del día, el pseudocódigo completo,
  las propiedades garantizadas con la prueba que las comprueba y la
  complejidad. Cada constante tiene el valor desplegado y cada fórmula,
  su archivo.
- [`arquitectura.md`](arquitectura.md) — seis diagramas: arquitectura
  hexagonal, despliegue, tubería E1–E6, secuencia de una recomendación,
  modelo de datos y plan del día. Fuente Mermaid en
  `docs/diagramas/*.mmd`; imágenes `.svg` y `.png` para el artículo.

---

## 7. Cobertura de código (`npm run pruebas:cobertura`)

Cobertura nativa de V8 (c8, que lee los mapas de fuente de TypeScript)
de cinco baterías juntas: `modelo:probar`, `pruebas:casos-uso`,
`pruebas:api`, `seguridad:probar` y `datos:probar`. Cuenta también los
archivos que ninguna prueba carga.

| Área | Líneas | Ramas | Umbral |
|---|---|---|---|
| Casos de uso | 99,9 % | 95,3 % | ≥ 95 % |
| Motor de recomendación (E1–E6) | 99,3 % | 89,7 % | ≥ 90 % |
| Aprendizaje, optimización y laboratorio | 96,6 % | 81,8 % | ≥ 85 % |
| Política de acceso y unidades | 95,6 % | 92,2 % | ≥ 90 % |
| API HTTP | 99,3 % | 88,7 % | ≥ 90 % |
| Seguridad | 99,5 % | 80,9 % | ≥ 90 % |
| Repositorios MongoDB | 92,3 % | 85,0 % | ≥ 80 % |
| **Total (36 archivos)** | **97,8 %** | | |

El archivo menos cubierto es `aprendizaje/metricas.ts` (74 %): sus
funciones de evaluación las usan las herramientas de entrenamiento, no
la aplicación. Las cifras exactas de cada ejecución quedan en
`evidencias/1-requerimientos/pruebas/cobertura.txt`.

---

## 8. Defectos que encontraron las pruebas nuevas, y su corrección

Las pruebas no se escribieron para confirmar lo que ya funcionaba: cinco
defectos reales salieron al hacerlas, y se corrigieron.

| Defecto | Cómo se encontró | Corrección |
|---|---|---|
| Registrar una merma con cantidad «abc» respondía **201** y guardaba un lote **sin cantidad** (`NaN <= 0` es falso) | pruebas de la API | validación completa en `RegistrarMermaUC`: cantidad, temperatura, estado, causa, servicio |
| Estado o causa fuera de la lista, o `loteIds` que no era una lista, respondían **500** | pruebas de la API (robustez) | 400 con su código (`ESTADO_INVALIDO`, `CAUSA_INVALIDA`, `ID_INVALIDO`…) |
| Un servicio inexistente se aceptaba | pruebas de los casos de uso | `SERVICIO_NO_ENCONTRADO` |
| Decisión, valoración o perfil con valores fuera de la lista llegaban a la base | pruebas de los casos de uso | `ACCION_INVALIDA`, `CLARIDAD_INVALIDA`, `ROL_INVALIDO` |
| **En la revisión histórica, el Panel contaba como disponibles los lotes registrados después del instante**: 85,2 kg frente a los 24,1 kg del Plan del día sobre los mismos datos | prueba integrada (pantalla ≠ base) | Panel, estadísticas y sugerencias cuentan solo lo registrado hasta el instante del reloj |
| Relacionado y más importante: **el inventario de bodega contaba lotes registrados después del instante** al evaluar con un reloj pasado, de modo que el factor de cobertura veía ingredientes que llegarían más tarde | al buscar la causa del anterior | `inventarioDisponible(t)` excluye lo registrado después de `t` |
| El aviso «Vence en N horas» del registro usaba el reloj del navegador (horas negativas en la revisión histórica) | revisión del flujo de registro | se calcula desde el registro del lote |

**Efecto en los resultados.** La corrección del inventario cambia
ligeramente las cifras de los experimentos que evalúan con un reloj
pasado, y se han actualizado sus documentos. Las conclusiones no cambian:

| Cifra | Antes | Ahora |
|---|---|---|
| Punto 2 · optimización frente a lote a lote (kg / ponderado) | +14,2 % / +12,0 % | **+13,9 % / +11,8 %** |
| Punto 2 · optimización, % de la merma (181 días) | 77,7 % | **77,6 %** |
| Punto 4 · motor optimizado, % de la merma (prueba) | 77,2 % | **77,1 %** |
| Punto 4 · motor experto, kg verificables (prueba) | 0,6 | **1,1** |
| Punto 3 · cuota del componente aprendido en la aptitud | 72,3 % | **72,6 %** |
| Punto 5 · recetas con la aceptación ajustada por las decisiones simuladas | 16 | **17** |

Las métricas de ordenamiento (HR@k, NDCG, AUC) y el entrenamiento no
cambian: se calculan con el inventario de economato, sin lotes.

---

## 9. Limitaciones

- Las pruebas usan la base en memoria (mingo) con los mismos
  validadores `$jsonSchema` e índices únicos que MongoDB, no un servidor
  MongoDB real: este entorno no tiene MongoDB. La compatibilidad con
  Atlas la comprueba `npm run despliegue:verificar` sobre la dirección
  publicada.
- La prueba integrada y los diagramas necesitan Playwright con
  Chromium; sin él, `verificar:entrega` los marca como omitidos.
- La cobertura de ramas del motor (89,7 %) queda justo bajo el 90 %:
  son ramas de mensajes de explicación para combinaciones poco
  frecuentes (más de un ingrediente de bodega, holguras intermedias).
