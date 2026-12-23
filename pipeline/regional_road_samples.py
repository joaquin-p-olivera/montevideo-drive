"""Recover paint profiles for older reviews from exactly matching survey inputs."""
import argparse
import gzip
import json
import logging
from pathlib import Path

import lidar_catalog as lidar
import regional_road_raster as raster
import regional_road_survey as survey
from regional_road_campaign import verified_tiles
from regional_road_review import flag_overlaps, load_pack, review_tile
from regional_world import digest, encoded, index_of, read, require
from world_grid import tile_id


class Recovery:
    """Replay the original detector. Refuse to attach observations from changed imagery."""

    def __init__(self, pack, streets, world):
        plan, cells, self.street = verified_tiles(streets, "street-context-review")
        self.tiles = {t["id"]: t for t in pack["tiles"]}
        sources = pack["sources"]
        require(cells == set(self.tiles) and plan["revision"] == sources["streetRevision"],
                "Wrong street plan")
        network = {}
        self.routes = survey.network(world, sources.get("worldRevision"), cells, network)
        require(network.get("networkHash") == sources.get("networkHash"), "Wrong pedestrian network")
        self.zebras = survey.zebra_sites()
        self.result = dict(kind="road-paint-samples", schemaVersion=1, reviewRevision=pack["revision"],
                           profiles={}, zebras={})
        self.pending = {sid for sid, t in self.tiles.items() if t["paint"] or
                        any(p["result"] == "zebra-candidate" for p in t["probes"])}

    def measure(self, sid, image):
        original = self.tiles[sid]
        require(sid in self.pending and image and image.source == original["image"], f"Wrong imagery for {sid}")
        x, y = index_of(sid)
        neighbors = [self.street(tile_id(i, j)) for i in range(x-1, x+2) for j in range(y-1, y+2)
                     if tile_id(i, j) in self.tiles]
        observed = survey.survey(self.street(sid), neighbors, image, self.routes.get(sid, []),
                                 [], self.zebras[sid], None)
        tile = review_tile(observed, [])
        flag_overlaps([tile])
        # Observation IDs are direction independent. Profiles must follow the exact stored order.
        for old, new in zip(original["paint"], tile["paint"], strict=True):
            require(all(old[k] == new[k] for k in ("id", "pathXY", "supportM")), f"Changed paint in {sid}")
            self.result["profiles"][old["id"]] = new["profile"]
        bands = {}
        for i, (old, new) in enumerate(zip(original["probes"], tile["probes"], strict=True)):
            require(all(new[k] == old[k] for k in ("source", "result", "worldXY", "stripeCount", "headingVotes")),
                    f"Changed probe in {sid}")
            if new["result"] == "zebra-candidate":
                bands[str(i)] = new["stripePathsXY"]
        if bands:
            self.result["zebras"][sid] = bands
        self.pending.remove(sid)
        logging.info("Measured %s, %d sectors remaining", sid, len(self.pending))

    def save(self, out):
        require(not self.pending, "Incomplete sample recovery")
        payload = dict(self.result, revision=digest(encoded(self.result)))
        with out.open("xb") as handle:
            with gzip.GzipFile(filename="", mode="wb", fileobj=handle, mtime=0) as stream:
                stream.write(encoded(payload))


def attach(pack, path):
    """Add optional measurements in memory without changing the published baseline."""
    with gzip.open(path, "rb") as stream:
        samples = json.load(stream)
    revision = samples.pop("revision")
    require(samples["kind"] == "road-paint-samples" and samples["schemaVersion"] == 1
            and samples["reviewRevision"] == pack["revision"] and digest(encoded(samples)) == revision,
            "Mismatched paint samples")
    for tile in pack["tiles"]:
        for line in tile["paint"]:
            key = line["id"]
            require(key in samples["profiles"] and line.get("profile", samples["profiles"][key])
                    == samples["profiles"][key], "Missing or inconsistent line profile")
            line["profile"] = samples["profiles"].pop(key)
        bands = samples["zebras"].pop(tile["id"], {})
        for i, probe in enumerate(tile["probes"]):
            if probe["result"] == "zebra-candidate":
                key = str(i)
                require(key in bands and probe.get("stripePathsXY", bands[key]) == bands[key],
                        "Missing or inconsistent zebra observations")
                probe["stripePathsXY"] = bands.pop(key)
        require(not bands, "Unexpected zebra observations")
    require(not samples["profiles"] and not samples["zebras"], "Unexpected samples")
    return revision


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("pack", "streets", "world", "cache", "catalog", "out"):
        parser.add_argument("--"+key, type=Path, required=key in ("pack", "streets", "out"))
    parser.add_argument("--cloud", type=Path, action="append", default=[])
    parser.add_argument("--buceo", action="store_true")
    args = parser.parse_args()
    recovery = Recovery(load_pack(args.pack), args.streets, args.world)
    inherited = {sid for sid in recovery.pending if "checkpoint" not in recovery.tiles[sid]["survey"]}
    for sid, image in survey.images(inherited, args.cloud, args.buceo, {}):
        recovery.measure(sid, image)
    if recovery.pending:
        catalog = read(args.catalog) if args.catalog else lidar.fetch_catalog()
        for sid, image, _ in raster.rasters(sorted(recovery.pending), catalog, args.out.parent, args.cache):
            recovery.measure(sid, image)
    recovery.save(args.out)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
