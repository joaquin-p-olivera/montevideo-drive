"""Inventory and stage municipal LiDAR inputs for independent world sectors.

The municipal LAZ sheets and the game's 256 m sectors are different grids.
This command does not change the legacy Buceo inputs or generate web assets.
"""
import argparse
import json
import logging
import math
import os
from pathlib import Path
import re
import struct
import tempfile
from urllib.parse import urlencode, urlsplit
from urllib.request import urlopen

import config
import world_grid

WORKSPACE = "mapstore-tematicas"
LAYER = "fa_sig_lidar2024_v4"
CRS = world_grid.GRID["crs"]
DEFAULT_CATALOG = config.DATA_DIR / "catalog" / "lidar-2024.json"
DEFAULT_CACHE = config.DATA_DIR / "lidar-cache" / "2024"
PAGE_SIZE = 250
LOG = logging.getLogger(__name__)
SHEET_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}")


def write_json(path, value):
    """Publish complete JSON atomically, leaving previous data if writing fails."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                         prefix=path.name + ".", delete=False) as out:
            tmp = Path(out.name)
            json.dump(value, out, indent=2, allow_nan=False)
            out.write("\n")
        tmp.replace(path)
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def valid_url(url):
    if url is None or url == "":
        return None
    if not isinstance(url, str):
        raise ValueError("Invalid sheet download URL")
    parsed = urlsplit(url)
    if parsed.scheme not in ("https", "http") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError(f"Invalid sheet download URL: {url!r}")
    return url


def check_bounds(bounds):
    if len(bounds) != 4 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in bounds):
        raise ValueError("Expected four finite coordinates")
    x0, y0, x1, y1 = bounds
    # Reject accidentally unprojected or axis-swapped coordinates.
    if not (100_000 <= x0 < x1 <= 1_000_000 and 5_000_000 <= y0 < y1 <= 8_000_000):
        raise ValueError(f"Bounds outside expected UTM 21S region: {bounds}")
    return list(bounds)


def geometry_bounds(geometry):
    """Conservative sheet envelope; a clipped sheet can select extra inputs."""
    if geometry["type"] == "Polygon":
        polygons = [geometry["coordinates"]]
    elif geometry["type"] == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        raise ValueError("Expected Polygon or MultiPolygon for LiDAR sheets")
    points = [point for polygon in polygons for ring in polygon for point in ring]
    if not points or any(len(p) < 2 for p in points):
        raise ValueError("Empty or invalid sheet geometry")
    if any(not isinstance(v, (int, float)) or not math.isfinite(v)
           for p in points for v in p[:2]):
        raise ValueError("Non-finite sheet coordinate")
    xs, ys = zip(*(p[:2] for p in points))
    return check_bounds([min(xs), min(ys), max(xs), max(ys)])


def sheet_record(feature):
    props = feature["properties"]
    sheet = props["HOJA"]
    if not isinstance(sheet, str) or not SHEET_ID.fullmatch(sheet):
        raise ValueError(f"Unsafe or missing sheet ID: {sheet!r}")
    return {"id": sheet, "url": valid_url(props.get("enlace_lid")),
            "bounds": geometry_bounds(feature["geometry"])}


def page_url(start):
    return config.WFS_URL.format(workspace=WORKSPACE) + "?" + urlencode({
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeNames": f"{WORKSPACE}:{LAYER}", "outputFormat": "application/json",
        "srsName": CRS, "sortBy": "HOJA", "count": PAGE_SIZE, "startIndex": start,
    })


def fetch_page(start):
    with urlopen(page_url(start), timeout=120) as response:
        return json.load(response)


def check_response_crs(page):
    # GeoServer normally emits urn:ogc:def:crs:EPSG::5382. Do not silently
    # assume a response in latitude/longitude is on the world grid.
    name = page.get("crs", {}).get("properties", {}).get("name", "")
    code = CRS.split(":")[1]
    if name != CRS and not (isinstance(name, str) and
                            re.search(r"EPSG(?::[^:]*)?:" + code + r"$", name, re.I)):
        raise ValueError(f"WFS returned unconfirmed CRS {name!r}; expected {CRS}")


def fetch_catalog(get_page=fetch_page):
    """Read every WFS page; reject truncated, repeated or inconsistent catalogs."""
    sheets = {}
    expected = None
    start = 0
    for _ in range(1000):
        page = get_page(start)
        if page.get("type") != "FeatureCollection":
            raise ValueError("WFS did not return a FeatureCollection")
        check_response_crs(page)
        features = page["features"]
        total = page.get("numberMatched", page.get("totalFeatures"))
        if total not in (None, "unknown"):
            total = int(total)
            if total < 0 or (expected is not None and total != expected):
                raise ValueError("WFS catalog count changed during pagination")
            expected = total
        if "numberReturned" in page and int(page["numberReturned"]) != len(features):
            raise ValueError("WFS returned inconsistent feature count")
        if not features and expected is not None and start != expected:
            raise ValueError("WFS catalog ended before the reported total")
        for feature in features:
            record = sheet_record(feature)
            if record["id"] in sheets:
                raise ValueError(f"Repeated WFS sheet {record['id']}; pagination not reliable")
            sheets[record["id"]] = record
        start += len(features)
        if expected is not None and start > expected:
            raise ValueError("WFS returned more features than reported")
        if not features or start == expected:
            break
    else:
        raise ValueError("WFS pagination limit exceeded")
    if not sheets:
        raise ValueError("Empty municipal LiDAR catalog")
    records = [sheets[key] for key in sorted(sheets)]
    return {"kind": "municipal-lidar-catalog", "schemaVersion": 1, "crs": CRS,
            "source": f"{WORKSPACE}:{LAYER}", "sheetCount": len(records),
            "sheets": records}


def read_catalog(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    if (data.get("kind"), data.get("schemaVersion"), data.get("crs")) != (
            "municipal-lidar-catalog", 1, CRS):
        raise ValueError("Incompatible LiDAR catalog")
    seen = set()
    for s in data["sheets"]:
        if not isinstance(s["id"], str) or not SHEET_ID.fullmatch(s["id"]) or s["id"] in seen:
            raise ValueError("Invalid or repeated sheet ID in catalog")
        seen.add(s["id"])
        check_bounds(s["bounds"])
        valid_url(s["url"])
    if not seen or len(seen) != data["sheetCount"]:
        raise ValueError("Invalid catalog sheet count")
    return data


def overlaps(a, b):
    return a[0] <= b[2] and a[2] >= b[0] and a[1] <= b[3] and a[3] >= b[1]


def filename(sheet_id):
    return f"LIDAR_MVD_2024_{sheet_id}.laz"


def source_plan(catalog, bbox=None, indices=None):
    if (bbox is None) == (indices is None):
        raise ValueError("Choose an explicit BBOX or game tile(s)")
    if bbox is not None:
        tiles = world_grid.plan(check_bounds(bbox))["tiles"]
    else:
        tiles = []
        for ix, iy in sorted(set(map(tuple, indices))):
            bounds = world_grid.tile_bounds(ix, iy)
            tiles.extend(world_grid.plan(check_bounds(bounds))["tiles"])
        if not tiles:
            raise ValueError("Select at least one game tile")
    selected = set()
    for tile in tiles:
        hits = sorted(s["id"] for s in catalog["sheets"]
                      if overlaps(s["bounds"], tile["processingBounds"]))
        tile["sourceSheets"] = hits
        tile["status"] = "sources-planned" if hits else "no-index-overlap"
        selected.update(hits)
    sources = [{**s, "filename": filename(s["id"])} for s in catalog["sheets"]
               if s["id"] in selected]
    sources.sort(key=lambda s: s["id"])
    missing_url = {s["id"] for s in sources if not s["url"]}
    for tile in tiles:
        if missing_url.intersection(tile["sourceSheets"]):
            tile["status"] = "source-url-missing"
    return {"kind": "lidar-source-plan", "schemaVersion": 1,
            "grid": world_grid.GRID, "coverage": "sheet-envelope-overlap-only",
            "catalogSheetCount": catalog["sheetCount"],
            "tiles": tiles, "sources": sources}


def plausible_laz(path):
    """Cheap LAS header/offset check, not full LAZ decompression or checksum."""
    try:
        with path.open("rb") as fh:
            header = fh.read(227)
            size = os.fstat(fh.fileno()).st_size
        if len(header) < 227 or header[:4] != b"LASF":
            return False
        header_size, point_offset = struct.unpack_from("<HI", header, 94)
        return 227 <= header_size <= point_offset < size
    except FileNotFoundError:
        return False


def download(sheet, dest, opener=urlopen):
    """Reuse a plausible cached LAZ; never publish a partial HTTP response."""
    if plausible_laz(dest):
        return "cached"
    url = valid_url(sheet["url"])
    if not url:
        raise ValueError(f"No URL for sheet {sheet['id']}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = None
    try:
        with opener(url, timeout=300) as res, tempfile.NamedTemporaryFile(
                dir=dest.parent, prefix=dest.name + ".", suffix=".part", delete=False) as out:
            tmp = Path(out.name)
            declared = res.headers.get("Content-Length")
            count = 0
            while chunk := res.read(1 << 20):
                out.write(chunk)
                count += len(chunk)
        if declared is not None and count != int(declared):
            raise ValueError(f"Incomplete HTTP response for {sheet['id']}")
        if not plausible_laz(tmp):
            raise ValueError(f"Invalid LAS header for {sheet['id']}")
        tmp.replace(dest)
        return "downloaded"
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def stage(plan, cache_dir):
    """Materialize unique inputs only; never label them as renderable tiles."""
    if cache_dir.resolve() == config.LIDAR_DIR.resolve():
        raise ValueError("Use a separate cache: legacy Buceo reads every LAZ in data/lidar")
    if any(t["status"] != "sources-planned" for t in plan["tiles"]):
        raise ValueError("Selected sectors have missing source references; inspect the plan")
    for sheet in plan["sources"]:
        status = download(sheet, cache_dir / sheet["filename"])
        sheet["cacheStatus"] = status
        LOG.info("%s: %s", sheet["id"], status)
    plan["cacheDirectory"] = str(cache_dir.resolve())
    for tile in plan["tiles"]:
        tile["status"] = "inputs-staged"
    return plan


def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    catalog = commands.add_parser("catalog", help="fetch the complete municipal index, no LAZ downloads")
    catalog.add_argument("--out", type=Path, default=DEFAULT_CATALOG)
    for name in ("plan", "download"):
        sub = commands.add_parser(name, help="select sheets" if name == "plan" else "stage selected sheets")
        sub.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
        select = sub.add_mutually_exclusive_group(required=True)
        select.add_argument("--bbox", type=float, nargs=4, metavar=("W", "S", "E", "N"))
        select.add_argument("--tile", type=int, nargs=2, action="append", metavar=("IX", "IY"))
        sub.add_argument("--out", type=Path, required=True)
        if name == "download":
            sub.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    args = parser.parse_args()
    if args.command == "catalog":
        result = fetch_catalog()
        write_json(args.out, result)
        missing = sum(not s["url"] for s in result["sheets"])
        print(f"Municipal sheets: {result['sheetCount']} ({missing} without download URL)")
    else:
        result = source_plan(read_catalog(args.catalog), args.bbox, args.tile)
        if args.command == "download":
            result = stage(result, args.cache_dir)
        write_json(args.out, result)
        print(f"Game sectors: {len(result['tiles'])}; unique LAZ sheets: {len(result['sources'])}")
        for tile in result["tiles"]:
            print(f"  {tile['id']}: {tile['status']} ({', '.join(tile['sourceSheets']) or 'none'})")


if __name__ == "__main__":
    main()
