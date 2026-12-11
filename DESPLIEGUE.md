# Publicar FoodLoop en internet (Vercel + MongoDB Atlas)

Al terminar, FoodLoop responde en una dirección `https://….vercel.app`
(o en un dominio propio) con certificado HTTPS, la base de datos en
MongoDB Atlas y acceso controlado. Sigue pudiendo ejecutarse en local
como respaldo (`npm run prototipo`). Los dos servicios se usan en su capa
gratuita y no piden tarjeta. La primera vez se tarda unos 30 minutos.

Las cuentas de Atlas y de Vercel deben ser del centro o de quien
sustenta el trabajo. Nadie más necesita sus contraseñas.

> Por qué cada pieza está así: [`docs/punto-7-despliegue-seguridad.md`](docs/punto-7-despliegue-seguridad.md).

## Cómo queda en Vercel

```
https://foodloop-xxxx.vercel.app
   /                  interfaz (archivos estáticos en la red de Vercel)
   /api/...           una función Node 22: la misma aplicación Express
                      y el mismo control de acceso que en local
                             │
                             ▼
                      MongoDB Atlas (M0) · TLS · usuario y contraseña
```

La interfaz y la API comparten la misma dirección, así que la cookie de
sesión es `SameSite=Strict` y no hace falta CORS. `npm run vercel-build`
produce esa estructura en `.vercel/output/` y Vercel la publica tal cual.
Antes de publicar, `npm run vercel:probar` la ensaya en su computadora
con 36 comprobaciones.

---

## 0. Antes de empezar (en su computadora)

```bash
npm install
npm run vercel:probar
```

Debe terminar en `todas pasan · listo para publicar en Vercel`.

El proyecto tiene que estar en un repositorio de **GitHub**. Vercel
vuelve a publicar con cada `git push`.

## 1. La base de datos en MongoDB Atlas

1. En **mongodb.com/atlas**, cree un clúster gratuito **M0**. Elija la
   región AWS `us-east-1` (Virginia), la misma que usa Vercel por defecto
   para las funciones. Así cada consulta tarda menos.
2. **Database Access → Add New Database User**:
   - usuario `foodloop`;
   - una contraseña generada con el botón *Autogenerate* (solo letras y
     números);
   - permiso *Read and write to any database*.
3. **Network Access → Add IP Address → `0.0.0.0/0`**. Vercel se conecta
   desde direcciones que cambian y no se pueden fijar en el plan
   gratuito. La base queda protegida por usuario, contraseña y TLS.
4. **Connect → Drivers → Node.js**: copie la cadena de conexión y ponga
   la contraseña en lugar de `<db_password>`:

   ```
   mongodb+srv://foodloop:LA_CONTRASEÑA@cluster0.xxxxx.mongodb.net/
   ```

## 2. Elegir la contraseña de las cuentas

`CLAVE_INICIAL` es la contraseña con que se crean las cuatro cuentas
(chef, producción, administración y calidad). Use una larga, de 12
caracteres o más.

**No use `foodloop2026`.** Es la contraseña pública del prototipo y la
aplicación publicada no atiende mientras alguna cuenta la conserve.

## 3. Cargar los datos del centro en Atlas (desde su computadora)

En Vercel no se cargan datos: la función responde «La base de datos está
vacía» hasta que se haga este paso.

Desde la carpeta del proyecto, en bash (macOS, Linux o Git Bash):

```bash
MONGODB_URI="mongodb+srv://foodloop:LA_CONTRASEÑA@cluster0.xxxxx.mongodb.net/" CLAVE_INICIAL="su-contraseña-larga" npm run importar -- ./datos
```

En PowerShell (Windows):

```powershell
$env:MONGODB_URI="mongodb+srv://foodloop:LA_CONTRASEÑA@cluster0.xxxxx.mongodb.net/"
$env:CLAVE_INICIAL="su-contraseña-larga"
npm run importar -- ./datos
```

Debe imprimir el recuento de cada colección: 1 577 lotes del centro,
recetario, operación diaria y las cuatro cuentas. El importador no borra
las cuentas ni las decisiones ya registradas. Las decisiones pasan a
`decisiones_historicas` antes de recargar, así que se puede repetir sin
perder nada.

## 4. El proyecto en Vercel

1. Entre en **vercel.com** con la cuenta de GitHub que tiene el
   repositorio.
2. **Add New → Project** → elija el repositorio.
3. En la pantalla de configuración:
   - **Framework Preset:** `Other`. `vercel.json` ya fija los comandos:
     `npm ci --include=dev` y `npm run vercel-build`.
   - **Root Directory:** la carpeta donde está este archivo (la raíz del
     repositorio, si FoodLoop está en la raíz).
   - **Environment Variables:**

   | Variable | Valor |
   |---|---|
   | `MONGODB_URI` | la cadena de Atlas del paso 1 |
   | `MONGODB_DB` | `foodloop` |
   | `SESION_SECRETO` | 48 caracteres aleatorios: ejecute `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` y pegue el resultado |
   | `REVISION_FECHA` | `2026-06-23` para situarse en el último día de los registros del centro (recomendado para la sustentación); vacío para usar el reloj real |
   | `REGISTRO` | `cerrado` (opcional; es el valor por defecto en producción) |

4. **Deploy**. La primera construcción tarda 2 o 3 minutos. Al terminar,
   Vercel muestra la dirección `https://<proyecto>.vercel.app`, con su
   certificado HTTPS, que se renueva solo.

**Atajo para Atlas.** En **Vercel → Storage → MongoDB Atlas**, la
integración oficial crea el clúster y define `MONGODB_URI` sola. Si la
usa, haga después el paso 3 con esa cadena.

## 5. Dominio propio (opcional)

1. Vercel → el proyecto → **Settings → Domains → Add**. Escriba, por
   ejemplo, `foodloop.ec` o `foodloop-tesis.com`.
2. Hay dos formas de tener el dominio:
   - **Comprarlo en Vercel**, en esa misma pantalla. La configuración es
     automática.
   - **Comprarlo en otro registrador** (Namecheap, Cloudflare, NIC.ec…) y
     crear el registro DNS que Vercel indica: un `A` a `76.76.21.21` para
     el dominio raíz, o un `CNAME` a `cname.vercel-dns.com` para un
     subdominio como `app.midominio.com`.
3. Vercel emite el certificado HTTPS del dominio en unos minutos. La
   dirección `.vercel.app` sigue funcionando.

Coste orientativo por año: un `.com` cuesta entre 10 y 20 USD y un
`.ec`, entre 35 y 60 USD. La dirección `https://<proyecto>.vercel.app` es
gratuita y basta para la demostración.

## 6. Comprobar la publicación

```bash
VERIFICAR_CORREO=m.calderon@cateringandes.ec VERIFICAR_CLAVE="su-contraseña-larga" npm run despliegue:verificar -- https://<proyecto>.vercel.app
```

En PowerShell, defina antes las dos variables con
`$env:VERIFICAR_CORREO="…"` y `$env:VERIFICAR_CLAVE="…"`.

Debe terminar en `todas pasan · despliegue verificado`. Comprueba:
- el certificado y la redirección de http a https;
- las cabeceras de seguridad;
- que ningún dato salga sin sesión;
- el ciclo de inicio y cierre de sesión;
- que la contraseña de ejemplo no abre ninguna cuenta.

El resultado queda en `evidencias/1-requerimientos/seguridad/despliegue.txt`.
También lo ejecuta `npm run verificar:entrega` si se define
`FOODLOOP_URL=https://…`.

## 7. Cuentas

En producción el alta desde la pantalla está **cerrada**. Las cuentas se
administran desde el proyecto, con `MONGODB_URI` apuntando a Atlas:

```bash
npm run usuarios -- listar
npm run usuarios -- crear d.paredes@cateringandes.ec chef "Diana Paredes" --generar
npm run usuarios -- clave m.calderon@cateringandes.ec
npm run usuarios -- desactivar k.jimenez@cateringandes.ec
npm run usuarios -- cerrar-sesiones a.vega@cateringandes.ec
```

Para las sesiones de evaluación con usuarios (Punto 9) conviene crear una
cuenta por participante. Así cada decisión y cada valoración queda
atribuida (`docs/punto-9-validacion-cierre.md`). Para que el personal se
dé de alta solo, defina en Vercel `REGISTRO=invitacion` y
`CODIGO_INVITACION=<código de 8 caracteres o más>`, vuelva a desplegar y
reparta el código.

## Si algo falla

Los mensajes aparecen en la pantalla de inicio de sesión y en Vercel →
el proyecto → **Logs**.

| Mensaje | Causa y solución |
|---|---|
| `Falta MONGODB_URI` | Añadir la variable en Settings → Environment Variables y volver a desplegar (Deployments → ⋯ → Redeploy). |
| `Configuración insegura … SESION_SECRETO` | Añadir `SESION_SECRETO` (paso 4) y volver a desplegar. |
| `La base de datos está vacía` | Hacer el paso 3 con la misma `MONGODB_URI`. |
| `cuenta(s) conservan la contraseña de ejemplo` | Repetir el paso 3 con `CLAVE_INICIAL`, o `npm run usuarios -- clave <correo>` contra Atlas. |
| `No se pudo conectar con la base de datos … Server selection timed out` | Falta `0.0.0.0/0` en Network Access de Atlas, o la contraseña de la cadena está mal. |
| `bad auth : authentication failed` | Usuario o contraseña de Atlas mal copiados en `MONGODB_URI`. |
| La página carga pero dice «Correo o contraseña incorrectos» | La contraseña de las cuentas es la de `CLAVE_INICIAL` del paso 3. |
| El panel sale vacío | Falta `REVISION_FECHA=2026-06-23`: con el reloj real, los lotes de enero a junio de 2026 están vencidos. |

## Aviso para la sustentación

- La primera petición tras un rato sin uso tarda 1 o 2 segundos más: la
  función abre la conexión con Atlas. Las siguientes son inmediatas.
  Conviene abrir el enlace unos minutos antes.
- Lleve siempre el respaldo local preparado (`npm run prototipo`), por si
  falla la red del aula.

## Ejecutarlo en local (respaldo)

```bash
npm install
npm run prototipo
```

Se abre en `http://localhost:5173` con los datos del centro en memoria.
Tiene el mismo control de acceso que en internet: sesión firmada,
caducidad, cierre y atribuciones comprobadas en el servidor. Cambia que
las cuentas de ejemplo usan la contraseña `foodloop2026`, el registro
está abierto y no hay HTTPS.

## Alternativa: Render

`render.yaml` se conserva por si se prefiere Render en lugar de Vercel:
un único servicio Express que sirve la interfaz y la API (`npm run
start`). Se crea con **New → Blueprint** sobre el repositorio, con las
mismas variables de la tabla del paso 4. `SESION_SECRETO` la genera
Render. El plan gratuito de Render duerme el servicio a los 15 minutos
sin uso y la primera carga después tarda hasta un minuto.
