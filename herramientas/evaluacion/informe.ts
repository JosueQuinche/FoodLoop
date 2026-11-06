/**
 * Regenera solo el informe HTML a partir de evidencias/evaluacion/resumen.json,
 * sin volver a calcular nada:   npm run evaluacion:informe
 */
import fs from "node:fs";
import { generarInforme } from "./informe-html";
const dir = "evidencias/evaluacion";
fs.writeFileSync(`${dir}/informe.html`, generarInforme(JSON.parse(fs.readFileSync(`${dir}/resumen.json`, "utf8"))));
console.log(`  Escrito ${dir}/informe.html`);
