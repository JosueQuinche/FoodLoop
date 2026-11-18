/**
 * Regenera solo el informe HTML a partir de evidencias/4-analisis-resultados/evaluacion/resumen.json,
 * sin volver a calcular nada:   npm run evaluacion:informe
 */
import fs from "node:fs";
import { generarInforme } from "./informe-html";
const dir = "evidencias/4-analisis-resultados/evaluacion";
fs.writeFileSync(`${dir}/informe.html`, generarInforme(JSON.parse(fs.readFileSync(`${dir}/resumen.json`, "utf8"))));
console.log(`  Escrito ${dir}/informe.html`);
