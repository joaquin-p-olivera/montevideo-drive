"""Cross-check every LOD against its undeformed pilot anchors and observation IDs."""
from collections import Counter
from pathlib import Path
import sys

import numpy as np

from regional_pbr import UP, conflicts
from regional_pbr_context import verify
from regional_pbr_utilities import overlaps, reserved
from regional_world import glb_json, read, require
from test_pbr import arrays


def check(base, root):
    before, after = (read(folder/"facades.json") for folder in (base, root))
    for doc in (before, after):
        verify(doc, "regional-facade-lab")
    finish = after.get("finishRevision") == 1
    require(after["detailSource" if finish else "baseRevision"] == before["revision"], "Incorrect reference lab")
    stats = Counter()
    require(len(before["tiles"]) == len(after["tiles"]), "Sector count changed")
    for t, tile in zip(before["tiles"], after["tiles"]):
        require(t["id"] == tile["id"] and t["origin"] == tile["origin"], "Sector moved")
        require(len(t["walls"]) == len(tile["walls"]), "Missing wall")
        if not tile["walls"]:
            continue
        if finish:
            require(t["lods"]["far"] == tile["lods"]["far"], "Far LOD changed")
            for old, wall in zip(t["walls"],tile["walls"]):
                require(old["openings"] == wall["openings"] and old["architecture"] == wall["architecture"],
                        "Changed architectural plan")
                occupied = list(reserved(wall))
                for fixture in wall["finish"]["fixtures"]:
                    require(not any(overlaps(fixture["rectM"], r) for r in occupied), "Blocked facade feature")
                    occupied.append(fixture["rectM"])
        for lod in ("near", "far"):
            for key in ("bytes", "primitives", "triangles"):
                stats[lod+"-"+key] += tile["lods"][lod][key]
                stats[lod+"-base-"+key] += t["lods"][lod][key]
            blob = (root/tile["lods"][lod]["path"]).read_bytes()
            doc = glb_json(blob)
            meshes = [arrays(blob, doc, prim) for prim in doc["meshes"][0]["primitives"]]
            for old, wall in zip(t["walls"], tile["walls"]):
                for key in ("wallId", "buildingId", "baseLocal", "right", "sizeM", "material", "tintSRGB"):
                    require(old[key] == wall[key], f"Changed {key}")
                def candidates(row):
                    return [o for o in row["openings"] if o["status"] == "candidate"]
                require(candidates(old) == candidates(wall), "Overwrote a candidate")
                rects = [o.get("nearRectM", o["rectM"]) if lod == "near" else o["rectM"]
                         for o in wall["openings"]]
                require(not any(conflicts(a,b) for i,a in enumerate(rects) for b in rects[:i]), "Overlapping bays")
                chunks = []
                for r in wall["ranges"][lod]:
                    attrs, faces = meshes[r["primitive"]]
                    first = r["firstTriangle"]
                    chunks.append(attrs["POSITION"][faces[first:first+r["count"]]])
                triangles = np.concatenate(chunks)
                a,b,c = triangles.transpose(1,0,2)
                require(np.all(np.linalg.norm(np.cross(b-a,c-a),axis=1)>0), "Degenerate triangle")
                u = wall["right"]
                coords = (triangles.reshape(-1,3)-wall["baseLocal"]) @ np.stack([u,UP,np.cross(u,UP)],axis=1)
                np.testing.assert_allclose(coords.min(0)[:2], [0,0], atol=.0001)
                np.testing.assert_allclose(coords.max(0)[:2], wall["sizeM"], atol=.0001)
                require(coords[:,2].min() >= -.131 and coords[:,2].max() <= .841, "Invalid depth")
    print(dict(stats))
    for lod in ("near", "far"):
        require(stats[lod+"-primitives"] <= stats[lod+"-base-primitives"], "Extra material groups")
    require(stats["far-bytes"] <= stats["far-base-bytes"], "Far file budget exceeded")


if __name__ == "__main__":
    check(Path(sys.argv[1]), Path(sys.argv[2]))
