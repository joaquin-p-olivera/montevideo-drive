"""Rebuild the visual sidewalk supplement from the published Buceo survey.

Requires Shapely >= 2.1. The coordinate pairs below are traces on the IM
orthophoto (web/public/assets/ortho.jpg) rescaled to one pixel per metre.
Origin: 550 m west and 120 m north of the export centre. Widths are visual
estimates. The pedestrian WFS lines follow carriageway axes here.
"""
import base64
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
import shapely as sh

ROOT = Path(__file__).resolve().parents[1] / "web"
ASSETS = ROOT / "public" / "assets"
OUTPUT = ROOT / "src" / "babylon" / "park-walks.json"

# These guides select one surveyed road edge. Limit the strip to that
# edge, without extending across driveways, junctions or grass medians.
EDGES = [
    # Landward walk along the lower carriageway, including the south fork.
    (3.1, [(219,620),(221,545),(226,513),(239,499),(250,480),(273,445),(303,405),
           (344,366),(378,335),(418,301),(470,261),(510,236),(560,211),(602,185)]),
    # Bluff beside the playing fields, above the Rambla.
    (2.2, [(458,206),(495,192),(537,180),(567,174)]),
    (3.1, [(500,131),(510,139),(537,144),(561,153),(581,172),(598,176),(620,164)]),
    (2.1, [(620,164),(616,147),(584,104),(554,75)]),
    # West edge of Pereyra at the park, with the existing apartment sidewalk opposite.
    (1.85, [(144,105),(158,101),(174,105),(198,147),(247,209),(301,271),(325,300),(305,328)]),
    # Batlle y Ordonez, the triangles at the school and cemetery entrance.
    (2.25, [(0,168),(59,139),(103,116),(148,92),(152,87),(117,46),(88,12),(78,0)]),
    (2.25, [(0,193),(48,167),(115,135),(139,119),(151,108)]),
    (2.1, [(3,117),(36,101),(57,88),(92,70),(112,60),(120,55)]),
    (2.2, [(97,0),(122,33),(168,87)]),
]
# Independent paths visible within the public spaces.
PATHS = [
    (2.45, [(375,287),(365,291),(357,293),(354,306),(351,315),(337,317),(330,315),(318,312)]),
    (2.65, [(361,284),(396,275),(420,267),(428,267),(431,269),(426,277),(431,280),(445,274),(449,276),(451,280)]),
    (1.65, [(506,132),(520,124),(543,117),(555,115),(566,112),(582,121),(595,131),(580,141),(562,142),(576,162)]),
    (1.65, [(590,135),(604,126)]),
    (1.65, [(582,121),(570,93)]),
    (2.7, [(5,121),(30,103),(68,83),(102,63),(117,56),(103,40),(94,27),(92,51),(97,68)]),
    # Seaward landing and switchback behind the Pereyra roundabout.
    (2.45, [(334,315),(343,308),(351,301),(355,290)]),
    (2.8, [(355,289),(370,281),(388,270),(402,263)]),
    (2.1, [(115,139),(151,191),(188,250),(221,306)]),
    (2.0, [(342,279),(352,272),(380,250),(395,245)]),
]
# Curbs only: no broad sidewalk is visible on these verges.
RIMS = [
    [(42,112),(115,64),(154,95),(115,123),(57,145)],
    [(3,182),(51,158),(117,123),(161,92),(183,77)],
    [(470,209),(525,192),(558,178),(483,145),(453,151)],
    [(153,90),(185,127),(220,168),(274,233),(331,287),(347,296),(374,274),(418,248),(489,217),(561,196)],
    [(338,297),(307,333),(277,370),(252,415),(237,458),(230,509)],
    [(115,42),(154,87),(205,145),(263,215),(326,293)],
    [(207,510),(235,508),(235,601)],
]


def trace(points):
    return sh.LineString([(x-550, 120-y) for x, y in points])


def exported_triangles():
    manifest = json.loads((ASSETS / "city.json").read_text())["arrays"]
    data = base64.b64decode((ASSETS / "city.b64.txt").read_bytes())

    def array(key):
        item = manifest[key]
        quantized = item["type"] == "u16q"
        raw = np.frombuffer(data, "<u2" if quantized else "<u4", item["count"], item["offset"])
        if not quantized:
            return raw
        return (raw.reshape(-1, 3) / 65535 * item["span"] + item["min"]).astype("f")

    def mesh(key):
        idx = array(key + "_idx")
        if key == "road":
            idx = np.r_[idx, array("road_concrete_idx")]
        triangles = array(key + "_pos")[idx.reshape(-1, 3), :2]
        return triangles

    return mesh("road"), mesh("sidewalk")


def decode():
    def footprint(triangles):
        region = triangles[np.all(triangles.min(1) < [140, 175], axis=1)]
        parts = sh.polygons(region.astype(float))
        # Seal centimetre cracks between independently quantised triangles.
        return sh.union_all(parts[sh.area(parts) > 1e-6], grid_size=.01).buffer(.05).buffer(-.05).simplify(.025)

    return tuple(footprint(triangles) for triangles in exported_triangles())


def supplement(road, walk):
    boundary = road.boundary
    layers = []
    for width, guide in EDGES:
        near = boundary.intersection(trace(guide).buffer(12 if width == 3.1 else 7.5))
        layers.append(near.buffer(width, quad_segs=4))
    for width, path in PATHS:
        layers.append(trace(path).buffer(width / 2, quad_segs=4))
    strips = sh.union_all(layers)
    rims = sh.union_all([boundary.intersection(trace(line).buffer(10)) for line in RIMS]).buffer(.29, quad_segs=3)
    # Remove the road and old slabs once, after merging all the traces.
    blocked = road.union(walk)
    footprint = strips.union(rims).intersection(sh.box(-550,-500,550,500)).difference(blocked.buffer(.035))
    footprint = sh.set_precision(footprint.simplify(.025), .01)
    pieces = [p for p in sh.get_parts(footprint) if p.area > .35 and p.geom_type == 'Polygon']
    patch = sh.union_all(pieces)
    assert patch.intersection(blocked).area < .01
    return patch


def shoulders(patch, road, walk):
    # Tie the grass to the back of the curb. Keep the road side free even
    # along the narrow island rims. The small inset hides rounding cracks.
    blocked = road.buffer(.105).union(walk)
    apron = patch.buffer(2.2, quad_segs=3).difference(patch.buffer(-.035, quad_segs=2))
    apron = apron.difference(blocked).intersection(sh.box(-550,-500,550,500))
    apron = sh.set_precision(apron.simplify(.018), .01)
    apron = sh.union_all([p for p in sh.get_parts(apron) if p.area > .05])
    mesh = encode(apron)
    del mesh["rings"]
    xy = np.array(mesh["xy"]).reshape(-1, 2) / 100
    tree = sh.STRtree(sh.get_parts(patch))
    pairs, distance = tree.query_nearest(sh.points(xy), return_distance=True, all_matches=False)
    # query_nearest returns index pairs. Store a centimetre distance in
    # vertex order even when GEOS traverses the components out of order.
    fade = np.zeros(len(xy), dtype=int)
    fade[pairs[0]] = np.rint(distance * 100).astype(int)
    mesh["distance"] = fade.tolist()
    return mesh


def encode(patch):
    # Share vertices at centimetre precision. Edges keep their cyclic order
    # for the curb walls. No physical collision data is modified.
    xy, indices, rings = [], [], []

    @lru_cache(None)
    def index(x, y):
        xy.extend([round(x*100), round(y*100)])
        return len(xy)//2 - 1

    for part in sh.get_parts(patch):
        poly = part.segmentize(1.65)
        for ring in [poly.exterior, *poly.interiors]:
            rings.append([index(x,y) for x,y in ring.coords[:-1]])
        faces = sh.get_parts(sh.constrained_delaunay_triangles(poly))
        assert abs(sh.area(faces).sum()-poly.area) < .001
        for face in faces:
            indices.extend(index(x,y) for x,y in sh.orient_polygons(face).exterior.coords[:3])
    return dict(xy=xy, indices=indices, rings=rings)


if __name__ == "__main__":
    road, walk = decode()
    patch = supplement(road, walk)
    mesh = encode(patch)
    mesh["shoulders"] = shoulders(patch, road, walk)
    OUTPUT.write_text(json.dumps(mesh, separators=(",", ":"))+"\n")
    print("Added", round(patch.area), "m2,", len(mesh["indices"])//3, "triangles")
