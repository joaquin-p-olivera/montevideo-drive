"""Recover explicit lane totals from the exact OSM extract used to match IM axes."""
import argparse
from collections import Counter
import hashlib
import logging
from pathlib import Path

from regional_world import digest, encoded, index_of, read, require


def lane_count(segment, tags):
    ids = [way["id"] for way in segment["osm"]]
    if not ids or segment["reason"] not in ("explicit-osm", "no-explicit-direction") or (
            segment.get("matchedSamples", 0) != segment.get("samples")):
        return None, "unresolved-match"
    values = set()
    for key in ids:
        fields = tags.get(key, {})
        if any("conditional" in k for k in fields):
            return None, "conditional"
        raw = fields.get("lanes", "")
        if not raw.isdecimal() or not 1 <= int(raw) <= 20:
            return None, "missing-or-invalid"
        values.add(int(raw))
    if len(values) != 1:
        return None, "conflict"
    return values.pop(), "explicit-osm"


def selected_axes(folder, direction_hash):
    plan = read(folder/"streets.json")
    require(plan["kind"] == "street-context-review" and plan["directionHash"] == direction_hash and
            plan["revision"] == digest(encoded({k: v for k, v in plan.items() if k != "revision"})),
            "Wrong street plan")
    ids = set()
    for tile in plan["tiles"]:
        index_of(tile["id"])
        path = folder/(tile["id"]+".json")
        require(digest(path.read_bytes()) == tile["sha256"], "Damaged street input")
        ids.update(a["axis"] for a in read(path)["axes"])
    return ids


def build(directions, pbf, streets=None):
    import osmium
    city = read(directions)
    with pbf.open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    require(city["sources"]["uy.osm.pbf"]["sha256"] == sha, "OSM snapshot mismatch")
    wanted = {way["id"] for s in city["segments"] for way in s["osm"]}
    tags = {}
    for way in osmium.FileProcessor(str(pbf), osmium.osm.WAY).with_filter(osmium.filter.KeyFilter("highway")):
        if way.id in wanted:
            tags[way.id] = {k: v for k, v in way.tags if k.split(":")[0] == "lanes"}
    require(wanted == set(tags), "Missing matched OSM ways")
    axes = {}
    for s in city["segments"]:
        lanes, status = lane_count(s, tags)
        axes[s["id"]] = dict(lanes=lanes, status=status, wayIds=[w["id"] for w in s["osm"]])
    result = dict(kind="regional-lane-evidence", schemaVersion=1, axes=axes,
                  directionHash=digest(directions.read_bytes()), osmHash=sha, attribution=city["attribution"])
    if streets:
        ids = selected_axes(streets, result["directionHash"])
        result["axes"] = {key: axes[key] for key in sorted(ids)}
    result["revision"] = digest(encoded(result))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("directions", "pbf", "out"):
        parser.add_argument("--"+name, required=True, type=Path)
    parser.add_argument("--streets", type=Path, help="Restrict output to axes in a street plan")
    args = parser.parse_args()
    result = build(args.directions, args.pbf, args.streets)
    with args.out.open("xb") as out:
        out.write(encoded(result))
    logging.info("Lane evidence %s", Counter(a["status"] for a in result["axes"].values()))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
