"""Generate textile variants on body UVs. Never modify head or hair maps."""

import io
import json
from pathlib import Path

import numpy as np
from PIL import Image
from v2.export import Input

HERE = Path(__file__).resolve().parent
# Target standing height, names, fabric dyes (upper / lower), weave.
PEOPLE = {
    "f01": (
        1.64,
        "Flor",
        "Rosa",
        "Petróleo:266566:313743:plaid",
        "Lino:e1d8bc:465d73:stripe",
        "Bordó:733747:393635:plain",
    ),
    "m04": (
        1.84,
        "Martín",
        "Carbón",
        "Roble:92613e:283952:plain",
        "Puerto:244f63:655644:plaid",
        "Musgo:516345:36383d:stripe",
    ),
    "f15": (
        1.58,
        "Elena",
        "Índigo",
        "Oliva:677052:473b36:plain",
        "Vino:883e4b:222931:plaid",
        "Tiza:ccbcab:41485a:stripe",
    ),
    "m07": (
        1.76,
        "Diego",
        "Bahía",
        "Bufanda",
        "Tabaco:90583a:353432:plaid",
        "Grafito:45464b:776a55:stripe",
    ),
    "f08": (
        1.71,
        "Lucía",
        "Ceniza",
        "Cobre:a95332:323742:stripe",
        "Celeste:73a5b5:404852:plain",
        "Ciruela:663657:58524b:plaid",
    ),
    "m14": (
        1.69,
        "Raúl",
        "Piedra",
        "Marino:344966:595957:stripe",
        "Teja:904532:374252:plain",
        "Pino:315349:84775d:plaid",
    ),
    "f09": (1.735, "Inés", "Cuadros", "Puerto", "Arena", "Marinera"),
    "m17": (
        1.88,
        "Andrés",
        "Azul",
        "Rojo:a62830:3d4550:plain",
        "Verde:18716a:353640:stripe",
        "Ocre:bd8032:4c4b47:plain",
    ),
}


def dye(key, src, spec):
    r, g, b = src.transpose(2, 0, 1)
    h, w = r.shape
    x, y = np.meshgrid(np.arange(w) / h, np.arange(h) / h)
    edge = np.minimum(x, 1 - x)
    value = (r + g + b) / 3
    if key == "f01":
        top = (
            (r > g * 1.15)
            & (b > g * 0.93)
            & (value > 24)
            & ((edge > 0.32) | ((y > 0.25) & (y < 0.55)))
        )
        bottom = (edge < 0.325) & (y > 0.55) & (b > r)
    elif key == "f08":
        top = (edge > 0.331) & (y < 0.753) & (value > 30)
        bottom = (edge < 0.33) & (y > 0.56) & (b > r)
    elif key == "f15":
        top = (b > r * 1.13) & (value > 16)
        bottom = (edge < 0.32) & (y > 0.493) & (y < 0.71) & (value > 5)
    elif key == "m07":
        top = (x < 1) & (b > r * 1.17) & (y < 0.82) & ((edge > 0.28) | (y > 0.424))
        bottom = (edge < 0.3) & (edge >= 0) & (y < 0.42) & (b > r)
    else:
        bottom = (edge < 0.31) & (y < 0.448) & (value > 10)
        top = (~bottom) & (y < 0.841) & (value > 14) & (r < g * 1.22)
        if key == "m04":
            top &= (b < g * 1.1) & (value < 85) & ((edge > 0.25) | (y < 0.80))
        if key == "m17":
            top &= b > r * 1.6
        if key == "m14":
            top &= (value > 53) & (y > 0.14)
    _, upper, lower, weave = spec.split(":")
    # Preserve high-frequency folds, seams and textile shading.
    out = src.copy()
    for mask, color in [(top, upper), (bottom, lower)]:
        tint = np.array(list(bytes.fromhex(color)), dtype=np.float32)
        shade = (value / max(10, np.median(value[mask]))) ** 0.84
        if mask is top:
            if weave == "plaid":
                for axis in [x, y]:
                    line = (axis * 17) % 1
                    shade *= np.where(line < 0.25, 0.72, 1)
                    shade += np.where(abs(line - 0.55) < 0.026, 0.29, 0)
            if weave == "stripe":
                shade *= np.where(y * 26 % 1 < 0.19, 0.63, 1)
        out[mask] = shade[mask, None] * tint
    return Image.fromarray(np.clip(out, 0, 255).astype("uint8"))


def build():
    people = []
    for key, (height, name, *looks) in PEOPLE.items():
        styles = []
        for i, spec in enumerate(looks):
            file = {
                "f09": ["plaid", "harbor", "sand", "sailor"],
                "m07": ["jacket", "scarf", "jacket", "jacket"],
            }.get(key, [key] * 4)[i]
            folder = {"f09": "resident", "m07": "v2"}.get(key, "population")
            path = HERE.parent / folder / (file + ".glb")
            data = Input(path)
            doc = data.doc
            assert len(doc["skins"][0]["joints"]) == 80
            assert [a["name"] for a in doc["animations"]] == [
                "wait",
                "walk",
                "left",
                "right",
            ]
            assert len(data.parts) == len(doc["materials"])
            for j in range(len(data.parts)):
                np.testing.assert_allclose(
                    data.attribute(j, "WEIGHTS_0").sum(1), 1, atol=1e-5
                )
                assert data.attribute(j, "JOINTS_0").max() < 80
            bind = max(
                float(data.attribute(j, "POSITION")[:, 1].max())
                for j in range(len(data.parts))
            )
            entry = {
                "name": spec.split(":")[0],
                "model": f"../{folder}/{path.name}",
                "triangles": sum(
                    doc["accessors"][p["indices"]]["count"] // 3 for p in data.parts
                ),
                "maps": len(doc["images"]),
                "materials": len(data.parts),
                "bytes": path.stat().st_size,
            }
            if ":" in spec:
                image = doc["images"][0 if key == "m07" else 1]
                src = np.array(
                    Image.open(io.BytesIO(data.view(image["bufferView"]))).convert(
                        "RGB"
                    ),
                    dtype=np.float32,
                )
                target = HERE / f"{key}-{i}.jpg"
                dye(key, src, spec).save(
                    target, quality=90, subsampling=0, optimize=True
                )
                entry.update(texture=target.name, extra=target.stat().st_size)
            styles.append(entry)
        people.append(
            {
                "key": key,
                "name": name,
                "height": height,
                "bind": round(bind, 6),
                "styles": styles,
            }
        )
    (HERE / "people.json").write_text(
        json.dumps(people, indent=2, ensure_ascii=False) + "\n"
    )


if __name__ == "__main__":
    build()
