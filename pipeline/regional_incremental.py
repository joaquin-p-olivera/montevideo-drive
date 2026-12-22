"""Reuse verified sector products across world expansions and photo campaigns."""
import argparse
from collections import defaultdict
from functools import lru_cache
from importlib.metadata import version
import json
import logging
from pathlib import Path
import platform
import tempfile

import regional_archive
import regional_campaign as campaign
import regional_fronts
import regional_completion as completion
import regional_fronts_preview as preview
import regional_neighborhoods as architecture
from regional_world import GRID, digest, encoded, index_of, read, require

# Keep independent products independent. The geometry key already includes
# the front detector recipe, GEOS and the exact street/occluder search area.
MODULES = {
    "geometry": (),
    "finishes": ("regional_completion", "regional_facades", "facades"),
    "architecture": ("regional_neighborhoods", "regional_neighborhood_map"),
    "meshes": ("regional_fronts_preview", "regional_pbr", "regional_pbr_details",
               "regional_pbr_glb", "regional_pbr_trim", "regional_pbr_utilities",
               "regional_neighborhoods", "regional_completion", "regional_facades",
               "facades", "regional_mapillary", "facade_photos"),
}


@lru_cache(maxsize=None)
def recipe(layer):
    code = {name: digest(Path(__file__).with_name(name+".py").read_bytes())
            for name in (*MODULES[layer], "regional_incremental", "regional_world")}
    libraries = ["numpy", "shapely"]
    if layer in ("finishes", "meshes"):
        libraries.append("scipy")
    if layer == "meshes":
        libraries.append("pillow")
    return digest(encoded([code, platform.python_version(), [version(lib) for lib in libraries]]))


def manifest(folder):
    data = read(folder/"snapshot.json")
    require(data["kind"] == "regional-incremental" and data["schemaVersion"] == 1 and data["grid"] == GRID
            and data["revision"] == digest(encoded({k: v for k, v in data.items() if k != "revision"})),
            "Invalid incremental snapshot")
    return data


class Generation:
    """Read a previous snapshot without mutating it. Publish the manifest last."""

    def __init__(self, out, previous=None):
        self.out = out
        self.previous = previous
        self.prior = manifest(previous) if previous else {}
        self.products = defaultdict(dict)
        self.changes = defaultdict(dict)
        out.mkdir(parents=True)

    def resolve(self, layer, sid, inputs, compute, *, meshes=None):
        index_of(sid)
        require(sid not in self.products[layer], "Repeated sector product")
        keys = {**inputs, "recipe": recipe(layer)}
        prior = self.prior.get("products", {}).get(layer, {}).get(sid)
        reasons = ["new"] if prior is None else sorted(
            k for k in keys.keys() | prior["inputs"].keys() if prior["inputs"].get(k) != keys.get(k))
        relative = Path(layer)/(sid+".json")
        path = self.out/relative
        path.parent.mkdir(exist_ok=True)
        if not reasons:
            try:
                body = (self.previous/relative).read_bytes()
                require(digest(body) == prior["sha256"], "Damaged sector product")
                if meshes is not None:
                    files = {}
                    for name, checksum in prior["files"].items():
                        require(name in (sid+"-near.glb", sid+"-far.glb"), "Invalid mesh path")
                        raw = (self.previous/layer/name).read_bytes()
                        require(digest(raw) == checksum, "Damaged mesh")
                        files[name] = raw
                    for name, raw in files.items():
                        (meshes/name).write_bytes(raw)
            except (OSError, ValueError):
                reasons = ["damaged"]
        if reasons:
            value = compute()
            body = encoded(value)
        else:
            value = json.loads(body)
        path.write_bytes(body)
        entry = dict(inputs=keys, sha256=digest(body))
        if meshes is not None:
            entry["files"] = {}
            for level, asset in value["tile"]["lods"].items():
                name = sid+"-"+level+".glb"
                require(level in ("near", "far") and asset["path"] == name, "Wrong mesh path")
                raw = (meshes/name).read_bytes()
                require(digest(raw) == asset["sha256"], "Mesh digest mismatch")
                (path.parent/name).write_bytes(raw)
                entry["files"][name] = asset["sha256"]
        self.products[layer][sid] = entry
        if reasons:
            self.changes[layer][sid] = reasons
        return value

    def finish(self, world, index):
        assets = {tile["id"]: {name: asset["sha256"] for name, asset in tile["assets"].items()}
                  for tile in world["tiles"]}
        old = self.prior.get("assets", {})
        changes = {sid: sorted(k for k in assets[sid] if assets[sid][k] != old[sid].get(k))
                   for sid in assets.keys() & old.keys() if old[sid] != assets[sid]}
        snapshot = campaign.seal(dict(kind="regional-incremental", schemaVersion=1, grid=GRID,
                                      worldRevision=world["revision"], indexRevision=index["revision"],
                                      assets=assets, products=self.products))
        layers = {layer: dict(rebuilt=len(self.changes[layer]), reused=len(entries)-len(self.changes[layer]),
                              reasons=self.changes[layer]) for layer, entries in self.products.items()}
        report = dict(previous=self.prior.get("revision"), revision=snapshot["revision"],
                      worldRevision=world["revision"], indexRevision=index["revision"], layers=layers,
                      added=sorted(assets.keys()-old.keys()), removed=sorted(old.keys()-assets.keys()),
                      changedAssets=changes)
        campaign.atomic(self.out/"changes.json", report)
        campaign.atomic(self.out/"snapshot.json", snapshot)
        for layer, counts in layers.items():
            logging.info("%s rebuilt %d, reused %d", layer, counts["rebuilt"], counts["reused"])
        return report


def details(city, revision, index, out, selected, generation):
    estimates = out/"estimates"
    inventory = completion.load(index)
    completion.from_inventory(inventory, estimates, generation=generation)
    styles = out/"architecture.json"
    styles.write_bytes(encoded(architecture.from_inventory(inventory, generation=generation)))
    result = preview.preview(city, revision, index, out/"preview", requested=selected,
                             estimates=estimates, architecture=styles, generation=generation)
    require({t["id"] for t in result["tiles"]} == set(selected), "Incomplete preview")
    return result


def generate(world, revision, observations, out, tiles, previous=None):
    """Regenerate inspection layers for an existing certified world without running Roofer."""
    require(not out.exists(), "Choose a fresh destination")
    regional_archive.verify_world(world, revision)
    catalog = read(world/"world.json")
    evidence = read(observations)
    require(0 < len(tiles) <= 12 and len(set(tiles)) == len(tiles)
            and set(tiles) <= {t["id"] for t in catalog["tiles"]}, "Choose 1–12 distinct preview sectors")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        root = Path(temp)/"run"
        gen = Generation(root/"incremental", previous)
        index, _ = regional_fronts.build(world, revision, root/"cache", root/"index", evidence, generation=gen)
        queue = campaign.campaign(index, evidence, {t["id"]: t for t in catalog["tiles"]}, revision, 24)
        campaign.atomic(root/"campaign.json", queue)
        details(world, revision, root/"index", root, tiles, gen)
        report = gen.finish(catalog, index)
        root.rename(out)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("world", "observations", "out"):
        parser.add_argument("--"+name, type=Path, required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--reuse", type=Path)
    parser.add_argument("--tile", required=True, action="append")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    generate(args.world, args.revision, args.observations, args.out, args.tile, args.reuse)


if __name__ == "__main__":
    main()
