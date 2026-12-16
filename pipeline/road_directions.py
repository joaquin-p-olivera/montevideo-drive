"""Build a citywide direction audit, plus an ordered sidecar for the playable network."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import logging
from pathlib import Path
import tempfile
import math

import numpy as np
import shapely as shp

import config
import road_directions_sources as sources
from street_matches import normalized, samples

LOG = logging.getLogger(__name__)
ROAD_TYPES = {"CALLE", "AVENIDA", "PASAJE VEHICULAR", "CAMINO", "BULEVAR", "RUTA NACIONAL",
              "RAMBLA", "CALZADA DE SERVICIO"}
DRIVE = {"motorway", "trunk", "primary", "secondary", "tertiary", "residential",
         "unclassified", "living_street", "service", "primary_link", "secondary_link",
         "tertiary_link", "motorway_link", "trunk_link"}


def encode(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, allow_nan=False,
                      separators=(",", ":")).encode()


def identity(points):
    return hashlib.sha256(encode(min(points, points[::-1]))).hexdigest()[:24]


def axes(rows):
    for f in rows:
        p = f["properties"]
        if not f["geometry"]:
            continue
        if f["geometry"]["type"] != "LineString":
            raise ValueError("Unexpected axis geometry")
        pts = [xy[:2] for xy in f["geometry"]["coordinates"]]
        yield {"id": f"im:{p['gid']}", "name": p["nom_calle"], "type": p["tipo"], "pts": pts}


def pilot(network):
    x, y, u, v = config.BBOX
    for i, row in enumerate(network):
        pts = [[round(a+(x+u)/2, 3), round(b+(y+v)/2, 3)] for a, b, *_ in row["pts"]]
        yield {"id": "buceo:"+identity(pts), "name": row.get("name"), "pts": pts,
               "networkIndex": i, "previous": row.get("direction", "unknown")}


def arcs(rows):
    for f in rows:
        p = f["properties"]
        if not f["geometry"] or f["geometry"]["type"] != "LineString":
            raise ValueError("Missing inventory geometry")
        yield {"id": p["arco_id"], "date": p["arcorelevfch"], "doble_via": p["doble_via"],
               "name": p["nombre_calle"], "points": f["geometry"]["coordinates"]}


class Lines:
    """Spatial index over directed edges. A whole way can curve back on itself."""
    def __init__(self, rows):
        self.rows = {r["id"]: r for r in rows}
        edges, keys, names = [], [], []
        for row in self.rows.values():
            name = normalized(row["name"] or "")
            for a, b in zip(row["points"], row["points"][1:]):
                if a[:2] != b[:2]:
                    edges.append([a[:2], b[:2]])
                    keys.append(row["id"])
                    names.append(name)
        self.keys = np.array(keys)
        self.names = np.array(names, dtype=object)
        self.tree = shp.STRtree(shp.linestrings(edges))
        self.a, b = np.asarray(edges, dtype=float).transpose(1, 0, 2)
        delta = b-self.a
        self.axis = delta/np.linalg.norm(delta, axis=1)[:, None]

    def match(self, pts, names, radius):
        points = shp.points(pts[:, :2])
        i, j = self.tree.query(points, predicate="dwithin", distance=radius)
        dots = (self.axis[j]*pts[i, 2:]).sum(axis=1)
        keep = (np.abs(dots) >= .85) & (self.names[j] == names[i])
        i, j, dots = i[keep], j[keep], dots[keep]
        distances = shp.distance(points[i], self.tree.geometries[j])
        result = defaultdict(list)
        for n, key, dot, d in zip(i.tolist(), self.keys[j].tolist(), dots.tolist(), distances.tolist()):
            result[n].append((d, key, dot > 0))
        return result


def restrictions(tags):
    return {k: v for k, v in tags.items() if k not in ("name", "highway", "oneway")}


def legal(tags, aligned):
    if tags.get("highway") not in DRIVE or tags.get("area") == "yes" or tags.get("junction"):
        return "unsupported-road"
    for k, v in restrictions(tags).items():
        base = k.split(":")[0]
        if (base in {"access", "motor_vehicle", "motorcar", "vehicle"} and v not in ("yes", "permissive")
                or k.startswith(("oneway:motor", "oneway:vehicle", "oneway:conditional"))
                or base in {"construction", "barrier"}):
            return "restricted"
    value = tags.get("oneway")
    if value in ("no", "false", "0"):
        return "both"
    if value not in ("yes", "true", "1", "-1"):
        return "no-explicit-direction"
    return "forward" if aligned == (value != "-1") else "reverse"


def decide(groups, ways, snapped=False):
    # At a snapped junction only, tolerate a single missing end probe (<= 5 m).
    # Never trim a contradictory/untagged probe, an interior gap or both ends.
    if snapped and len(groups) >= 7 and sum(not g for g in groups) == 1:
        if not groups[0] or not groups[-1]:
            groups = [g for g in groups if g]
    # Tied edges of split ways are safe only if they agree in the target frame.
    states, ids = set(), set()
    for group in groups:
        if not group:
            states.add("gap")
            continue
        best = min(group)[0]
        for distance, key, aligned in group:
            if distance <= best+1:
                ids.add(key)
                states.add(legal(ways[key]["tags"], aligned))
    evidence = [{"id": k, "date": ways[k]["date"], "oneway": ways[k]["tags"].get("oneway"),
                 "restrictions": restrictions(ways[k]["tags"])} for k in sorted(ids)]
    for reason in ("restricted", "unsupported-road", "no-explicit-direction", "gap"):
        if reason in states:
            return "unknown", reason, evidence
    if len(states) != 1:
        return "unknown", "conflict", evidence
    return states.pop(), "explicit-osm", evidence


def arrow(row):
    """Preview a legal travel vector along the axis, not a surveyed paint location."""
    if row["direction"] not in ("forward", "reverse"):
        return None
    line = shp.LineString(row["pts"])
    a, b = (line.interpolate(line.length/2+d) for d in (-1, 1))
    if a.distance(b) < 1:
        return None
    sign = 1 if row["direction"] == "forward" else -1
    return {"xy": list(line.interpolate(.5, normalized=True).coords[0]),
            "bearing": round(math.degrees(math.atan2(sign*(b.x-a.x), sign*(b.y-a.y))) % 360, 2) % 360}


def annotate(rows, inventory, osm):
    for start in range(0, len(rows), 500):
        pts, names, spans = [], [], []
        for row in rows[start:start+500]:
            row.update(direction="unknown", osm=[], inventory=[])
            name = normalized(row["name"] or "")
            if row.get("type", "CALLE") not in ROAD_TYPES:
                row["reason"] = "outside-road-scope"
            elif not name or name.startswith(("SIN DENOM", "S/D", "CIRCULACION")):
                row["reason"] = "unnamed"
            else:
                probes = list(samples(row["pts"]))
                if not probes:
                    row["reason"] = "short-axis"
                    continue
                spans.append((row, range(len(pts), len(pts)+len(probes))))
                pts.extend(probes)
                names.extend([name]*len(probes))
        if not pts:
            continue
        probes, labels = np.array(pts), np.array(names, dtype=object)
        im = inventory.match(probes, labels, 7)
        matches = osm.match(probes, labels, 5)
        for row, span in spans:
            counts = Counter(min(im[i])[1] for i in span if im[i])
            row["inventory"] = [{**{k: inventory.rows[key][k] for k in ("id", "date", "doble_via")},
                                 "samples": count} for key, count in sorted(counts.items())]
            row["samples"] = len(span)
            groups = [matches[i] for i in span]
            row["matchedSamples"] = sum(bool(g) for g in groups)
            direction, reason, evidence = decide(groups, osm.rows, "networkIndex" in row)
            if direction != "unknown" and row.get("previous", "unknown") not in ("unknown", direction):
                direction, reason = "unknown", "previous-conflict"
            row.update(direction=direction, reason=reason, osm=evidence)
            if marker := arrow(row):
                row["previewArrow"] = marker
    if len({r["id"] for r in rows}) != len(rows):
        raise ValueError("Duplicate target ID")


def summary(rows):
    return {"segments": len(rows), "directions": Counter(r["direction"] for r in rows),
            "reasons": Counter(r["reason"] for r in rows),
            "inventoryMatches": sum(bool(r["inventory"]) for r in rows)}


def build(folder, network, out):
    meta, (streets, inventory) = sources.restore(folder)
    import osmium
    with osmium.io.Reader(str(folder/"uy.osm.pbf")) as reader:
        meta["uy.osm.pbf"]["snapshot"] = reader.header().get("osmosis_replication_timestamp")
    city = list(axes(streets))
    bounds = shp.total_bounds([shp.LineString(r["pts"]) for r in city])
    osm = Lines(sources.highways(folder/"uy.osm.pbf", bounds))
    im = Lines(arcs(inventory))
    local = list(pilot(network))
    annotate(local, im, osm)
    annotate(city, im, osm)
    report = {"city": summary(city), "buceo": summary(local), "inventoryArcs": len(im.rows),
              "noGeometry": [f["properties"]["gid"] for f in streets if not f["geometry"]],
              "previousUnknown": summary([r for r in local if r["previous"] == "unknown"])}
    base = {"schemaVersion": 1, "crs": config.CRS, "sources": meta,
            "attribution": "Intendencia de Montevideo, © OpenStreetMap contributors, ODbL https://www.openstreetmap.org/copyright"}
    out.parent.mkdir(parents=True, exist_ok=True)
    if out.exists():
        raise FileExistsError(out)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        stage = Path(tmp)/"results"
        stage.mkdir()
        for key, rows in (("city", city), ("buceo", local)):
            (stage/(key+".json")).write_bytes(encode({**base, "segments": rows}))
        (stage/"summary.json").write_bytes(encode(report))
        stage.rename(out)
    LOG.info("Coverage %s", encode(report).decode())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--props", type=Path, default=config.WEB_ASSETS_DIR/"props.json")
    args = parser.parse_args()
    if args.fetch:
        sources.acquire(args.sources)
    build(args.sources, json.loads(args.props.read_bytes())["network"], args.out)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
