/**
 * FoodLoop · Contraseña de las cuentas iniciales (Punto 7)
 *
 * La semilla y el importador crean cuatro cuentas, una por perfil. En el
 * prototipo su contraseña es pública («foodloop2026») y la pantalla de
 * acceso la muestra, porque así se pensaron las sesiones de validación.
 * Publicado en internet, eso equivale a no tener control de acceso.
 *
 * Por eso:
 *   · las cuentas se crean con CLAVE_INICIAL si está definida;
 *   · en producción el servidor NO arranca mientras alguna cuenta activa
 *     conserve la contraseña de ejemplo (se cambia con
 *     `npm run usuarios -- clave <correo>`).
 */
import bcrypt from "bcryptjs";
import type { Db } from "mongodb";

export const CLAVE_DE_EJEMPLO = "foodloop2026";

export function claveInicial(env: Record<string, string | undefined> = process.env): string {
  return env.CLAVE_INICIAL?.trim() || CLAVE_DE_EJEMPLO;
}

/** Correos de las cuentas activas que todavía entran con la contraseña de ejemplo. */
export async function cuentasConClaveDeEjemplo(db: Db): Promise<string[]> {
  const docs = await db.collection<{ correo: string; claveHash: string; activo: boolean }>("usuarios")
    .find({ activo: true }).toArray();
  const fuera: string[] = [];
  for (const d of docs) if (await bcrypt.compare(CLAVE_DE_EJEMPLO, d.claveHash)) fuera.push(d.correo);
  return fuera;
}
