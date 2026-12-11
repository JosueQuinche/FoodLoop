"""
FoodLoop · Imágenes de las recetas guardadas en la base de datos

Toma las imágenes de datos/imagenes/originales/ y escribe en
datos/imagenes/ los dos recortes que carga el importador en la
colección `imagenes` de MongoDB:

    <imagen>.jpg        1152×494 (21:9)  ficha de la receta
    <imagen>-mini.jpg    480×480 (1:1)   tarjeta de la recomendación

Qué imagen va con qué receta, su descripción (texto alternativo) y el
punto donde está el plato (foco_x, foco_y, fracciones del ancho y del
alto) se declaran en datos/imagenes/imagenes.csv. Recorta en lugar de
deformar y nunca amplía por encima del original.

USO

    pip install pillow
    python herramientas/imagenes/preparar.py

Después, `npm run importar -- ./datos` (o `npm run prototipo`, que
importa al arrancar) guarda las imágenes en la base.
"""

import csv
import sys
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:
    sys.exit("Falta Pillow. Instálalo con:  pip install pillow")

CARPETA = Path(sys.argv[1] if len(sys.argv) > 1 else "datos/imagenes")
ORIGINALES = CARPETA / "originales"
PANORAMICA = (1152, 494)
MINI = 480
CALIDAD = 82


def recortar(im, proporcion, fx, fy):
    ancho, alto = im.size
    if ancho / alto > proporcion:
        nuevo = round(alto * proporcion)
        x = min(max(round(fx * ancho - nuevo / 2), 0), ancho - nuevo)
        return im.crop((x, 0, x + nuevo, alto))
    nuevo = round(ancho / proporcion)
    y = min(max(round(fy * alto - nuevo / 2), 0), alto - nuevo)
    return im.crop((0, y, ancho, y + nuevo))


def guardar(im, destino, tam):
    if im.width > tam[0]:
        im = im.resize(tam, Image.LANCZOS)
    im.save(destino, "JPEG", quality=CALIDAD, optimize=True, progressive=True)
    return destino.stat().st_size


def main():
    with open(CARPETA / "imagenes.csv", encoding="utf-8") as f:
        filas = list(csv.DictReader(f))
    for fila in filas:
        nombre = fila["imagen"].strip()
        origen = next((p for p in ORIGINALES.glob(nombre + ".*")), None)
        if origen is None:
            sys.exit(f"No existe la imagen original de «{nombre}» en {ORIGINALES}")
        im = ImageOps.exif_transpose(Image.open(origen)).convert("RGB")
        fx, fy = float(fila.get("foco_x") or 0.5), float(fila.get("foco_y") or 0.5)
        if im.width < 900:
            print(f"  aviso: {origen.name} mide {im.width} px de ancho; se verá blanda en la ficha")
        a = guardar(recortar(im, PANORAMICA[0] / PANORAMICA[1], fx, fy),
                    CARPETA / f"{nombre}.jpg", PANORAMICA)
        b = guardar(recortar(im, 1.0, fx, fy), CARPETA / f"{nombre}-mini.jpg", (MINI, MINI))
        print(f"  {nombre:28} ficha {a // 1024:4d} KB · tarjeta {b // 1024:3d} KB · {fila['recetas']}")


if __name__ == "__main__":
    main()
