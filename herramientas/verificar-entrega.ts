/**
 * FoodLoop · Verificación de la entrega
 *
 *     npm run verificar:entrega
 *
 * Ejecuta, uno detrás de otro, los comandos que demuestran cada punto
 * entregado y comprueba en su salida el resultado esperado. Termina con
 * una lista ✓ / ✗ y la guarda en evidencias/verificacion-entrega.txt.
 *
 * No modifica el modelo ni la base de datos: regenera las evidencias,
 * que es precisamente lo que demuestra que las cifras se reproducen.
 * Tarda entre 8 y 13 minutos.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";

interface Paso {
  punto: string;
  que: string;
  comando: string;
  /** Textos que deben aparecer en la salida para dar el paso por bueno. */
  espera: (string | RegExp)[];
  /** Línea de la salida que se muestra como prueba. */
  muestra?: RegExp;
  /** Si el comando sale con código 2 porque falta algo externo (Playwright,
   *  la dirección publicada), el paso se informa como omitido y se dice qué hace falta. */
  omitible?: string;
}

const PASOS: Paso[] = [
  { punto: "Base", que: "Arquitectura: el dominio no depende de frameworks", comando: "npm run verificar",
    espera: ["Regla de dependencias respetada"], muestra: /Regla de dependencias respetada.*/ },
  { punto: "Base", que: "Pruebas automáticas del motor, aprendizaje, optimización y laboratorio", comando: "npm run modelo:probar",
    espera: ["todas pasan"], muestra: /\d+ comprobaciones.*/ },
  { punto: "Base", que: "Compilación completa (backend y frontend)", comando: "npm run build",
    espera: [/built in/], muestra: /built in.*/ },
  { punto: "Base", que: "Las cuatro fases de la metodología sobre los datos del centro", comando: "npm run evidencias",
    espera: ["Evidencias escritas"], muestra: /Evidencias escritas.*/ },
  { punto: "Punto 1", que: "Diagnóstico de la v3 y modelo v4 (objetivo de reaprovechamiento)", comando: "npm run ml:diagnostico",
    espera: ["CONCLUSIÓN", "Misma primera propuesta que la popularidad"], muestra: /Misma primera propuesta que la popularidad.*/ },
  { punto: "Punto 2", que: "Optimización multi-lote: experimento completo y verificador", comando: "npm run opt:experimento",
    espera: [/violaciones: 0/, /estados: optimo 181/], muestra: /cambia el objetivo ponderado.*/ },
  { punto: "Punto 3", que: "Laboratorio: recorrido, simulador y coherencia con el motor", comando: "npm run lab:demo",
    espera: [/coincide con la\s+del motor en (\d+) de \1 lotes/, "PASO 7"], muestra: /del motor en \d+ de \d+ lotes.*/ },
  { punto: "Punto 4", que: "Evaluación unificada: 4 contendientes, sensibilidad, estabilidad y tiempos", comando: "npm run evaluacion",
    espera: [/Verificador independiente: \d+ planes, 0 violaciones/, "reproduce los desplegados: sí", /Motor: (\d+) de \1 lotes/],
    muestra: /Verificador independiente: .*/ },
  { punto: "Punto 5", que: "Datos y trazabilidad: esquemas, procedencia, conjuntos y decisiones", comando: "npm run datos:probar",
    espera: ["todas pasan"], muestra: /\d+ comprobaciones.*/ },
  { punto: "Punto 5", que: "Procedencia registro a registro de toda la base (real + sintético)", comando: "npm run datos:procedencia",
    espera: ["Procedencia verificada", "Todos los registros tienen procedencia"], muestra: /Procedencia verificada.*/ },
  { punto: "Punto 5", que: "Pruebas técnicas con los 12 000 eventos sintéticos", comando: "npm run datos:pruebas",
    espera: [/✓ Sintéticos integrados/, /alguna propuesta autorizable\s+0 de 12000/], muestra: /\d+ propuestas y 0 violaciones.*/ },
  { punto: "Punto 5", que: "Circuito de retroalimentación: decisiones conservadas y calibrables", comando: "npm run datos:retroalimentacion",
    espera: ["✓ Circuito verificado"], muestra: /Circuito verificado.*/ },
  { punto: "Punto 6", que: "Variedad de las propuestas antes y después, y margen elegido por regla", comando: "npm run interfaz:variedad",
    espera: ["coincide con el de la aplicación"], muestra: /Recetas distintas en el top 3.*/ },
  { punto: "Punto 6", que: "Interfaz: 10 pantallas en escritorio, móvil y modo oscuro; unidades kg, g y lb", comando: "npm run interfaz:revisar",
    espera: ["todas pasan · interfaz revisada"], muestra: /\d+ comprobaciones · todas pasan.*/,
    omitible: "requiere Playwright: npm i -D playwright && npx playwright install chromium" },
  { punto: "Punto 7", que: "Control de acceso: sesión firmada, caducidad, cierre, atribuciones, costos, HTTPS", comando: "npm run seguridad:probar",
    espera: ["todas pasan"], muestra: /\d+ comprobaciones · \d+ grupos · todas pasan/ },
  { punto: "Punto 7", que: "Despliegue en Vercel: construcción, rutas, cabeceras, sesión y configuraciones inseguras", comando: "npm run vercel:probar",
    espera: ["todas pasan · listo para publicar en Vercel"], muestra: /\d+ comprobaciones · todas pasan.*/ },
  { punto: "Punto 7", que: "Dirección publicada: certificado, HTTPS y acceso controlado (FOODLOOP_URL)", comando: "npm run despliegue:verificar",
    espera: ["despliegue verificado"], muestra: /\d+ comprobaciones · todas pasan.*/,
    omitible: "defina FOODLOOP_URL=https://… (y VERIFICAR_CORREO, VERIFICAR_CLAVE) para verificar la dirección publicada" },
  { punto: "Punto 8", que: "Los 13 casos de uso: caminos correctos y de error, contra la base", comando: "npm run pruebas:casos-uso",
    espera: ["todas pasan", "13 de 13 casos de uso"], muestra: /\d+ comprobaciones · \d+ grupos · todas pasan.*/ },
  { punto: "Punto 8", que: "API HTTP: las 27 rutas, errores, robustez y cobertura de rutas", comando: "npm run pruebas:api",
    espera: ["todas pasan", /(\d+) de \1 rutas \(100 %\)/], muestra: /\d+ comprobaciones · \d+ grupos · todas pasan.*/ },
  { punto: "Punto 8", que: "Cobertura de código de las cinco baterías, por área", comando: "npm run pruebas:cobertura",
    espera: ["Cobertura por encima del umbral"], muestra: /Total de los archivos medidos.*/ },
  { punto: "Punto 8", que: "Funcionamiento integrado: interfaz ⇄ servidor ⇄ modelo ⇄ base", comando: "npm run pruebas:integracion",
    espera: ["todas pasan"], muestra: /\d+ comprobaciones · \d+ grupos · todas pasan.*/,
    omitible: "requiere Playwright: npm i -D playwright && npx playwright install chromium" },
  { punto: "Punto 9", que: "Validación con usuarios: estadística, lectura, circuito de la sesión y análisis", comando: "npm run validacion:probar",
    espera: ["todas pasan", "la discrepancia plantada (P03) se detecta"], muestra: /\d+ comprobaciones · \d+ grupos · todas pasan/ },
  { punto: "Punto 8", que: "Evidencias organizadas por fase metodológica (índice y comprobación)", comando: "npm run evidencias:indice",
    espera: ["Evidencias organizadas por fase"], muestra: /\d+ de \d+ evidencias presentes.*/ },
];

const lineas: string[] = [];
const decir = (s = "") => { console.log(s); lineas.push(s); };
decir("\n  FOODLOOP · VERIFICACIÓN DE LA ENTREGA");
decir("  " + "═".repeat(78));
decir(`  ${new Date().toLocaleString("es-EC")} · Node ${process.version}\n`);

const resultados: { p: Paso; ok: boolean; s: number; prueba: string; falta: string[]; omitido?: boolean }[] = [];
for (const p of PASOS) {
  const tty = process.stdout.isTTY;
  if (tty) process.stdout.write(`  … ${p.punto.padEnd(8)} ${p.que}`);
  const t0 = Date.now();
  const r = spawnSync(p.comando, { shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const salida = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const falta = p.espera.filter((e) => (typeof e === "string" ? !salida.includes(e) : !e.test(salida))).map(String);
  const ok = r.status === 0 && falta.length === 0;
  const prueba = (p.muestra && salida.match(p.muestra)?.[0].trim()) || "";
  const s = (Date.now() - t0) / 1000;
  if (tty) process.stdout.write("\r\x1b[2K");
  if (p.omitible && r.status === 2) {
    decir(`  – ${p.punto.padEnd(8)} ${p.que}  (omitido)`);
    decir(`      ${p.comando}  →  ${p.omitible}`);
    resultados.push({ p, ok: true, s, prueba: "", falta: [], omitido: true });
    continue;
  }
  decir(`  ${ok ? "✓" : "✗"} ${p.punto.padEnd(8)} ${p.que}  (${s.toFixed(0)} s)`);
  decir(`      ${p.comando}${prueba ? `  →  ${prueba}` : ""}`);
  if (!ok) decir(`      FALLO: ${r.status !== 0 ? `el comando terminó con código ${r.status}` : `no aparece: ${falta.join(" · ")}`}`);
  resultados.push({ p, ok, s, prueba, falta });
}

const bien = resultados.filter((r) => r.ok).length;
decir("\n  " + "═".repeat(78));
const omitidos = resultados.filter((r) => r.omitido).length;
decir(`  ${bien - omitidos} de ${resultados.length} verificaciones correctas`
  + (omitidos ? ` · ${omitidos} omitida${omitidos > 1 ? "s" : ""}` : "")
  + ` · ${resultados.reduce((a, r) => a + r.s, 0).toFixed(0)} s`);
for (const punto of ["Punto 1", "Punto 2", "Punto 3", "Punto 4", "Punto 5", "Punto 6", "Punto 7", "Punto 8", "Punto 9"]) {
  const rs = resultados.filter((r) => r.p.punto === punto || r.p.punto === "Base");
  const ok = rs.every((r) => r.ok), omit = rs.filter((r) => r.omitido);
  decir(`  ${ok ? (omit.length ? "◐" : "✓") : "✗"} ${punto} ${!ok ? "con fallos"
    : omit.length ? `verificado salvo: ${omit.map((r) => r.p.que.split(":")[0].toLowerCase()).join(", ")} (omitido)` : "verificado"}`);
}
decir("\n  Evidencias regeneradas en evidencias/, organizadas por fase metodológica (índice: evidencias/LEEME.md).");
decir("  Informe visual: evidencias/4-analisis-resultados/evaluacion/informe.html\n");
fs.mkdirSync("evidencias", { recursive: true });
fs.writeFileSync("evidencias/verificacion-entrega.txt", lineas.join("\n") + "\n");
process.exit(bien === resultados.length ? 0 : 1);
