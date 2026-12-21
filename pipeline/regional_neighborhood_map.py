"""Derive a pinned spatial lookup from two public Intendencia de Montevideo layers."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import logging
from pathlib import Path

from shapely import STRtree, normalize, points, set_precision
from shapely.geometry import mapping, shape

import regional_wfs
from regional_campaign import seal
from regional_pbr_context import verify
from regional_world import GRID, encoded, require

REFERENCE = Path(__file__).with_name("reference")/"regional_neighborhoods.json"
BOUNDS = (500000, 6100000, 650000, 6200000)
LAYERS = {
    "neighborhoods": ("zon_v_sig_barrios", "nrobarrio", "barrio"),
    "areas": ("ot_v_pat_lim_areas", "planesp", "nombre"),
}


def derive(kind):
    layer, code, name = LAYERS[kind]
    data = regional_wfs.fetch_layer("mapstore-tematicas", layer, BOUNDS)
    rows = []
    for feature in data["features"]:
        fields = feature["properties"]
        polygon = shape(feature["geometry"])
        require(polygon.is_valid and not polygon.is_empty, "Invalid municipal boundary")
        # Remove redundant collinear vertices, quantize to centimetres and normalize
        # rings. Exclude transient GeoServer IDs, addresses and all other fields.
        geometry = normalize(set_precision(polygon, .01).simplify(0))
        rows.append(dict(code=str(fields[code]), name=fields[name], geometry=mapping(geometry)))
    return dict(source=data["source"], rows=sorted(rows, key=lambda r: r["code"]))


def refresh(out):
    with ThreadPoolExecutor(max_workers=2) as pool:
        layers = dict(zip(LAYERS, pool.map(derive, LAYERS)))
    document = seal(dict(kind="regional-neighborhood-map", schemaVersion=1, crs=GRID["crs"],
                         attribution="Intendencia de Montevideo", **layers))
    Geography(document)
    # Keep a single polygon record per line for subsequent municipal updates.
    body = encoded(document).replace(b'{"code":', b'\n{"code":')
    with out.open("xb") as stream:
        stream.write(body)
    logging.info("Wrote %s with revision %s", out, document["revision"])


class Geography:
    def __init__(self, document):
        verify(document, "regional-neighborhood-map")
        self.revision = document["revision"]
        self.layers = {}
        for kind, (layer, _, _) in LAYERS.items():
            rows = document[kind]["rows"]
            codes = {r["code"] for r in rows}
            require(document[kind]["source"] == "mapstore-tematicas:"+layer and rows
                    and len(codes) == len(rows) and all(r["name"] and r["code"] for r in rows),
                    "Invalid municipal layer")
            if kind == "neighborhoods":
                require(codes == {str(i) for i in range(1, 63)}, "Review updated neighborhood inventory")
            else:
                require(len(rows) == 12, "Review updated heritage inventory")
            geometries = [shape(r["geometry"]) for r in rows]
            require(all(g.geom_type in ("Polygon", "MultiPolygon") and g.is_valid and not g.is_empty
                        for g in geometries), "Invalid geometry")
            self.layers[kind] = (STRtree(geometries), rows)

    def locate(self, xy):
        point = points(xy)
        result = {}
        for kind, (tree, rows) in self.layers.items():
            hits = tree.query(point, predicate="intersects")
            # A boundary or overlap must never pick an arbitrary first polygon.
            result[kind] = sorted(rows[i]["code"] for i in hits)
        return result

    def names(self, kind):
        return {row["code"]: row["name"] for row in self.layers[kind][1]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    refresh(args.out)
