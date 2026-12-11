/**
 * Lanzar y cerrar procesos hijos igual en Windows, macOS y Linux.
 *
 * En Windows `npx`, `npm` y los binarios de node_modules/.bin son archivos
 * .cmd: spawn("npx", …) sin intérprete de órdenes falla (ENOENT o EINVAL),
 * y process.kill(-pid) no existe porque no hay grupos de procesos. Aquí las
 * herramientas se ejecutan con el mismo node que corre la prueba
 * (process.execPath) y el archivo JavaScript de cada paquete, y el cierre
 * usa taskkill /T en Windows para terminar también a los nietos.
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";

const requerir = createRequire(path.join(process.cwd(), "package.json"));
export const WINDOWS = process.platform === "win32";

/** Ruta del archivo JavaScript del ejecutable `bin` del paquete. */
export function binDe(paquete, bin = paquete) {
  const pj = requerir.resolve(`${paquete}/package.json`);
  const datos = JSON.parse(fs.readFileSync(pj, "utf8"));
  const rel = typeof datos.bin === "string" ? datos.bin : datos.bin?.[bin];
  if (!rel) throw new Error(`El paquete ${paquete} no declara el ejecutable ${bin}`);
  return path.join(path.dirname(pj), rel);
}

/** [ejecutable, argumentos] para correr un binario de un paquete con node. */
export const conNode = (paquete, args, bin) => [process.execPath, [binDe(paquete, bin), ...args]];

/** Arranca un proceso de fondo que luego se cierra con terminar(). */
export function lanzar([cmd, args], opciones = {}) {
  const hijo = spawn(cmd, args, { stdio: "ignore", ...opciones, detached: !WINDOWS, windowsHide: true });
  hijo.on("error", (e) => console.error(`  No se pudo arrancar ${path.basename(cmd)}: ${e.message}`));
  return hijo;
}

/** Ejecuta y espera (como spawnSync) sin intérprete de órdenes. */
export const ejecutar = ([cmd, args], opciones = {}) => spawnSync(cmd, args, { windowsHide: true, ...opciones });

/** Cierra el proceso y todos sus descendientes. */
export function terminar(hijo) {
  if (!hijo?.pid || hijo.exitCode !== null) return;
  try {
    if (WINDOWS) spawnSync("taskkill", ["/pid", String(hijo.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else process.kill(-hijo.pid, "SIGTERM");
  } catch { /* ya terminó */ }
}
