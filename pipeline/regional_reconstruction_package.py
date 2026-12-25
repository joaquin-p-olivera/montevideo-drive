"""Bind accepted near-detail changes to an immutable regional integration."""
from pathlib import Path
import re
import shutil

from regional_campaign import atomic, seal
from regional_world import digest, read, require


def verified(path, revision):
    data = read(path)
    require(data["revision"] == revision and
            data == seal({k: v for k, v in data.items() if k != "revision"}), "Package revision mismatch")
    return data


def publish(folder, survey, report, tile):
    """Only publish from the current evaluation, with no inputs from earlier runs."""
    require(report["kind"] == "regional-reconstruction" and report["inspectionOnly"]
            and report["integration"] == survey["integration"] and report["survey"] == survey["revision"]
            and report["sector"] == survey["sector"] == tile["id"]
            and report["origin"] == survey["origin"] == tile["origin"], "Mixed reconstruction")
    decisions = report["decisions"]
    selected = [d for d in decisions if d["decision"] == "accepted"]
    ids = [d["id"] for d in selected]
    require(ids == report["accepted"] and len({d["id"] for d in decisions}) == len(decisions)
            and all(re.fullmatch("[0-9a-f]{24}", key) for key in ids), "Inconsistent decisions")
    if not ids:
        return None
    folder.mkdir()
    assets = {}

    def include(name, entry):
        source = folder.parent/"review"/name
        require(entry["path"] == name and digest(source.read_bytes()) == entry["sha256"], "Wrong payload")
        target = folder/Path(name).name
        shutil.copyfile(source, target)
        assets[target.name] = entry["sha256"]

    walls, additions = [], []
    tracks = {d["id"]: d for d in survey["location"]["landmarks"]}
    for decision in selected:
        key = decision["id"]
        if decision["kind"] == "facade":
            walls.append({k: decision[k] for k in ("id", "tintSRGB", "material", "changes")})
        else:
            track = tracks[key]
            require(track["owner"] == tile["id"] and track["refinement"]["stable"]
                    and decision["surface"]["compatible"] and all(decision[k] == v for k, v in track.items()),
                    "Unsupported street asset")
            include("accepted/"+key+".glb", decision["model"])
            additions.append(key)
    require(bool(walls) == bool(report.get("near")), "Incomplete near replacement")
    ranges = {}
    if walls:
        include("near.glb", report["near"])
        ranges = report["near"]["ranges"]
    if report.get("shell"):
        require(report["shell"]["sourceSha256"] == tile["assets"]["buildings"]["sha256"], "Wrong shell")
        include("shell.glb", report["shell"])
    patch = seal(dict(kind="regional-near-patch", schemaVersion=1, inspectionOnly=True,
                      integration=survey["integration"], sector=tile["id"], origin=tile["origin"],
                      review=report["revision"], survey=survey["revision"], attribution=survey["attribution"],
                      assets=assets, walls=walls, ranges=ranges, additions=additions))
    atomic(folder/"package.json", patch)
    return patch["revision"]


def mount(folder, revision, integration, tile, files, layers):
    """Return a near scene. Keeping the original file and layer lists makes rollback exact."""
    patch = verified(folder/"package.json", revision)
    require(patch["kind"] == "regional-near-patch" and patch["inspectionOnly"]
            and patch["integration"] == integration and patch["sector"] == tile["id"]
            and patch["origin"] == tile["origin"], "Patch does not match this scene")
    additions = patch["additions"]
    require(len(set(additions)) == len(additions)
            and all(re.fullmatch("[0-9a-f]{24}", key) for key in additions), "Invalid street assets")
    replacements = {}
    if patch["walls"]:
        replacements[tile["facadeLods"]["near"]["path"]] = "near.glb"
    if "shell.glb" in patch["assets"]:
        replacements[tile["assets"]["buildings"]["path"]] = "shell.glb"
    names = [key+".glb" for key in additions]
    require((names or patch["walls"]) and set(names + list(replacements.values())) == set(patch["assets"]),
            "Unexpected payloads")
    mounted = files.copy()
    for name, sha in patch["assets"].items():
        path = folder/name
        require(name not in files and not path.is_symlink() and digest(path.read_bytes()) == sha,
                "Damaged package model")
        mounted[name] = path
    result = []
    for layer in layers:
        if layer["owner"] == tile["id"] and layer["path"] in replacements:
            layer = dict(layer, path=replacements.pop(layer["path"]))
        result.append(layer)
    require(not replacements, "Missing original layer")
    result.extend(dict(path=name, owner=tile["id"], offset=[0, 0, 0]) for name in names)
    return mounted, result


def apply_map(folder, revision, integration, tile, files, layers):
    index = verified(folder/"map.json", revision)
    require(index["kind"] == "regional-near-map" and index["inspectionOnly"]
            and index["integration"] == integration, "Wrong map base")
    rows = {r["sector"]: r for r in index["results"]}
    require(len(rows) == len(index["results"]), "Repeated map sector")
    key = tile["id"]
    if key not in rows or rows[key]["status"] != "applied":
        return files, layers
    return mount(folder/key, rows[key]["package"], integration, tile, files, layers)
