# Arquitectura de FoodLoop

Diagramas de la arquitectura del sistema. Cada uno está en Mermaid
(GitHub lo dibuja tal cual) y además en imagen, para el artículo o una
presentación: `docs/diagramas/*.svg` y `*.png`, generados con
`npm run docs:diagramas`. La descripción formal del algoritmo está en
[`algoritmo.md`](algoritmo.md).

---

## 1. Arquitectura hexagonal (puertos y adaptadores)

```mermaid
flowchart LR
  subgraph FE["Frontend · React (frontend/src)"]
    UI["Pantallas<br/>ui/paginas, ui/componentes"]
    CLI_HTTP["Cliente HTTP<br/>adaptadores/salida/http"]
    UI --> CLI_HTTP
  end
  subgraph BE_IN["Backend · adaptadores de entrada"]
    APP["app.ts<br/>HTTPS, cabeceras, origen"]
    ACC["acceso.ts<br/>sesión firmada, costos"]
    RUT["rutas.ts<br/>27 rutas → casos de uso"]
    CLIU["cli/usuarios.ts"]
    APP --> ACC --> RUT
  end
  subgraph DOM["Dominio · sin dependencias externas (dominio/src)"]
    PE["Puertos de entrada<br/>13 casos de uso"]
    AP["aplicacion<br/>ConsultarOperacion, ObtenerRecomendaciones,<br/>RegistrarDecision, PlanificarDia, Laboratorio…"]
    SV["servicios<br/>motor E1–E6 · aprendizaje · optimización<br/>laboratorio · autorización · unidades"]
    PS["Puertos de salida<br/>Repositorio*, Reloj, ProveedorSesion"]
    PE --> AP --> SV
    AP --> PS
  end
  subgraph BE_OUT["Backend · adaptadores de salida"]
    MONGO["mongo/repositorios.ts<br/>sesiones.ts · decisiones.ts"]
    IMP["importar.ts · procedencia.ts"]
  end
  DB[("MongoDB<br/>Atlas / memoria")]
  CLI_HTTP -- "HTTPS + cookie" --> APP
  RUT --> PE
  CLIU --> PE
  MONGO -. implementa .-> PS
  MONGO --> DB
  IMP --> DB
```

Imagen: [`diagramas/1-arquitectura-hexagonal.svg`](diagramas/1-arquitectura-hexagonal.svg)

**Regla de dependencias.** Las flechas solo apuntan hacia el dominio.
El dominio (`dominio/src`) no importa ningún paquete externo ni ningún
framework: ni Express, ni MongoDB, ni React. Define lo que necesita como
**puertos** (interfaces): de entrada, los 13 casos de uso; de salida,
los repositorios, el reloj y la sesión. El backend y el frontend son
**adaptadores** que implementan o usan esos puertos.

`npm run verificar` lo comprueba en 61 archivos y está enganchado a la
compilación: romper la regla rompe el `build`. Consecuencias prácticas:

- el motor se ejecuta, se prueba y se audita sin servidor ni base de
  datos (`npm run modelo:probar`);
- la migración de PostgreSQL a MongoDB solo tocó los adaptadores;
- el servidor en memoria del prototipo y el de producción comparten
  todo salvo dónde viven los documentos.

| Capa | Carpeta | Contiene |
|---|---|---|
| Dominio · modelo | `dominio/src/modelo` | tipos: Lote, ItemCatalogo, Resultado, Decision… |
| Dominio · servicios | `dominio/src/servicios` | motor E1–E6, aprendizaje (regresión logística), optimización (símplex, ramificación y acotamiento), laboratorio, autorización, unidades |
| Dominio · aplicación | `dominio/src/aplicacion` | los 13 casos de uso |
| Dominio · puertos | `dominio/src/puertos` | contratos de entrada y salida |
| Adaptadores de entrada | `backend/src/infraestructura/adaptadores/entrada` | HTTP (`app.ts`, `acceso.ts`, `rutas.ts`) y línea de comandos (`cli/usuarios.ts`) |
| Adaptadores de salida | `backend/src/infraestructura/adaptadores/salida/mongo` | repositorios MongoDB, importador, procedencia, sesiones |
| Configuración | `backend/src/infraestructura/configuracion`, `seguridad` | contenedor de dependencias, token, configuración por entorno |
| Interfaz | `frontend/src` | React; su cliente HTTP es otro adaptador |

---

## 2. Despliegue

```mermaid
flowchart LR
  U["Navegador<br/>(personal del centro)"]
  subgraph RENDER["Render · servicio web «foodloop» (plan gratuito)"]
    TLS["Terminación TLS<br/>certificado automático"]
    NODE["Node 22 · Express<br/>/api → API<br/>/* → interfaz compilada"]
    TLS -- "X-Forwarded-Proto: https" --> NODE
  end
  ATLAS[("MongoDB Atlas M0<br/>colecciones con validadores<br/>$jsonSchema")]
  U -- "HTTPS (HSTS)<br/>cookie HttpOnly · Secure · SameSite=Strict" --> TLS
  NODE -- "TLS · usuario y contraseña" --> ATLAS
  subgraph LOCAL["Respaldo local · npm run prototipo"]
    VITE["Vite :5173<br/>proxy /api"]
    MEM["Backend :3001<br/>base en memoria con los datos del centro"]
    VITE --> MEM
  end
```

Imagen: [`diagramas/2-despliegue.svg`](diagramas/2-despliegue.svg) ·
Guía: [`../DESPLIEGUE.md`](../DESPLIEGUE.md) · Seguridad:
[`punto-7-despliegue-seguridad.md`](punto-7-despliegue-seguridad.md)

---

## 3. Tubería del motor de recomendación (E1–E6)

```mermaid
flowchart TB
  IN["Selección S · recetario 𝓡 (208) · bodega B · cargas ρ · instante t"]
  E1["E1 · Entrada<br/>normaliza y registra rechazos"]
  E2{"E2 · Restricciones duras<br/>R0 ingrediente común · R1 dictamen · R2 vida útil<br/>R3 estado · R4 cadena de frío · R5 ventana"}
  DESC["Descartadas<br/>con su regla decisiva"]
  E3["E3 · Características<br/>escala s_r y reparto por urgencia<br/>x ∈ [0,1]⁷ + señales z ∈ [0,1]³"]
  E4["E4 · Puntuación<br/>V = clip(100·Σ wⱼxⱼ)<br/>A = afinidad(σ(β₀ + β·(x,z)))<br/>apt = (1−α)·V + α·100·A"]
  E5["E5 · Ordenamiento<br/>(−apt, −V, −kg, horas, desempate)<br/>+ diversidad por categoría (δ = 2)"]
  E6["E6 · Explicación<br/>8 factores que suman la aptitud<br/>10 términos del logit · contrafactual"]
  OUT["3 propuestas + traza de las seis etapas"]
  IN --> E1 --> E2
  E2 -- admisible --> E3 --> E4 --> E5 --> E6 --> OUT
  E2 -- no admisible --> DESC
```

Imagen: [`diagramas/3-tuberia-e1-e6.svg`](diagramas/3-tuberia-e1-e6.svg) ·
Fórmulas: [`algoritmo.md`](algoritmo.md) §2–§7

---

## 4. Secuencia de una recomendación, de la pantalla a la base

```mermaid
sequenceDiagram
  autonumber
  actor Chef
  participant UI as Interfaz (React)
  participant API as API (app.ts + acceso.ts)
  participant UC as ObtenerRecomendacionesUC
  participant M as Motor E1–E6
  participant DB as MongoDB
  Chef->>UI: «Analizar» un lote
  UI->>API: POST /api/recomendaciones {loteIds} + cookie
  API->>API: verifica firma y caducidad del token
  API->>DB: sesión abierta y cuenta activa
  DB-->>API: cuenta (perfil chef)
  API->>UC: ejecutar(ids) en el ámbito de la sesión
  UC->>DB: lotes, recetario, bodega en t, cargas
  DB-->>UC: datos
  UC->>M: ejecutarModelo(lotes, recetas, B, ρ, t)
  M-->>UC: propuestas, descartes, traza
  UC->>DB: guarda las propuestas (traza persistida)
  DB-->>UC: identificadores
  UC-->>API: propuestas con recomendacionId
  API->>API: retira importes si el perfil no ve costos
  API-->>UI: 200 JSON
  UI-->>Chef: tarjetas con aptitud y «¿Por qué?»
  Chef->>UI: «Aprobar»
  UI->>API: POST /api/decisiones
  API->>UC: RegistrarDecisionUC: ¿atribución del perfil?
  UC->>DB: decisión atómica (una sola vez, autorizable)
  API-->>UI: 201 · indicadores actualizados
```

Imagen: [`diagramas/4-secuencia-recomendacion.svg`](diagramas/4-secuencia-recomendacion.svg)

Este recorrido es el que comprueba `npm run pruebas:integracion`: lo que
la pantalla muestra en el paso 16 se compara con lo que el motor calcula
aparte, sobre los mismos datos (pasos 9–10), y con lo que el servidor
guardó en la base (paso 11).

---

## 5. Modelo de datos (MongoDB)

```mermaid
erDiagram
  INGREDIENTES ||--o{ MERMAS : "ingredienteId"
  AREAS ||--o{ MERMAS : "areaId"
  SERVICIOS ||--o{ MERMAS : "servicioId"
  AREAS ||--o{ RECETAS : "areaId"
  RECETAS ||--|{ REQUISITO : "embebidos"
  INGREDIENTES ||--o{ REQUISITO : "ingredienteId"
  RECETAS ||--o{ RECOMENDACIONES : "recetaId"
  MERMAS ||--o{ APORTE : "mermaId"
  RECOMENDACIONES ||--|{ APORTE : "aportes embebidos"
  RECOMENDACIONES ||--o| DECISION : "embebida"
  RECOMENDACIONES ||--o{ FEEDBACK : "embebido"
  USUARIOS ||--o{ DECISION : "usuarioId"
  USUARIOS ||--o{ SESIONES : "usuarioId"
  SERVICIOS ||--o{ OPERACION_DIARIA : "servicioId"
  MERMAS {
    int _id
    string codigo
    float cantidad
    string estadoProducto
    float temperaturaC
    date registradoEn
    date venceEn
    bool aptoReproceso
    object procedencia
  }
  RECETAS {
    int _id
    string codigo
    int porcionesBase
    int minutos
    string tipoProceso
    float aceptacion
  }
  RECOMENDACIONES {
    int _id
    float aptitud
    array factores
    string versionModelo
    string modo
  }
  USUARIOS {
    string _id
    string correo
    string rol
    string claveHash
    bool activo
  }
  SESIONES {
    string _id "jti"
    date expiraEn "índice TTL"
    bool revocada
  }
```

Imagen: [`diagramas/5-modelo-datos.svg`](diagramas/5-modelo-datos.svg)

Todo lo que ocurre alrededor de una propuesta vive en un único documento
de `recomendaciones` (aportes, factores, decisión y valoraciones
embebidos), de modo que guardarla es atómico sin transacciones. Cada
colección tiene un validador `$jsonSchema`
(`backend/src/infraestructura/adaptadores/salida/mongo/conexion.ts`), y
cada documento, su procedencia (Punto 5).

---

## 6. Plan conjunto del día

```mermaid
flowchart TB
  L["Lotes vigentes en t (L)"] --> K["Motor E1–E6 por lote<br/>K = 6 mejores recetas admisibles"]
  K --> F["Formulación MIP<br/>x(ℓ,r) kg · s(r) escala · y(r) ∈ {0,1}<br/>max Σ ω·x − κ·Σ y"]
  REF["Plan lote a lote del motor<br/>(incumbente inicial)"] --> BB
  F --> BB["Ramificación y acotamiento<br/>sobre el símplex"]
  BB --> P["Plan óptimo + brecha"]
  P --> V{"Verificador independiente<br/>disponibilidad · receta · escala<br/>capacidad · bodega · sanidad"}
  V -- "0 violaciones" --> OUT["Plan del día en pantalla<br/>frente al motor lote a lote"]
  V -- "violación" --> ERR["Se rechaza y se informa"]
```

Imagen: [`diagramas/6-plan-del-dia.svg`](diagramas/6-plan-del-dia.svg) ·
Formulación: [`algoritmo.md`](algoritmo.md) §9
