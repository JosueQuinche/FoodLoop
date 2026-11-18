# Cómo verificar la entrega (Puntos 1 a 8)

Guía para comprobar, en cualquier computadora, que todo lo entregado
funciona y que las cifras se reproducen. No hace falta MongoDB: los
datos del centro se cargan en memoria.

## Requisitos

- **Node.js 20 o superior** (nodejs.org, versión LTS). Comprobar con
  `node -v`.
- Python 3 **no** es necesario para verificar. Solo lo usan los comandos
  opcionales `npm run ml:comparar` y los convertidores de los libros de
  Excel (`datos:convertir`, `datos:sinteticos`); sus CSV ya están en el
  proyecto.
- **Playwright con Chromium**, solo para la revisión automática de la
  interfaz (Punto 6): `npm i -D playwright && npx playwright install
  chromium`. Sin él, ese paso aparece como omitido y el resto se
  verifica igual.

## Preparación (una sola vez)

```bash
cd FoodLoop
npm install
```

## Verificación completa con un solo comando

```bash
npm run verificar:entrega
```

Tarda unos 13 minutos. Ejecuta todo lo de abajo y termina así:

```
  20 de 21 verificaciones correctas · 1 omitida · … s
  ✓ Punto 1 verificado
  ✓ Punto 2 verificado
  ✓ Punto 3 verificado
  ✓ Punto 4 verificado
  ✓ Punto 5 verificado
  ✓ Punto 6 verificado
  ◐ Punto 7 verificado salvo: dirección publicada (omitido)
  ✓ Punto 8 verificado
```

El paso de la dirección publicada se ejecuta definiendo antes
`FOODLOOP_URL=https://…onrender.com` (y, para probar el ciclo de sesión,
`VERIFICAR_CORREO` y `VERIFICAR_CLAVE`); entonces termina en
`21 de 21` y `✓ Punto 7 verificado`.

El resultado queda guardado en `evidencias/verificacion-entrega.txt`.

## Verificación paso a paso

Cada comando puede ejecutarse por separado. Al lado, lo que debe verse.

| Qué se verifica | Comando | Resultado esperado |
|---|---|---|
| Arquitectura limpia | `npm run verificar` | «Regla de dependencias respetada en 59 archivos» |
| Pruebas automáticas | `npm run modelo:probar` | «140 comprobaciones · 13 grupos · todas pasan» |
| Compilación | `npm run build` | «✓ built in …» sin errores |
| Las cuatro fases metodológicas | `npm run evidencias` | «Pasos superados: 10 de 10» y «Violaciones de restricción 0» en `evidencias/*/fase*.txt` |
| **Punto 1** · Diagnóstico de la v3 | `npm run ml:diagnostico` | La v3 coincide con la popularidad en el 81,2 % de los lotes; ρ = −0,40 frente al criterio experto |
| **Punto 1** · Modelo v4 | `npm run evaluacion` (sección D3) | «reproduce los desplegados: sí» |
| **Punto 2** · Optimización | `npm run opt:experimento` | «estados: optimo 181», «Planes verificados: 2922 · violaciones: 0», +13,9 % de kg frente al motor actual |
| **Punto 3** · Laboratorio | `npm run lab:demo` | «coincide … en 1395 de 1395 lotes»; el aprendizaje cambia la decisión en el 96,0 % de los lotes |
| **Punto 4** · Evaluación | `npm run evaluacion` | «1267 planes, 0 violaciones»; optimizado 77,1 % de la merma (prueba); determinismo 60/60 y 10/10 |
| **Punto 5** · Datos | `npm run datos:probar` | «26 comprobaciones · 5 grupos · todas pasan» |
| **Punto 5** · Procedencia | `npm run datos:procedencia` | «Procedencia verificada: 6 de 6 comprobaciones · 16123 registros» |
| **Punto 5** · De dónde viene un dato | `npm run datos:origen -- MER-20260620-03` | archivo `datos/mermas.csv`, línea 924, y las cuatro reglas que lo transformaron |
| **Punto 5** · Sintéticos | `npm run datos:pruebas` | «0 de 12000» autorizables sin dictamen; «35931 propuestas y 0 violaciones» |
| **Punto 5** · Decisiones | `npm run datos:retroalimentacion` | «Circuito verificado: 13 de 13 comprobaciones» |
| **Punto 6** · Variedad | `npm run interfaz:variedad` | «Recetas distintas en el top 3 77 → 91»; margen «2 puntos (coincide con el de la aplicación)» |
| **Punto 6** · Interfaz y unidades | `npm run interfaz:revisar` | «42 comprobaciones · todas pasan · interfaz revisada» |
| **Punto 7** · Control de acceso | `npm run seguridad:probar` | «69 comprobaciones · 14 grupos · todas pasan» |
| **Punto 7** · Dirección publicada | `npm run despliegue:verificar -- https://…` | «todas pasan · despliegue verificado» |
| **Punto 8** · Casos de uso | `npm run pruebas:casos-uso` | «72 comprobaciones · 14 grupos · todas pasan · 13 casos de uso» |
| **Punto 8** · API | `npm run pruebas:api` | «26 de 26 rutas (100 %)»; «47 comprobaciones … todas pasan» |
| **Punto 8** · Cobertura | `npm run pruebas:cobertura` | «Cobertura por encima del umbral en las 7 áreas»; total ≈ 97,8 % de líneas |
| **Punto 8** · Funcionamiento integrado | `npm run pruebas:integracion` | «24 comprobaciones · 9 grupos · todas pasan» |
| **Punto 8** · Evidencias por fase | `npm run evidencias:indice` | «Evidencias organizadas por fase» |

## Ver la aplicación funcionando

```bash
npm run prototipo
```

Abrir `http://localhost:5173` y entrar con
`m.calderon@cateringandes.ec` / `foodloop2026`. Pantallas que hay que
recorrer:

| Pantalla | Qué demuestra |
|---|---|
| **Panel → Analizar → ¿Por qué?** | Punto 1: los 8 factores (7 expertos + afinidad aprendida) suman la aptitud |
| **Plan del día** | Punto 2: reparto óptimo del excedente, «Óptimo demostrado» y 0 violaciones |
| **Laboratorio** | Punto 3: recorrido en 7 pasos y simulador (por ejemplo, α = 0 o vida útil de 1,5 h) |
| **Procedencia** | Punto 5: recuento por conjunto y clase, y consulta del origen de cualquier código |
| **Panel** | Punto 6: indicadores de aprovechamiento, desperdicio evitado y aceptación (aprobar una recomendación y volver al Panel para verlos cambiar) |
| **Unidad** (barra superior) | Punto 6: kg, g y lb en todas las pantallas y en el registro de merma |
| **Cerrar sesión y volver a entrar** | Punto 7: la sesión sobrevive a recargar la página y se cierra de verdad; con `k.jimenez@…` (analista) no aparece «Registrar merma» |
| **Recomendaciones → Ver receta** | Punto 6: categoría, «La receta en el centro» y puntos de control sanitario; propuestas de categorías distintas |

Para ver también los 12 000 eventos sintéticos (marcados «simulado» en el
panel): `npm run prototipo:sinteticos`.

Para cerrar: `Ctrl + C` en la terminal.

## Informes para revisar sin ejecutar nada

| Archivo | Contenido |
|---|---|
| `evidencias/4-analisis-resultados/evaluacion/informe.html` | Informe visual de la evaluación (se abre con el navegador) |
| `evidencias/2-evaluacion-modelo/ml/entrenamiento.txt` | Entrenamiento y comparación del modelo v4 |
| `evidencias/2-evaluacion-modelo/ml/diagnostico-v3.txt` | Por qué la v3 se comportaba como popularidad |
| `evidencias/3-experimentacion/optimizacion/experimento.txt` | Experimento de la optimización |
| `evidencias/3-experimentacion/laboratorio/demo.txt` | Recorrido del laboratorio y estudio de estabilidad |
| `evidencias/1-requerimientos/procedencia/procedencia.txt` | Procedencia de toda la base, por conjunto, clase y regla |
| `evidencias/1-requerimientos/procedencia/procedencia-registros.csv` | Una fila por registro: archivo, línea, clase y reglas |
| `evidencias/3-experimentacion/sinteticos/sinteticos.txt` | Pruebas con los 12 000 eventos sintéticos |
| `evidencias/4-analisis-resultados/retroalimentacion/retroalimentacion.txt` | Circuito de decisiones y calibración |
| `evidencias/3-experimentacion/interfaz/variedad.txt` | Variedad de las recomendaciones antes y después |
| `evidencias/3-experimentacion/interfaz/revision.txt` | Revisión automática de las 10 pantallas |
| `evidencias/1-requerimientos/seguridad/pruebas.txt` | Pruebas de seguridad del control de acceso |
| `evidencias/LEEME.md` | Índice de todas las evidencias, por fase metodológica |
| `docs/algoritmo.md` · `docs/arquitectura.md` | Descripción formal del algoritmo y diagramas de arquitectura |
| `docs/punto-1-…` a `docs/punto-8-…` | Explicación técnica de cada punto |
| `DESPLIEGUE.md` | Publicación en Render + Atlas, paso a paso |

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| `node: command not found` o versión menor que 20 | Instalar Node.js LTS |
| `Cannot find module …` | Ejecutar `npm install` dentro de la carpeta `FoodLoop` |
| `EADDRINUSE :3001` o `:5173` | Cerrar la otra instancia del prototipo |
| Los tiempos (ms) no coinciden con los documentados | Es normal: dependen de la máquina. Las demás cifras deben coincidir |

Las cifras de tiempo cambian de una máquina a otra. **Todas las demás
deben salir idénticas**, porque los procesos aleatorios usan semillas
fijas. `evidencias/4-analisis-resultados/evaluacion/huella.json` registra la huella SHA-256 de
los datos y del modelo evaluados.
