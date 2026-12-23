"""Detect municipal source changes and queue affected sectors for review."""
import argparse
from collections import Counter, defaultdict
import logging
from pathlib import Path
import tempfile

import lidar_catalog as lidar
import regional_municipal_sources as sources
import world_grid as grid
from regional_pbr_context import verify
from regional_world import GRID, digest, encoded, index_of, read, require

REFERENCE = Path(__file__).with_name("reference")/"territory"
# Verified against the 304-sector index from regional-street-fronts run 50905139356.
PILOT = "035f1eec0951a6b741053ce3185121cf1f01dff74c4dd99060aa806862f88194"
STAGES = {
    "lidar": ["terrain", "buildings", "streets", "props", "fronts"],
    "parcels": ["buildings", "streets", "props", "fronts"],
    "boundary": ["territory"],
    "zoning": ["territory"],
    "areas": ["architecture"],
    "neighborhoods": ["territory", "architecture"],
    "accesses": ["fronts"],
    "permits": ["fronts"],
    **{k: ["streets", "props", "fronts"] for k in (
        "streets", "blocks", "sidewalks", "rambla_sidewalks", "pedestrian_streets", "road_inventory", "green")},
    **{k: ["props", "fronts"] for k in (
        "trees", "lamps", "bus_stops", "palms", "containers", "bike_racks", "crossings", "accessibility")},
}


def scope(index=None, tiles=None):
    if index is not None:
        if index["kind"] == "regional-territory":
            body = {k: v for k, v in index.items() if k != "revision"}
            require(index["grid"] == GRID and index["schemaVersion"] == 1
                    and digest(encoded(body)) == index["revision"], "Invalid territory plan")
        else:
            verify(index, "regional-front-index")
        ids = sorted(t["id"] for t in index["tiles"])
    elif tiles is not None:
        ids = sorted(tiles)
    else:
        ids = sorted(t["id"] for name in ("front-index", "edge-survey")
                     for t in read(REFERENCE/(name+".json"))["tiles"])
        require(digest(encoded(ids)) == PILOT, "Review changed pilot coverage")
    require(ids and len(set(ids)) == len(ids), "Empty or duplicate sector selection")
    for tile in ids:
        lidar.check_bounds(grid.tile_bounds(*index_of(tile)))
    return ids


def seal(kind, **fields):
    body = dict(kind=kind, schemaVersion=1, crs=GRID["crs"], **fields)
    return dict(body, revision=digest(encoded(body)))


def check_previous(previous, ids, mode):
    verify(previous, "regional-municipal-snapshot")
    # Accept the exact previous inventory during migration. The first ramp
    # survey establishes its own baseline without queuing the whole city.
    keys = previous["layers"].keys()
    require(previous["grid"] == GRID and previous["tiles"] == ids and previous["lidarMode"] == mode
            and keys in (sources.SOURCES.keys(), sources.SOURCES.keys() - {"accessibility"})
            and previous["sources"] == {k: sources.SOURCES[k] for k in keys}
            and previous["fields"] == {k: sources.FIELDS[k] for k in keys if k in sources.FIELDS},
            "Incompatible municipal baseline")


def compare(ids, mode, current, previous=None):
    require(current.keys() == sources.SOURCES.keys(), "Incomplete source inventory")
    if previous is not None:
        check_previous(previous, ids, mode)
    pending, changes, inventory = {}, [], {}
    for layer, rows in sorted(current.items()):
        inventory[layer] = rows.copy()
        if previous is None or layer not in previous["layers"]:
            continue
        old = previous["layers"][layer]
        missing = old.keys() - rows.keys()
        waiting = missing - set(previous["pending"].get(layer, []))
        if waiting:
            # Retain the last observed record until a second complete absence.
            pending[layer] = sorted(waiting)
            inventory[layer].update({fid: old[fid] for fid in waiting})
        for fid in sorted((old.keys() | rows.keys()) - waiting):
            before, after = old.get(fid), rows.get(fid)
            if before == after:
                continue
            kind = "added" if not before else "removed" if not after else "modified"
            fields = sorted(k for k in before if before[k] != after[k]) if before and after else []
            changes.append(dict(layer=layer, id=fid, change=kind, fields=fields, before=before, after=after))

    snapshot = seal("regional-municipal-snapshot", grid=GRID, tiles=ids, sources=sources.SOURCES,
                    fields=sources.FIELDS, lidarMode=mode, layers=inventory, pending=pending)
    report = seal("regional-municipal-changes", previous=previous and previous["revision"],
                  snapshot=snapshot["revision"], baseline=previous is None, lidarMode=mode,
                  sectors=len(ids), observed={k: len(v) for k, v in current.items()},
                  totals=dict(Counter(r["change"] for r in changes)),
                  pending={k: len(v) for k, v in pending.items()}, changes=changes)
    return snapshot, report, queue(report)


def queue(report):
    affected = defaultdict(lambda: defaultdict(set))
    for change in report["changes"]:
        for record in (change["before"], change["after"]):
            if record:
                for reason in ("direct", "context"):
                    for tile in record[reason]:
                        affected[tile][reason].add(change["layer"])
    jobs = []
    for tile, reasons in sorted(affected.items()):
        layers = reasons["direct"] | reasons["context"]
        jobs.append(dict(id=tile, index=list(index_of(tile)), direct=sorted(reasons["direct"]),
                         context=sorted(layers-reasons["direct"]),
                         stages=sorted({stage for k in layers for stage in STAGES[k]})))
    return seal("regional-municipal-review", changes=report["revision"], reviewOnly=True,
                sectors=len(jobs), contextOnly=sum(not t["direct"] for t in jobs),
                batches=[jobs[i:i+12] for i in range(0, len(jobs), 12)])


def run(out, ids, mode="header", previous=None, capture=sources.capture):
    require(not out.exists(), "Choose a new municipal output directory")
    if previous is not None:
        check_previous(previous, ids, mode)
    current = capture(ids, mode)
    snapshot, report, jobs = compare(ids, mode, current, previous)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as staging:
        for name, data in zip(("snapshot", "changes", "queue"), (snapshot, report, jobs)):
            (Path(staging)/(name+".json")).write_bytes(encoded(data))
        Path(staging).rename(out)
    print("Initial baseline" if report["baseline"] else "Compared to " + report["previous"])
    print(f"{len(ids)} sectors, {sum(report['observed'].values())} records, {mode} LAZ checks")
    print(f"Changes {report['totals']}, pending {report['pending']}, "
          f"{jobs['sectors']} sectors for review ({jobs['contextOnly']} context only)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--index", type=Path, help="Sealed front index or territory plan instead of the pilot")
    group.add_argument("--tiles", nargs="+", help="Explicit sector IDs for a separate comparison series")
    parser.add_argument("--previous", type=Path, help="Previous snapshot.json of the same scope")
    parser.add_argument("--lidar", choices=["header", "full"], default="header")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    ids = scope(read(args.index) if args.index else None, args.tiles)
    run(args.out, ids, args.lidar, read(args.previous) if args.previous else None)


if __name__ == "__main__":
    main()
