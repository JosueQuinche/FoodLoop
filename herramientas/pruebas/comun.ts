/**
 * FoodLoop · Punto 8 · Piezas comunes de las pruebas técnicas
 *
 * Un entorno de prueba es la base en memoria (los mismos validadores
 * $jsonSchema e índices únicos que MongoDB) con los datos del centro
 * importados, el reloj situado en el mismo instante que el prototipo
 * (último lote con dictamen favorable + 2 h) y el contenedor de
 * dependencias de producción. Lo que se prueba es exactamente lo que se
 * despliega; solo cambia dónde viven los documentos.
 */
import fs from "node:fs";
import path from "node:path";
import type { Db } from "mongodb";
import type { Reloj, Rol } from "@foodloop/dominio";
import { baseEnMemoria } from "../db-memoria.mjs";
import { aplicarEsquema } from "../../backend/src/infraestructura/adaptadores/salida/mongo/conexion";
import { importar } from "../../backend/src/infraestructura/adaptadores/salida/mongo/importar";
import { armarContenedor, type Contenedor } from "../../backend/src/infraestructura/configuracion/contenedor";

export class Informe {
  readonly lineas: string[] = [];
  hechas = 0; fallos = 0; grupos = 0;
  constructor(titulo: string) {
    this.decir(`\n  ${titulo}`);
    this.decir("  " + "═".repeat(76));
  }
  decir(s = "") { console.log(s); this.lineas.push(s); }
  grupo(n: string) { this.grupos++; this.decir(`\n  ${n}`); this.decir("  " + "─".repeat(76)); }
  comprobar(que: string, ok: boolean, detalle = "") {
    this.hechas++; if (!ok) this.fallos++;
    this.decir(`  ${ok ? "✓" : "✗"} ${que}${!ok && detalle ? `\n      ${detalle}` : ""}`);
    return ok;
  }
  /** Comprueba que una promesa falle con un código de error de dominio concreto. */
  async falla(que: string, p: Promise<unknown>, codigo: string) {
    try { await p; return this.comprobar(que, false, `no falló; se esperaba ${codigo}`); }
    catch (e) {
      const c = (e as { codigo?: string }).codigo;
      return this.comprobar(que, c === codigo, `falló con ${c ?? (e as Error).message}; se esperaba ${codigo}`);
    }
  }
  cerrar(dir: string, archivo: string, extra = "") {
    this.decir("\n  " + "═".repeat(76));
    this.decir(`  ${this.hechas} comprobaciones · ${this.grupos} grupos · ${this.fallos === 0 ? "todas pasan" : `${this.fallos} FALLAN`}${extra}\n`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, archivo), this.lineas.join("\n") + "\n");
    return this.fallos === 0;
  }
}

/** Reloj fijo: las pruebas son reproducibles día tras día. */
export class RelojFijo implements Reloj {
  constructor(private readonly t: Date) {}
  ahora() { return new Date(this.t); }
}

export interface Entorno { db: Db; c: Contenedor; ahora: Date; }

export async function entornoConDatos(carpeta = "./datos"): Promise<Entorno> {
  const db = baseEnMemoria() as unknown as Db;
  await aplicarEsquema(db);
  const cl = console.log; console.log = () => {};
  try { await importar(carpeta, db); } finally { console.log = cl; }
  const mermas = await db.collection<{ registradoEn: Date; aptoReproceso: boolean }>("mermas").find().toArray();
  const t = mermas.filter((m) => m.aptoReproceso).reduce((a, m) => Math.max(a, m.registradoEn.getTime()), 0);
  const ahora = new Date(t + 2 * 3_600_000);
  return { db, ahora, c: armarContenedor(db, new RelojFijo(ahora)) };
}

/** Ejecuta `fn` como si la petición viniera de esa cuenta. */
export function como<T>(c: Contenedor, rol: Rol, nombre: string, id: string, fn: () => Promise<T>): Promise<T> {
  return c.sesion.enAmbito(() => { c.sesion.cambiar(rol, nombre, id); return fn(); });
}
