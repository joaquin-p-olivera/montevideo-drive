"""Build a detached, per-owner layer for street fronts without measured appearance."""
import argparse
from collections import Counter
from dataclasses import dataclass
import logging
import math
from pathlib import Path
import tempfile

from scipy.spatial import cKDTree

import regional_facades
from regional_campaign import seal
from regional_pbr_context import verify
from regional_world import GRID, digest, encoded, index_of, read, require


@dataclass(frozen=True)
class Building:
    bid: str
    xy: tuple
    width: float
    height: float
    style: str
    sample: dict | None


def common_heights(fronts):
    """Join continuous panels at the lowest supported eave to avoid stepped shared edges."""
    by_end = {}
    for front in fronts:
        group = {front["wallId"]}
        for xy in front["endpoints"]:
            group.update(by_end.get(tuple(xy), ()))
        for key, members in by_end.items():
            if group.intersection(members):
                by_end[key] = group
        for xy in front["endpoints"]:
            by_end[tuple(xy)] = group
    heights = {f["wallId"]: f["heightM"] for f in fronts}
    return {f["wallId"]: min(heights[k] for k in by_end[tuple(f["endpoints"][0])]) for f in fronts}


def width(front):
    return math.dist(*front["endpoints"])


def summarize(row):
    """One vote per building, regardless of the number of digitized wall segments."""
    fronts = row["fronts"]
    bid = row["id"]
    longest = max(fronts, key=lambda f: (width(f), f["wallId"]))
    center = tuple((a+b)/2 for a,b in zip(*longest["endpoints"]))
    height = max(f["heightM"] for f in fronts)
    style = regional_facades.describe(dict(id=bid, heightM=height))["style"]
    sample = max((f for f in fronts if "appearance" in f), default=None,
                 key=lambda f: (f["appearance"]["confidence"] == "higher", width(f), f["wallId"]))
    return Building(bid, center, width(longest), height, style, sample)


def median(values):
    total = sum(w for _, w in values)
    running = 0
    for value, weight in sorted(values):
        running += weight
        if running >= total/2:
            return value


def palette(target):
    info = regional_facades.describe(dict(id=target.bid, heightM=target.height))
    return dict(basis="palette", references=[], material=info["material"], tintSRGB=info["colorSRGB"])


RADII = (120, 320)


class Neighborhood:
    """Only original measured walls enter the tree. Never feed estimates back into it."""

    def __init__(self, buildings):
        self.samples = sorted((b for b in buildings if b.sample), key=lambda b: b.bid)
        self.tree = cKDTree([b.xy for b in self.samples]) if self.samples else None

    def estimate(self, target, *, holdout=False):
        if target.sample and not holdout:
            photo = target.sample["appearance"]
            return dict(basis="same-building", references=[target.sample["wallId"]],
                        material=photo["estimatedMaterial"], tintSRGB=photo["tintSRGB"])
        if self.tree is None:
            return palette(target)
        votes = []
        for radius in RADII:
            votes = []
            for i in self.tree.query_ball_point(target.xy, radius):
                other = self.samples[i]
                if other.bid == target.bid or target.style != other.style:
                    continue
                distance = math.dist(target.xy, other.xy)
                quality = 1. if other.sample["appearance"]["confidence"] == "higher" else .65
                shape = abs(math.log(target.width/other.width)) + 2*abs(math.log(target.height/other.height))
                weight = quality/((1+distance/40)*(1+shape))
                votes.append((weight, other.bid, other.sample))
            if len(votes) >= 3:
                break
        if len(votes) < 3:
            return palette(target)
        votes = sorted(votes, reverse=True)[:9]
        support = Counter()
        for weight, _, front in votes:
            support[front["appearance"]["estimatedMaterial"]] += weight
        material = max(support, key=support.get)
        # A small number of atypical neighbors should not change the default finish.
        agreement = sum(f["appearance"]["estimatedMaterial"] == material for _, _, f in votes)
        if agreement < 3 or support[material] < 2*sum(support.values())/3:
            material = "plaster"
        matches = [(front["appearance"]["tintSRGB"], w) for w, _, front in votes
                   if front["appearance"]["estimatedMaterial"] == material]
        if not matches:
            matches = [(f["appearance"]["tintSRGB"], w) for w, _, f in votes]
        # Blend a stable local swatch into the robust center to vary adjacent owners.
        swatch = matches[int(digest(target.bid.encode())[:8], 16) % len(matches)][0]
        rgb = [round(.75*median([(color[i], w) for color,w in matches]) + .25*swatch[i], 3)
               for i in range(3)]
        return dict(basis="nearby" if radius == 120 else "district", radiusM=radius,
                    references=[f["wallId"] for _, _, f in votes], material=material, tintSRGB=rgb)


def design(target, length, height):
    """Fit a repeated bay rhythm to the supported wall rectangle, in metres."""
    info = regional_facades.describe(dict(id=target.bid, heightM=height))
    style = info["style"]
    spacing, glazing, rise = {"house": (3.15, .48, 1.30), "block": (2.75, .56, 1.45),
                              "tower": (2.45, .63, 1.58)}[style]
    variation = int(digest((target.bid+"/bays").encode())[:8], 16)/2**32
    bays = max(1, round(length/(spacing*(.92+.16*variation))))
    pitch = length/bays
    return dict(style=style, floors=info["floors"], floorHeightM=info["floorHeightM"],
                groundHeightM=info["groundHeightM"], bays=bays, pitchM=round(pitch, 6),
                windowWidthM=round(min(pitch*glazing, 1.75), 4), windowHeightM=rise)


def openings(plan, length, height, entrance):
    """Reserve at most one entry and avoid protruding through stepped roof lines."""
    result = []
    pitch = length/plan["bays"]
    for level in range(plan["floors"]):
        base = 0 if not level else plan["groundHeightM"] + (level-1)*plan["floorHeightM"]
        for bay in range(plan["bays"]):
            door = entrance and not level and not bay and pitch >= 1.30
            w = 1.04 if door else plan["windowWidthM"]
            h = 2.27 if door else plan["windowHeightM"]
            x, y = round((bay+.5)*pitch-w/2, 4), round(base+(0 if door else .91), 4)
            if w >= .4 and x >= .13 and x+w <= length-.13 and y+h <= height-.14:
                result.append(dict(kind="door" if door else "window", status="procedural", rectM=[x,y,w,h]))
    return result


def load(folder):
    index = read(folder/"index.json")
    verify(index, "regional-front-index")
    owners, walls, tiles = {}, set(), {}
    for entry in index["tiles"]:
        sid = entry["id"]
        index_of(sid)
        path = folder/(sid+".json")
        require(sid not in tiles and digest(path.read_bytes()) == entry["sha256"], "Invalid sector digest or ID")
        data = read(path)
        require(data["id"] == sid, "Wrong owner sector")
        tiles[sid] = []
        measured = missing = 0
        for row in data["buildings"]:
            if not row["fronts"]:
                continue
            bid = row["id"]
            require(bid not in owners, "Duplicate owner")
            for f in row["fronts"]:
                wid = f["wallId"]
                require(wid not in walls and wid == digest(encoded([bid, f["endpoints"]]))[:24]
                        and width(f) > 0 and 2.5 <= f["heightM"] < 300, "Invalid front")
                walls.add(wid)
                if "appearance" in f:
                    a = f["appearance"]
                    require(a["estimatedMaterial"] in ("brick", "plaster", "concrete")
                            and a["confidence"] in ("higher", "limited")
                            and len(a["tintSRGB"]) == 3 and all(0 <= v <= 1 for v in a["tintSRGB"]),
                            "Invalid measured appearance")
                    measured += 1
                else:
                    missing += 1
            owners[bid] = summarize(row)
            tiles[sid].append(row)
        require(measured == entry["measuredTints"] and missing == entry["missingPhotos"]
                and measured+missing == entry["fronts"], "Invalid sector totals")
    return index, owners, tiles


def manifest(folder, index):
    data = read(folder/"completion.json")
    verify(data, "regional-facade-completion")
    require(data["indexRevision"] == index["revision"] and data["worldRevision"] == index["worldRevision"]
            and data["observationRevision"] == index["observationRevision"]
            and data["tiles"].keys() == {t["id"] for t in index["tiles"]}
            and data["inspectionOnly"] is True, "Stale facade completion")
    return data


def estimates_for(folder, layer, tile):
    sid = tile["id"]
    path = folder/(sid+".json")
    entry = layer["tiles"][sid]
    require(digest(path.read_bytes()) == entry["sha256"], "Damaged facade estimates")
    data = read(path)
    values = data["estimates"]
    missing = {f["wallId"]: b["id"] for b in tile["buildings"] for f in b["fronts"] if "appearance" not in f}
    require(data["id"] == sid and len(values) == entry["estimated"] and values.keys() == missing.keys()
            and all(v["source"] == "procedural" and v["buildingId"] == missing[k] for k,v in values.items()),
            "Mismatched facade estimates")
    return values


def estimate_sector(rows, owners, model):
    estimates = {}
    for row in rows:
        owner = owners[row["id"]]
        missing = [f for f in row["fronts"] if "appearance" not in f]
        if not missing:
            continue
        appearance = model.estimate(owner)
        heights = common_heights(row["fronts"])
        for front in missing:
            wid = front["wallId"]
            plan = design(owner, width(front), heights[wid])
            estimates[wid] = dict(buildingId=owner.bid, source="procedural", layout=plan, **appearance)
    return estimates


def dependencies(rows, owners, model, samples):
    # Track candidate votes, not just the winners of the last run. New,
    # removed and displaced samples can all change the nearest neighbors.
    local, nearby = [], set()
    for row in rows:
        fronts = row["fronts"]
        if all("appearance" in f for f in fronts):
            continue
        owner = owners[row["id"]]
        local.append((owner.bid, owner.style, owner.height, owner.width, owner.xy,
                      [(f["wallId"], f["endpoints"], f["heightM"], "appearance" in f) for f in fronts],
                      sample_key(owner) if owner.sample else None))
        if owner.sample or model.tree is None:
            continue
        for radius in RADII:
            voting = [i for i in model.tree.query_ball_point(owner.xy, radius)
                      if model.samples[i].style == owner.style]
            if len(voting) >= 3:
                nearby.update(voting)
                break
    return dict(local=digest(encoded(local)), neighbors=digest(encoded([samples[i] for i in sorted(nearby)])))


def sample_key(owner):
    return digest(encoded([owner.bid, owner.style, owner.xy, owner.width, owner.height,
                           owner.sample["wallId"], owner.sample["appearance"]]))


def build(folder, out, *, generation=None):
    return from_inventory(load(folder), out, generation=generation)


def from_inventory(inventory, out, *, generation=None):
    require(not out.exists(), "Choose a new completion directory")
    index, owners, tiles = inventory
    model = Neighborhood(owners.values())
    samples = [sample_key(b) for b in model.samples] if generation else []
    totals = Counter()
    entries = {}
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        dest = Path(tmp)/"completion"
        dest.mkdir()
        for sid, rows in tiles.items():
            if generation:
                inputs = dependencies(rows, owners, model, samples)
                estimates = generation.resolve("finishes", sid, inputs, lambda: estimate_sector(rows, owners, model))
            else:
                estimates = estimate_sector(rows, owners, model)
            totals.update(v["basis"] for v in estimates.values())
            body = encoded(dict(id=sid, estimates=estimates))
            (dest/(sid+".json")).write_bytes(body)
            entries[sid] = dict(sha256=digest(body), estimated=len(estimates))
        expected = index["totals"]
        measured = sum(bool(o.sample) for o in owners.values())
        require(sum(totals.values()) == expected["missingPhotos"]
                and sum(totals.values()) + expected["measuredTints"] == expected["fronts"]
                and len(owners) == expected["buildingsWithFronts"], "Invalid completion totals")
        report = seal(dict(kind="regional-facade-completion", schemaVersion=1, crs=GRID["crs"],
                           worldRevision=index["worldRevision"], indexRevision=index["revision"],
                           observationRevision=index["observationRevision"], inspectionOnly=True,
                           measured=expected["measuredTints"], estimated=sum(totals.values()), basis=totals,
                           buildingsWithoutPhotos=len(owners)-measured, tiles=entries))
        (dest/"completion.json").write_bytes(encoded(report))
        dest.rename(out)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    report = build(args.index, args.out)
    logging.info("Indexed %d measured and %d estimated fronts %s", report["measured"], report["estimated"], report["basis"])
