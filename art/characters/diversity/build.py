"""Pack three new groups alongside the eight original Rocketbox actors."""

import json
from pathlib import Path

from crowd.build import build
from diversity.textiles import fabric
from v2.export import Input

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "target/diversity"
# Name, art direction, target height, pacing in m/s for the gallery only,
# and wardrobe. The simulated route and behaviour remain independent.
CAST = [
    ("f01", "Flor", "Adulta", 1.64, 1.23, ""),
    ("m04", "Martín", "Adulto", 1.84, 1.39, "satchel"),
    ("f15", "Elena", "Mayor", 1.58, 1.04, "glasses"),
    ("m07", "Diego", "Adulto", 1.76, 1.3, ""),
    ("f08", "Lucía", "Joven", 1.71, 1.4, "pack"),
    ("m14", "Raúl", "Mayor", 1.69, 1.1, "glasses"),
    ("f09", "Inés", "Adulta", 1.735, 1.26, ""),
    ("m17", "Andrés", "Deportivo urbano", 1.88, 1.33, "cap sling"),
    ("f02", "Laura", "Administrativa", 1.68, 1.29, "badge"),
    ("m11", "Bruno", "Cafetería", 1.76, 1.33, "apron"),
    ("f05", "Camila", "Joven", 1.61, 1.37, "satchel"),
    ("m01", "Nico", "Joven", 1.79, 1.34, "pack"),
    ("f07", "Valeria", "Adulta", 1.73, 1.24, "glasses"),
    ("m08", "Pablo", "Comerciante", 1.8, 1.2, "badge"),
    ("f12", "Agus", "Joven", 1.66, 1.42, ""),
    ("m16", "Facu", "Joven", 1.82, 1.43, "cap"),
    ("f11", "Ana", "Atención al público", 1.7, 1.26, "badge"),
    ("m12", "Leo", "Adulto", 1.83, 1.34, ""),
    ("f14", "Marta", "Mayor", 1.6, 1.02, "glasses"),
    ("m03", "Héctor", "Mayor", 1.75, 1.08, ""),
    ("f17", "Jose", "Joven", 1.69, 1.39, ""),
    ("m09", "Santi", "Joven", 1.78, 1.45, "pack"),
    ("f13", "Julia", "Adulta", 1.67, 1.2, ""),
    ("m13", "Gonzalo", "Adulto", 1.74, 1.28, "glasses"),
    ("fb1", "Victoria", "Oficina", 1.72, 1.31, ""),
    ("mb1", "Federico", "Ejecutivo", 1.86, 1.37, "glasses"),
    ("m10", "Kevin", "Deportivo urbano", 1.75, 1.27, "cap sling"),
    ("m05", "Ricardo", "En situación de calle", 1.74, 1.18, "roll wool"),
    ("m20", "Daniel", "Cuidacoches", 1.77, 1.26, "vest cap"),
    ("m18", "Damián", "Joven", 1.81, 1.36, ""),
    ("f03", "Malena", "Activista", 1.65, 1.29, "green beads"),
    ("f04", "Sol", "Activista", 1.74, 1.32, "green cap hoops sling trainers"),
]


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    original = json.loads((HERE.parent / "population/people.json").read_text())
    pages = json.loads((HERE.parent / "crowd/pages.json").read_text())[:1]
    bind = {p["key"]: p["bind"] for p in original}
    groups = []
    for i in range(8, 32, 8):
        group = []
        for key, *_ in CAST[i : i + 8]:
            name = key + ".glb"
            src = Input(BASE / name)
            bind[key] = round(
                max(
                    float(src.attribute(j, "POSITION")[:, 1].max())
                    for j in range(len(src.parts))
                ),
                6,
            )
            style = {"model": name}
            if key in ("m05", "f04"):
                style["fabric"] = fabric
            group.append({"key": key, "styles": [style]})
        groups.append(group)
    pages.extend(build(groups, BASE, HERE / "assets"))
    for i, (key, name, role, height, speed, wear) in enumerate(CAST):
        entry = pages[i // 8]["actors"][i % 8]
        assert entry["key"] == key
        entry.update(
            name=name,
            role=role,
            height=height,
            bind=bind[key],
            speed=speed,
            wear=wear.split(),
        )
    write(HERE / "cast.json", pages)
