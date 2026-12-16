"""Resolve municipal hints for an immutable facade lab. Keep no addresses or permit records."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
import logging
from pathlib import Path
from urllib.request import urlopen

from shapely.geometry import LineString, Point

import regional_wfs
from regional_world import GRID, digest, encoded, read, require

LAYERS = (("mapstore-base", "cb_v_mdg_accesos_puerta"),
          ("mapstore-tematicas", "ic_v_ce_permisos_construccion_geom"))


def verify(doc, kind):
    require(doc["kind"] == kind and doc["schemaVersion"] == 1 and doc["crs"] == GRID["crs"]
            and doc["revision"] == digest(encoded({k:v for k,v in doc.items() if k != "revision"})),
            f"Incompatible {kind}")


def sorted_page(workspace, layer, bounds, start):
    # The permit view has no GeoServer primary key. Always page by municipal ID.
    url = regional_wfs.url_for(workspace, layer, bounds, start) + "&sortBy=gid"
    with urlopen(url, timeout=45) as response:
        page = json.load(response)
    # Permit GIDs can repeat on multi-unit parcels. There is no reliable
    # cross-page key for that view. Reject truncated pages instead of guessing.
    if layer == LAYERS[1][1]:
        total = page.get("numberMatched", page.get("totalFeatures"))
        require(start == 0 and total not in (None, "unknown") and int(total) == len(page["features"]),
                "Subdivide permit request before paging a keyless view")
    return page


def acquire(tiles):
    jobs = [(source, [x-60,y-60,X+60,Y+60]) for tile in tiles if tile["walls"]
            for x,y,X,Y in [tile["bounds"]] for source in LAYERS]

    def download(job):
        source, bounds = job
        return regional_wfs.fetch_layer(*source, bounds, fetch=sorted_page)["features"]

    with ThreadPoolExecutor(max_workers=3) as pool:
        batches = list(pool.map(download, jobs))
    return [[feature for batch in batches[i::2] for feature in batch] for i in range(2)]


def resolve(walls, parcels, accesses, permits):
    """Reject ambiguous owners and corner matches. A permit describes use at parcel level only."""
    multiplicity = Counter(parcels.values())
    segments = defaultdict(list)
    hints = {}
    for wall in walls:
        bid = wall["buildingId"]
        parcel = parcels[bid]
        if parcel and multiplicity[parcel] == 1:
            segments[parcel].append((wall["wallId"], LineString(wall["endpoints"])))
    commercial = {str(f["properties"]["padron"]) for f in permits
                  if "comerc" in (f["properties"].get("dsc_destino") or "").lower()}
    best = {}
    for f in accesses:
        parcel = str(f["properties"]["padron"])
        if parcel not in segments or not f["geometry"]:
            continue
        require(f["geometry"]["type"] == "Point", "Expected access point")
        point = Point(f["geometry"]["coordinates"])
        matches = sorted((line.distance(point), wid, line.project(point)) for wid,line in segments[parcel])
        distance, wid, along = matches[0]
        if distance > 3 or (len(matches) > 1 and matches[1][0]-distance < .5):
            continue
        if parcel not in best or (distance,wid,along) < best[parcel]:
            best[parcel] = distance,wid,along
    for bid, parcel in sorted(parcels.items()):
        if parcel not in segments:
            continue
        row = {}
        if parcel in commercial:
            row["commercePermit"] = True
        if parcel in best:
            distance,wid,along = best[parcel]
            row["access"] = {"wallId": wid, "alongM": round(along,3), "distanceM": round(distance,3)}
        if row:
            hints[bid] = row
    return hints


def build(lab, observations):
    verify(lab, "regional-facade-lab")
    verify(observations, "regional-wall-observations")
    require(lab["observationRevision"] == observations["revision"]
            and lab["worldRevision"] == observations["worldRevision"], "Mismatched observations")
    parcels = {b["buildingId"]: str(b["padron"]) if b["padron"] else None for b in observations["buildings"]}
    walls = [w for tile in lab["tiles"] for w in tile["walls"]]
    hints = resolve(walls, parcels, *acquire(lab["tiles"]))
    result = {"kind": "regional-facade-context", "schemaVersion": 1, "crs": GRID["crs"],
              "source": "Intendencia de Montevideo WFS", "layers": LAYERS,
              "observationRevision": observations["revision"], "worldRevision": lab["worldRevision"],
              "wallSet": digest(encoded(sorted(w["wallId"] for w in walls))), "hints": hints}
    result["revision"] = digest(encoded(result))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("lab", "observations", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    context = build(read(args.lab), read(args.observations))
    with args.out.open("xb") as output:
        output.write(encoded(context))
    logging.basicConfig(level=logging.INFO)
    logging.info("Municipal hints %s", Counter(k for row in context["hints"].values() for k in row))
