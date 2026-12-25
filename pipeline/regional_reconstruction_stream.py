"""Assemble compatible near maps and exercise their real regional streaming lifecycle."""
import argparse
import logging
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.parse import urlsplit

from regional_campaign import atomic, seal
from regional_reconstruction_package import verified
from regional_world import digest, index_of, read, require

ROOT = Path(__file__).resolve().parents[1]
BUDGET = 32*1024*1024


def checked(root, manifest, name):
    path = root/name
    require(not Path(name).is_absolute() and path.resolve().is_relative_to(root.resolve())
            and digest(path.read_bytes()) == manifest["files"][name], "Invalid integration file")
    return path


def catalog(root, manifest):
    pe = read(checked(root, manifest, "pe.json"))
    require(pe["worldRevision"] == manifest["worldRevision"] and pe["inspectionOnly"]
            and [t["id"] for t in pe["tiles"]] == manifest["sectors"], "Mixed visual inputs")
    tiles, paths = [], {}
    for tile in pe["tiles"]:
        key = tile["id"]
        simulation = read(checked(root, manifest, "simulation/"+key+".json"))
        require(simulation["id"] == key and simulation["origin"] == tile["origin"], "Wrong ownership")
        assets = {}
        for layer, asset in tile["assets"].items():
            name = asset["path"]
            require(manifest["files"][name] == asset["sha256"] and name.endswith(".glb"), "Unknown asset")
            alias = "assets/"+asset["sha256"]+".glb"
            paths[alias] = name
            assets[layer] = dict(asset, path=alias)
        tiles.append(dict(id=key, index=list(index_of(key)), assets=assets, origin=tile["origin"],
                          bounds=tile["bounds"], buildingDependencies=tile["dependencies"],
                          buildingIds=[b["id"] for b in simulation["buildings"]], missingBuildingReferences=[]))
    return seal(dict(kind="regional-world", schemaVersion=1, inspectionOnly=True, integration=manifest["revision"],
                     sourceWorldRevision=manifest["worldRevision"], axes="GLB east, up, -north", grid=pe["grid"],
                     verticalReference=pe["verticalReference"], tiles=tiles)), paths, pe


def bundle(folder, row, tile, manifest, root, dest, sectors):
    key = tile["id"]
    patch = verified(folder/key/"package.json", row["package"])
    require(patch["kind"] == "regional-near-patch" and patch["inspectionOnly"]
            and patch["integration"] == manifest["revision"] and patch["sector"] == key
            and patch["origin"] == tile["origin"] and set(row["accepted"]) ==
            {w["id"] for w in patch["walls"]} | set(patch["additions"]), "Incompatible stream patch")
    members = []
    directory = dest/key
    directory.mkdir()
    for name, sha in sorted(patch["assets"].items()):
        require(name in ("near.glb", "shell.glb") or (name.endswith(".glb") and name[:-4] in patch["additions"]
                and Path(name).name == name), "Unexpected stream member")
        src = folder/key/name
        require(not src.is_symlink() and digest(src.read_bytes()) == sha, "Damaged near layer")
        shutil.copyfile(src, directory/name)
        members.append(dict(name=name, sha256=sha, bytes=src.stat().st_size))
    if "shell.glb" in patch["assets"] and "near.glb" not in patch["assets"]:
        # An additive street edit can share the clipped shell and the original wall layer.
        original = tile["facadeLods"]["near"]
        source = checked(root, manifest, original["path"])
        shutil.copyfile(source, directory/"near.glb")
        members.append(dict(name="near.glb", sha256=original["sha256"], bytes=source.stat().st_size))
    mode = "full"
    original_size = sum(a["bytes"] for a in members)
    if patch["walls"]:
        base = sum(a["bytes"] for a in tile["assets"].values())
        base += sum(sectors[dep["tile"]]["assets"]["buildings"]["bytes"] for dep in tile["dependencies"])
        if original_size+base > BUDGET:
            from regional_reconstruction_budget import reduce_layer
            require(tile["details"] == f"facades/{key}.json", "Unexpected detail path")
            details = read(checked(root, manifest, tile["details"]))
            buildings = checked(root, manifest, tile["assets"]["buildings"]["path"])
            reduce_layer(directory, details["walls"], patch, buildings, members)
            mode = "approved-walls"
    return dict(id=key, origin=tile["origin"], package=row["package"], members=members,
                mode=mode, fullBytes=original_size,
                attribution=patch["attribution"], base={k: tile["assets"][k]["sha256"]
                for k in ("terrain", "buildings", "streets")})


def assemble(root, manifest, pe, maps, requested, dest):
    sectors = {t["id"]: t for t in pe["tiles"]}
    seen, entries, sources = set(), [], []
    dest.mkdir()
    for folder, revision in maps:
        index = verified(folder/"map.json", revision)
        require(index["kind"] == "regional-near-map" and index["inspectionOnly"]
                and index["integration"] == manifest["revision"], "Wrong stream integration")
        sources.append(revision)
        for row in index["results"]:
            key = row["sector"]
            require(key in sectors and key not in seen, "Duplicate or unknown sector")
            seen.add(key)
            if row["status"] == "applied":
                entries.append(bundle(folder, row, sectors[key], manifest, root, dest, sectors))
    require(seen == set(requested) and len(requested) == len(seen), "Incomplete stream coverage")
    atomic(dest/"stream.json", dict(kind="regional-stream-detail", schemaVersion=1, inspectionOnly=True,
                                   integration=manifest["revision"], worldRevision=manifest["worldRevision"],
                                   sources=sorted(sources), tiles=sorted(entries, key=lambda t: t["id"])))
    return digest((dest/"stream.json").read_bytes())


def smoke(lab, root, manifest, paths, world, requested, pin):
    """Visit every requested owner, evict, revisit, and check the unmodified base."""
    from playwright.sync_api import sync_playwright
    from playwright.sync_api import Error as BrowserError
    atomic(lab/"world.json", world)
    shutil.copyfile(ROOT/"web/lab/index.html", lab/"index.html")
    subprocess.run(["web/node_modules/.bin/esbuild", "web/src/world/regional-lab.mjs", "--bundle", "--format=esm",
                    "--target=es2022", "--outfile="+str(lab/"lab.js")], check=True, cwd=ROOT)
    tiles = {t["id"]: t for t in world["tiles"]}
    entries = {t["id"]: t for t in read(lab/"near/stream.json")["tiles"]}
    errors = []

    def serve(route):
        url = urlsplit(route.request.url)
        name = url.path[1:] or "index.html"
        if url.netloc != "localhost":
            route.abort()
        elif name in paths:
            route.fulfill(path=checked(root, manifest, paths[name]), content_type="model/gltf-binary")
        elif name in ("lab.js", "index.html", "world.json") or (
                name.startswith("near/") and (lab/name).resolve().is_relative_to((lab/"near").resolve())):
            route.fulfill(path=lab/name)
        else:
            route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
                                    args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
        page = browser.new_page(viewport={"width": 1280, "height": 760})
        page.route("**/*", serve)
        page.on("pageerror", lambda error: errors.append(str(error)))

        def start(suffix):
            page.goto("http://localhost/index.html?test&radius=0"+suffix)
            try:
                page.wait_for_function("window.regionalLab !== undefined")
            except BrowserError:
                logging.error("Viewer startup: %s", page.locator("#status").inner_text())
                raise

        def visit(key, enabled):
            tile = tiles[key]
            page.evaluate("p => regionalLab.move(p[0]+128,p[1]+128)", tile["origin"])
            page.wait_for_function("""key => {
              const s = regionalLab.snapshot();
              return s.owner === key && !s.pending.length && s.loaded.length === s.desired.length;
            }""", arg=key, timeout=90000)
            state = page.evaluate("regionalLab.snapshot()")
            require(not state["errors"] and state["residentAndReservedBytes"] == state["desiredBytes"]
                    <= BUDGET and key in state["active"], "Streaming budget or load failure")
            size = sum(a["bytes"] for a in entries.get(key, {}).get("members", []))
            mounted = key+"/near" in state["loaded"]
            expected = bool(enabled and size and (mounted or state["desiredBytes"]+size <= BUDGET))
            require(mounted == expected, "Unexpected residency")
            shell = key+"/near/shell.glb" in state["layerTransforms"]
            require((key+"/buildings" in state["hiddenShells"]) == shell, "Incorrect shell visibility")
            return dict(sector=key, mounted=mounted, bytes=state["desiredBytes"], nearBytes=size)

        start("&near="+pin)
        rows = [visit(key, True) for key in requested]
        page.evaluate("regionalLab.move(0,0)")
        page.wait_for_function("regionalLab.snapshot().residentAndReservedBytes === 0")
        key = next((r["sector"] for r in rows if r["mounted"]), requested[0])
        again = visit(key, True)
        require(again == next(r for r in rows if r["sector"] == key), "Inconsistent revisit")
        start("")
        baseline = visit(key, False)
        browser.close()
    require(not errors, f"Browser errors {errors}")
    return dict(visits=rows, revisit=again, rollback=baseline, budget=BUDGET, evicted=True)


def materialize(root, manifest, paths, lab):
    """Copy validated base files only when a standalone local viewer was requested."""
    (lab/"assets").mkdir()
    for alias, name in paths.items():
        shutil.copyfile(checked(root, manifest, name), lab/alias)


def main(args):
    manifest = verified(args.root/"integration.json", args.revision)
    world, paths, pe = catalog(args.root, manifest)
    requested = [s.strip() for s in args.sectors.split(",")]
    maps = [(p, read(p/"map.json")["revision"]) for p in sorted(args.maps.iterdir()) if p.is_dir()]
    require(not args.out.exists() and maps, "Expected fresh output and at least one map")
    with tempfile.TemporaryDirectory(dir=args.out.parent) as tmp:
        lab = Path(tmp)
        pin = assemble(args.root, manifest, pe, maps, requested, lab/"near")
        report = smoke(lab, args.root, manifest, paths, world, requested, pin)
        atomic(lab/"near/verification.json", dict(report, sha256=pin))
        if args.viewer:
            materialize(args.root, manifest, paths, lab)
            lab.rename(args.out)
        else:
            (lab/"near").rename(args.out)
    logging.info("Verified regional stream %s", pin)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("root", "maps", "out"):
        parser.add_argument("--"+flag, type=Path, required=True)
    parser.add_argument("--viewer", action="store_true", help="Include the lab and its matching base assets")
    parser.add_argument("--revision", required=True)
    parser.add_argument("--sectors", required=True)
    main(parser.parse_args())
