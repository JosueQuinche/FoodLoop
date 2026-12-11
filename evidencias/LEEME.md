# Evidencias de FoodLoop, por fase metodológica

Generado por `npm run evidencias:indice` a partir de `herramientas/evidencias.mjs`.
Cada evidencia se regenera con el comando indicado; `npm run verificar:entrega` las
regenera todas y comprueba su resultado.

```
evidencias/
  1-requerimientos        Fase 1 · Definición y validación de requerimientos
  2-evaluacion-modelo     Fase 2 · Evaluación del modelo
  3-experimentacion       Fase 3 · Experimentación
  4-analisis-resultados   Fase 4 · Análisis de resultados
  resumen.json            métricas de las cuatro fases en un solo archivo
  verificacion-entrega.txt  resultado de npm run verificar:entrega
```

## Fase 1 · Definición y validación de requerimientos

Comprobar, ejecutando el sistema, que cumple lo que se le pidió: requerimientos funcionales y no funcionales, casos de uso, interfaz de programación, procedencia de los datos y control de acceso.

| Evidencia | Punto | Qué demuestra | Cómo se regenera |
|---|---|---|---|
| [`1-requerimientos/fase1.txt`](1-requerimientos/fase1.txt) | Base | 16 requerimientos (funcionales y no funcionales) verificados contra la base | `npm run evidencias` |
| [`1-requerimientos/pruebas/casos-uso.txt`](1-requerimientos/pruebas/casos-uso.txt) | Punto 8 | Los 13 casos de uso del dominio, caminos correctos y de error | `npm run pruebas:casos-uso` |
| [`1-requerimientos/pruebas/api.txt`](1-requerimientos/pruebas/api.txt) | Punto 8 | Todas las rutas de la API: estados, validación, errores y cobertura de rutas | `npm run pruebas:api` |
| [`1-requerimientos/pruebas/cobertura.txt`](1-requerimientos/pruebas/cobertura.txt) | Punto 8 | Cobertura de código de los casos de uso y del adaptador HTTP | `npm run pruebas:cobertura` |
| [`1-requerimientos/procedencia/procedencia.txt`](1-requerimientos/procedencia/procedencia.txt) | Punto 5 | Procedencia de cada registro de la base, por conjunto, clase y regla | `npm run datos:procedencia` |
| [`1-requerimientos/procedencia/procedencia-registros.csv`](1-requerimientos/procedencia/procedencia-registros.csv) | Punto 5 | Una fila por registro: archivo, línea, clase y reglas | `npm run datos:procedencia` |
| [`1-requerimientos/seguridad/pruebas.txt`](1-requerimientos/seguridad/pruebas.txt) | Punto 7 | Control de acceso: sesión firmada, atribuciones, costos, HTTPS | `npm run seguridad:probar` |
| [`1-requerimientos/seguridad/ensayo-https-local.txt`](1-requerimientos/seguridad/ensayo-https-local.txt) | Punto 7 | Ensayo de producción con HTTPS real detrás de un proxy TLS | `(ensayo manual, ver el archivo)` |
| [`1-requerimientos/seguridad/vercel.txt`](1-requerimientos/seguridad/vercel.txt) | Punto 7 | Ensayo local del despliegue en Vercel: rutas, cabeceras, sesión y 503 ante configuraciones inseguras | `npm run vercel:probar` |
| `1-requerimientos/seguridad/despliegue.txt` *(se genera al ejecutar el comando; opcional)* | Punto 7 | Dirección publicada: certificado, HTTPS y acceso controlado | `npm run despliegue:verificar -- <url>` |

Carpetas: `1-requerimientos\procedencia/`, `1-requerimientos\pruebas/`, `1-requerimientos\seguridad/`.

## Fase 2 · Evaluación del modelo

Evaluar el modelo construido sobre los datos del centro: inocuidad, cobertura, determinismo, monotonía y sensibilidad, y el entrenamiento y diagnóstico del componente aprendido.

| Evidencia | Punto | Qué demuestra | Cómo se regenera |
|---|---|---|---|
| [`2-evaluacion-modelo/fase2.txt`](2-evaluacion-modelo/fase2.txt) | Base | Inocuidad, cobertura, determinismo, monotonía y sensibilidad del modelo | `npm run evidencias` |
| [`2-evaluacion-modelo/ml/diagnostico-v3.txt`](2-evaluacion-modelo/ml/diagnostico-v3.txt) | Punto 1 | Por qué la v3 se comportaba como la popularidad | `npm run ml:diagnostico` |
| [`2-evaluacion-modelo/ml/entrenamiento.txt`](2-evaluacion-modelo/ml/entrenamiento.txt) | Punto 1 | Entrenamiento del modelo v4, selección de α y comparación | `npm run ml:entrenar` |

Carpetas: `2-evaluacion-modelo\ml/`.

## Fase 3 · Experimentación

Ejecutar el prototipo integrado y los experimentos: recorrido de las sesiones con usuarios, funcionamiento integrado de interfaz, servidor, modelo y base, optimización multi-lote, laboratorio de explicabilidad, variedad de las propuestas y pruebas con datos sintéticos.

| Evidencia | Punto | Qué demuestra | Cómo se regenera |
|---|---|---|---|
| [`3-experimentacion/fase3.txt`](3-experimentacion/fase3.txt) | Base | Recorrido del prototipo integrado y demostración XAI | `npm run evidencias` |
| [`3-experimentacion/integracion/integracion.txt`](3-experimentacion/integracion/integracion.txt) | Punto 8 | Funcionamiento integrado: interfaz, servidor, modelo y base, contrastados entre sí | `npm run pruebas:integracion` |
| [`3-experimentacion/optimizacion/experimento.txt`](3-experimentacion/optimizacion/experimento.txt) | Punto 2 | Optimización multi-lote frente al motor lote a lote | `npm run opt:experimento` |
| [`3-experimentacion/laboratorio/demo.txt`](3-experimentacion/laboratorio/demo.txt) | Punto 3 | Laboratorio de explicabilidad y estudio de estabilidad | `npm run lab:demo` |
| [`3-experimentacion/interfaz/variedad.txt`](3-experimentacion/interfaz/variedad.txt) | Punto 6 | Variedad de las recomendaciones antes y después | `npm run interfaz:variedad` |
| [`3-experimentacion/interfaz/revision.txt`](3-experimentacion/interfaz/revision.txt) | Punto 6 | Revisión automática de las 10 pantallas | `npm run interfaz:revisar` |
| [`3-experimentacion/sinteticos/sinteticos.txt`](3-experimentacion/sinteticos/sinteticos.txt) | Punto 5 | Pruebas técnicas con los 12 000 eventos sintéticos | `npm run datos:pruebas` |

Carpetas: `3-experimentacion\integracion/`, `3-experimentacion\optimizacion/`, `3-experimentacion\laboratorio/`, `3-experimentacion\interfaz/`, `3-experimentacion\sinteticos/`.

## Fase 4 · Análisis de resultados

Reunir y comparar los resultados: indicadores de operación, modelo y explicabilidad, evaluación unificada de los contendientes, circuito de decisiones para la calibración y evaluación con usuarios.

| Evidencia | Punto | Qué demuestra | Cómo se regenera |
|---|---|---|---|
| [`4-analisis-resultados/fase4.txt`](4-analisis-resultados/fase4.txt) | Base | Indicadores de operación, modelo y explicabilidad | `npm run evidencias` |
| [`4-analisis-resultados/evaluacion/informe.txt`](4-analisis-resultados/evaluacion/informe.txt) | Punto 4 | Evaluación unificada: contendientes, sensibilidad, estabilidad y tiempos | `npm run evaluacion` |
| [`4-analisis-resultados/evaluacion/informe.html`](4-analisis-resultados/evaluacion/informe.html) | Punto 4 | Informe visual de la evaluación (se abre con el navegador) | `npm run evaluacion` |
| [`4-analisis-resultados/retroalimentacion/retroalimentacion.txt`](4-analisis-resultados/retroalimentacion/retroalimentacion.txt) | Punto 5 | Circuito de decisiones: conservación y calibración | `npm run datos:retroalimentacion` |
| [`4-analisis-resultados/validacion-ejemplo/pruebas.txt`](4-analisis-resultados/validacion-ejemplo/pruebas.txt) | Punto 9 | Elementos técnicos de la validación con usuarios: estadística, lectura, circuito de la sesión y análisis | `npm run validacion:probar` |
| [`4-analisis-resultados/validacion-ejemplo/informe.txt`](4-analisis-resultados/validacion-ejemplo/informe.txt) | Punto 9 | Ejemplo del análisis con datos SIMULADOS (no son resultados) | `npm run validacion:probar` |
| `4-analisis-resultados/validacion/informe.txt` *(se genera al ejecutar el comando; opcional)* | Punto 9 | Resultados de la evaluación con usuarios (tras las sesiones) | `npm run validacion:analizar -- validacion/respuestas.csv` |

Carpetas: `4-analisis-resultados\evaluacion/`, `4-analisis-resultados\retroalimentacion/`, `4-analisis-resultados\validacion/`, `4-analisis-resultados\validacion-ejemplo/`.
