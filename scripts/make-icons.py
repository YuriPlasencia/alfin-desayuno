"""Genera los iconos de la app a partir del logo de bloques de Juntay.

El dibujo original es logo/juntay-bloques-icono.svg (JUN arriba, TAY abajo, sobre azul oscuro);
aquí se parte de su versión en PNG de 1024 px y solo se cambia el tamaño y la forma de cada icono.
El de la pestaña (web/public/favicon.svg) es ese mismo dibujo con las esquinas redondeadas.

    python scripts/make-icons.py
"""

from __future__ import annotations

import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MASTER = os.path.join(ROOT, "logo", "juntay-bloques-icono-1024.png")
OUT_DIR = os.path.join(ROOT, "web", "public", "icons")
RAIL = (18, 32, 90, 255)
ROUND = 0.16  # radio de las esquinas, como parte del lado


def rounded(image: Image.Image) -> Image.Image:
    """El icono con las esquinas redondeadas y transparentes."""
    side = image.width
    mask = Image.new("L", (side, side), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, side - 1, side - 1], radius=int(side * ROUND), fill=255)
    out = image.copy()
    out.putalpha(mask)
    return out


def padded(image: Image.Image, scale: float) -> Image.Image:
    """El dibujo más chico sobre el mismo fondo: Android recorta los iconos «maskable» en círculo."""
    side = image.width
    inner = int(side * scale)
    out = Image.new("RGBA", (side, side), RAIL)
    out.paste(image.resize((inner, inner), Image.LANCZOS), ((side - inner) // 2, (side - inner) // 2))
    return out


def save(image: Image.Image, name: str, size: int) -> None:
    image.resize((size, size), Image.LANCZOS).save(os.path.join(OUT_DIR, name), optimize=True)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    full = Image.open(MASTER).convert("RGBA")
    icon = rounded(full)
    save(icon, "icon-192.png", 192)
    save(icon, "icon-512.png", 512)
    save(icon, "favicon-32.png", 32)
    save(full, "apple-touch-icon.png", 180)
    save(padded(full, 0.8), "icon-maskable-512.png", 512)


if __name__ == "__main__":
    main()
