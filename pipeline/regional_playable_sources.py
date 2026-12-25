"""Map catalog screening results to street sectors without importing any images."""
from collections import Counter, defaultdict
from fractions import Fraction
from http.client import HTTPException
import math
from pathlib import Path
import argparse

from pyproj import Geod
from shapely import LineString, box

import regional_adaptive_sources as sources
from regional_adaptive_sources import LABELS
from regional_campaign import atomic, seal
from regional_completion_sources import verified
from regional_mapillary import INVERSE
from regional_world import index_of, require, tile_bounds


GEOD = Geod(ellps="WGS84")
COLORS = {"checkCalibration": "#227669", "verifyPoseAndRights": "#bd6735", "referenceOnly": "#4177b6", "verifyLicense": "#d48b23",
          "incomplete": "#995196", "noMatch": "#777777"}


def screen(row):
    """Require both hints on the same record and leave camera calibration unverified."""
    candidates, labeled, references = [], 0, 0
    complete = True
    for provider in ("commons", "panoramax"):
        report = row[provider]
        complete &= report["status"] == "ok"
        for item in report.get("references", []):
            references += 1
            if item["licenseLabel"] in LABELS:
                labeled += 1
                if item["headingTag"]:
                    candidates.append(dict(provider=provider, id=item["id"], licenseLabel=item["licenseLabel"]))
    if candidates:
        action = "verifyPoseAndRights"
    elif labeled:
        action = "referenceOnly"
    elif references:
        action = "verifyLicense"
    else:
        action = "noMatch" if complete else "incomplete"
    return dict(action=action, complete=complete, references=references, labeled=labeled, candidates=candidates)


def number(value):
    try:
        result = float(Fraction(str(value)))
        return result if math.isfinite(result) else None
    except (ValueError, ZeroDivisionError, OverflowError):
        return None


def direction(image, label, sid):
    """Test a 45 m true-north center ray against the owner square, never a facade match."""
    extra = image.get("extmetadata", {})
    current = extra.get("LicenseShortName", {}).get("value", "").upper().replace(" ", "-")
    if label not in LABELS or current != label or image.get("mime") != "image/jpeg":
        return "reviewLicenseOrFormat"
    tags = {t["name"]: t.get("value") for t in image.get("metadata", [])}
    bearing = number(tags.get("GPSImgDirection"))
    if tags.get("GPSImgDirectionRef") != "T" or bearing is None or not 0 <= bearing < 360:
        return "unknownHeading"
    focal = number(tags.get("FocalLengthIn35mmFilm"))
    if focal is None or focal <= 0:
        return "unknownFocalLength"
    lon, lat = (number(tags.get(key)) for key in ("GPSLongitude", "GPSLatitude"))
    if lon is None or lat is None or not (-180 <= lon <= 180 and -90 <= lat <= 90):
        return "unknownPosition"
    west, south, east, north = tile_bounds(*index_of(sid))
    if not sources.inside((west-45, south-45, east+45, north+45), lon, lat):
        return "positionMismatch"
    end = GEOD.fwd(lon, lat, bearing, 45)[:2]
    ray = LineString([sources.PROJECT.transform(lon, lat), sources.PROJECT.transform(*end)])
    return "checkCalibration" if ray.intersects(box(west, south, east, north)) else "outsideCenterRay"


def verify_commons(records):
    """Recheck the shortlist in batches without retaining EXIF or asset URLs."""
    owners = defaultdict(list)
    for sid, row in records.items():
        for item in row["candidates"]:
            if item["provider"] == "commons":
                require(item["id"].isascii() and item["id"].isdigit(), "Invalid Commons page ID")
                owners[item["id"]].append((sid, item))
    ids = sorted(owners)
    for start in range(0, len(ids), sources.LIMIT):
        batch = ids[start:start+sources.LIMIT]
        try:
            pages = sources.fetch(sources.COMMONS, action="query", prop="imageinfo",
                                  iiprop="extmetadata|metadata|mime", pageids="|".join(batch),
                                  format="json")["query"]["pages"]
        except (HTTPException, OSError, ValueError, KeyError, TypeError):
            pages = {}
        for key in batch:
            images = pages.get(key, {}).get("imageinfo")
            for sid, item in owners[key]:
                item["geometry"] = direction(images[0], item["licenseLabel"], sid) if images else "unavailable"


def publish(gaps, catalog, out, *, check_commons=False):
    ids = {z["sector"] for z in gaps["zones"]}
    require(catalog["kind"] == "catalog-review" and catalog["reviewOnly"] is True
            and catalog["gaps"] == gaps["revision"] and ids == catalog["sectors"].keys()
            and len(ids) == len(gaps["zones"]), "Different street catalog")
    features, counts = [], Counter()
    records = {k: screen(row) for k, row in catalog["sectors"].items()}
    if check_commons:
        verify_commons(records)
    for zone in gaps["zones"]:
        sid = zone["sector"]
        result = records[sid]
        aligned = sum(item.get("geometry") == "checkCalibration" for item in result["candidates"])
        if aligned:
            result["action"] = "checkCalibration"
        action = result["action"]
        counts[action] += 1
        w, s, e, n = tile_bounds(*index_of(sid))
        ring = [list(INVERSE.transform(x,y)) for x,y in ((w,s), (e,s), (e,n), (w,n), (w,s))]
        walls = sum(len(ids) for ids in zone["walls"].values())
        records[sid] = dict(result, walls=walls)
        properties = dict(sector=sid, walls=walls, action=action, complete=result["complete"],
                          references=result["references"], labeled=result["labeled"],
                          withDirectionAndLabel=len(result["candidates"]), centerRay=aligned, fill=COLORS[action])
        features.append(dict(type="Feature", id=sid, geometry=dict(type="Polygon", coordinates=[ring]),
                             properties=properties))
    report = seal(dict(kind="street-source-screen", reviewOnly=True, catalog=catalog["revision"],
                       gaps=gaps["revision"], totals=dict(counts), sectors=records))
    atomic(out/"screen.json", report)
    atomic(out/"screen.geojson", dict(type="FeatureCollection", features=features, screen=report["revision"],
           attribution="Wikimedia Commons, Panoramax and Mapillary contributors. Metadata review only."))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=Path, required=True)
    parser.add_argument("--verify-commons", action="store_true")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    publish(verified(args.seed/"complementary.json"), verified(args.out/"catalog.json"), args.out,
            check_commons=args.verify_commons)
