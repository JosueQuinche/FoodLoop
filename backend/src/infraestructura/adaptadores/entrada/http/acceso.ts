/**
 * FoodLoop · Control de acceso HTTP (Punto 7)
 *
 * Sustituye a la cabecera `X-Rol` del prototipo. El recorrido completo:
 *
 *   1. POST /api/sesion con correo y contraseña. El caso de uso de
 *      dominio comprueba las credenciales (bcrypt). Si son buenas, se abre
 *      una sesión en la colección `sesiones` y se entrega un token firmado
 *      en una cookie HttpOnly: el JavaScript de la página no puede leerla,
 *      de modo que un script inyectado no puede robarla.
 *   2. En cada petición, el servidor lee la cookie y comprueba, por este
 *      orden: firma, caducidad, que la sesión siga abierta, y que la cuenta
 *      siga activa y con el mismo perfil. El perfil sale de la cuenta, no
 *      de lo que diga el navegador.
 *   3. DELETE /api/sesion cierra la sesión: la marca como revocada y borra
 *      la cookie. El mismo token deja de valer al instante.
 *
 * Lo que comprueba cada caso de uso (quién aprueba, quién registra) sigue
 * en el dominio; aquí solo se establece con certeza quién es el usuario.
 * Lo que sí se aplica aquí es retirar los campos de costo de las
 * respuestas para los perfiles que no deben verlos, porque afecta a todas
 * las rutas por igual.
 */
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction, Router } from "express";
import { ErrorDominio, permisosDe, sinCostos } from "@foodloop/dominio";
import type { Rol, Usuario } from "@foodloop/dominio";
import type { Contenedor } from "../../../configuracion/contenedor";
import type { ConfigSeguridad } from "../../../seguridad/configuracion";
import { firmarToken, verificarToken } from "../../../seguridad/token";

export const COOKIE = "foodloop_sesion";
const ROLES: Rol[] = ["chef", "produccion", "admin", "calidad"];

declare module "express-serve-static-core" {
  interface Request { usuario?: Usuario; sesionId?: string; motivoSinSesion?: string }
}

// ---------------------------------------------------------------------
// Límite de intentos de inicio de sesión
// ---------------------------------------------------------------------

/**
 * Cinco intentos fallidos en quince minutos bloquean la cuenta hasta que
 * pase la ventana, aunque se pruebe desde varias direcciones; veinte
 * bloquean la dirección IP, para frenar a quien prueba muchas cuentas.
 * El umbral por IP es mayor porque detrás de un proxy o de la red de una
 * empresa muchas personas comparten dirección, y con el mismo umbral un
 * atacante podría dejar sin acceso a todo el centro. Vive en memoria:
 * basta para una sola instancia, que es como se despliega.
 */
export class LimiteIntentos {
  private readonly fallos = new Map<string, number[]>();
  constructor(private readonly maximo: number, private readonly ventanaMs: number,
    private readonly factorIp = 4) {}
  private maximoDe(clave: string) { return clave.startsWith("ip:") ? this.maximo * this.factorIp : this.maximo; }

  private vigentes(clave: string, ahora: number): number[] {
    const l = (this.fallos.get(clave) ?? []).filter((t) => ahora - t < this.ventanaMs);
    if (l.length) this.fallos.set(clave, l); else this.fallos.delete(clave);
    return l;
  }
  /** Segundos que faltan para poder intentarlo de nuevo; 0 si no está bloqueado. */
  bloqueo(claves: string[], ahora = Date.now()): number {
    let s = 0;
    for (const c of claves) {
      const l = this.vigentes(c, ahora);
      const m = this.maximoDe(c);
      if (l.length >= m) s = Math.max(s, Math.ceil((l[l.length - m] + this.ventanaMs - ahora) / 1000));
    }
    return s;
  }
  fallo(claves: string[], ahora = Date.now()) {
    for (const c of claves) this.fallos.set(c, [...this.vigentes(c, ahora), ahora]);
  }
  exito(clave: string) { this.fallos.delete(clave); }
}

// ---------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------

function leerCookie(req: Request, nombre: string): string | undefined {
  for (const parte of (req.headers.cookie ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nombre) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return undefined;
}

function cookieSesion(token: string, maxAgeSeg: number, cfg: ConfigSeguridad): string {
  return [`${COOKIE}=${encodeURIComponent(token)}`, "Path=/api", "HttpOnly", "SameSite=Strict",
    `Max-Age=${maxAgeSeg}`, ...(cfg.soloHttps ? ["Secure"] : [])].join("; ");
}

// ---------------------------------------------------------------------
// Middleware: quién hace la petición
// ---------------------------------------------------------------------

/**
 * Establece `req.usuario` si la petición trae una sesión válida, y abre
 * el ámbito de sesión del contenedor con el perfil de la CUENTA. No
 * rechaza nada: de eso se ocupa `exigirSesion`, para que las rutas
 * públicas (salud, inicio de sesión) sigan respondiendo.
 *
 * Acepta el token en la cookie (la interfaz) o en `Authorization: Bearer`
 * (scripts y el verificador del despliegue). La cabecera X-Rol ya no se
 * lee en ningún sitio.
 */
export function identificar(c: Contenedor, cfg: ConfigSeguridad) {
  return (req: Request, res: Response, next: NextFunction) => {
    c.sesion.enAmbito(() => {
      void (async () => {
        const auth = req.header("authorization");
        const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : leerCookie(req, COOKIE);
        if (token) {
          const v = verificarToken(token, cfg.secreto, Math.floor(Date.now() / 1000));
          if ("motivo" in v) req.motivoSinSesion = v.motivo === "EXPIRADO" ? "SESION_EXPIRADA" : "SESION_INVALIDA";
          else {
            const r = v.reclamaciones;
            const s = await c.sesiones.vigente(r.jti);
            const u = s ? await c.usuarios.buscarPorId(r.sub) : null;
            if (!s) req.motivoSinSesion = "SESION_CERRADA";
            else if (!u || !u.activo || u.rol !== r.rol || s.usuarioId !== u.id) {
              // La cuenta se desactivó o cambió de perfil: la sesión no sigue.
              await c.sesiones.revocar(r.jti);
              req.motivoSinSesion = "SESION_CERRADA";
            } else {
              req.usuario = u;
              req.sesionId = r.jti;
              c.sesion.cambiar(u.rol, u.nombre, u.id);
            }
          }
        }
        next();
      })().catch(next);
    });
  };
}

const MENSAJES: Record<string, string> = {
  SIN_SESION: "Inicia sesión para continuar.",
  SESION_EXPIRADA: "La sesión caducó. Vuelve a iniciar sesión.",
  SESION_CERRADA: "La sesión se cerró. Vuelve a iniciar sesión.",
  SESION_INVALIDA: "La sesión no es válida. Vuelve a iniciar sesión.",
};

/** 401 para cualquier ruta protegida sin sesión válida. */
export function exigirSesion(req: Request, res: Response, next: NextFunction) {
  if (req.usuario) { next(); return; }
  const codigo = req.motivoSinSesion ?? "SIN_SESION";
  res.status(401).json({ error: MENSAJES[codigo], codigo });
}

/**
 * Retira los importes de toda respuesta JSON a un perfil sin `veCostos`.
 * Se engancha a `res.json`, de modo que cubre también las rutas que se
 * añadan después sin tener que acordarse de filtrar en cada una.
 */
export function ocultarCostos(req: Request, res: Response, next: NextFunction) {
  const u = req.usuario;
  if (u && !permisosDe(u.rol).veCostos) {
    const original = res.json.bind(res);
    // En el inventario, `valor` es un importe; en el resto, `valor` es una
    // puntuación o el valor de un plan y no se toca.
    const extra = req.path.startsWith("/inventario") ? ["valor"] : [];
    res.json = (cuerpo: unknown) => original(sinCostos(cuerpo, extra));
  }
  next();
}

// ---------------------------------------------------------------------
// Rutas públicas de acceso
// ---------------------------------------------------------------------

const iguales = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function rutasDeAcceso(r: Router, c: Contenedor, cfg: ConfigSeguridad, alCrearCuenta?: () => void) {
  const limite = new LimiteIntentos(cfg.intentos.maximo, cfg.intentos.ventanaMin * 60_000);

  /** Lo que la pantalla de acceso necesita saber del servidor. */
  r.get("/entorno", (_req, res) => {
    res.json({
      produccion: cfg.produccion,
      registro: cfg.registro,
      sesionHoras: cfg.duracionHoras,
    });
  });

  r.post("/sesion", async (req, res, next) => {
    const correo = String(req.body?.correo ?? "").trim().toLowerCase();
    const claves = [`ip:${req.ip}`, `correo:${correo}`];
    const espera = limite.bloqueo(claves);
    if (espera > 0) {
      res.setHeader("Retry-After", String(espera));
      res.status(429).json({
        error: `Demasiados intentos fallidos. Prueba de nuevo en ${Math.ceil(espera / 60)} min.`,
        codigo: "DEMASIADOS_INTENTOS",
      });
      return;
    }
    try {
      const u = await c.iniciarSesion.ejecutar({ correo, clave: String(req.body?.clave ?? "") });
      limite.exito(`correo:${correo}`);
      const ahora = new Date();
      const exp = new Date(ahora.getTime() + cfg.duracionHoras * 3_600_000);
      const jti = randomUUID();
      await c.sesiones.abrir({
        _id: jti, usuarioId: u.id, rol: u.rol, creadaEn: ahora, expiraEn: exp,
        ip: req.ip, agente: req.header("user-agent")?.slice(0, 200),
      });
      const token = firmarToken({
        sub: u.id, rol: u.rol, nombre: u.nombre, jti,
        iat: Math.floor(ahora.getTime() / 1000), exp: Math.floor(exp.getTime() / 1000),
      }, cfg.secreto);
      res.setHeader("Set-Cookie", cookieSesion(token, cfg.duracionHoras * 3600, cfg));
      res.setHeader("Cache-Control", "no-store");
      // El token va solo en la cookie. Al cuerpo no: allí lo podría leer
      // cualquier script de la página.
      res.json({ ...u, expiraEn: exp.toISOString() });
    } catch (e) {
      if (e instanceof ErrorDominio && (e.codigo === "CREDENCIALES" || e.codigo === "CUENTA_INACTIVA"))
        limite.fallo(claves);
      next(e);
    }
  });

  /**
   * La sesión actual: permite que la interfaz siga dentro al recargar la
   * página. Sin sesión responde `null` (no 401): preguntar «¿hay alguien
   * dentro?» al abrir la página no es un error.
   */
  r.get("/sesion", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(req.usuario ?? null);
  });

  r.delete("/sesion", async (req, res, next) => {
    try {
      if (req.sesionId) await c.sesiones.revocar(req.sesionId);
      res.setHeader("Set-Cookie", cookieSesion("", 0, cfg));
      res.status(204).end();
    } catch (e) { next(e); }
  });

  /**
   * Alta de cuenta según la política de registro: abierta (solo en
   * local), con código de invitación, o cerrada (las cuentas se crean con
   * `npm run usuarios -- crear`).
   */
  r.post("/usuarios", async (req, res, next) => {
    try {
      if (cfg.registro === "cerrado") {
        res.status(403).json({
          error: "El alta de cuentas está cerrada. Pide una cuenta a la administración del centro.",
          codigo: "REGISTRO_CERRADO",
        });
        return;
      }
      if (cfg.registro === "invitacion" && !iguales(String(req.body?.codigo ?? ""), cfg.codigoInvitacion!)) {
        res.status(403).json({ error: "El código de invitación no es correcto.", codigo: "INVITACION_INVALIDA" });
        return;
      }
      const rol = req.body?.rol;
      if (!ROLES.includes(rol)) {
        res.status(400).json({ error: "Perfil desconocido.", codigo: "ROL_INVALIDO" });
        return;
      }
      const u = await c.registrarUsuario.ejecutar({
        correo: String(req.body.correo ?? ""), nombre: String(req.body.nombre ?? ""),
        rol, clave: String(req.body.clave ?? ""),
      });
      res.status(201).json(u);
      alCrearCuenta?.();
    } catch (e) { next(e); }
  });
}
