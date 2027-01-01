"""Offline contract for one WFS traversal shared by the three urban workers.

The trusted producer supplies read_page(url) -> raw bytes and the CI context.
Only publish after capture succeeds. Send the manifest digest independently
as a job output. Each worker supplies its own CI context, checks the digest,
and uses only the regenerated catalog and plans returned by consume.
Neither entry point stages LAZ or provides evidence of point density.
"""

import json
import math
import re
from datetime import UTC, datetime, timedelta

import lidar_catalog as lc
import world_grid as grid
from regional_batch import select_region
from regional_lidar_evidence import lidar_evidence
from regional_municipal_sources import checked
from regional_world import digest, encoded, require
from shapely.geometry import shape

# Renew only by reviewed code change after confirming an IM revision, comparing
# full ordered ID/URL/bounds diffs and rechecking every halo. Never auto-learn
# a smaller count from a response or let a caller override this baseline.
TOTAL = 870
SOURCE = "mapstore-tematicas:fa_sig_lidar2024_v4"
REGIONS = {"buceo": 2, "centro": 4, "centro-east": 2}
MAX_AGE = timedelta(minutes=30)


def _utc(text, now):
    require(
        isinstance(text, str)
        and re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?Z",
            text,
        ),
        "Expected UTC timestamp",
    )
    stamp = datetime.fromisoformat(text)
    require(timedelta(0) <= now - stamp <= MAX_AGE, "Expired or future timestamp")
    return stamp


def _validate_context(context):
    require(
        set(context) == {"repository", "runId", "attempt", "sha"}
        and context["repository"] == "joaquin-p-olivera/montevideo-drive"
        and all(
            type(context[k]) is int and context[k] > 0 for k in ("runId", "attempt")
        )
        and isinstance(context["sha"], str)
        and re.fullmatch("[0-9a-f]{40}", context["sha"]),
        "Invalid CI identity",
    )


def _plans(catalog):
    require(
        catalog["kind"] == "municipal-lidar-catalog"
        and catalog["schemaVersion"] == 1
        and catalog["source"] == SOURCE
        and catalog["crs"] == "EPSG:5382"
        and catalog["sheetCount"] == TOTAL
        and len(catalog["sheets"]) == TOTAL,
        "Unexpected catalog identity",
    )
    evidence = [dict(s, available=bool(s["url"])) for s in catalog["sheets"]]
    plans = {}
    seen = set()
    for name, count in REGIONS.items():
        region = select_region(name)
        plan = lc.source_plan(catalog, indices=region["indices"])
        tiles = plan["tiles"]
        require(
            region["id"] == name
            and plan["coverage"] == "sheet-envelope-overlap-only"
            and plan["grid"] == grid.GRID
            and grid.HALO == 60
            and plan["grid"]["processingHaloMeters"] == 60,
            "Unexpected grid or coverage",
        )
        expected = {grid.tile_id(*ij) for ij in region["indices"]}
        require(
            len(tiles) == len(expected) == count
            and not seen.intersection(expected)
            and {t["id"] for t in tiles} == expected,
            "Wrong or repeated sector",
        )
        seen.update(expected)
        # lidar_evidence overwrites sourceSheets. Compare with the unmodified plan.
        checks = [{"processingBounds": t["processingBounds"]} for t in tiles]
        lidar_evidence(checks, evidence)
        for t, check in zip(tiles, checks, strict=True):
            w, s, e, n = grid.tile_bounds(*t["index"])
            require(
                t["id"] == grid.tile_id(*t["index"])
                and t["bounds"] == [w, s, e, n]
                and t["processingBounds"] == [w - 60, s - 60, e + 60, n + 60],
                "Wrong effective halo",
            )
            require(
                t["status"] == "sources-planned"
                and check["lidar"] == "envelope-covered"
                and t["sourceSheets"] == check["sourceSheets"],
                "Incomplete halo or assignments",
            )
        ids = {sid for t in tiles for sid in t["sourceSheets"]}
        require(
            plan["sources"]
            == [
                dict(s, filename=lc.filename(s["id"]))
                for s in catalog["sheets"]
                if s["id"] in ids
            ],
            "Changed source descriptor",
        )
        plans[name] = dict(plan, region=region)
    return plans


def _validate_geometry(geometry):
    """Reject malformed rings before GEOS can implicitly close or omit them."""
    kind = geometry["type"]
    require(kind in ("Polygon", "MultiPolygon"), "Expected polygon topology")
    coordinates = geometry["coordinates"]
    polygons = [coordinates] if kind == "Polygon" else coordinates
    require(isinstance(polygons, list) and polygons, "Missing polygon topology")
    for polygon in polygons:
        require(isinstance(polygon, list) and polygon, "Missing exterior ring")
        for ring in polygon:
            require(
                isinstance(ring, list)
                and len(ring) >= 4
                and ring[0] == ring[-1]
                and all(
                    isinstance(point, list)
                    and len(point) == 2
                    and all(type(v) in (int, float) and math.isfinite(v) for v in point)
                    for point in ring
                ),
                "Expected a closed finite XY ring",
            )
    # Validate the whole feature, including holes and overlapping components.
    geom = shape(geometry)
    require(geom.is_valid and geom.area > 0, "Invalid sheet topology")


def _build(read_page, context, now):
    _validate_context(context)
    records = []
    previous = ""
    fids = set()

    def page(start):
        nonlocal previous
        require(
            start == len(records) * 250 and start < TOTAL and lc.PAGE_SIZE == 250,
            "Unexpected page offset",
        )
        url = lc.page_url(start)
        # Pin the complete wire request independently of the URL generator.
        expected = (
            "https://montevideo.gub.uy/app/geoserver/mapstore-tematicas/ows?"
            "service=WFS&version=2.0.0&request=GetFeature&"
            "typeNames=mapstore-tematicas%3Afa_sig_lidar2024_v4&"
            "outputFormat=application%2Fjson&srsName=EPSG%3A5382&"
            f"sortBy=HOJA&count=250&startIndex={start}"
        )
        require(url == expected, "Unexpected WFS query")
        raw = read_page(url)
        data = checked(json.loads(raw))
        size = min(250, TOTAL - start)
        require(
            data["numberMatched"] == data.get("totalFeatures", TOTAL) == TOTAL
            and data["numberReturned"] == len(data["features"]) == size,
            "Wrong page count",
        )
        require(
            data["crs"]["properties"]["name"]
            in ("EPSG:5382", "urn:ogc:def:crs:EPSG::5382"),
            "Unexpected CRS",
        )
        _utc(data["timeStamp"], now or datetime.now(UTC))
        for feature in data["features"]:
            fid = feature["id"]
            require(
                re.fullmatch(r"fa_sig_lidar2024_v4\.\d+", fid) and fid not in fids,
                "Wrong layer or duplicate feature",
            )
            fids.add(fid)
            require(feature["type"] == "Feature", "Unexpected feature type")
            _validate_geometry(feature["geometry"])
            if "bbox" in feature:
                require(
                    feature["bbox"] == lc.geometry_bounds(feature["geometry"]),
                    "Conflicting sheet bounds",
                )
            props = feature["properties"]
            sid = props["HOJA"]
            require(
                lc.SHEET_ID.fullmatch(sid) and previous < sid,
                "Duplicate or unordered HOJA",
            )
            previous = sid
            link = props.get("enlace_lid")
            require(
                isinstance(link, str)
                and re.fullmatch(
                    r"https://imnube\.montevideo\.gub\.uy/share/s/[A-Za-z0-9_-]+/content/"
                    + re.escape(lc.filename(sid)),
                    link,
                ),
                "Unauthorized sheet URL",
            )
        records.append(
            {
                "start": start,
                "count": size,
                "url": url,
                "sha256": digest(raw),
                "timestamp": data["timeStamp"],
            }
        )
        return data

    catalog = lc.fetch_catalog(page)
    plans = _plans(catalog)
    manifest = {
        "schemaVersion": 1,
        "context": context,
        "source": SOURCE,
        "crs": lc.CRS,
        "total": TOTAL,
        "pages": records,
        "catalogSHA256": digest(encoded(catalog)),
        "planSHA256": {k: digest(encoded(v)) for k, v in plans.items()},
    }
    return manifest, catalog, plans


def capture(read_page, context):
    """Return canonical manifest bytes and their independently conveyed SHA-256."""
    manifest, _, _ = _build(read_page, context, None)
    now = datetime.now(UTC)
    for record in manifest["pages"]:
        _utc(record["timestamp"], now)
    manifest["capturedAt"] = now.isoformat().replace("+00:00", "Z")
    raw = encoded(manifest)
    return raw, digest(raw)


def consume(raw, expected_digest, pages, context):
    """pages maps canonical request URLs to raw bytes from this run, never a network callback."""
    return _replay_at(raw, expected_digest, pages, context, datetime.now(UTC))


def _replay_at(raw, expected_digest, pages, context, now):
    """Private replay. Never accept a user-supplied clock for live admission."""
    require(digest(raw) == expected_digest, "Manifest digest mismatch")
    manifest = json.loads(raw)
    _validate_context(context)
    require(manifest["context"] == context, "Different CI execution")
    stamp = manifest.pop("capturedAt")
    captured = _utc(stamp, now)
    require(
        type(pages) is dict and len(pages) == len(range(0, TOTAL, 250)),
        "Wrong page set",
    )
    rebuilt, catalog, plans = _build(pages.__getitem__, context, now)
    for record in rebuilt["pages"]:
        _utc(record["timestamp"], captured)
    require(
        encoded(dict(rebuilt, capturedAt=stamp)) == raw,
        "Inconsistent manifest or inputs",
    )
    return catalog, plans
