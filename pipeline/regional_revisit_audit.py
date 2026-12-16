"""Audit material evidence and opening candidates without treating inferred detail as surveyed."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import struct

import regional_adaptive_recovery as recovery
from regional_campaign import atomic, seal
from regional_openings import classify
from regional_pbr_context import verify
from regional_world import digest, read, require


def opening_status(rect, width, height, sources):
    x, y, w, h = rect["rectM"]
    votes = set(rect["imageIds"])
    if len(votes) < 2 or not votes <= sources:
        return "check-sources"
    if (classify(w, h, y) != rect["kind"] or x < .13 or y < 0 or x+w > width-.13 or y+h > height-.14):
        return "check-fit"
    return "candidate"


def check_glb(folder, lod):
    data = (folder/lod["path"]).read_bytes()
    require(digest(data) == lod["sha256"] and struct.unpack_from("<4sII",data) == (b"glTF",2,len(data)),
            "Invalid preview file")
    doc = json.loads(data[20:20+struct.unpack_from("<I",data,12)[0]])
    require(doc["materials"] and all("normalTexture" in m and "metallicRoughnessTexture" in
            m["pbrMetallicRoughness"] for m in doc["materials"]), "Missing PBR texture")


def audit(prior, folder):
    data = read(folder/"observations.json")
    index = read(folder/"index/index.json")
    preview = read(folder/"preview/facades.json") if (folder/"preview").exists() else None
    for source in (prior, data):
        verify(source, "regional-wall-observations")
    verify(index, "regional-front-index")
    require(data["priorRevision"] == prior["revision"] and index["observationRevision"] == data["revision"]
            and data["worldRevision"] == index["worldRevision"] == prior["worldRevision"], "Broken evidence chain")
    if preview:
        verify(preview, "revisit-preview")
        require(preview["inspectionOnly"] and preview["indexRevision"] == index["revision"], "Stale preview")
        for tile in preview["tiles"]:
            for level in ("near","far"):
                check_glb(folder/"preview",tile["lods"][level])
    current = {w["wallId"]:w for w in data["walls"]}
    require(len(current) == len(data["walls"]) and all(current.get(w["wallId"]) == w for w in prior["walls"]),
            "Old observations changed")
    checks = recovery.validated_checks(data)
    require(all(checks.get(k) == v for k,v in prior.get("colorChecks", {}).items()), "Lost color checks")
    old = {w["wallId"] for w in prior["walls"]}
    materials, confidence, candidates = Counter(), Counter(), Counter()
    items = []
    for entry in index["tiles"]:
        path = folder/"index"/(entry["id"]+".json")
        require(digest(path.read_bytes()) == entry["sha256"], "Damaged index")
        for building in read(path)["buildings"]:
            for front in building["fronts"]:
                if "appearance" not in front:
                    continue
                wid = front["wallId"]
                wall = current[wid]
                ids = {s["imageId"] for s in wall["sources"]}
                require(wall["buildingId"] == building["id"] and len(ids) >= 2, "Unsupported tint")
                status = [opening_status(o,math.dist(*front["endpoints"]),front["heightM"],ids)
                          for o in front.get("candidates", [])]
                candidates.update(status)
                materials.update([wall["estimatedMaterial"]])
                level = "higher" if wid in checks else wall["confidence"]
                require(front["appearance"] == {"confidence": level, "tintSRGB": wall["tintSRGB"],
                                                "estimatedMaterial": wall["estimatedMaterial"]},
                        "Inconsistent street appearance")
                confidence.update([level])
                items.append({"id":wid,"tile":entry["id"],"new":wid not in old,
                              "estimatedMaterial":wall["estimatedMaterial"], "tintConfidence":level,
                              "checkImages":len(checks.get(wid, [])),
                              "images":len(ids),"brickVotes":wall.get("brick_views"),"openingReview":status})
    require(len(items) == index["totals"]["measuredTints"], "Missing tinted fronts")
    return seal({"kind":"front-evidence-review","indexRevision":index["revision"], "materials":materials,
                 "tintConfidence":confidence,"openings":candidates,"items":items})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prior",type=Path,required=True)
    parser.add_argument("--folder",type=Path,required=True)
    args = parser.parse_args()
    atomic(args.folder/"evidence.json",audit(read(args.prior),args.folder))
