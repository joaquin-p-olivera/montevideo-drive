"""Carry independently keyed facade and sidewalk products between integrations."""
import argparse
import json
import os
import logging
from pathlib import Path
import platform
import re
import subprocess
import tempfile
import time
from importlib.metadata import version

import shapely as geo

from regional_campaign import atomic, seal
from regional_campaign_navigation import refresh
from regional_incremental import Generation, details, manifest
from regional_world import digest, encoded, read, require

ROOT = Path(__file__).resolve().parents[1]


def navigation_recipe():
    modules = ("regional_campaign_navigation", "regional_pedestrian_network",
               "regional_props_navigation", "regional_props_pedestrian", "regional_props_spatial",
               "regional_urban", "regional_seams", "world_grid")
    return digest(encoded([1, [digest(Path(__file__).with_name(name+".py").read_bytes()) for name in modules],
                           platform.python_version(), geo.geos_version_string,
                           [version(lib) for lib in ("numpy", "shapely", "mapbox-earcut")]]))


def dependencies(tile, neighbors, tiles, barriers, recipe):
    # The navigation mesh consumes street and object layers from a 3x3 context,
    # plus every footprint intersecting its window, even from a distant owner.
    window = geo.box(*tile["bounds"]).buffer(1, join_style="mitre")
    polygons = barriers.geometries[barriers.query(window, predicate="intersects")]
    return digest(encoded(dict(recipe=recipe, owner=tile["id"], bounds=tile["bounds"],
                               buildings=sorted(digest(g.wkb) for g in polygons),
                               context=[(sid, tiles[sid]["origin"], tiles[sid]["assets"]["streets"]["sha256"],
                                         tiles[sid]["metadata"]["props"]["sha256"]) for sid in neighbors])))


def previous(folder, certificate):
    if folder and certificate:
        try:
            data = read(folder/"products.json")
            revision = data.pop("revision")
            snapshot = manifest(folder)
            require(digest(encoded(data)) == revision and data["kind"] == "regional-products"
                    and data["schemaVersion"] == 1 and data["certificate"] == certificate
                    and isinstance(data["walks"], dict) and isinstance(snapshot["products"], dict)
                    and snapshot["revision"] == data["snapshot"]
                    and snapshot["worldRevision"] == data["worldRevision"]
                    and snapshot["indexRevision"] == data["indexRevision"], "Unbound products")
            return data
        except (ValueError, OSError, KeyError, TypeError, AttributeError):
            logging.warning("Ignoring damaged or unrelated integration products")
    return None


class Sidewalks:
    def __init__(self, out, folder, prior):
        self.out, self.folder = out/"walks", folder
        self.out.mkdir()
        self.prior = prior["walks"] if prior else {}
        self.recipe = navigation_recipe()
        self.entries = {}
        self.hits = 0

    def load(self, sid, context, tiles, barriers):
        key = dependencies(tiles[sid], context, tiles, barriers, self.recipe)
        self.entries[sid] = dict(key=key)
        old = self.prior.get(sid)
        if isinstance(old, dict) and old.get("key") == key:
            try:
                body = (self.folder/"walks"/(sid+".json")).read_bytes()
                require(digest(body) == old["sha256"], "Damaged sidewalk")
                result = json.loads(body)
                self.hits += 1
                return result
            except (ValueError, OSError, KeyError):
                logging.warning("Rebuilding damaged sidewalk %s", sid)
        return None

    def save(self, sid, value):
        body = encoded(value)
        (self.out/(sid+".json")).write_bytes(body)
        self.entries[sid]["sha256"] = digest(body)


def integrate(city, world, index, work, products, certificate, *, reuse=None, source=None, seed=None):
    """Recheck the complete exported GLB set and rebuild the global graph on every run."""
    started = time.monotonic()
    prior = previous(reuse, source)
    gen = Generation(products, reuse if prior else seed)
    ids = sorted(t["id"] for t in world["tiles"])
    preview = details(city, world["revision"], index, work, ids, gen)
    report = gen.finish(world, read(index/"index.json"))
    rendered = time.monotonic()
    subprocess.run(["node", str(ROOT/"pipeline/pbr_tests/validate.cjs"), work/"preview"], check=True)
    checked = time.monotonic()
    walks = Sidewalks(products, reuse, prior)
    props, graph, legacy = refresh(city, world, cache=walks)
    ended = time.monotonic()
    atomic(products/"products.json", seal(dict(kind="regional-products", schemaVersion=1,
           certificate=certificate, worldRevision=world["revision"], indexRevision=preview["indexRevision"],
           snapshot=report["revision"], walks=walks.entries)))
    counts = {k: {field: v[field] for field in ("reused", "rebuilt")} for k, v in report["layers"].items()}
    counts["walks"] = dict(reused=walks.hits, rebuilt=len(legacy)-walks.hits)
    metrics = dict(layers=counts, preview=preview["revision"], network=digest(encoded(graph)),
                   navigation=digest(encoded({sid: r["sha256"] for sid, r in walks.entries.items()})),
                   seconds=dict(facades=round(rendered-started, 3), validation=round(checked-rendered, 3),
                                navigation=round(ended-checked, 3), total=round(ended-started, 3)))
    atomic(products/"timings.json", metrics)
    logging.info("Integration products %s", metrics)
    return preview, props, graph, legacy


def prime(bundle, certificate, history, out):
    """Compare a fresh integration with a replay on identical, verified inputs."""
    from regional_expansion_campaign import restore
    from regional_campaign_history import resume

    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        root = Path(tmp)
        seed, _, _ = restore(bundle, root/"world", certificate)
        seed = resume(seed, history, certificate, root)
        world, _ = seed.validate()
        reports = []
        for name, products, reuse in (("cold", out, None), ("warm", root/"again", out)):
            work = root/name
            work.mkdir()
            integrate(seed.world, world, seed.index.parent, work, products, certificate, reuse=reuse, source=certificate)
            reports.append(read(products/"timings.json"))
        cold, warm = reports
        require(all(cold[k] == warm[k] for k in ("preview", "network", "navigation"))
                and all(not v["rebuilt"] for v in warm["layers"].values())
                and read(out/"products.json") == read(root/"again/products.json"), "Replay differs from fresh build")
        atomic(out/"benchmark.json", dict(certificate=certificate, cold=cold, warm=warm))


def locate(certificate):
    """Only select products from successful manual runs of this workflow."""
    require(re.fullmatch("[0-9a-f]{64}", certificate), "Invalid product source")
    actions = "repos/"+os.environ["GITHUB_REPOSITORY"]+"/actions/"
    name = "regional-products-"+certificate
    try:
        rows = json.loads(subprocess.check_output(["gh", "api", actions+"artifacts?name="+name+"&per_page=100"]))
        for item in sorted(rows["artifacts"], key=lambda x: x["id"], reverse=True):
            if item["expired"] or item["name"] != name:
                continue
            number = int(item["workflow_run"]["id"])
            run = json.loads(subprocess.check_output(["gh", "api", actions+"runs/"+str(number)]))
            if (run["event"] == "workflow_dispatch" and run["conclusion"] == "success"
                    and run["path"] == ".github/workflows/regional-territorial-campaign.yml"):
                return number
    except (subprocess.CalledProcessError, OSError, ValueError, KeyError, TypeError):
        logging.warning("Product lookup unavailable, using a fresh build")
    return None


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("prime", "locate"))
    parser.add_argument("certificate")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    if args.mode == "prime":
        history = Path("data/history")
        prime(Path("data/checkpoint"), args.certificate, history if history.exists() else None, Path("data/products"))
    else:
        print(locate(args.certificate) or "")
