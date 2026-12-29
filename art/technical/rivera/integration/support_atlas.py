"""North-up site plans from the offline Buceo surface samples."""

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def render(rows, out):
    colors = dict(r="#495868", b="#9e8c7d", w="#e8e1cd", g="#a3cbaa")
    title = ImageFont.truetype("DejaVuSans-Bold.ttf", 23)
    body = ImageFont.truetype("DejaVuSans.ttf", 14)
    small = ImageFont.truetype("DejaVuSans-Bold.ttf", 12)
    for start in range(0, len(rows), 48):
        batch = rows[start:start + 48]
        page = Image.new("RGB", (1144, 108 + 175 * ((len(batch) + 7) // 8)), "#f7f9fb")
        draw = ImageDraw.Draw(page)
        ink = "#142b3b"
        draw.text((18, 12), "Buceo    /    Apoyos en calzada", ink, font=title)
        draw.text((1122, 16), f"F0-118     ·     {start + 1}–{start + len(batch)} de {len(rows)}", ink, font=body, anchor="ra")
        for i, (label, color) in enumerate(zip(["Calzada", "Edificio", "Vereda", "Margen"], colors.values())):
            x = 20 + 108 * i
            draw.rectangle((x, 57, x + 14, 71), color)
            draw.text((x + 20, 55), label, ink, font=body)
        draw.text((1122, 55), "× origen     ● destino      /      Norte arriba    ·    Escala variable", ink, font=body, anchor="ra")
        for i, row in enumerate(batch):
            x, y = 18 + 140 * (i % 8), 92 + 175 * (i // 8)
            tile = Image.new("RGB", (128, 128))
            tile.putdata([tuple(bytes.fromhex(colors[p][1:])) for p in row["pixels"]])
            page.paste(tile, (x, y))
            dx, dy = row["dx"], row["dy"]
            a, b = x + 64 - dx, y + 64 - dy
            u, v = x + 64 + dx, y + 64 + dy
            draw.line((a, b, u, v), ink, width=2)
            for s in (-1, 1):
                draw.line((a - 3, b - s * 3, a + 3, b + s * 3), "#ff542f", width=2)
            draw.ellipse((u - 3, v - 3, u + 3, v + 3), "#00f4d3", ink)
            draw.text((x, y + 135), row["id"], ink, font=small)
            draw.text((x + 128, y + 135), f"{row['d']:.1f} m", ink, font=small, anchor="ra")
        page.save(out / f"atlas-{start // 48 + 1}.png")


if __name__ == "__main__":
    render(json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2]))
