"""Refresh a Centro comparison from one verified architecture workflow artifact."""
import argparse
import json
import logging
import math
from pathlib import Path

from regional_architecture_preview import validate
from regional_pbr_context import verify
from regional_world import digest, read, require

WEB = Path(__file__).resolve().parents[1]


def ranges(tile, owner):
    """Each owner needs one contiguous draw range per GLB primitive."""
    spans = [span for w in tile["walls"] if w["buildingId"] == owner for span in w["ranges"]["near"]]
    result = []
    for i in range(tile["lods"]["near"]["primitives"]):
        parts = sorted((s["firstTriangle"], s["count"]) for s in spans if s["primitive"] == i)
        start = end = parts[0][0] if parts else 0
        for first, count in parts:
            require(first == end, "Disjoint owner ranges")
            end += count
        result.append([start, end-start])
    return result


def refresh(folder, index, run):
    queue = read(folder/"queue.json")
    report = read(folder/"recognition.json")
    preview = read(folder/"preview/facades.json")
    verify(index, "regional-front-index")
    verify(preview, "regional-front-preview")
    validate(report, queue, index)
    batch = report["batch"]
    require(batch in (1, 653) and run > 0 and report["recovery"]["budget"] > 0, "Expected a Centro recovery")
    source = WEB/"src"/"centro"
    original = read(source/f"review-{batch}.json")
    tile, = preview["tiles"]
    require(preview["inspectionOnly"] and preview["photoRevision"] == report["revision"]
            and preview["indexRevision"] == index["revision"]
            and tile["id"] == report["tile"] == original["tile"]
            and len(tile["walls"]) == original["panels"], "Wrong preview")
    job = queue["jobs"][batch-1]
    targets = {w["wallId"]: w for w in job["walls"]}
    require(set(targets) == {w["wallId"] for w in original["walls"]}, "Changed batch membership")
    require(tile["lods"]["far"] == original["lods"]["far"], "Changed distant geometry")
    result = dict(batch=batch, run=run, originalRevision=original["revision"],
                  revision=report["revision"], counts=report["counts"],
                  budget=report["recovery"]["budget"], walls={})
    lookup = {w["wallId"]: w for w in tile["walls"]}
    for old in original["walls"]:
        key = old["wallId"]
        wall, target, row = lookup[key], targets[key], report["walls"][key]
        owner = original["buildings"][old["label"][0]]
        # Runner math libraries can differ by one ULP in normalized directions and widths.
        require(wall["buildingId"] == target["buildingId"] == owner["id"]
                and target["sources"] == dict.fromkeys(old["sources"], original["date"])
                and old["baseLocal"] == wall["baseLocal"]
                and all(math.isclose(a, b, abs_tol=1e-12, rel_tol=0) for k in ("right", "sizeM")
                        for a, b in zip(old[k], wall[k], strict=True))
                and wall["architecture"]["typology"] == owner["typology"], "Changed inspection frame")
        # Only C1 has the original opening rectangles needed by the comparison overlay.
        # Refuse a different pair or a new finding until the review is updated.
        details = wall["photoReview"]
        require(len(details) == int("window" in old) and all(
            detail["kind"] == "window" and detail["imageIds"] == old["window"]["imageIds"]
            and detail["rectM"] == old["window"]["rectM"] and detail["action"] == "repositioned"
            for detail in details), "Recheck opening references before publishing")
        views = []
        for view in row["views"]:
            image = view["imageId"]
            origin = ("indexed" if image in target["sources"] else
                      "inventory" if image in report["recovery"]["inventory"] else "batch")
            views.append(dict(imageId=image, origin=origin, date=view["date"], coverage=view["coverage"],
                              first=view["classification"]["first"], localized=view["localized"]))
        result["walls"][key] = dict(status=row["status"], views=views, details=details)

    near = tile["lods"]["near"]
    for level, entry in tile["lods"].items():
        require(entry["path"] == original["lods"][level]["path"], "Unexpected mesh path")
        data = (folder/"preview"/entry["path"]).read_bytes()
        require(digest(data) == entry["sha256"], "Corrupt mesh")
    require((near != original["lods"]["near"]) == bool(preview["detailActions"]), "Unexpected model change")
    if near != original["lods"]["near"]:
        filename = f'{tile["id"]}-recovery-{near["sha256"][:12]}.glb'
        result["near"] = dict(near, path=filename)
        result["ranges"] = {code: ranges(tile, owner["id"]) for code, owner in original["buildings"].items()}
        require(sum(n for spans in result["ranges"].values() for _, n in spans) == near["triangles"],
                "Unexpected near mesh coverage")
        (WEB/"public"/"centro"/f"lote-{batch}"/filename).write_bytes((folder/"preview"/near["path"]).read_bytes())
    (source/f"recovery-{batch}.json").write_text(json.dumps(result, indent=2)+"\n", encoding="utf8")
    logging.info("Imported batch %s from run %s with actions %s", batch, run, preview["detailActions"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifact", type=Path, required=True)
    parser.add_argument("--index", type=Path, required=True)
    parser.add_argument("--run", type=int, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    refresh(args.artifact, read(args.index/"index.json"), args.run)
