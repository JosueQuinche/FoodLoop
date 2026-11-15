/**
 * FoodLoop · Token de sesión firmado (Punto 7)
 *
 * Sustituye a la cabecera `X-Rol` del prototipo, que declaraba el propio
 * navegador: cualquiera podía escribir `X-Rol: chef` y aprobar. Ahora el
 * servidor emite, al iniciar sesión, un token que dice quién es el
 * usuario, con qué perfil y hasta cuándo, firmado con una clave que solo
 * conoce el servidor. Si alguien cambia una letra del contenido, la firma
 * deja de cuadrar y el token se rechaza.
 *
 * Formato: JWT compacto con HMAC-SHA256 (RFC 7519, «HS256»), escrito
 * con `node:crypto` para no añadir dependencias:
 *
 *     base64url(cabecera) . base64url(contenido) . base64url(firma)
 *
 * Decisiones:
 *
 *   · Solo se acepta `alg: HS256`. El ataque clásico contra JWT es
 *     presentar `alg: none` (sin firma) o cambiar de algoritmo; aquí la
 *     cabecera se compara entera con la esperada.
 *   · La firma se compara en tiempo constante (`timingSafeEqual`), para
 *     no dar pistas de cuántos bytes acertó un intento.
 *   · Caducidad obligatoria (`exp`). Además, cada token lleva un `jti`
 *     que el servidor guarda: así cerrar sesión o desactivar una cuenta
 *     invalida el token aunque su firma y su fecha sigan siendo válidas.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Rol } from "@foodloop/dominio";

export interface Reclamaciones {
  /** Identificador de la cuenta. */
  sub: string;
  rol: Rol;
  nombre: string;
  /** Identificador de esta sesión, para poder revocarla. */
  jti: string;
  /** Emitido y caduca, en segundos desde 1970 (como manda JWT). */
  iat: number;
  exp: number;
}

export type ResultadoToken =
  | { valido: true; reclamaciones: Reclamaciones }
  | { valido: false; motivo: "FORMATO" | "FIRMA" | "EXPIRADO" };

const CABECERA = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
const ROLES: readonly Rol[] = ["chef", "produccion", "admin", "calidad"];

function b64(texto: string | Buffer): string {
  return Buffer.from(texto).toString("base64url");
}

function firma(datos: string, secreto: string): Buffer {
  return createHmac("sha256", secreto).update(datos).digest();
}

export function firmarToken(r: Reclamaciones, secreto: string): string {
  const cuerpo = `${CABECERA}.${b64(JSON.stringify(r))}`;
  return `${cuerpo}.${firma(cuerpo, secreto).toString("base64url")}`;
}

export function verificarToken(token: string, secreto: string, ahoraSeg: number): ResultadoToken {
  const partes = token.split(".");
  if (partes.length !== 3 || partes[0] !== CABECERA) return { valido: false, motivo: "FORMATO" };

  const recibida = Buffer.from(partes[2], "base64url");
  const esperada = firma(`${partes[0]}.${partes[1]}`, secreto);
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada))
    return { valido: false, motivo: "FIRMA" };

  let r: Reclamaciones;
  try { r = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8")); }
  catch { return { valido: false, motivo: "FORMATO" }; }
  if (typeof r?.sub !== "string" || typeof r.jti !== "string" || !ROLES.includes(r.rol)
    || !Number.isFinite(r.exp) || !Number.isFinite(r.iat))
    return { valido: false, motivo: "FORMATO" };
  if (r.exp <= ahoraSeg) return { valido: false, motivo: "EXPIRADO" };
  return { valido: true, reclamaciones: r };
}
