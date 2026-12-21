"""Capture the IM land boundary, planning classes and LiDAR envelopes without fetching LAZ."""
import argparse
import gzip
import json
import logging
from pathlib import Path

import lidar_catalog as lidar
import regional_wfs
from regional_neighborhood_map import BOUNDS
from regional_world import GRID, digest, encoded, require

ROOT = Path(__file__).with_name("reference")/"territory"
SOURCE = ROOT/"municipal.json.gz"
BOUNDARY = ("mapstore-base", "cb_v_sig_departamentos")
ZONING = ("citim", "ot_citim_v_categorias_suelo")
CLASSES = {"Urbano": "urban", "Suburbano": "suburban", "Rural": "rural", "Requiere Análisis": "review"}


def capture(boundary, zoning, catalog):
    require(boundary["source"] == ":".join(BOUNDARY) and zoning["source"] == ":".join(ZONING)
            and catalog["source"] == f"{lidar.WORKSPACE}:{lidar.LAYER}" and catalog["crs"] == GRID["crs"],
            "Wrong municipal dataset")
    parts = []
    for record in boundary["features"]:
        require(record["properties"]["nom_depto"] == "MONTEVIDEO", "Unexpected department")
        parts.append(record["geometry"])
    zones = {}
    for record in zoning["features"]:
        name = record["properties"]["categoria"]
        require(name in CLASSES and CLASSES[name] not in zones, "Unknown or repeated planning category")
        zones[CLASSES[name]] = record["geometry"]
    require(parts and set(zones) == set(CLASSES.values()), "Incomplete territorial layers")
    sheets = [dict(id=s["id"], bounds=s["bounds"], available=bool(s["url"])) for s in catalog["sheets"]]
    body = dict(schemaVersion=1, crs=GRID["crs"], boundary=sorted(parts, key=encoded), zones=zones,
                sheets=sorted(sheets, key=lambda s:s["id"]),
                sources=[boundary["source"], zoning["source"], catalog["source"]])
    return dict(body, revision=digest(encoded(body)))


def load(path):
    with gzip.open(path, "rt", encoding="utf8") as stream:
        data = json.load(stream)
    revision = data.pop("revision")
    require(digest(encoded(data)) == revision and data["schemaVersion"] == 1 and data["crs"] == GRID["crs"]
            and data["sources"] == [":".join(BOUNDARY), ":".join(ZONING), f"{lidar.WORKSPACE}:{lidar.LAYER}"]
            and set(data["zones"]) == set(CLASSES.values()), "Invalid municipal snapshot")
    ids = set()
    for sheet in data["sheets"]:
        require(lidar.SHEET_ID.fullmatch(sheet["id"]) and sheet["id"] not in ids
                and type(sheet["available"]) is bool, "Invalid or duplicate sheet")
        lidar.check_bounds(sheet["bounds"])
        ids.add(sheet["id"])
    require(ids and data["boundary"], "Empty municipal snapshot")
    return dict(data, revision=revision)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    snapshot = capture(regional_wfs.fetch_layer(*BOUNDARY, BOUNDS), regional_wfs.fetch_layer(*ZONING, BOUNDS),
                       lidar.fetch_catalog())
    with args.out.open("xb") as stream:
        stream.write(gzip.compress(encoded(snapshot), compresslevel=6, mtime=0))
    logging.info("Saved municipal snapshot %s", load(args.out)["revision"])
