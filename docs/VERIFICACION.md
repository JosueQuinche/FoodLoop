# Cómo verificar la entrega (Puntos 1 a 4)

Guía para comprobar, en cualquier computadora, que todo lo entregado
funciona y que las cifras se reproducen. No hace falta MongoDB: los
datos del centro se cargan en memoria.

## Requisitos

- **Node.js 20 o superior** (nodejs.org, versión LTS). Comprobar con
  `node -v`.
- Python 3 **no** es necesario para verificar. Solo lo usa el comando
  opcional `npm run ml:comparar`.

## Preparación (una sola vez)

```bash
cd FoodLoop
npm install
```

## Verificación completa con un solo comando

```bash
npm run verificar:entrega
```

Tarda unos 5 minutos. Ejecuta todo lo de abajo y termina así:

```
  8 de 8 verificaciones correctas · 269 s
  ✓ Punto 1 verificado
  ✓ Punto 2 verificado
  ✓ Punto 3 verificado
  ✓ Punto 4 verificado
```

El resultado queda guardado en `evidencias/verificacion-entrega.txt`.

## Verificación paso a paso

Cada comando puede ejecutarse por separado. Al lado, lo que debe verse.

| Qué se verifica | Comando | Resultado esperado |
|---|---|---|
| Arquitectura limpia | `npm run verificar` | «Regla de dependencias respetada en 49 archivos» |
| Pruebas automáticas | `npm run modelo:probar` | «114 comprobaciones · 10 grupos · todas pasan» |
| Compilación | `npm run build` | «✓ built in …» sin errores |
| Las cuatro fases metodológicas | `npm run evidencias` | «Pasos superados: 10 de 10» y «Violaciones de restricción 0» en `evidencias/fase*.txt` |
| **Punto 1** · Diagnóstico de la v3 | `npm run ml:diagnostico` | La v3 coincide con la popularidad en el 81,2 % de los lotes; ρ = −0,40 frente al criterio experto |
| **Punto 1** · Modelo v4 | `npm run evaluacion` (sección D3) | «reproduce los desplegados: sí» |
| **Punto 2** · Optimización | `npm run opt:experimento` | «estados: optimo 181», «Planes verificados: 2922 · violaciones: 0», +14,2 % de kg frente al motor actual |
| **Punto 3** · Laboratorio | `npm run lab:demo` | «coincide … en 1395 de 1395 lotes»; el aprendizaje cambia la decisión en el 96,0 % de los lotes |
| **Punto 4** · Evaluación | `npm run evaluacion` | «1267 planes, 0 violaciones»; optimizado 77,2 % de la merma (prueba); determinismo 60/60 y 10/10 |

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

Para cerrar: `Ctrl + C` en la terminal.

## Informes para revisar sin ejecutar nada

| Archivo | Contenido |
|---|---|
| `evidencias/evaluacion/informe.html` | Informe visual de la evaluación (se abre con el navegador) |
| `evidencias/ml/entrenamiento.txt` | Entrenamiento y comparación del modelo v4 |
| `evidencias/ml/diagnostico-v3.txt` | Por qué la v3 se comportaba como popularidad |
| `evidencias/optimizacion/experimento.txt` | Experimento de la optimización |
| `evidencias/laboratorio/demo.txt` | Recorrido del laboratorio y estudio de estabilidad |
| `docs/punto-1-…` a `docs/punto-4-…` | Explicación técnica de cada punto |

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| `node: command not found` o versión menor que 20 | Instalar Node.js LTS |
| `Cannot find module …` | Ejecutar `npm install` dentro de la carpeta `FoodLoop` |
| `EADDRINUSE :3001` o `:5173` | Cerrar la otra instancia del prototipo |
| Los tiempos (ms) no coinciden con los documentados | Es normal: dependen de la máquina. Las demás cifras deben coincidir |

Las cifras de tiempo cambian de una máquina a otra. **Todas las demás
deben salir idénticas**, porque los procesos aleatorios usan semillas
fijas. `evidencias/evaluacion/huella.json` registra la huella SHA-256 de
los datos y del modelo evaluados.
