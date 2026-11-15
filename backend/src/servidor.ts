/**
 * FoodLoop · Arranque del backend
 *
 * DÓNDE ESTÁ EL MODELO
 *
 * Aquí no. Esta carpeta no contiene ninguna regla del modelo de
 * recomendación: el backend recibe peticiones, lee y escribe documentos
 * y llama a casos de uso.
 *
 * El modelo vive en `dominio/src/servicios/motor/`, un paquete aparte,
 * repartido en las seis etapas que lo componen:
 *
 *   e1-entrada.ts         normaliza la entrada y recibe el instante
 *   e2-restricciones.ts   las seis reglas duras, ANTES de puntuar
 *   e3-caracteristicas.ts siete valores en [0,1] por candidata
 *   e4-puntuacion.ts      suma ponderada, guardando cada término
 *   e5-ordenamiento.ts    orden y desempates declarados
 *   e6-explicacion.ts     descompone la puntuación y el contrafactual
 *
 * y los parámetros en `pesos.ts`, separados del código que los aplica.
 *
 * Está así para que el motor pueda ejecutarse, probarse y auditarse sin
 * servidor ni base de datos. `npm run verificar` lo comprueba en cada
 * compilación. La documentación completa está en `backend/README.md`.
 */
import "dotenv/config";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { crearContenedor } from "./infraestructura/configuracion/contenedor";
import { crearApp } from "./infraestructura/adaptadores/entrada/http/app";
import { leerConfiguracion, ErrorConfiguracion } from "./infraestructura/seguridad/configuracion";
import { cuentasConClaveDeEjemplo } from "./infraestructura/seguridad/cuentas";

const PUERTO = Number(process.env.PORT ?? 3001);
const URI = process.env.MONGODB_URI ?? "mongodb://localhost:27017";
const NOMBRE_DB = process.env.MONGODB_DB ?? "foodloop";

/**
 * Fecha de revisión histórica, opcional.
 *
 * Un conjunto de datos histórico no puede alimentar un panel «en vivo»:
 * los registros del centro van de enero a junio de 2026, de modo que con
 * el reloj del sistema aparecen todos vencidos y el panel sale vacío.
 * Declarando REVISION_FECHA en el .env, el sistema se sitúa en esa fecha
 * y puede recorrerse la operación de ese día.
 *
 * No falsea nada: los registros conservan su fecha. Lo que se mueve es
 * el instante desde el que se los mira, que es el único parámetro que el
 * motor necesita y que ya recibía por la etapa 1 en lugar de leerlo del
 * reloj. La interfaz avisa con una banda en cada pantalla.
 *
 * Ausente —que es lo normal— el sistema usa el reloj del sistema. Es
 * decir, una instalación real no tiene que hacer nada para comportarse
 * como debe; la revisión hay que pedirla expresamente.
 */
const REVISION = process.env.REVISION_FECHA?.trim();

/** La interfaz compilada, que en producción sirve el propio backend (mismo origen). */
const FRONTEND_POR_DEFECTO = fileURLToPath(new URL("../../frontend/dist", import.meta.url));

function salir(lineas: string[]): never {
  console.error("\n  " + lineas.join("\n  ") + "\n");
  process.exit(1);
}

async function arrancar() {
  // Punto 7: en producción, una configuración insegura no arranca.
  let config;
  try {
    config = leerConfiguracion({
      ...process.env,
      FRONTEND_DIST: process.env.FRONTEND_DIST
        ?? (existsSync(FRONTEND_POR_DEFECTO) ? FRONTEND_POR_DEFECTO : undefined),
    });
  } catch (e) {
    if (e instanceof ErrorConfiguracion) salir(["No se arranca: " + e.message]);
    throw e;
  }

  const fechaRevision = REVISION ? new Date(`${REVISION}T12:00:00`) : null;
  if (REVISION && Number.isNaN(fechaRevision!.getTime()))
    salir([`REVISION_FECHA no es una fecha válida: "${REVISION}".`,
      "El formato es AAAA-MM-DD, por ejemplo 2026-06-23.",
      "Corrígela en backend/.env, o coméntala para usar el reloj del sistema."]);

  const contenedor = await crearContenedor(URI, NOMBRE_DB, fechaRevision);

  // En un despliegue nuevo la base existe pero está vacía. Sembrar aquí
  // evita tener que cargar los datos a mano. Se comprueba el recetario:
  // unas mermas vacías pueden ser legítimas, un recetario vacío nunca.
  const recetas = await contenedor.db.collection("recetas").countDocuments();
  if (recetas === 0) {
    if (config.produccion && !process.env.CLAVE_INICIAL?.trim())
      salir(["Base vacía y sin CLAVE_INICIAL: no se crean cuentas con la contraseña de ejemplo en producción.",
        "Defina CLAVE_INICIAL (la contraseña de las cuatro cuentas iniciales) y vuelva a desplegar."]);
    console.log("  Base vacía: cargando datos iniciales…");
    const { sembrar } = await import(
      "./infraestructura/adaptadores/salida/mongo/semilla");
    await sembrar(contenedor.db);
  }

  // Punto 7: publicado, ninguna cuenta puede seguir con la contraseña
  // que aparece en la documentación del prototipo.
  if (config.produccion) {
    const expuestas = await cuentasConClaveDeEjemplo(contenedor.db);
    if (expuestas.length)
      salir([`No se arranca: ${expuestas.length} cuenta(s) conservan la contraseña de ejemplo:`,
        ...expuestas.map((c) => `  · ${c}`),
        "Cámbielas con: npm run usuarios -- clave <correo>   (con MONGODB_URI apuntando a esta base)"]);
  }

  const app = crearApp(contenedor, {
    config,
    // La interfaz pregunta por esta ruta para avisar de que lo que se está
    // mirando es un recorrido histórico y no la operación de hoy.
    rutasPublicas: (r) => r.get("/revision", (_req, res) => {
      res.json({ revisando: fechaRevision ? fechaRevision.toISOString() : null, origen: NOMBRE_DB });
    }),
  });

  app.listen(PUERTO, () => {
    console.log(`\n  Backend FoodLoop en el puerto ${PUERTO} · ${config.produccion ? "PRODUCCIÓN" : "desarrollo"}`);
    console.log(`  MongoDB: ${URI.replace(/:[^:@/]+@/, ":****@")} · base ${NOMBRE_DB}`);
    console.log(`  Sesión firmada, ${config.duracionHoras} h · registro ${config.registro}`
      + (config.secretoEfimero ? " · clave de firma temporal (defina SESION_SECRETO)" : ""));
    console.log(config.frontend ? `  Interfaz servida desde ${config.frontend}` : "  Sin interfaz (solo API)");
    console.log(fechaRevision
      ? `  REVISIÓN HISTÓRICA situada en ${REVISION}. Quita REVISION_FECHA`
        + " del .env para usar el reloj del sistema.\n"
      : "  Reloj del sistema\n");
  });
}

arrancar().catch((e) => {
  console.error("\n  No se pudo arrancar el backend:\n ", e.message);
  console.error("\n  Revisa MONGODB_URI en backend/.env: debe ser la misma");
  console.error("  cadena con la que te conectas en MongoDB Compass.");
  console.error("  Si la contraseña lleva @ # / %, va codificada (@ es %40).\n");
  process.exit(1);
});
