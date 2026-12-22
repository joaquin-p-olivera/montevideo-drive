"""Assign one procedural architectural treatment per indexed building."""
import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass, replace
import logging
import math
from pathlib import Path

import regional_completion
from regional_campaign import atomic, seal
from regional_neighborhood_map import Geography, REFERENCE
from regional_pbr_context import verify
from regional_world import GRID, digest, encoded, read, require


@dataclass(frozen=True)
class Treatment:
    trim: str
    cornices: int
    balcony: float
    shutter: float
    iron: float
    grille: float
    inset: str
    palette: tuple


# These are design choices for synthetic details, never survey frequencies.
EARTH = ("473d36", "574136", "304846", "70483c")
REUS = ("893e37", "2c5b61", "496348", "aa713d", "374b69")
STONE = ("50483f", "3e494d", "72614e", "485550")
COAST = ("57737b", "8b9693", "a59c88", "496072")
TREATMENTS = {
    "patio-house": Treatment("ciudad-vieja", 3, .19, .53, .95, .95, "fanlight", EARTH),
    "reus-row": Treatment("ciudad-vieja", 2, .29, .38, .92, .88, "panel", REUS),
    "garden-house": Treatment("neutral", 1, .12, .63, .60, .53, "divided", EARTH),
    "terrace-house": Treatment("neutral", 1, .18, .54, .67, .80, "transom", STONE),
    "warehouse-front": Treatment("neutral", 1, .00, .15, .80, .45, "steel", STONE),
    "historic-block": Treatment("ciudad-vieja", 3, .48, .32, .91, .87, "fanlight", EARTH),
    "deco-block": Treatment("centro", 2, .36, .33, .30, .72, "stepped", STONE),
    "apartment-block": Treatment("centro", 1, .42, .49, .27, .68, "transom", STONE),
    "coastal-block": Treatment("buceo", 1, .72, .59, .18, .43, "fin", COAST),
    "slab-tower": Treatment("buceo", 1, .38, .33, .15, .44, "fin", STONE),
    "balcony-tower": Treatment("buceo", 1, .79, .47, .12, .35, "transom", COAST),
}

# Municipal neighborhood number -> mixture. The protected-area overlay below
# can change the mix within a neighborhood, including both Reus ensembles.
GROUPS = {
    "old-port": (1,),
    "downtown": (2, 4, 50),
    "southern": (3, 5, 6),
    "coastal": (7, 8, 9, 11, 13),
    "garden": (10, 14, 15, 33, 39, 43, 52, 58, 59, 60),
    "mixed": (18, 23, 26, 42, 44, 45, 46, 47, 48, 49, 51, 54),
    "industrial": (17, 24, 25, 34, 35, 38, 40, 41, 56),
    "residential": (12, 16, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 36, 37, 53, 55, 57, 61, 62),
}
BY_CODE = {str(code): group for group, codes in GROUPS.items() for code in codes}
AREAS = {"CV": "old-port", "18J": "avenue", "CN": "downtown", "CS": "downtown",
         "BS": "southern", "REUS_N": "reus", "REUS_S": "reus", "PR": "garden",
         "CPG": "garden", "CVC": "garden", "PROL": "industrial", "PO": "garden"}


def choose(owner, group):
    """Use proportions before context. No assumption of use, age or legal status."""
    roll = int(digest(encoded([owner.bid, "architecture-v1"]))[:8], 16)/2**32
    if owner.style == "tower":
        return "balcony-tower" if roll < (.86 if group == "coastal" else .27) else "slab-tower"
    if group == "reus" and owner.height <= 10 and owner.width <= 13 and roll < .86:
        return "reus-row"
    if group == "industrial" and owner.height <= 9 and owner.width >= 12 and roll < .68:
        return "warehouse-front"
    if owner.style == "house":
        if group in ("garden", "coastal") and roll < .72:
            return "garden-house"
        patio = {"old-port": .89, "southern": .76, "downtown": .57, "avenue": .45,
                 "mixed": .34, "industrial": .31, "reus": .62}.get(group, .15)
        return "patio-house" if roll < patio else "terrace-house"
    if group == "coastal" and roll < .79:
        return "coastal-block"
    historic, deco = {"old-port": (.72, .91), "southern": (.46, .78), "downtown": (.24, .65),
                      "avenue": (.18, .82), "mixed": (.19, .42), "reus": (.51, .68),
                      "industrial": (.21, .38)}.get(group, (.08, .24))
    if owner.height <= 17 and roll < historic:
        return "historic-block"
    if roll < deco:
        return "deco-block"
    return "apartment-block"


def frontage(fronts):
    """Rejoin the survey's 8 m splits. Stop at gaps, branches and corners."""
    links = defaultdict(list)
    for front in fronts:
        a, b = map(tuple, front["endpoints"])
        links[a].append(b)
        links[b].append(a)

    def extend(a, b):
        dx, dy = b[0]-a[0], b[1]-a[1]
        previous, current = a, b
        while len(links[current]) == 2:
            left, right = links[current]
            nxt = right if left == previous else left
            u, v = nxt[0]-current[0], nxt[1]-current[1]
            # Strict forward progress and 5 mm cross-track tolerance for rounded survey points.
            if dx*u+dy*v <= 0 or abs(dx*(nxt[1]-a[1])-dy*(nxt[0]-a[0])) > .005*math.hypot(dx, dy):
                break
            previous, current = current, nxt
        return current

    spans = []
    for front in fronts:
        a, b = map(tuple, front["endpoints"])
        start, end = sorted((extend(a, b), extend(b, a)))
        spans.append((math.dist(start, end), start, end))
    width, start, end = max(spans)
    return width, tuple((x+y)/2 for x,y in zip(start, end))


def assign(owner, fronts, geography):
    width, xy = frontage(fronts)
    owner = replace(owner, width=width, xy=xy)
    hits = geography.locate(owner.xy)
    zones, areas = hits["neighborhoods"], hits["areas"]
    code = zones[0] if len(zones) == 1 else None
    group = BY_CODE.get(code, "unassigned")
    if code and len(areas) == 1:
        group = AREAS.get(areas[0], group)
    return dict(spanM=round(width, 3), neighborhood=code, areas=areas, context=group, typology=choose(owner, group),
                location="unique" if code else ("boundary" if zones else "outside"))


def build(folder, reference=REFERENCE, *, generation=None):
    return from_inventory(regional_completion.load(folder), reference, generation=generation)


def from_inventory(inventory, reference=REFERENCE, *, generation=None):
    geography = Geography(read(reference))
    index, owners, tiles = inventory

    def assignments(rows):
        return {row["id"]: assign(owners[row["id"]], row["fronts"], geography) for row in rows}

    plans = {}
    for sid, rows in tiles.items():
        if generation:
            # Location, span and typology do not depend on photographic colors or openings.
            inputs = [(r["id"], owners[r["id"]].style, owners[r["id"]].height,
                       [f["endpoints"] for f in r["fronts"]]) for r in rows]
            plans.update(generation.resolve("architecture", sid,
                         dict(frontage=digest(encoded(inputs)), geography=geography.revision),
                         lambda: assignments(rows)))
        else:
            plans.update(assignments(rows))
    summary = defaultdict(Counter)
    for plan in plans.values():
        summary[plan["neighborhood"] or "unassigned"][plan["typology"]] += 1
    mixed = sum(len({plans[r["id"]]["neighborhood"] for r in rows} - {None}) > 1 for rows in tiles.values())
    return seal(dict(kind="regional-neighborhood-architecture", schemaVersion=1, crs=GRID["crs"],
                     worldRevision=index["worldRevision"], indexRevision=index["revision"],
                     mapRevision=geography.revision, inspectionOnly=True, source="procedural",
                     anchor="longest-front-midpoint", neighborhoods=geography.names("neighborhoods"),
                     areas=geography.names("areas"), mixedSectors=mixed, summary=summary, buildings=plans))


def checked(path, index):
    report = read(path)
    verify(report, "regional-neighborhood-architecture")
    require(report["mapRevision"] == Geography(read(REFERENCE)).revision
            and report["indexRevision"] == index["revision"] and report["worldRevision"] == index["worldRevision"]
            and report["inspectionOnly"] is True and report["source"] == "procedural"
            and len(report["buildings"]) == index["totals"]["buildingsWithFronts"], "Stale architecture layer")
    fields = {"neighborhood", "areas", "spanM", "context", "typology", "location"}
    require(all(plan.keys() == fields and plan["typology"] in TREATMENTS
                for plan in report["buildings"].values()), "Invalid architectural plan")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    require(not args.out.exists(), "Choose a new architecture report")
    result = build(args.index)
    atomic(args.out, result)
    logging.info("Assigned %d buildings, %d mixed sectors, %s", len(result["buildings"]), result["mixedSectors"],
                 Counter(p["typology"] for p in result["buildings"].values()))
