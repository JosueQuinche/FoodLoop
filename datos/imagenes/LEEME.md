# Imágenes de las recetas

Las imágenes de los platos se guardan **en la base de datos**, en la
colección `imagenes`. Cada receta que tiene imagen lleva el campo
`imagen: { id, mini, alt }` con la referencia a sus dos versiones. La
interfaz las pide a `GET /api/imagenes/:id`, que exige sesión como el
resto de la API, y las muestra en dos sitios:

- **Recomendaciones**: la versión cuadrada (`mini`) en cada tarjeta.
  Las tarjetas entran una tras otra y cada imagen se descubre despacio:
  opacidad, un leve acercamiento y un desenfoque que se disipa en unos
  1,6 s.
- **Ficha de la receta**: la versión panorámica (`id`).

## Contenido de esta carpeta

| Archivo | Para qué |
|---|---|
| `imagenes.csv` | qué imagen va con qué recetas, su descripción (texto alternativo) y dónde está el plato (`foco_x`, `foco_y`) |
| `originales/<imagen>.jpg` | la imagen tal como se entregó |
| `<imagen>.jpg` | recorte 21:9, 1152×494, para la ficha |
| `<imagen>-mini.jpg` | recorte 1:1, 480×480, para la tarjeta |

Hoy hay 80 imágenes enlazadas con 93 recetas:

| Imagen | Recetas |
|---|---|
| arroz-con-pollo | ADIC-002 Arroz con pollo y ensalada · PLA-001 Arroz con pollo |
| estofado-de-pollo | PLA-005 Estofado de pollo |
| pollo-al-horno-con-papas | ADIC-003 Pollo al horno con papas · PLA-012 Pollo al horno |
| locro-de-papa | SOP-017 Locro de papa · ADIC-030 Locro de papa con queso |
| viche-de-pescado | SOP-029 Viche de pescado |
| sopa-oriental-de-pollo | SOP-003 Sopa oriental de pollo |
| chili-de-carne | PLA-017 Chili |
| seco-de-pollo | ADIC-001 Seco de pollo con arroz · PLA-002 Seco de pollo |
| caldo-de-albacora | SOP-010 Caldo de albacora · SOP-012 Sopa de atún |
| lasana-de-carne | ADIC-019 Lasaña de carne |
| chupe-de-pescado | SOP-013 Chupe de pescado |
| locro-de-queso | SOP-018 Locro de queso · SOP-016 Sopa de queso |
| tallarin-verde-con-bistec | PLA-038 Tallarín verde |
| tostadas-de-ajo | APR-043 Tostadas de ajo y hierbas · ADIC-057 Pan de ajo |
| lasana-de-pollo | PLA-040 Lasaña de pollo |
| tallarin-de-carne | PLA-037 Tallarín de carne |
| polvo-de-hierbas | ADIC-063 Polvo de hierbas aromáticas |
| aceite-aromatizado | APR-035 Aceite aromatizado para uso inmediato |
| yuca-con-hierbas | ADIC-050 Yuca cocida con hierbas |
| pollo-al-jugo | PLA-007 Pollo al jugo |
| estofado-de-carne | PLA-006 Estofado de carne · PLA-018 Carne guisada · ADIC-011 Carne guisada con arroz |
| menestra-de-lenteja-con-carne | ADIC-025 Menestra de lenteja con carne |
| chili-con-frejol | ADIC-014 Chili de carne con fréjol |
| pimientos-rellenos | ADIC-015 Pimientos rellenos de carne |
| caldo-de-bola | SOP-005 Caldo de bola |
| budin-de-pan-y-queso | APR-042 Budín salado de pan y queso |
| empanada-de-pollo | ADIC-053 Empanada de pollo · APR-010 Relleno de empanadas de pollo |
| pescado-apanado | ADIC-022 Pescado apanado con ensalada · PLA-022 Pescado apanado |
| chaulafan-de-pollo | PLA-035 Chaulafán · ADIC-018 Arroz chaufa con pollo |
| aderezo-de-tomate-y-albahaca | APR-020 Aderezo de tomate y albahaca |
| bolon-de-verde-con-queso | ADIC-056 Bolón de verde con queso |
| ensalada-de-zanahoria-y-repollo | ADIC-045 Ensalada de zanahoria y repollo |
| pollo-a-la-plancha-con-menestra | ADIC-004 Pollo a la plancha con menestra |
| sopa-de-camaron | SOP-015 Sopa de camarón |
| seco-de-carne | PLA-003 Seco de carne |
| arroz-fiesta | PLA-031 Arroz fiesta |
| churrasco | PLA-019 Churrasco |
| aderezo-de-hierbas | APR-034 Aderezo de hierbas para vegetales |
| arroz-blanco | ADIC-040 Arroz blanco |
| menestra-de-frejol-con-arroz-y-pollo | ADIC-024 Menestra de fréjol con arroz y pollo |
| estofado-de-cerdo-con-papas | ADIC-010 Estofado de cerdo con papas |
| fideos-con-atun | PLA-030 Fideos con atún |
| ensalada-de-pepino-y-tomate | ADIC-049 Ensalada de pepino y tomate |
| carne-en-salsa-de-tomate | ADIC-012 Carne en salsa de tomate |
| caldo-de-torreja | SOP-011 Caldo de torreja |
| enrollado-de-atun | PLA-029 Enrollado de atún |
| tortilla-de-vegetales | ADIC-020 Tortilla de vegetales |
| yapingacho | PLA-041 Yapingacho |
| sanduche-de-queso-y-tomate | ADIC-052 Sánduche de queso y tomate |
| sanduche-de-pollo | ADIC-051 Sánduche de pollo |
| fritada | PLA-014 Fritada |
| encocado-de-pescado | PLA-025 Encocado de pescado |
| pure-de-papa-con-pollo | ADIC-027 Puré de papa con pollo |
| sopa-de-cebada | SOP-027 Sopa de cebada |
| caldo-de-carne | SOP-006 Caldo de carne |
| ensalada-alemana-con-chuleta | PLA-043 Ensalada alemana con chuleta |
| tallarin-de-pollo | PLA-036 Tallarín de pollo |
| alitas-bbq | PLA-013 Alitas BBQ |
| pollo-broaster | PLA-010 Pollo broaster |
| pollo-desmenuzado-en-salsa-criolla | APR-013 Pollo desmenuzado en salsa criolla |
| menestra-de-frejol | ADIC-048 Menestra de fréjol · PLA-032 Arroz con menestra |
| ensalada-de-tomate-y-lechuga | ADIC-044 Ensalada fresca de tomate y lechuga |
| seco-de-chancho | PLA-004 Seco de chancho |
| salsa-verde-de-cilantro | APR-033 Salsa verde de cilantro |
| sudado-de-pescado | PLA-024 Sudado de pescado |
| arroz-aromatizado-con-pimiento | APR-031 Arroz aromatizado con pimiento |
| caldo-de-pollo-con-vegetales | ADIC-035 Caldo de pollo con vegetales |
| espagueti-a-la-bolonesa | ADIC-017 Espagueti a la boloñesa |
| albondigas-en-salsa-criolla | ADIC-013 Albóndigas en salsa criolla |
| atun-guisado-con-papas | ADIC-023 Atún guisado con papas |
| moro-de-lenteja-con-chuleta | ADIC-007 Moro de lenteja con chuleta |
| fideos-salteados-con-vegetales | ADIC-029 Fideos salteados con vegetales |
| limonada-rosa | JUG-008 Limonada rosa |
| laminas-de-fruta-deshidratada | APR-049 Láminas de fruta deshidratada |
| compota-de-fruta-cocida | APR-047 Compota de fruta cocida |
| pollo-guisado-con-vegetales | ADIC-005 Pollo guisado con vegetales |
| sopa-de-letras | SOP-026 Sopa de letras |
| sopa-marinera | SOP-014 Sopa marinera |
| tallarin-bolonesa | PLA-039 Tallarín boloñesa |
| caldo-de-pescado | ADIC-039 Caldo de pescado |

## Añadir o cambiar una imagen

1. Copie la imagen en `originales/` con un nombre en minúsculas y con
   guiones, por ejemplo `originales/seco-de-carne.jpg`.
2. Añada una fila a `imagenes.csv`. Si la imagen sirve para varias
   recetas, separe sus códigos con espacios:

   ```
   seco-de-carne,PLA-003,"Seco de carne con arroz amarillo y maduro",0.5,0.5
   ```

3. Genere los recortes:

   ```bash
   pip install pillow
   python herramientas/imagenes/preparar.py
   ```

4. Cárguelas en la base. En local, `npm run prototipo` importa al
   arrancar. Para MongoDB Atlas, use el mismo comando de `DESPLIEGUE.md`:

   ```bash
   npm run importar -- ./datos
   ```

El importador descarta e informa las filas cuyo archivo falta o cuya
receta no existe. Nunca deja una receta apuntando a una imagen ausente.
Si una receta no tiene imagen, la interfaz dibuja una carátula de color
con el icono de su tipo de proceso.

## Procedencia

Cada imagen guardada lleva `procedencia` como el resto de los datos
(Punto 5). Su clase es «transformado», con la regla `C-IMAGEN-RECORTE`,
y su origen se declara así: «Imagen ilustrativa del plato aportada por
el autor del proyecto; no es una fotografía del centro de producción».
El motor de recomendación no lee las imágenes, de modo que no cambian
ninguna cifra del modelo.

**Para el artículo:** si las imágenes fueron generadas con inteligencia
artificial o tomadas de terceros, hay que declararlo y, en el segundo
caso, comprobar y citar su licencia. Lo más defendible son fotografías
tomadas en el propio centro.
