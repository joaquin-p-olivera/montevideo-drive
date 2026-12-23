"""Resume a road inspection campaign against immutable stage 10 inputs."""
import argparse
import gzip
import json
import logging
import tempfile
from collections import Counter
from functools import lru_cache
from pathlib import Path

import numpy as np
import shapely as geo

import lidar_catalog as lidar
import regional_road_raster as raster
import regional_road_survey as survey
from regional_world import digest, encoded, index_of, read, require
from world_grid import GRID, tile_bounds, tile_id


def coverage(tile, image):
    """Count supported two-metre probes inside the actual road footprint."""
    w, s, e, n = tile["bounds"]
    x, y = np.meshgrid(np.arange(w+1, e, 2), np.arange(s+1, n, 2))
    inside = geo.contains_xy(geo.geometry.shape(tile["road"]), x, y)
    points = np.column_stack((x[inside], y[inside]))
    _, valid = image.sample(points)
    return dict(samples=len(points), observed=int(valid.sum()))


def verified_tiles(folder, kind):
    name = "streets.json" if kind == "street-context-review" else "survey.json"
    manifest = survey.checked(folder/name, kind)
    require(manifest["crs"] == GRID["crs"] and manifest["inspectionOnly"] is True, "Invalid inspection layer")
    hashes = {}
    for entry in manifest["tiles"]:
        sid = entry["id"]
        index_of(sid)
        require(sid not in hashes, "Duplicate sector")
        hashes[sid] = entry["sha256"]

    @lru_cache(maxsize=32)
    def load(sid):
        raw = (folder/(sid+".json")).read_bytes()
        require(digest(raw) == hashes[sid], f"Corrupt sector {sid}")
        tile = json.loads(raw)
        require(tile["id"] == sid, "Wrong sector")
        return tile

    return manifest, set(hashes), load


class Campaign:
    def __init__(self, streets, base, state, world=None):
        plan, cells, self.street = verified_tiles(streets, "street-context-review")
        self.base, self.cells, self.seed = verified_tiles(base, "regional-road-survey")
        sources = self.base["sources"]
        require(cells == self.cells and cells and plan["revision"] == sources["streetRevision"],
                "Survey belongs to a different street plan")
        self.state = Path(state)
        self.state.mkdir(parents=True, exist_ok=True)
        self.pending = set()
        self.records = {}
        self.sheets = {}
        self.zebras = survey.zebra_sites()
        require(digest((survey.REF/"crosswalks.json").read_bytes()) == sources["reviewedZebras"],
                "Reviewed zebra sources changed")
        self.routes = {}
        if world:
            imported = {}
            self.routes = survey.network(world, sources["worldRevision"], cells, imported)
            require(imported["networkHash"] == sources["networkHash"], "Mismatched pedestrian overlay")
        for sid in sorted(cells):
            tile, seed = self.street(sid), self.seed(sid)
            require(tile["bounds"] == tile_bounds(*index_of(sid)), "Wrong sector frame")
            require([a["axis"] for a in seed["axes"]] == [a["axis"] for a in tile["axes"]],
                    "Street axis order differs")
            if seed["image"] is None:
                self.pending.add(sid)
        for path in sorted(self.state.glob("x*_y*.json")):
            record = survey.checked(path, "road-observation")
            self.validate(record, path.stem)
            self.accept(record, path.stem)

    def validate(self, record, sid):
        expected = digest(encoded(dict(tile=sid, sheets=record["sheets"])))
        require(sid in self.pending and record["baseRevision"] == self.base["revision"]
                and record["tile"]["id"] == sid and record["tile"]["image"] == expected
                and record["sheets"] and record["recipe"] == 1,
                f"Unrelated or duplicate checkpoint {sid}")
        for sheet, sha in record["sheets"].items():
            require(self.sheets.get(sheet, sha) == sha, f"Sheet changed during campaign: {sheet}")

    def accept(self, record, sid):
        self.sheets.update(record["sheets"])
        self.records[sid] = record
        self.pending.remove(sid)

    def observe(self, sid, image, sheets):
        require(sid in self.pending, "Sector already surveyed")
        seed = self.seed(sid)
        require({c["edgeId"] for c in seed["crossings"]} ==
                {c["id"] for c in self.routes.get(sid, [])}, "Supply the matching pedestrian world")
        x, y = index_of(sid)
        neighbors = [self.street(tile_id(i, j)) for i in range(x-1, x+2) for j in range(y-1, y+2)
                     if tile_id(i, j) in self.cells]
        lanes = {a["axis"]: a["laneEvidence"] for a in seed["axes"]}
        result = survey.survey(self.street(sid), neighbors, image, self.routes.get(sid, []),
                               seed["mapillary"], self.zebras[sid], lanes)
        record = dict(kind="road-observation", schemaVersion=1, baseRevision=self.base["revision"],
                      tile=result, sheets=sheets, recipe=1, roadSupport=coverage(self.street(sid), image))
        record["revision"] = digest(encoded(record))
        with tempfile.TemporaryDirectory(dir=self.state) as tmp:
            path = Path(tmp)/(sid+".json")
            path.write_bytes(encoded(record))
            self.validate(record, sid)
            # Atomic create. A second worker cannot overwrite a completed receipt.
            (self.state/path.name).hardlink_to(path)
        self.accept(record, sid)
        logging.info("Surveyed %s, %d remaining", sid, len(self.pending))

    def tile(self, sid):
        return self.records[sid]["tile"] if sid in self.records else self.seed(sid)

    def advance(self, catalog, limit=None, cache=None):
        """Only collect sectors without a checkpoint. Keep partial work on failure."""
        require(limit is None or limit > 0, "Invalid sector limit")
        ids = sorted(self.pending, key=index_of)[:limit]
        if self.records and ids:
            previous = lidar.source_plan(catalog, indices=[index_of(s) for s in self.records])
            for tile in previous["tiles"]:
                require(set(tile["sourceSheets"]) == set(self.records[tile["id"]]["sheets"]),
                        "Municipal sheet coverage changed")
        for sid, image, sheets in raster.rasters(ids, catalog, self.state, cache):
            self.observe(sid, image, sheets)

    def publish(self, out, signs=None):
        from regional_road_review import export
        require(not out.exists(), "Use a fresh campaign destination")
        counts = Counter()
        rows = []
        sources = dict(self.base["sources"], baseRevision=self.base["revision"])
        extra = {}
        if signs:
            observations, cells, load = verified_tiles(signs, "regional-road-survey")
            require(cells == self.cells and observations["sources"].get("signEvidence"),
                    "Missing sign evidence or different survey extent")
            sources.update(signSurveyRevision=observations["revision"],
                           signSnapshot=observations["sources"]["signEvidence"])
            # This input may use newer OSM and street snapshots. Import only
            # the independent detection coordinates and class, never its matches.
            extra = {sid: [f for f in load(sid)["mapillary"] if "value" in f] for sid in cells}
        out.parent.mkdir(exist_ok=True, parents=True)
        with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
            stage = Path(tmp)/"campaign"
            stage.mkdir()
            for sid in sorted(self.cells):
                tile = self.tile(sid)
                counts.update(survey.metrics(tile))
                raw = encoded(tile)
                (stage/(sid+".json")).write_bytes(raw)
                entry = dict(id=sid, sha256=digest(raw))
                if sid in self.records:
                    record = self.records[sid]
                    entry.update(checkpoint=record["revision"], roadSupport=record["roadSupport"],
                                 sheetIds=sorted(record["sheets"]))
                rows.append(entry)
            support = {s: record["roadSupport"] for s, record in self.records.items()}
            report = dict(kind="regional-road-campaign", schemaVersion=1, recipe=1, inspectionOnly=True,
                          additionalSignObservations=sum(len(v) for v in extra.values()),
                          crs=GRID["crs"], sources=sources, attribution=self.base["attribution"],
                          sheets=self.sheets, pending=sorted(self.pending), tiles=rows,
                          inheritedSectors=len(self.cells)-len(self.records)-len(self.pending),
                          newSectors=len(self.records), totals=dict(counts),
                          noRoadSamples=sorted(s for s, p in support.items() if not p["samples"]),
                          partialRoadCoverage=sorted(s for s, p in support.items()
                                                     if p["observed"] < p["samples"]))
            report["revision"] = digest(encoded(report))
            (stage/"campaign.json").write_bytes(encoded(report))
            pack = export((self.tile(sid) for sid in sorted(self.cells)),
                          dict(sources, campaignRevision=report["revision"], sheets=self.sheets),
                          report["attribution"], extra, {r["id"]: r for r in rows})
            with (stage/"review.json.gz").open("wb") as handle:
                with gzip.GzipFile(filename="", mode="wb", fileobj=handle, mtime=0) as stream:
                    stream.write(encoded(pack))
            logging.info("Review totals %s", pack["totals"])
            stage.rename(out)
        return report


def main():
    from regional_road_review import unpack
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    decode = sub.add_parser("unpack")
    decode.add_argument("--pack", type=Path, required=True)
    decode.add_argument("--out", type=Path, required=True)
    run = sub.add_parser("run")
    for key in ("base", "streets", "state", "out", "signs", "world", "cache", "catalog"):
        run.add_argument("--"+key, type=Path, required=key in ("base", "streets", "state", "out"))
    mode = run.add_mutually_exclusive_group(required=True)
    mode.add_argument("--limit", type=int)
    mode.add_argument("--all", action="store_true")
    mode.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    if args.action == "unpack":
        logging.info("Verified road survey %s", unpack(args.pack, args.out)["totals"])
        return
    campaign = Campaign(args.streets, args.base, args.state, args.world)
    if not args.offline and campaign.pending:
        catalog = read(args.catalog) if args.catalog else lidar.fetch_catalog()
        campaign.advance(catalog, args.limit, args.cache)
    result = campaign.publish(args.out, args.signs)
    logging.info("Campaign %s: %d inherited, %d accumulated, %d pending", result["revision"],
                 result["inheritedSectors"], result["newSectors"], len(result["pending"]))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
