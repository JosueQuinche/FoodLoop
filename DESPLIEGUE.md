# Publicar FoodLoop en internet (Render + MongoDB Atlas)

Al terminar, FoodLoop responde en una dirección `https://…onrender.com`
con certificado válido y acceso controlado, y sigue pudiendo ejecutarse
en local como respaldo (`npm run prototipo`). Capa gratuita de los dos
servicios, sin tarjeta. Tiempo: unos 30 minutos la primera vez.

Las cuentas de Atlas y de Render son del centro (propuesta, §9): se
crean a su nombre y nadie más necesita sus contraseñas.

> Qué protege cada pieza y por qué está así: [`docs/punto-7-despliegue-seguridad.md`](docs/punto-7-despliegue-seguridad.md).

---

## 1. La base de datos en MongoDB Atlas

1. En **mongodb.com/atlas**, crear un clúster gratuito **M0** (región
   São Paulo o Virginia).
2. **Database Access → Add New Database User**: usuario `foodloop` y una
   contraseña generada (botón *Autogenerate*; solo letras y números).
   Permiso: *Read and write to any database*.
3. **Network Access → Add IP Address → `0.0.0.0/0`**. Render se conecta
   desde direcciones que cambian y no se pueden fijar en la capa
   gratuita; la base queda protegida por usuario, contraseña y TLS.
4. **Connect → Drivers → Node.js**: copiar la cadena de conexión y poner
   la contraseña en lugar de `<db_password>`:

   ```
   mongodb+srv://foodloop:LA_CONTRASEÑA@cluster0.xxxxx.mongodb.net/
   ```

## 2. Cargar los datos del centro en Atlas (desde su computadora)

Si se omite este paso, el servidor encuentra la base vacía en el primer
arranque y carga solo los **datos de ejemplo**. Para publicar con los
registros reales del centro, se cargan antes desde el proyecto:

```bash
# bash (macOS, Linux, Git Bash)
MONGODB_URI="mongodb+srv://foodloop:LA_CONTRASEÑA@cluster0.xxxxx.mongodb.net/" \
CLAVE_INICIAL="una-contraseña-larga-para-las-cuentas" \
npm run importar
```

```powershell
# PowerShell (Windows)
$env:MONGODB_URI="mongodb+srv://foodloop:LA_CONTRASEÑA@cluster0.xxxxx.mongodb.net/"
$env:CLAVE_INICIAL="una-contraseña-larga-para-las-cuentas"
npm run importar
```

`CLAVE_INICIAL` es la contraseña con que se crean las cuatro cuentas
(chef, producción, administración y calidad). **No use `foodloop2026`**:
es pública (está en la pantalla del prototipo) y el servidor publicado
se niega a arrancar mientras alguna cuenta la conserve.

## 3. El servicio en Render

1. Entrar a **render.com** con la cuenta de GitHub que tiene el
   repositorio.
2. **New → Blueprint** → elegir el repositorio. Render lee `render.yaml`
   y propone un único servicio web, `foodloop`.
3. Rellenar los valores que pide:

   | Variable | Valor |
   |---|---|
   | `MONGODB_URI` | la cadena de Atlas del paso 1 |
   | `CLAVE_INICIAL` | la misma del paso 2 (solo se usa si la base estuviera vacía) |
   | `REVISION_FECHA` | `2026-06-23` para recorrer el último día de los registros del centro; vacío para usar el reloj real |

   `SESION_SECRETO` (la clave con que se firman las sesiones) la genera
   Render sola y no hace falta conocerla.
4. **Apply**. La primera compilación tarda unos 5 minutos. El servicio
   queda en `https://foodloop-XXXX.onrender.com` con su certificado
   HTTPS, que Render renueva solo.

## 4. Comprobar la publicación

```bash
VERIFICAR_CORREO=m.calderon@cateringandes.ec VERIFICAR_CLAVE="la-contraseña" \
npm run despliegue:verificar -- https://foodloop-XXXX.onrender.com
```

Debe terminar en `todas pasan · despliegue verificado`. Comprueba el
certificado, la redirección de http a https, las cabeceras de seguridad,
que ningún dato salga sin sesión, el ciclo inicio–cierre de sesión y que
la contraseña de ejemplo no abre ninguna cuenta. El resultado queda en
`evidencias/1-requerimientos/seguridad/despliegue.txt`.

## 5. Cuentas

El alta desde la pantalla está **cerrada** en producción. Las cuentas se
administran desde el proyecto, con `MONGODB_URI` apuntando a Atlas:

```bash
npm run usuarios -- listar
npm run usuarios -- crear d.paredes@cateringandes.ec chef "Diana Paredes" --generar
npm run usuarios -- clave m.calderon@cateringandes.ec
npm run usuarios -- desactivar k.jimenez@cateringandes.ec
npm run usuarios -- cerrar-sesiones a.vega@cateringandes.ec
```

Para que el personal se dé de alta solo, en Render se pone
`REGISTRO=invitacion` y `CODIGO_INVITACION=<código de 8 caracteres o
más>`, y se reparte el código.

## Si algo falla

| Síntoma en el registro de Render | Causa y solución |
|---|---|
| `No se arranca: Configuración insegura … SESION_SECRETO` | El servicio no se creó desde el Blueprint. Añadir `SESION_SECRETO` con 48 caracteres aleatorios. |
| `Base vacía y sin CLAVE_INICIAL` | Definir `CLAVE_INICIAL` o hacer el paso 2. |
| `cuenta(s) conservan la contraseña de ejemplo` | Cambiarlas: `npm run usuarios -- clave <correo>` contra Atlas. |
| `No se pudo arrancar el backend … MongoServerSelectionError` | Falta `0.0.0.0/0` en Network Access de Atlas, o la contraseña de la cadena está mal. |
| La página carga pero «Correo o contraseña incorrectos» | La contraseña de las cuentas es la de `CLAVE_INICIAL` del paso 2. |

## Aviso para la revisión

El plan gratuito duerme el servicio tras 15 minutos sin uso; la primera
carga después tarda hasta un minuto. Conviene abrir el enlace un par de
minutos antes. Cada `git push` a la rama principal vuelve a desplegar.

## Ejecutarlo en local (respaldo)

```bash
npm install
npm run prototipo          # http://localhost:5173 · datos del centro en memoria
```

Mismo control de acceso que en internet (sesión firmada, caducidad,
cierre, atribuciones en el servidor), con las cuentas de ejemplo y su
contraseña `foodloop2026` a la vista, registro abierto y sin HTTPS.
