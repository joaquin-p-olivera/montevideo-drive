"""Compare the TA library against a built Solano directory and static placements."""

import csv
import json
import logging
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

from ..finishes.audit import decode
from ..ktx2.encode import ROOT
from ..ktx2.subset import subset

HERE = Path(__file__).resolve().parent
DOCS = ROOT.parents[2] / "docs/art/technical/rivera/integration"
PUBLIC = ROOT.parents[2] / "web/public/models/buceo/solano"


def placements():
    return json.loads(subprocess.check_output(["node", HERE / "sites.mjs"]))


def inspect(path):
    doc, _ = decode(path.read_bytes())
    parts = [p for m in doc["meshes"] for p in m["primitives"]]
    counts = [doc["accessors"][p["indices"]]["count"] for p in parts]
    if any(p.get("mode", 4) != 4 for p in parts) or any(c % 3 for c in counts):
        raise ValueError(path)
    maps = [i["uri"] for i in doc["images"]]
    if any(Path(m).name != m or not (path.parent / m).is_file() for m in maps):
        raise ValueError(path)
    return {
        "bytes": path.stat().st_size,
        "triangles": sum(counts) // 3,
        "primitives": len(parts),
        "materials": len(doc["materials"]),
        "maps": "|".join(maps),
    }


def compare(public, files):
    actual = {
        p.relative_to(public)
        for p in public.rglob("*")
        if p.suffix in {".glb", ".png", ".ktx2"}
    }
    if actual != files:
        raise ValueError(
            f"Unexpected or missing files in build: {sorted(actual ^ files)}"
        )
    for name in files:
        if (public / name).read_bytes() != (ROOT / name).read_bytes():
            raise ValueError(f"Different build content: {name}")


def collect(probe, public=PUBLIC):
    assets = {**probe["blockAssets"], "": ["coffee", "books", "open-coffee"]}
    selected = {Path(f) / m for f, names in assets.items() for m in names}
    sites = Counter(Path(s["family"]) / s["model"] for s in probe["sites"])
    if sites.keys() != {
        p for p in selected if p.parent.as_posix() not in (".", "interiors")
    }:
        raise ValueError("Review placement coverage before publishing")
    rows = []
    used = Counter()
    published = set()
    groups = {}
    for path in sorted(ROOT.rglob("*.glb")):
        rel = path.relative_to(ROOT)
        stem, level = rel.stem.rsplit("-", 1)
        key = rel.parent / stem
        groups.setdefault(key, set()).add(level)
        info = inspect(path)
        images = [rel.parent / name for name in info["maps"].split("|")]
        used.update(images)
        mode = "library"
        if key in selected:
            published.update([rel, *images])
            mode = "block" if key in sites else "store-option"
        rows.append(
            dict(
                model=key.as_posix(),
                lod=int(level),
                route=mode,
                sites=sites[key],
                **info,
            )
        )
    if selected - groups.keys() or any(
        levels != {"0", "1", "2"} for levels in groups.values()
    ):
        raise ValueError("Missing published model or incomplete LOD triplet")
    compare(public, published)
    metrics = json.loads((DOCS.parent / "ktx2/metrics.json").read_text())["maps"]
    if set(used) != {Path(k) for k in metrics}:
        raise ValueError("Stale KTX2 inventory")
    maps = []
    for path in sorted(ROOT.rglob("*.png")):
        key = path.relative_to(ROOT)
        name = key.as_posix()
        if key not in used and name != "wear/masks.png":
            raise ValueError(f"Unreferenced map: {name}")
        ktx = ROOT / "ktx2/maps" / key.with_suffix(".ktx2")
        maps.append(
            {
                "path": name,
                "glbs": used[key],
                "published": int(key in published),
                "png": path.stat().st_size,
                "ktx2": ktx.stat().st_size if ktx.exists() else 0,
                "decision": metrics.get(name, {}).get("decision", "authoring"),
            }
        )
    return rows, maps, sorted(p.as_posix() for p in published if p.suffix == ".glb")


def summarize(rows, maps):
    result = {}
    for family in sorted({Path(r["model"]).parent.as_posix() for r in rows}):
        models = [r for r in rows if Path(r["model"]).parent.as_posix() == family]
        images = [
            m for m in maps if Path(m["path"]).parent.as_posix() == family and m["glbs"]
        ]
        result[family] = {
            "models": len(models) // 3,
            "showcase": [
                Path(r["model"]).name
                for r in models
                if r["route"] != "library" and not r["lod"]
            ],
            "glb_bytes": sum(r["bytes"] for r in models),
            "png_bytes": sum(m["png"] for m in images),
            "mixed_bytes": sum(m["ktx2"] or m["png"] for m in images),
        }
    return result


def write(out=DOCS):
    probe = placements()
    if not probe["shop"].get("anchor"):
        raise ValueError("No shop anchor")
    rows, maps, models = collect(probe)
    with tempfile.TemporaryDirectory() as tmp:
        mixed = subset(ROOT, Path(tmp), models)
        mixed["glb_bytes"] = sum((Path(tmp) / m).stat().st_size for m in models)
    report = {
        "families": summarize(rows, maps),
        "published_glb_bytes": sum(r["bytes"] for r in rows if r["route"] != "library"),
        "mixed_trial": mixed,
        "sites": probe["sites"],
        "shop": probe["shop"],
    }
    out.mkdir(parents=True, exist_ok=True)
    for file, items in (("models", rows), ("maps", maps)):
        with (out / f"{file}.csv").open("w", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(items[0]), lineterminator="\n")
            writer.writeheader()
            writer.writerows(items)
    for file, data in (("report", report), ("showcase", models)):
        (out / f"{file}.json").write_text(json.dumps(data, indent=2) + "\n")
    logging.getLogger(__name__).info(
        "Audited %d GLBs and %d PNG files", len(rows), len(maps)
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    write()
