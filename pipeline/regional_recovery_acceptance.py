"""Approve individual fallback assets for the derived catalog, never a whole preview."""
from collections import Counter
import math

from regional_campaign import atomic, seal
from regional_campaign_delivery import inventory
from regional_recovery_geometry import validate_solid
from regional_seams import primitives
from regional_urban import write_glb
from regional_world import read, require


def building_gate(row, occupied):
    if row["deferred"]:
        return row["deferred"]
    support = row["support"]
    if row["id"] in occupied:
        return "local-roof"
    if support["trimmedM2"] or support["areaM2"] != row["areaM2"]:
        return "edited-outline"
    if not row["rejections"] or any(r["reason"] != "implausible-height" for r in row["rejections"]):
        return "unknown-rejection"
    if not support.get("groundSamples") or support["reliefM"] > .5 or support["minWallM"] < 2:
        return "ground-review"
    return None


def prop_gate(item, row):
    # Only withdraw an unverified trunk with a majority of its radius over a road.
    if (item["kind"] == "tree" and item["evidence"] == "inferred-lidar-canopy"
            and item["reviewReason"] == "canopy-peak-not-surveyed-trunk"
            and row["preview"] == {"visible": False}
            and row.get("roadEncroachmentM", 0) > row["clearanceM"]/2):
        return None
    return "placement-review"


def color_gate(wall, observation):
    """Require independent frames, calibrated views and the original photometric gate."""
    if not observation:
        return "missing-evidence"
    appearance = wall["appearance"]
    require(observation["wallId"] == wall["wallId"] and observation["buildingId"] == wall["building"]
            and observation["endpoints"] == wall["endpoints"]
            and all(observation[k] == appearance[k] for k in ("estimatedMaterial", "tintSRGB")),
            "Photographic evidence mismatch")
    ids = {s["imageId"] for s in observation["sources"] if s.get("imageId")}
    rgb = appearance["tintSRGB"]
    if (observation["confidence"] != "higher" or appearance["confidence"] != "higher"
            or len(ids) != observation["photos"] or not 3 <= observation["rotatedViews"] <= len(ids)
            or not 0 <= observation["spread"] <= .03 or len(rgb) != 3
            or not all(math.isfinite(ch) and 0 <= ch <= 1 for ch in rgb)):
        return "color-review"
    return None


def export(folder, sectors, props, occupied, photos, evidence, certificate, inputs):
    """Build a separate file set that can never include a mixed review layer."""
    approved = folder/"approved"
    approved.mkdir()
    records = {w["wallId"]: w for w in evidence["walls"]} if evidence else {}
    if evidence:
        require(evidence["worldRevision"] == photos["worldRevision"] and len(records) == len(evidence["walls"])
                and seal({k:v for k,v in evidence.items() if k != "revision"}) == evidence,
                "Invalid observation evidence")
    colors = {s["id"]: s["recovered"] for s in photos["sectors"]}
    analyzed = {}
    if any(colors.values()) and evidence:
        require(evidence["priorRevision"] == photos["priorRevision"], "Different photo baseline")
        analyzed = {t["tile"]: set(t.get("analyzedIds", [])) for t in evidence["tiles"]}
    totals, reasons, tiles = Counter(buildings=0, props=0, colors=0), Counter(), []
    for sector in sectors:
        sid = sector["id"]
        accepted = dict(id=sid, origin=sector["origin"], buildings=[], props=[], colors=[])
        parts = []
        meshes = primitives((folder/sector["supplement"]).read_bytes()) if sector["supplement"] else {}
        for row in sector["rejected"]:
            reason = building_gate(row, occupied)
            row["reviewReason"] = reason
            if reason:
                reasons[reason] += 1
                continue
            bid = row["id"]
            vertices, faces = meshes[bid]
            parts.append(dict(id=bid, v=vertices, f=faces, color=[.68, .65, .60, 1.]))
            accepted["buildings"].append(dict(id=bid, areaM2=row["areaM2"], heightM=row["medianHeightM"],
                                              supportTiles=row["support"]["supportTiles"]))
        if parts:
            path = approved/(sid+".glb")
            write_glb(path, parts)
            emitted = primitives(path.read_bytes())
            require(emitted.keys() == {b["id"] for b in accepted["buildings"]}, "Unexpected approved building")
            for building in accepted["buildings"]:
                validate_solid(*emitted[building["id"]], building["areaM2"])
            accepted["supplement"] = path.name
        items = {item["id"]: item for item in props[sid]}
        for row in sector["flagged"]:
            if "preview" not in row:
                continue
            reason = prop_gate(items[row["id"]], row)
            row["approvalHold"] = reason
            if reason:
                reasons[reason] += 1
            else:
                accepted["props"].append(dict(id=row["id"], visible=False))
        holds = {}
        for wall in colors[sid]:
            wid = wall["wallId"]
            reason = color_gate(wall, records.get(wid))
            if reason:
                holds[wid] = reason
                reasons[reason] += 1
            else:
                sources = records[wid]["sources"]
                require({s["imageId"] for s in sources} <= analyzed.get(sid, set()), "Unverified camera source")
                accepted["colors"].append(dict(**wall, sources=sources))
        sector["colorHolds"] = holds
        for key in totals:
            totals[key] += len(accepted[key])
        if any(accepted[key] for key in totals):
            tiles.append(accepted)
    manifest = seal(dict(kind="regional-approved-fallbacks", schemaVersion=1, worldRevision=photos["worldRevision"],
                         certificate=certificate, localInputs=inputs, photoRevision=photos["revision"],
                         observationRevision=evidence["revision"] if evidence else None,
                         totals=dict(totals), held=dict(reasons), tiles=tiles, files=inventory(approved)))
    atomic(approved/"manifest.json", manifest)
    verify(approved, manifest["revision"], certificate, photos["worldRevision"])
    return dict(revision=manifest["revision"], totals=dict(totals), held=dict(reasons))


def verify(folder, revision, certificate, world):
    data = read(folder/"manifest.json")
    require(data["kind"] == "regional-approved-fallbacks" and data["schemaVersion"] == 1
            and data["revision"] == revision and data["certificate"] == certificate and data["worldRevision"] == world
            and seal({k: v for k, v in data.items() if k != "revision"}) == data,
            "Untrusted approved catalog")
    files = inventory(folder)
    files.pop("manifest.json")
    require(files == data["files"], "Damaged approved catalog")
    return data
