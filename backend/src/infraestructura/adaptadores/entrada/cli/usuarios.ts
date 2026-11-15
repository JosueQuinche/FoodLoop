/**
 * FoodLoop · Gestión de cuentas por línea de comandos (Punto 7)
 *
 * Con el registro cerrado en producción, las cuentas se administran desde
 * aquí, contra la base que indique MONGODB_URI (la de Atlas, por ejemplo):
 *
 *   npm run usuarios -- listar
 *   npm run usuarios -- crear <correo> <perfil> "<Nombre Apellido>"
 *   npm run usuarios -- clave <correo>
 *   npm run usuarios -- desactivar <correo>
 *   npm run usuarios -- activar <correo>
 *   npm run usuarios -- cerrar-sesiones <correo>
 *
 * Perfiles: chef, produccion, admin, calidad. La contraseña se pide por
 * teclado sin mostrarla; con --generar se crea una aleatoria y se
 * imprime una sola vez. Cambiar la contraseña o desactivar una cuenta
 * cierra todas sus sesiones abiertas.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import type { Rol } from "@foodloop/dominio";
import { RegistrarUsuarioUC, ErrorDominio } from "@foodloop/dominio";
import { conectar, aplicarEsquema } from "../../salida/mongo/conexion";
import { UsuariosMongo } from "../../salida/mongo/repositorios";
import { SesionesMongo } from "../../salida/mongo/sesiones";

const ROLES: Rol[] = ["chef", "produccion", "admin", "calidad"];
const AYUDA = `
  Uso:
    npm run usuarios -- listar
    npm run usuarios -- crear <correo> <chef|produccion|admin|calidad> "<Nombre Apellido>" [--generar]
    npm run usuarios -- clave <correo> [--generar]
    npm run usuarios -- desactivar <correo>
    npm run usuarios -- activar <correo>
    npm run usuarios -- cerrar-sesiones <correo>

  Usa la base de MONGODB_URI y MONGODB_DB (backend/.env o el entorno).
`;

/** Pide la contraseña sin mostrarla en pantalla. */
function pedirClave(pregunta: string): Promise<string> {
  return new Promise((ok) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const salida = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let ocultar = false;
    salida._writeToOutput = (s: string) => { salida.output.write(ocultar ? "" : s); };
    rl.question(pregunta, (r) => { rl.close(); process.stdout.write("\n"); ok(r); });
    ocultar = true;
  });
}

async function nuevaClave(generar: boolean): Promise<string> {
  if (generar) return randomBytes(12).toString("base64url");
  if (process.env.NUEVA_CLAVE) return process.env.NUEVA_CLAVE;
  const a = await pedirClave("  Nueva contraseña (mín. 12 caracteres): ");
  const b = await pedirClave("  Repítela: ");
  if (a !== b) throw new Error("Las contraseñas no coinciden.");
  return a;
}

function validar(clave: string) {
  // En la API el mínimo es 8 (alta por invitación); para las cuentas que
  // crea la administración se exige más.
  if (clave.length < 12) throw new Error("La contraseña debe tener al menos 12 caracteres.");
  if (clave === "foodloop2026") throw new Error("Esa es la contraseña de ejemplo del prototipo.");
}

async function principal() {
  const args = process.argv.slice(2);
  const generar = args.includes("--generar");
  const [orden, correo, rol, nombre] = args.filter((a) => !a.startsWith("--"));
  if (!orden || orden === "ayuda") { console.log(AYUDA); return; }

  const uri = process.env.MONGODB_URI ?? "mongodb://localhost:27017";
  const { cliente, db } = await conectar(uri, process.env.MONGODB_DB ?? "foodloop");
  try {
    await aplicarEsquema(db);
    const usuarios = new UsuariosMongo(db);
    const sesiones = new SesionesMongo(db);
    const exigir = async () => {
      if (!correo) throw new Error("Falta el correo.");
      const u = await usuarios.buscarPorCorreo(correo);
      if (!u) throw new Error(`No hay ninguna cuenta con el correo ${correo}.`);
      return u;
    };

    switch (orden) {
      case "listar": {
        const todas = await usuarios.todas();
        console.log(`\n  ${"correo".padEnd(36)}${"perfil".padEnd(12)}${"estado".padEnd(10)}último acceso`);
        for (const u of todas)
          console.log(`  ${u.correo.padEnd(36)}${u.rol.padEnd(12)}${(u.activo ? "activa" : "inactiva").padEnd(10)}`
            + `${u.ultimoAcceso ? u.ultimoAcceso.toISOString().slice(0, 16).replace("T", " ") : "—"}`);
        console.log(`\n  ${todas.length} cuentas · ${await sesiones.contarVivas()} sesiones abiertas\n`);
        break;
      }
      case "crear": {
        if (!correo || !ROLES.includes(rol as Rol) || !nombre) throw new Error(AYUDA);
        const clave = await nuevaClave(generar);
        validar(clave);
        const u = await new RegistrarUsuarioUC(usuarios).ejecutar({ correo, nombre, rol: rol as Rol, clave });
        console.log(`\n  ✓ Cuenta creada: ${u.correo} · ${u.rol}`);
        if (generar) console.log(`    Contraseña: ${clave}   (cópiela ahora; no se vuelve a mostrar)`);
        console.log();
        break;
      }
      case "clave": {
        const u = await exigir();
        const clave = await nuevaClave(generar);
        validar(clave);
        await usuarios.cambiarClave(u.correo, clave);
        const n = await sesiones.revocarDeUsuario(u.id);
        console.log(`\n  ✓ Contraseña cambiada para ${u.correo} · ${n} sesión(es) cerrada(s)`);
        if (generar) console.log(`    Contraseña: ${clave}   (cópiela ahora; no se vuelve a mostrar)`);
        console.log();
        break;
      }
      case "desactivar":
      case "activar": {
        const u = await exigir();
        await usuarios.fijarActivo(u.correo, orden === "activar");
        const n = orden === "desactivar" ? await sesiones.revocarDeUsuario(u.id) : 0;
        console.log(`\n  ✓ ${u.correo} ${orden === "activar" ? "activada" : `desactivada · ${n} sesión(es) cerrada(s)`}\n`);
        break;
      }
      case "cerrar-sesiones": {
        const u = await exigir();
        console.log(`\n  ✓ ${await sesiones.revocarDeUsuario(u.id)} sesión(es) cerrada(s) de ${u.correo}\n`);
        break;
      }
      default:
        throw new Error(`Orden desconocida: ${orden}\n${AYUDA}`);
    }
  } finally {
    await cliente.close();
  }
}

principal().catch((e) => {
  console.error(`\n  ${e instanceof ErrorDominio || e instanceof Error ? e.message : e}\n`);
  process.exit(1);
});
