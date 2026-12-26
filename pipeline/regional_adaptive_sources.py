"""Metadata-only audit for adaptive imagery gaps. Never fetch assets."""
import argparse
from collections import Counter
from datetime import datetime, timezone
from http.client import HTTPException
import json
import logging
from pathlib import Path
from time import sleep
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from regional_mapillary import INVERSE, PROJECT
from regional_world import digest, encoded, index_of, read, require, tile_bounds


COMMONS = "https://commons.wikimedia.org/w/api.php"
PANORAMAX = "https://api.panoramax.xyz/api/search"
AGENT = "MontevideoDriveFacadeResearch/1.0 (https://github.com/joaquin-p-olivera/montevideo-drive)"
LIMIT = 50
LABELS = {"CC-BY-SA-3.0", "CC-BY-SA-4.0", "CC-BY-4.0", "CC0-1.0", "PUBLIC-DOMAIN"}


def fetch(endpoint, **params):
    sleep(1)
    request = Request(endpoint+"?"+urlencode(params), headers={"User-Agent":AGENT})
    with urlopen(request, timeout=25) as response:
        data = json.loads(response.read(8*1024*1024))
    require(isinstance(data, dict) and "error" not in data and "warnings" not in data,
            "Invalid provider response")
    return data


def inside(bounds, lon, lat):
    w, s, e, n = bounds
    x, y = PROJECT.transform(lon, lat)
    return w <= x <= e and s <= y <= n


def commons(bounds, bbox, *, references=False):
    w, s, e, n = bbox
    result = fetch(COMMONS, action="query", list="geosearch", gsnamespace=6,
                   gsbbox=f"{n}|{w}|{s}|{e}", gslimit=LIMIT, format="json")
    rows = result["query"]["geosearch"]
    ids = sorted({int(r["pageid"]) for r in rows if inside(bounds, r["lon"], r["lat"])})
    points = {int(r["pageid"]): (r["lon"], r["lat"]) for r in rows}
    photos = {}
    if ids:
        info = fetch(COMMONS, action="query", prop="imageinfo", iiprop="extmetadata|metadata|mime",
                     pageids="|".join(map(str, ids)), format="json")
        for key in ids:
            image = info["query"]["pages"][str(key)]["imageinfo"][0]
            if image["mime"] != "image/jpeg":
                continue
            tags = {t["name"]:t.get("value") for t in image.get("metadata", [])}
            extra = image.get("extmetadata", {})
            license_name = extra.get("LicenseShortName", {}).get("value", "unknown")
            heading = tags.get("GPSImgDirection", extra.get("GPSImgDirection", {}).get("value"))
            photos[key] = (license_name, heading, points[key])
    return summary(photos, len(rows) >= LIMIT or "continue" in result, len(ids)-len(photos), references)


def panoramax(bounds, bbox, *, references=False):
    result = fetch(PANORAMAX, bbox=",".join(map(str, bbox)), limit=LIMIT)
    rows = result["features"]
    photos = {}
    for item in rows:
        point = item["geometry"]
        require(point["type"] == "Point", "Invalid capture point")
        if inside(bounds, *point["coordinates"][:2]):
            props = item["properties"]
            photos[item["id"]] = (props.get("license"), props.get("view:azimuth"), point["coordinates"][:2])
    more = any(link.get("rel") == "next" for link in result["links"])
    return summary(photos, len(rows) >= LIMIT or more, 0, references)


def summary(photos, capped, ignored, references=False):
    # Provider labels are hints, never a rights or camera clearance.
    licenses = Counter()
    records = []
    for key, (label, heading, *points) in photos.items():
        label = (label or "unknown").upper().replace(" ", "-")
        tag = label if label in LABELS else "otherOrUnknown"
        licenses[tag] += 1
        if references:
            identifier = str(key)
            require(identifier and len(identifier) <= 128 and identifier.isascii()
                    and identifier.replace("-", "").replace("_", "").isalnum(), "Invalid catalog identifier")
            record = dict(id=identifier, licenseLabel=tag, headingTag=heading not in (None, ""))
            if points:
                from regional_campaign_sightlines import angle
                record.update(position=[round(v, 2) for v in PROJECT.transform(*points[0])], headingDeg=angle(heading))
            records.append(record)
    result = {"status":"capped" if capped else "ok", "photos":len(photos), "otherFiles":ignored,
            "headingTags":sum(angle not in (None, "") for _,angle,*_ in photos.values()), "labels":licenses}
    if references:
        result["references"] = sorted(records, key=lambda r: r["id"])
    return result


def audit(sid):
    w, s, e, n = tile_bounds(*index_of(sid))
    bounds = w-45, s-45, e+45, n+45
    bbox = [round(v, 6) for v in INVERSE.transform_bounds(*bounds)]
    report = {"bbox":bbox}
    for source in (commons, panoramax):
        try:
            report[source.__name__] = source(bounds, bbox)
        except (HTTPException, OSError, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
            logging.warning("%s %s failed (%s)", sid, source.__name__, type(exc).__name__)
            report[source.__name__] = {"status":"unavailable"}
    return report


def candidates(report):
    if report.get("kind") == "photo-gaps":
        return [row["sector"] for row in report["sectors"] if row["reviewSources"]]
    return sorted(set(report["review"]["noSelections"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--details", type=Path, required=True, help="Sealed gaps.json or legacy details.json")
    parser.add_argument("--offset", type=int, default=0)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    details = read(args.details)
    revision = details.pop("revision")
    require(revision == digest(encoded(details)), "Damaged survey details")
    gaps = candidates(details)
    require(0 <= args.offset < len(gaps), "No empty sectors at this offset")
    rows = {sid:audit(sid) for sid in gaps[args.offset:args.offset+12]}
    args.out.write_bytes(encoded({"survey":revision, "checkedUTC":datetime.now(timezone.utc).isoformat(),
                                  "limit":LIMIT, "sectors":rows}))


if __name__ == "__main__":
    main()
