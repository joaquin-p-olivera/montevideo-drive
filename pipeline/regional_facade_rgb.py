"""Project RGB from verified municipal building returns for regional parapet estimates."""
import argparse
from pathlib import Path

import laspy
import numpy as np
from pyproj import CRS, Transformer
import rasterio
from rasterio.transform import from_origin

import lidar_catalog
from regional_area import horizontal_crs
from regional_distributed import validate_schedule
from regional_source_pool import check_bytes, read_receipts
from regional_world import GRID, encoded, read, require
from world_grid import tile_bounds

CELL = .5


def accumulate(image, west, north, x, y, z, rgb):
    """Highest building sample per cell. Millimetre elevation then RGB breaks ties."""
    col = np.floor((x-west)/CELL).astype(int)
    row = np.floor((north-y)/CELL).astype(int)
    valid = ((row >= 0) & (row < len(image)) & (col >= 0) & (col < image.shape[1])
             & (rgb.max(axis=1) > 0) & np.isfinite(z) & (z > -1000) & (z < 10000))
    color = rgb[valid].astype(np.uint64)
    elevation = np.rint((z[valid]+1000)*1000).astype(np.uint64)
    packed = (elevation << 24) | (color[:, 0] << 16) | (color[:, 1] << 8) | color[:, 2]
    np.maximum.at(image, (row[valid], col[valid]), packed)


def project(plan, layout, receipts, raw, out):
    validate_schedule(plan, layout)
    sources = read_receipts(plan, layout, receipts)
    cells = [tile_bounds(*i) for b in plan["batches"] if "seedRevision" not in b["params"] for i in b["indices"]]
    margin = GRID["processingHaloMeters"]
    west, south = (min(c[i] for c in cells)-margin for i in (0, 1))
    east, north = (max(c[i] for c in cells)+margin for i in (2, 3))
    width, height = int((east-west)/CELL), int((north-south)/CELL)
    require(0 < width*height <= 200_000_000, "RGB extent too large; use a smaller regional run")
    image = np.zeros((height, width), dtype=np.uint64)
    target = CRS.from_epsg(5382)
    for sid, receipt in sorted(sources.items()):
        require(lidar_catalog.SHEET_ID.fullmatch(sid) and receipt["filename"] == lidar_catalog.filename(sid),
                "Invalid source identity")
        folder = raw / ("regional-laz-"+sid)
        path = folder / receipt["filename"]
        require(read(folder/"receipt.json") == receipt and check_bytes(path, receipt), "Invalid LAZ artifact")
        with laspy.open(path) as reader:
            crs, _ = horizontal_crs(reader.header, False)
            transform = None if crs.equals(target) else Transformer.from_crs(crs, target, always_xy=True)
            if not {"red", "green", "blue"} <= set(reader.header.point_format.dimension_names):
                continue
            for points in reader.chunk_iterator(500_000):
                selected = points.classification == 6
                if not selected.any():
                    continue
                x, y, z = (np.asarray(coord)[selected] for coord in (points.x, points.y, points.z))
                if transform:
                    x, y = transform.transform(x, y)
                rgb = np.column_stack([points[name][selected] for name in ("red", "green", "blue")])
                # The municipal 2024 dataset uses 16-bit RGB, as in demo_pipeline.ortho.
                accumulate(image, west, north, x, y, z, rgb >> 8)
    out.parent.mkdir(parents=True, exist_ok=True)
    require(not out.exists(), "Use a fresh RGB output path")
    with rasterio.open(out, "w", driver="GTiff", width=width, height=height, count=3, dtype="uint8",
                       transform=from_origin(west, north, CELL, CELL), crs=target, tiled=True, compress="deflate") as ds:
        ds.update_tags(source="municipal-lidar-building-rgb", planRevision=plan["revision"])
        for start in range(0, height, 256):
            block = image[start:start+256]
            window = rasterio.windows.Window(0, start, width, len(block))
            for band, shift in enumerate((16, 8, 0), 1):
                ds.write((block >> shift).astype("uint8"), band, window=window)
    return {"plan": plan["revision"], "sheets": len(sources), "occupiedPixels": int(np.count_nonzero(image)),
            "sourceHashes": {sid: r["sha256"] for sid, r in sources.items()}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("plan", "schedule", "receipts", "raw", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    a = parser.parse_args()
    info = project(read(a.plan), read(a.schedule), a.receipts, a.raw, a.out)
    print(encoded(info).decode())


if __name__ == "__main__":
    main()
