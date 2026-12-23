"""Stream municipal sheets into bounded, reusable road-surface rasters."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import logging
from pathlib import Path
import tempfile
import time

import numpy as np

import lidar_catalog as lidar
from regional_world import digest, encoded, index_of, require
from world_grid import SIZE, tile_bounds

# A 16 m halo covers both the transverse and longitudinal probe windows.
HALO = 16
SCALE = 4
SIDE = (SIZE + 2*HALO)*SCALE


def sheet_pixels(path):
    """Use a common absolute millimetre height ordering across independent headers."""
    import laspy
    with laspy.open(path) as reader:
        header = reader.header
        crs = header.parse_crs()
        require(crs is not None and crs.to_epsg() == 5382, "Expected an EPSG:5382 municipal sheet")
        west = int(np.floor(header.mins[0]))
        north = int(np.ceil(header.maxs[1]))
        cols = int(np.ceil(header.maxs[0]-west))*SCALE+1
        rows = int(np.ceil(north-header.mins[1]))*SCALE+1
        require(0 < rows*cols <= 32_000_000, "Invalid municipal sheet bounds")
        pixels = np.zeros(rows*cols, np.uint64)
        for points in reader.chunk_iterator(500_000):
            keep = ~np.isin(points.classification, [7, 18, 105, 120]) & ~np.asarray(points.withheld, bool)
            x = np.floor((np.asarray(points.x)[keep]-west)*SCALE).astype(int)
            y = np.floor((north-np.asarray(points.y)[keep])*SCALE).astype(int)
            require(((x >= 0) & (x < cols) & (y >= 0) & (y < rows)).all(), "Point outside sheet")
            z = np.rint(np.asarray(points.z)[keep]*1000)
            require((np.abs(z) < 2**31).all(), "Invalid elevation")
            data = (z + 2**31).astype(np.uint64)
            for channel in (points.red, points.green, points.blue):
                data = (data << 8) | (channel[keep] >> 8)
            np.maximum.at(pixels, y*cols+x, data)
    return west, north, pixels.reshape(rows, cols)


def merge(target, sid, sheet):
    west, _, _, north = tile_bounds(*index_of(sid))
    x, y, pixels = sheet
    col = (west-HALO-x)*SCALE
    row = (y-north-HALO)*SCALE
    i, j = max(0, -row), max(0, -col)
    h, w = min(SIDE, len(pixels)-row), min(SIDE, pixels.shape[1]-col)
    if i < h and j < w:
        window = target[i:h, j:w]
        np.maximum(window, pixels[row+i:row+h, col+j:col+w], out=window)


def acquire(sheet, cache, folder):
    path = cache/sheet["filename"] if cache else None
    if not path or not lidar.plausible_laz(path):
        path = folder/sheet["filename"]
        for attempt in range(3):
            try:
                lidar.download(sheet, path)
                break
            except (OSError, ValueError):
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
    with path.open("rb") as stream:
        return path, hashlib.file_digest(stream, "sha256").hexdigest()


def stream(ids, catalog, scratch, cache=None):
    """Fan out each LAZ once. Release a sector when all intersecting sheets are in."""
    if not ids:
        return
    plan = lidar.source_plan(catalog, indices=[index_of(s) for s in ids])
    require(all(t["status"] == "sources-planned" for t in plan["tiles"]), "Missing sheet URLs")
    needs = {t["id"]: sorted(t["sourceSheets"]) for t in plan["tiles"]}
    consumers = defaultdict(list)
    for sid, sheets in needs.items():
        for key in sheets:
            consumers[key].append(sid)
    buffers, hashes = {}, {}
    sources = plan["sources"]
    failed = []
    with tempfile.TemporaryDirectory(dir=scratch) as tmp, ThreadPoolExecutor(3) as pool:
        folder = Path(tmp)
        pending = {}
        for i, source in enumerate(sources):
            for j in range(i, min(i+3, len(sources))):
                if j not in pending:
                    pending[j] = pool.submit(acquire, sources[j], cache, folder)
            key = source["id"]
            try:
                path, hashes[key] = pending.pop(i).result()
            except (OSError, ValueError) as exc:
                # An unavailable sheet must not strand independent sectors.
                logging.warning("Sheet %s unavailable (%s)", key, type(exc).__name__)
                failed.append(key)
                continue
            sheet = sheet_pixels(path)
            if path.parent == folder:
                path.unlink()
            for sid in consumers[key]:
                if sid not in buffers:
                    buffers[sid] = np.zeros((SIDE, SIDE), np.uint64)
                merge(buffers[sid], sid, sheet)
                if all(s in hashes for s in needs[sid]):
                    provenance = {s: hashes[s] for s in needs[sid]}
                    yield sid, buffers.pop(sid), provenance
            logging.info("Processed %s (%d/%d)", key, i+1, len(sources))
        if failed:
            raise RuntimeError(f"Missing municipal sheets {failed}. Resume from saved sectors.")
        require(not buffers, "Incomplete sheet processing")


def ortho(sid, rgb, valid, sheets):
    """Do not extrapolate the coast or fill large acquisition holes."""
    from scipy.ndimage import distance_transform_edt
    from regional_road_paint import Ortho
    w, s, e, n = tile_bounds(*index_of(sid))
    require(rgb.shape == (SIDE, SIDE, 3) and valid.shape == rgb.shape[:2], "Invalid sector raster")
    distance, near = distance_transform_edt(~valid, return_indices=True)
    return Ortho((w-HALO, s-HALO, e+HALO, n+HALO), rgb[tuple(near)],
                 digest(encoded(dict(tile=sid, sheets=sheets))), distance <= 1.5 if valid.any() else valid)


def rasters(ids, catalog, scratch, cache=None):
    for sid, pixels, sheets in stream(ids, catalog, scratch, cache):
        rgb = np.stack([(pixels >> shift).astype(np.uint8) for shift in (16, 8, 0)], axis=2)
        yield sid, ortho(sid, rgb, pixels != 0, sheets), sheets
