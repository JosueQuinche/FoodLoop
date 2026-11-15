/**
 * FoodLoop · Sesiones abiertas (Punto 7)
 *
 * El token firmado prueba quién es el usuario y hasta cuándo vale, pero
 * por sí solo no se puede retirar antes de tiempo: una firma válida es
 * válida hasta que caduca. Para que «cerrar sesión» y «desactivar una
 * cuenta» tengan efecto inmediato, cada token lleva un identificador
 * (`jti`) y el servidor guarda aquí las sesiones vivas. Una petición se
 * acepta solo si su sesión existe, no está revocada y no ha caducado.
 *
 * Los documentos caducados los borra MongoDB solo, con un índice TTL
 * sobre `expiraEn`: la colección no crece sin límite.
 */
import type { Db } from "mongodb";
import type { Rol } from "@foodloop/dominio";

export interface DocSesion {
  _id: string;          // jti
  usuarioId: string;
  rol: Rol;
  creadaEn: Date;
  expiraEn: Date;
  revocada: boolean;
  revocadaEn?: Date;
  /** Para auditar desde dónde se abrió; no se usa para decidir nada. */
  ip?: string;
  agente?: string;
}

export class SesionesMongo {
  constructor(private readonly db: Db) {}
  private col() { return this.db.collection<DocSesion>("sesiones"); }

  async abrir(s: Omit<DocSesion, "revocada">): Promise<void> {
    await this.col().insertOne({ ...s, revocada: false });
  }

  /** La sesión si sigue viva: existe, no se revocó y no ha caducado. */
  async vigente(jti: string, ahora = new Date()): Promise<DocSesion | null> {
    const d = await this.col().findOne({ _id: jti });
    return d && !d.revocada && d.expiraEn > ahora ? d : null;
  }

  async revocar(jti: string): Promise<void> {
    await this.col().updateOne({ _id: jti }, { $set: { revocada: true, revocadaEn: new Date() } });
  }

  /** Cierra todas las sesiones de una cuenta (al desactivarla o cambiar su clave). */
  async revocarDeUsuario(usuarioId: string): Promise<number> {
    const r = await this.col().updateMany(
      { usuarioId, revocada: false }, { $set: { revocada: true, revocadaEn: new Date() } });
    return r.modifiedCount;
  }

  async contarVivas(ahora = new Date()): Promise<number> {
    return (await this.col().find({ revocada: false }).toArray()).filter((d) => d.expiraEn > ahora).length;
  }
}
