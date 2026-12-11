/**
 * FoodLoop · Contenedor de dependencias del backend
 *
 * Único punto que conoce implementaciones concretas. La migración de
 * PostgreSQL a MongoDB consistió en reescribir la carpeta de adaptadores
 * y cambiar las instanciaciones de aquí abajo; el dominio no se enteró.
 */

import {
  ConsultarOperacionUC, ObtenerRecomendacionesUC, RegistrarDecisionUC,
  ConsultarPermisosUC, RegistrarMermaUC, ConsultarEstadisticasUC,
  ConsultarMaestrosUC, RegistrarFeedbackUC,
  IniciarSesionUC, RegistrarUsuarioUC, InspeccionarModeloUC, PlanificarDiaUC, LaboratorioModeloUC,
} from "@foodloop/dominio";
import type {
  ConsultarOperacion, ObtenerRecomendaciones, RegistrarDecision,
  ConsultarPermisos, RegistrarMerma, ConsultarEstadisticas,
  ConsultarMaestros, RegistrarFeedback, IniciarSesion, RegistrarUsuario,
  InspeccionarModelo, PlanificarDia, LaboratorioModelo, Reloj, ProveedorSesion, Rol,
} from "@foodloop/dominio";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Db } from "mongodb";
import { conectar, aplicarEsquema } from "../adaptadores/salida/mongo/conexion";
import {
  LotesMongo, CatalogoMongo, CargasMongo, DecisionesMongo, TrazasMongo,
  MaestrosMongo, EstadisticasMongo, FeedbackMongo, UsuariosMongo, ConsultasMongo,
} from "../adaptadores/salida/mongo/repositorios";
import { SesionesMongo } from "../adaptadores/salida/mongo/sesiones";

/**
 * Reloj del sistema, o situado en una fecha para revisión histórica.
 *
 * El dominio recibe el instante de evaluación por la etapa 1 en lugar de
 * leerlo él, y esa decisión es la que permite esto sin tocar una sola
 * línea del motor: recorrer los registros de un día pasado es cambiar el
 * reloj que se le inyecta, no el modelo.
 */
export class RelojSistema implements Reloj {
  constructor(private readonly fija: Date | null = null) {}
  ahora() { return this.fija ? new Date(this.fija) : new Date(); }
}

interface Ambito { rol: Rol; usuario: string; usuarioId: string; }

/**
 * Sesión por petición.
 *
 * La versión anterior guardaba el rol en un campo del objeto, y ese
 * objeto es único para todo el proceso. Con un solo usuario no se nota,
 * pero con dos a la vez sí: si el supervisor abre una pantalla mientras
 * el chef está decidiendo, la petición del chef se atribuye al rol que
 * dejó escrito la del supervisor. Las decisiones quedarían atribuidas a
 * la persona equivocada, y eso es precisamente lo que el RF-11 y la
 * trazabilidad prometen que no ocurre.
 *
 * `AsyncLocalStorage` da a cada petición su propio ámbito sin tener que
 * pasar la sesión a mano por todas las capas: el contexto viaja con la
 * cadena de `await` y los casos de uso siguen recibiendo el mismo puerto
 * `ProveedorSesion` que antes.
 */
export class Sesion implements ProveedorSesion {
  private readonly almacen = new AsyncLocalStorage<Ambito>();
  /** Ámbito para los procesos sin petición: fases, semilla, scripts. */
  private fuera: Ambito = { rol: "chef", usuario: "Mateo Calderón", usuarioId: "" };

  private actual(): Ambito { return this.almacen.getStore() ?? this.fuera; }
  rolActual() { return this.actual().rol; }
  usuarioIdActual() { return this.actual().usuarioId; }
  usuarioActual() { return this.actual().usuario; }

  cambiar(rol: Rol, usuario: string, usuarioId = "") {
    const a = this.almacen.getStore();
    if (a) { a.rol = rol; a.usuario = usuario; a.usuarioId = usuarioId; }
    else this.fuera = { rol, usuario, usuarioId };
  }

  /** Abre un ámbito aislado. Lo usa el middleware, una vez por petición. */
  enAmbito<T>(fn: () => T): T {
    return this.almacen.run({ ...this.fuera }, fn);
  }
}

export interface Contenedor {
  consultarOperacion: ConsultarOperacion;
  obtenerRecomendaciones: ObtenerRecomendaciones;
  registrarDecision: RegistrarDecision;
  consultarPermisos: ConsultarPermisos;
  registrarMerma: RegistrarMerma;
  consultarEstadisticas: ConsultarEstadisticas;
  consultarMaestros: ConsultarMaestros;
  registrarFeedback: RegistrarFeedback;
  iniciarSesion: IniciarSesion;
  registrarUsuario: RegistrarUsuario;
  inspeccionarModelo: InspeccionarModelo;
  planificarDia: PlanificarDia;
  laboratorio: LaboratorioModelo;
  sesion: Sesion;
  db: Db;
  consultas: ConsultasMongo;
  /** Punto 7: cuentas y sesiones abiertas, para el control de acceso HTTP. */
  usuarios: UsuariosMongo;
  sesiones: SesionesMongo;
}

export async function crearContenedor(
  uri: string, nombreDb = "foodloop", fechaRevision: Date | null = null,
): Promise<Contenedor> {
  const { db } = await conectar(uri, nombreDb);
  await aplicarEsquema(db);
  return armarContenedor(db, new RelojSistema(fechaRevision));
}

/**
 * Las mismas piezas sobre una base ya abierta. Lo usan también el
 * servidor en memoria del prototipo y las pruebas de seguridad, para que
 * lo que se prueba sea exactamente lo que se despliega.
 */
export function armarContenedor(db: Db, reloj: Reloj = new RelojSistema()): Contenedor {
  const sesion = new Sesion();

  const lotes = new LotesMongo(db);
  const catalogo = new CatalogoMongo(db);
  const cargas = new CargasMongo(db);
  const decisiones = new DecisionesMongo(db);
  const trazas = new TrazasMongo(db);
  const maestros = new MaestrosMongo(db);
  const stats = new EstadisticasMongo(db);
  const feedback = new FeedbackMongo(db);
  const usuarios = new UsuariosMongo(db);

  return {
    consultarOperacion: new ConsultarOperacionUC(lotes, decisiones, reloj),
    obtenerRecomendaciones:
      new ObtenerRecomendacionesUC(lotes, catalogo, cargas, trazas, reloj, 3),
    registrarDecision: new RegistrarDecisionUC(decisiones, sesion),
    consultarPermisos: new ConsultarPermisosUC(),
    registrarMerma: new RegistrarMermaUC(lotes, maestros, reloj, sesion),
    consultarEstadisticas: new ConsultarEstadisticasUC(stats, lotes, reloj),
    consultarMaestros: new ConsultarMaestrosUC(maestros),
    registrarFeedback: new RegistrarFeedbackUC(feedback, sesion),
    iniciarSesion: new IniciarSesionUC(usuarios),
    registrarUsuario: new RegistrarUsuarioUC(usuarios),
    inspeccionarModelo: new InspeccionarModeloUC(lotes, catalogo, cargas, reloj),
    planificarDia: new PlanificarDiaUC(lotes, catalogo, cargas, reloj),
    laboratorio: new LaboratorioModeloUC(lotes, catalogo, cargas, reloj),
    sesion, db,
    // El reloj gobierna también las consultas de lectura: al revisar
    // un día pasado, sin él el inventario sale vacío porque todo
    // aparece vencido frente a hoy.
    consultas: new ConsultasMongo(db, lotes, reloj),
    usuarios, sesiones: new SesionesMongo(db),
  };
}
