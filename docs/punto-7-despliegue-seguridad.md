# Punto 7 · Despliegue web y seguridad

Entrega técnica del Punto 7 de la propuesta de alcance. Explica **cómo
se controla ahora el acceso, qué ataque cierra cada pieza, cómo se
publica y cómo se comprueba**.

```bash
npm run seguridad:probar        # 69 pruebas de seguridad del control de acceso, ≈ 15 s
npm run despliegue:verificar -- https://foodloop-XXXX.onrender.com   # la dirección publicada
npm run usuarios -- listar      # gestión de cuentas contra la base de MONGODB_URI
npm run prototipo               # local, como respaldo, con el mismo control de acceso
```

Guía paso a paso de la publicación: [`DESPLIEGUE.md`](../DESPLIEGUE.md).
Salidas en `evidencias/1-requerimientos/seguridad/`: `pruebas.txt`, `ensayo-https-local.txt`
(el ensayo de producción con HTTPS hecho aquí) y `despliegue.txt` (se
escribe al verificar la dirección publicada).

---

## 1. Estado frente a la propuesta

| Compromiso | Estado | Dónde |
|---|---|---|
| Archivo de despliegue y guía (Render + Atlas, capa gratuita) | Rehechos: un solo servicio que sirve interfaz y API en la misma dirección | §6, `render.yaml`, `DESPLIEGUE.md` |
| Base en Atlas, aplicación publicada, HTTPS, acceso controlado | Todo preparado y ensayado aquí con HTTPS real; **la publicación se hace con las cuentas del centro** (propuesta, §9) siguiendo `DESPLIEGUE.md`, y se certifica con `despliegue:verificar` | §6, §8 |
| Conservar la ejecución local como respaldo | `npm run prototipo`, con el mismo control de acceso | §7 |
| **Nuevo:** sesión con token firmado, caducidad y cierre de sesión | Hecho: JWT HS256 en cookie HttpOnly, 8 h, sesión revocable en servidor | §3 |
| **Nuevo:** verificación de atribuciones en el servidor | Hecho: aprobar, modificar, descartar, registrar mermas y ver costos se comprueban en el servidor | §4 |

**Criterio de cierre:** «FoodLoop responde en una dirección de internet
con HTTPS y acceso controlado, y sigue pudiendo ejecutarse localmente».
La parte local está verificada (§8). La dirección de internet queda
verificada cuando `npm run despliegue:verificar -- <url>` termina en
`todas pasan · despliegue verificado`; `npm run verificar:entrega` lo
incluye si se define `FOODLOOP_URL`.

---

## 2. El problema que se corrige

En el prototipo, el perfil viajaba en una cabecera que declaraba el
propio navegador:

```bash
# ANTES: cualquiera aprobaba en nombre del chef con una sola línea
curl -X POST https://…/api/decisiones -H "X-Rol: chef" -H "X-Usuario: Mateo Calderón" \
     -H "Content-Type: application/json" -d '{"recomendacionId":1,"recetaId":3,"accion":"aprobada"}'
```

Además: cualquiera podía crearse una cuenta de chef desde la pantalla de
acceso; los costos se enviaban a todos los perfiles y solo la interfaz
los escondía; y las cuatro cuentas tenían una contraseña pública.

```bash
# AHORA
→ 401 {"error":"Inicia sesión para continuar.","codigo":"SIN_SESION"}
```

`X-Rol` ya no se lee en ningún sitio del servidor.

---

## 3. La sesión

```
 navegador                         servidor                              MongoDB
 ─────────                         ────────                              ───────
 POST /api/sesion  ───────────▶  IniciarSesionUC (dominio): bcrypt   ──▶ usuarios
 {correo, clave}                 abre sesión {jti, cuenta, perfil,   ──▶ sesiones
                                 caduca en 8 h}
                 ◀─── Set-Cookie: foodloop_sesion=<JWT firmado>;
                      HttpOnly; Secure; SameSite=Strict; Path=/api

 GET /api/operacion ─ cookie ─▶  1. firma HMAC-SHA256 correcta
                                 2. no ha caducado (exp)
                                 3. la sesión jti sigue abierta      ──▶ sesiones
                                 4. la cuenta sigue activa y con
                                    el mismo perfil                  ──▶ usuarios
                                 → el perfil sale de la CUENTA
                                 → el caso de uso comprueba la atribución

 DELETE /api/sesion ─────────▶  sesión revocada · cookie borrada
```

| Pieza | Decisión | Por qué |
|---|---|---|
| Token | JWT compacto HS256 escrito con `node:crypto` (`backend/src/infraestructura/seguridad/token.ts`) | Estándar reconocible, sin dependencias nuevas. Solo se acepta `alg: HS256` (cierra el ataque `alg: none`); la firma se compara en tiempo constante |
| Clave de firma | `SESION_SECRETO`, ≥ 32 caracteres; Render la genera | Sin ella, en producción el servidor no arranca |
| Caducidad | 8 h (un turno), `SESION_HORAS` de 1 a 24 | Un equipo olvidado abierto no queda dentro indefinidamente |
| Cierre | Cada token lleva un `jti`; la colección `sesiones` guarda las abiertas (índice TTL) | Una firma válida vale hasta que caduca; el registro en servidor permite cerrarla ya |
| Revocación automática | Cambiar la contraseña, desactivar la cuenta o cambiarle el perfil cierra sus sesiones | Quien deja el centro deja de tener acceso en el acto |
| Dónde viaja | Cookie `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api`; el token **no** va en el cuerpo de la respuesta | Un script inyectado en la página no puede leerla; otra web no puede usarla |
| Al recargar | `GET /api/sesion` devuelve la cuenta (o `null`) | La sesión sobrevive a recargar la página, no a cerrar sesión |
| Contraseñas | bcrypt (coste 10); si el correo no existe se compara igualmente contra un hash de relleno | El tiempo de respuesta no revela qué correos tienen cuenta |

---

## 4. Atribuciones comprobadas en el servidor

La matriz vive en el dominio (`dominio/src/servicios/autorizacion.ts`) y
la aplican los casos de uso, de modo que cualquier adaptador (API, línea
de comandos) queda cubierto:

| Acción | Chef | Producción | Administración | Calidad |
|---|:-:|:-:|:-:|:-:|
| Aprobar / modificar una recomendación | ✓ | ✓ | — | — |
| Descartar una recomendación | ✓ | ✓ | — | ✓ (rechazo sanitario) |
| Registrar mermas | ✓ | ✓ | — (perfil de consulta) | ✓ |
| Recibir importes (costo unitario, valor en riesgo, costo recuperado, valor del inventario) | — | ✓ | ✓ | — |

Los importes se retiran **en el servidor** de toda respuesta a quien no
debe verlos (`sinCostos` en el dominio, aplicado a `res.json` en
`acceso.ts`): antes viajaban a todos y bastaba abrir las herramientas
del navegador para verlos. El `valor` de una puntuación, que no es
dinero, se conserva.

La interfaz se ajusta a lo mismo: el perfil ya no se cambia desde «Mi
perfil» (era un control del prototipo) y la analista administrativa no
ve «Registrar merma».

---

## 5. Otras protecciones

| Amenaza | Protección | Archivo |
|---|---|---|
| Otra web hace que el navegador del usuario actúe por él (CSRF) | Cookie `SameSite=Strict` + las escrituras solo se aceptan desde el propio origen + solo cuerpos JSON (un formulario no puede enviarlos) | `app.ts` |
| Fuerza bruta de contraseñas | 5 fallos por cuenta o 20 por IP en 15 min → 429 con `Retry-After` | `acceso.ts` |
| Alta de cuentas por cualquiera | Registro **cerrado** en producción; opcional por **código de invitación**; abierto solo en local | `configuracion.ts`, `acceso.ts` |
| Contraseña pública del prototipo | Producción no arranca si alguna cuenta la conserva; las cuentas se crean con `CLAVE_INICIAL` | `cuentas.ts`, `servidor.ts` |
| Tráfico sin cifrar | http → https (301) y HSTS de un año; el certificado lo pone y renueva Render | `app.ts` |
| Inyección de scripts, incrustar la app en otra web | Content-Security-Policy (`script-src 'self'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `nosniff` | `app.ts` |
| Fuga de detalles internos | Errores 500 genéricos; JSON mal formado → 400; cuerpo > 200 kB → 413; sin `X-Powered-By`; respuestas de la API `no-store` | `rutas.ts`, `app.ts` |
| Configuración olvidada | Producción valida al arrancar y se niega con un mensaje claro | `configuracion.ts` |

---

## 6. Despliegue

- **Un solo servicio** (`render.yaml`): el backend sirve la API en `/api`
  y la interfaz compilada en el resto. Antes eran dos servicios en dos
  dominios; una cookie de sesión entre dominios distintos exige
  `SameSite=None`, que los navegadores bloquean cada vez más y que
  reabre la puerta al CSRF. En la misma dirección, la cookie es
  `Strict` y no hace falta CORS.
- **Atlas M0** para MongoDB; la cadena de conexión se escribe en el panel
  de Render, nunca en el repositorio. Ningún secreto está en el código.
- **Datos**: `npm run importar` contra Atlas carga los registros del
  centro (y crea las cuentas con `CLAVE_INICIAL`); si la base está
  vacía, el servidor carga los datos de ejemplo.
- **Cuentas**: `npm run usuarios -- listar | crear | clave | desactivar |
  activar | cerrar-sesiones`.

---

## 7. Ejecución local (respaldo)

`npm run prototipo` levanta la misma aplicación HTTP (`crearApp`) sobre
la base en memoria. Lo único que cambia es la configuración por defecto:
clave de firma aleatoria por arranque, registro abierto, cookie sin
`Secure` (no hay certificado) y las cuentas de ejemplo con su
contraseña a la vista. `npm run dev` (con MongoDB local) también sigue
funcionando.

---

## 8. Cómo se ha comprobado

| Comprobación | Resultado |
|---|---|
| `npm run seguridad:probar`: la aplicación que se despliega, en configuración local y de producción, atacada desde fuera | **69 comprobaciones, 14 grupos, todas pasan** |
| `npm run interfaz:revisar`: navegador real; cookie invisible para la página, recarga, cierre de sesión, perfil administrativo | **42 comprobaciones, todas pasan** |
| `npm run modelo:probar`: política de atribuciones y `sinCostos` en el dominio | **140 comprobaciones, todas pasan** |
| Coste de verificar la sesión en cada petición | unos **0,3 ms** (mediana de 300 peticiones, con y sin cookie); tabla de tiempos del Punto 4 actualizada |
| Ensayo de producción con HTTPS real: servidor en `NODE_ENV=production` sirviendo la interfaz compilada, detrás de un proxy TLS con certificado propio (como hace Render) | `despliegue:verificar` → **14 de 14**; navegador sin errores de CSP, tipografías cargadas, cookie `Secure` |

Grupos de `seguridad:probar`: configuración que no arranca insegura;
20 rutas cerradas sin sesión aunque se envíe `X-Rol: chef`; inicio de
sesión y atributos de la cookie; tokens manipulados (perfil cambiado,
`alg: none`, otra clave, caducado, sesión inventada); cierre de sesión;
atribuciones por perfil y atribución correcta con dos usuarios a la vez;
costos por perfil; desactivar y cambiar perfil; gestión de cuentas;
alta por invitación y cerrada; otro origen y cuerpos anómalos; HTTPS y
cabeceras; interfaz servida por el backend; fuerza bruta.

---

## 9. Dónde está cada cosa

| Qué | Archivo |
|---|---|
| Token firmado | `backend/src/infraestructura/seguridad/token.ts` |
| Configuración y validación al arrancar | `backend/src/infraestructura/seguridad/configuracion.ts` |
| Contraseña inicial y comprobación de la de ejemplo | `backend/src/infraestructura/seguridad/cuentas.ts` |
| Inicio, cierre, identificación, costos, límite de intentos, alta | `backend/src/infraestructura/adaptadores/entrada/http/acceso.ts` |
| Aplicación HTTP (HTTPS, cabeceras, origen, interfaz) | `backend/src/infraestructura/adaptadores/entrada/http/app.ts` |
| Sesiones abiertas | `backend/src/infraestructura/adaptadores/salida/mongo/sesiones.ts` |
| Gestión de cuentas | `backend/src/infraestructura/adaptadores/entrada/cli/usuarios.ts` |
| Atribuciones y campos de costo | `dominio/src/servicios/autorizacion.ts` |
| Despliegue | `render.yaml`, `DESPLIEGUE.md`, `backend/.env.example` |
| Pruebas | `herramientas/seguridad/probar-seguridad.ts`, `herramientas/seguridad/verificar-despliegue.ts` |

---

## 10. Limitaciones

- **La publicación no se ha ejecutado desde aquí**: requiere las cuentas
  de Atlas y Render del centro. Está todo listo y ensayado; tras seguir
  `DESPLIEGUE.md`, `despliegue:verificar` certifica la dirección real.
- Sin segundo factor de autenticación ni recuperación de contraseña por
  correo: las contraseñas se restablecen con `npm run usuarios -- clave`.
- El límite de intentos vive en memoria: es correcto con una instancia
  (la capa gratuita) y se reinicia al reiniciar el servicio.
- La sesión caduca a las 8 h desde el inicio, no por inactividad.
- La CSP admite estilos en línea (`'unsafe-inline'` solo en `style-src`),
  porque React los usa en atributos `style`; los scripts siguen limitados
  a los propios.
- Atlas en capa gratuita no permite fijar las IP de Render: la base se
  protege con usuario, contraseña y TLS, no por dirección.
- El plan gratuito de Render duerme el servicio tras 15 min sin uso.
