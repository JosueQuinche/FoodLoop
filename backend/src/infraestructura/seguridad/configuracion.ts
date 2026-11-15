/**
 * FoodLoop · Configuración de seguridad (Punto 7)
 *
 * Todo lo que cambia entre ejecutar FoodLoop en un portátil y publicarlo
 * en internet se lee aquí, de las variables de entorno, y se valida al
 * arrancar. En producción, una configuración insegura NO arranca: es
 * preferible un despliegue que falla con un mensaje claro a uno que
 * funciona sin protección.
 *
 *   NODE_ENV=production   activa el modo producción
 *   SESION_SECRETO        clave con que se firman los tokens (≥ 32 caracteres;
 *                         obligatoria en producción)
 *   SESION_HORAS          duración de la sesión, 1 a 24 (por defecto 8: un turno)
 *   REGISTRO              abierto | invitacion | cerrado
 *   CODIGO_INVITACION     código que hay que dar para crear una cuenta
 *   ORIGENES_PERMITIDOS   otros orígenes que pueden llamar a la API, separados por comas
 *   FRONTEND_DIST         carpeta con la interfaz compilada que sirve el backend
 *
 * Por defecto: en local, registro abierto y una clave aleatoria por
 * arranque; en producción, registro cerrado (o por invitación si hay
 * código), cookie solo por HTTPS y redirección a HTTPS.
 */
import { randomBytes } from "node:crypto";

export type PoliticaRegistro = "abierto" | "invitacion" | "cerrado";

export interface ConfigSeguridad {
  produccion: boolean;
  secreto: string;
  /** Verdadero si la clave se generó al arrancar (las sesiones no sobreviven a un reinicio). */
  secretoEfimero: boolean;
  duracionHoras: number;
  registro: PoliticaRegistro;
  codigoInvitacion?: string;
  /** Orígenes, además del propio, que pueden hacer peticiones que cambian datos. */
  origenes: string[];
  /** En local se admite cualquier http://localhost:puerto (el proxy de Vite). */
  origenesLocales: boolean;
  /** Cookie con el atributo Secure y redirección de http a https. */
  soloHttps: boolean;
  frontend?: string;
  intentos: { maximo: number; ventanaMin: number };
}

export class ErrorConfiguracion extends Error {
  constructor(readonly problemas: string[]) {
    super(`Configuración insegura:\n  · ${problemas.join("\n  · ")}`);
  }
}

export const LONGITUD_MINIMA_SECRETO = 32;

export function leerConfiguracion(env: Record<string, string | undefined> = process.env): ConfigSeguridad {
  const produccion = env.NODE_ENV === "production";
  const problemas: string[] = [];

  let secreto = env.SESION_SECRETO?.trim() ?? "";
  let secretoEfimero = false;
  if (!secreto) {
    if (produccion) problemas.push("Falta SESION_SECRETO. Genere una con: node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"");
    secreto = randomBytes(48).toString("base64url");
    secretoEfimero = true;
  } else if (secreto.length < LONGITUD_MINIMA_SECRETO) {
    problemas.push(`SESION_SECRETO tiene ${secreto.length} caracteres; el mínimo es ${LONGITUD_MINIMA_SECRETO}.`);
  }

  const horas = env.SESION_HORAS ? Number(env.SESION_HORAS) : 8;
  if (!Number.isFinite(horas) || horas < 1 || horas > 24)
    problemas.push(`SESION_HORAS debe estar entre 1 y 24 (se recibió «${env.SESION_HORAS}»).`);

  const codigo = env.CODIGO_INVITACION?.trim() || undefined;
  const pedido = env.REGISTRO?.trim().toLowerCase();
  const registro = (pedido
    || (produccion ? (codigo ? "invitacion" : "cerrado") : "abierto")) as PoliticaRegistro;
  if (!["abierto", "invitacion", "cerrado"].includes(registro))
    problemas.push(`REGISTRO debe ser abierto, invitacion o cerrado (se recibió «${pedido}»).`);
  if (produccion && registro === "abierto")
    problemas.push("REGISTRO=abierto no se admite en producción: cualquiera podría crearse una cuenta de chef y aprobar.");
  if (registro === "invitacion" && (!codigo || codigo.length < 8))
    problemas.push("REGISTRO=invitacion necesita CODIGO_INVITACION de al menos 8 caracteres.");

  const origenes = (env.ORIGENES_PERMITIDOS ?? "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
  for (const o of origenes)
    if (!/^https?:\/\/[^/\s]+$/.test(o)) problemas.push(`Origen no válido en ORIGENES_PERMITIDOS: «${o}».`);
  if (produccion && origenes.some((o) => o.startsWith("http://")))
    problemas.push("En producción los orígenes permitidos deben ser https://.");

  if (problemas.length) throw new ErrorConfiguracion(problemas);

  return {
    produccion, secreto, secretoEfimero, duracionHoras: horas, registro,
    codigoInvitacion: registro === "invitacion" ? codigo : undefined,
    origenes, origenesLocales: !produccion, soloHttps: produccion,
    frontend: env.FRONTEND_DIST?.trim() || undefined,
    intentos: { maximo: 5, ventanaMin: 15 },
  };
}
