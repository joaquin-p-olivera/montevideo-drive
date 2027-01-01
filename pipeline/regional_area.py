"""Prepare sector-scoped LiDAR context and a seam-tested terrain mesh.

Native LiDAR Z is preserved (vertical datum not independently verified).
Every sector has its own accumulator and output directory; one scan of the
shared LAZ cache can feed multiple accumulators. No legacy assets are changed.
"""
import argparse
from copy import deepcopy
import hashlib
from importlib.metadata import version
import json
import logging
import os
import shutil
from pathlib import Path
import struct
import tempfile
from contextlib import ExitStack

import numpy as np
from scipy.ndimage import gaussian_filter

import config
import lidar_catalog as lc
import world_grid as grid

LOG = logging.getLogger(__name__)
CELL = .5
STEP = 2.
# Gaussian filter has finite support. The widest kernel reaches 32 m in
# each axis; the 60 m input halo means core-border samples use the same data.
FILTERS = ((1.5, 6.), (8., 32.))
CHUNK_POINTS = 1_000_000
NOISE = [7, 18, 105, 120]
VERSION = 1
SEAM_TOLERANCE = .005


class Sector:
    def __init__(self, tile):
        self.id = tile["id"]
        self.index = tuple(tile["index"])
        self.bounds = tuple(grid.tile_bounds(*self.index))
        west, south, east, north = self.bounds
        self.context = (west-grid.HALO, south-grid.HALO, east+grid.HALO, north+grid.HALO)
        if self.id != grid.tile_id(*self.index) or tuple(tile["bounds"]) != self.bounds or tuple(tile["processingBounds"]) != self.context:
            raise ValueError(f"Tile {self.id} does not match canonical grid")
        self.sheets = set(tile["sourceSheets"])
        if not self.sheets or tile["status"] not in ("sources-planned", "inputs-staged"):
            raise ValueError(f"No resolved LiDAR sources for {self.id}")
        if len(self.sheets) != len(tile["sourceSheets"]):
            raise ValueError(f"Duplicate source sheet for {self.id}")
        n = round((grid.SIZE + 2*grid.HALO)/CELL)+1
        self.ground = np.full((n, n), np.inf)
        self.building = np.full((n, n), -np.inf)
        self.count = 0
        self.ground_count = 0
        self.building_count = 0
        self.sheet_counts = dict.fromkeys(self.sheets, 0)
        self.writer = None
        self.header = None

    def select(self, x, y, z, cls):
        w, s, e, n = self.context
        return (x >= w) & (x < e) & (y >= s) & (y < n) & np.isfinite(z) & ~np.isin(cls, NOISE)

    def add(self, x, y, z, cls, sheet):
        """Add points already clipped to the half-open processing bounds."""
        w, s, _, _ = self.context
        ix = np.floor((x-w)/CELL+.5).astype(np.intp)
        iy = np.floor((y-s)/CELL+.5).astype(np.intp)
        g, b = cls == 2, cls == 6
        np.minimum.at(self.ground, (iy[g], ix[g]), z[g])
        np.maximum.at(self.building, (iy[b], ix[b]), z[b])
        self.count += len(x)
        self.sheet_counts[sheet] += len(x)
        self.ground_count += int(g.sum())
        self.building_count += int(b.sum())

    def heights(self):
        ground = np.isfinite(self.ground)
        values = np.where(ground, self.ground, 0.)
        # Normalize the convolution by valid sample weight, not by zeros.
        # Broader fallback is used only where the short-range kernel has no
        # support. Missing vertices remain NaN, not synthetic zero-height land.
        height = np.full(self.ground.shape, np.nan)
        for sigma, radius in FILTERS:
            kw = {"sigma": sigma/CELL, "radius": round(radius/CELL), "mode": "constant", "cval": 0}
            den = gaussian_filter(ground.astype(float), **kw)
            num = gaussian_filter(values, **kw)
            mask = ~np.isfinite(height) & (den > 0.)
            height[mask] = num[mask]/den[mask]
        start = round(grid.HALO/CELL)
        stop = start + round(grid.SIZE/CELL) + 1
        stride = round(STEP/CELL)
        return height[start:stop:stride, start:stop:stride].astype("<f4")

    def building_samples(self):
        start = round(grid.HALO/CELL)
        stop = start + round(grid.SIZE/CELL)
        b = self.building[start:stop, start:stop]
        return np.where(np.isfinite(b), b, np.nan).astype("<f4")


def mesh_arrays(height, step=STEP):
    """Core grid only. Do not create triangles through unknown vertices."""
    ny, nx = height.shape
    yy, xx = np.indices((ny, nx), dtype=np.float32)
    valid = np.isfinite(height)
    vertices = np.stack((xx*step, height, -yy*step), axis=-1)[valid].astype("<f4")
    ids = np.full((ny, nx), -1, np.int32)
    ids[valid] = np.arange(len(vertices))
    a, b, c, d = ids[:-1, :-1], ids[:-1, 1:], ids[1:, :-1], ids[1:, 1:]
    triangles = np.concatenate([np.stack((a,b,c), -1).reshape(-1,3),
                                np.stack((b,d,c), -1).reshape(-1,3)])
    triangles = triangles[(triangles >= 0).all(axis=1)].astype("<u4")
    return vertices, triangles


def write_glb(path, height):
    """Minimal standards-based glTF terrain artifact, not production assets."""
    vertices, faces = mesh_arrays(height)
    if not len(faces):
        return 0, 0
    # A native-Z heightfield mapped to Three.js east/up/-north.
    # Smooth, area-weighted normals, no fake geometry for missing coverage.
    normals = np.zeros_like(vertices)
    face_normals = np.cross(vertices[faces[:,1]]-vertices[faces[:,0]],
                            vertices[faces[:,2]]-vertices[faces[:,0]])
    for i in range(3):
        np.add.at(normals, faces[:,i], face_normals)
    norm = np.linalg.norm(normals, axis=1)
    normals[norm > 0] /= norm[norm > 0, None]
    normals[norm == 0] = [0,1,0]
    arrays = [vertices, normals.astype("<f4"), faces]
    blob = b"".join(a.tobytes() for a in arrays)
    views, offset = [], 0
    for a, target in zip(arrays, [34962,34962,34963]):
        views.append({"buffer":0,"byteOffset":offset,"byteLength":a.nbytes,"target":target})
        offset += a.nbytes
    doc = {"asset":{"version":"2.0","generator":"Montevideo Drive regional terrain"},
           "scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
           "meshes":[{"primitives":[{"attributes":{"POSITION":0,"NORMAL":1},"indices":2}]}],
           "buffers":[{"byteLength":len(blob)}],"bufferViews":views,
           "accessors":[{"bufferView":0,"componentType":5126,"count":len(vertices),"type":"VEC3",
                         "min":vertices.min(0).tolist(),"max":vertices.max(0).tolist()},
                        {"bufferView":1,"componentType":5126,"count":len(vertices),"type":"VEC3"},
                        {"bufferView":2,"componentType":5125,"count":int(faces.size),"type":"SCALAR"}]}
    encoded = json.dumps(doc, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 12+8+len(encoded)+8+len(blob))
                     + struct.pack("<I4s", len(encoded), b"JSON") + encoded
                     + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
    return len(vertices), len(faces)


def seam(a, ah, b, bh):
    dx, dy = b.index[0]-a.index[0], b.index[1]-a.index[1]
    if (dx, dy) == (1, 0):
        av, bv = ah[:, -1], bh[:, 0]
    elif (dx, dy) == (0, 1):
        av, bv = ah[-1, :], bh[0, :]
    elif (dx, dy) in ((-1, 0), (0, -1)):
        return seam(b, bh, a, ah)
    else:
        return None
    va, vb = np.isfinite(av), np.isfinite(bv)
    both = va & vb
    delta = np.abs(av[both].astype(float)-bv[both])
    missing_mismatch = int((va != vb).sum())
    maximum = float(delta.max()) if len(delta) else None
    return {"tiles":[a.id,b.id],"samples":len(av),"compared":int(both.sum()),
            "missingBoth":int((~va & ~vb).sum()),"missingMismatch":missing_mismatch,
            "maxDifferenceM":maximum,"toleranceM":SEAM_TOLERANCE,
            "passed":bool(len(delta) and missing_mismatch == 0 and maximum <= SEAM_TOLERANCE)}


def check_plan(plan):
    if (plan.get("kind"), plan.get("schemaVersion"), plan.get("grid")) != ("lidar-source-plan", 1, grid.GRID):
        raise ValueError("Incompatible LiDAR source plan")
    sectors = [Sector(t) for t in plan["tiles"]]
    if not sectors or len({s.id for s in sectors}) != len(sectors):
        raise ValueError("Empty or duplicate sectors")
    sources = {}
    for s in plan["sources"]:
        sid = s["id"]
        if not lc.SHEET_ID.fullmatch(sid) or sid in sources or s["filename"] != lc.filename(sid):
            raise ValueError("Invalid source record")
        sources[sid] = s
    if set(sources) != set().union(*(s.sheets for s in sectors)):
        raise ValueError("Plan source list differs from per-sector references")
    return sectors, sources


def horizontal_crs(header, assume_missing):
    from pyproj import CRS
    target = CRS.from_epsg(5382)
    declared = header.parse_crs()
    if declared is None:
        if not assume_missing:
            raise ValueError("LAZ header lacks CRS; explicitly opt in to the municipal horizontal CRS assumption")
        return target, None
    horizontal = next((c for c in declared.sub_crs_list if c.is_projected), declared)
    if not horizontal.is_projected:
        raise ValueError(f"Unexpected LiDAR CRS: {declared.name}")
    return horizontal, declared.to_string()


def scan_sources(sectors, sources, cache_dir, output, write_cloud, assume_missing):
    """Decompress each selected LAZ once; fan out only to its explicit sectors."""
    import laspy
    from pyproj import CRS, Transformer
    target = CRS.from_epsg(5382)
    meta = {}
    with ExitStack() as stack:
        for sid, source in sorted(sources.items()):
            path = cache_dir / source["filename"]
            if not lc.plausible_laz(path):
                raise ValueError(f"Missing or invalid staged LAZ: {path}")
            consumers = [s for s in sectors if sid in s.sheets]
            with laspy.open(path) as reader:
                horizontal, declared = horizontal_crs(reader.header, assume_missing)
                transformer = None if horizontal.equals(target) else Transformer.from_crs(horizontal, target, always_xy=True)
                LOG.info("Scanning %s (%s points; CRS %s)", sid, reader.header.point_count, declared)
                meta[sid] = {"sourceCrs":declared,"pointCount":int(reader.header.point_count),
                             "horizontalTransform":transformer is not None,
                             "assumedHorizontalCrs":declared is None}
                for s in consumers:
                    if write_cloud and s.writer is None:
                        header = deepcopy(reader.header)
                        header.offsets = np.array([s.context[0], s.context[1], 0.])
                        header.scales = np.array([.001,.001,.001])
                        # Rebuild projection metadata as horizontal only; Z is
                        # original dataset height, not a claimed surveyed datum.
                        header.add_crs(target)
                        s.header = header
                        s.writer = stack.enter_context(laspy.open(output/s.id/"context.laz", mode="w", header=header))
                    if write_cloud and s.header.point_format != reader.header.point_format:
                        raise ValueError(f"Source point formats differ for {s.id}")
                for pts in reader.chunk_iterator(CHUNK_POINTS):
                    x,y,z = map(np.asarray, (pts.x,pts.y,pts.z))
                    if transformer is not None:
                        x,y = transformer.transform(x,y)
                    cls = np.asarray(pts.classification)
                    for s in consumers:
                        mask = s.select(x,y,z,cls)
                        if not mask.any():
                            continue
                        s.add(x[mask],y[mask],z[mask],cls[mask],sid)
                        if write_cloud:
                            selected = pts[mask]
                            copied = laspy.ScaleAwarePointRecord.zeros(len(selected),header=s.header)
                            copied.copy_fields_from(selected)
                            copied.x, copied.y, copied.z = x[mask], y[mask], z[mask]
                            s.writer.write_points(copied)
    return meta


def export_sector(s, height, out, source_meta, cloud):
    buildings = s.building_samples()
    np.savez_compressed(out/"area.npz", height=height, building_surface_z=buildings)
    vertices, triangles = write_glb(out/"terrain.glb", height)
    known = np.isfinite(height)
    manifest = {"kind":"regional-area","schemaVersion":VERSION,"grid":grid.GRID,
                "id":s.id,"bounds":s.bounds,"processingBounds":s.context,
                "origin":[s.bounds[0],s.bounds[1],0.],
                "verticalReference":"native-municipal-lidar-z; datum unverified",
                "axes":"east, north, native-z; GLB east, up, -north",
                "terrain":{"stepM":STEP,"shape":list(height.shape),"rowOrder":"south-to-north",
                           "missingValue":"NaN","knownVertices":int(known.sum()),
                           "totalVertices":int(known.size),"meshVertices":vertices,"triangles":triangles,
                           "minZ":float(height[known].min()) if known.any() else None,
                           "maxZ":float(height[known].max()) if known.any() else None,
                           "file":"terrain.glb" if triangles else None},
                "buildingSamples":{"file":"area.npz","array":"building_surface_z","stepM":CELL,
                                   "rowOrder":"south-to-north","kind":"class-6 sample elevations, not footprints or models",
                                   "knownSamples":int(np.isfinite(buildings).sum())},
                "pointCount":s.count,"groundPointCount":s.ground_count,"buildingPointCount":s.building_count,
                "sources":{sid:{**source_meta[sid],"clippedPointCount":s.sheet_counts[sid]} for sid in sorted(s.sheets)},
                "contextCloud":"context.laz" if cloud else None,
                "status":"terrain-prepared" if triangles else "no-ground-mesh"}
    lc.write_json(out/"area.json",manifest)
    return manifest


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def terrain_keys(sectors, sources, cache_dir, cloud, assume_missing):
    # Include every sheet contributing to the processing halo. A URL, tile
    # name or file size alone cannot detect corrected municipal point data.
    hashes = {sid: checksum(cache_dir/src["filename"]) for sid, src in sources.items()}
    recipe = [checksum(Path(__file__)), checksum(Path(grid.__file__)), grid.GRID, cloud, assume_missing,
              [version(lib) for lib in ("numpy", "scipy", "laspy", "lazrs", "pyproj")]]
    result = {}
    for sector in sectors:
        inputs = [recipe, sector.id, sector.context, [(sid, hashes[sid]) for sid in sorted(sector.sheets)]]
        result[sector.id] = hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest()
    return result


def restore_terrain(cache, key, sector, destination, cloud):
    source = cache/sector.id
    try:
        receipt = json.loads((source/"receipt.json").read_text())
        if receipt["key"] != key:
            return False
        expected = {"area.json", "area.npz", "terrain.glb"}
        if cloud:
            expected.add("context.laz")
        if set(receipt["files"]) != expected:
            return False
        for name in expected:
            path = source/name
            if path.is_symlink() or checksum(path) != receipt["files"][name]:
                return False
        meta = json.loads((source/"area.json").read_text())
        if meta["id"] != sector.id or meta["grid"] != grid.GRID or meta["status"] != "terrain-prepared":
            return False
    except (OSError, KeyError, TypeError, ValueError):
        return False
    for name in expected:
        shutil.copyfile(source/name, destination/name)
    return True


def save_terrain(cache, key, sector, source):
    dest = cache/sector.id
    dest.mkdir(parents=True, exist_ok=True)
    # Readers only accept a complete receipt. Replace files instead of
    # updating them in place so earlier outputs are never modified.
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        files = {}
        for path in source.iterdir():
            pending = Path(tmp)/path.name
            shutil.copyfile(path, pending)
            files[path.name] = checksum(pending)
            pending.replace(dest/path.name)
        lc.write_json(dest/"receipt.json", {"key": key, "files": files})


def run(plan, cache_dir, out, write_cloud=False, assume_missing=False, *, terrain_cache=None, receipts_sha256=None, admitted_plan_sha256=None):
    sectors, sources = check_plan(plan)
    # Publish a whole run only after successful processing; no stale mesh from
    # a failed run. Existing output is never overwritten implicitly.
    if out.exists():
        raise FileExistsError(f"Output already exists: {out}; choose a new run directory")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent, prefix=out.name+".") as tmpdir:
        temp = Path(tmpdir)
        # Named batches and receipt-bearing caches cannot silently fall
        # back to the older, separately managed inputs of other producers.
        if (receipts_sha256 is not None or admitted_plan_sha256 is not None
                or any(k in plan for k in ("sourceReceipts", "sourceEpoch", "receiptsSHA256", "region", "admittedPlanSHA256"))
                or any(os.path.lexists(cache_dir / (s["filename"] + ".receipt.json"))
                       for s in sources.values())):
            from regional_batch_laz import snapshot
            cache_dir = snapshot(plan, sources, cache_dir, temp / "inputs", receipts_sha256, admitted_plan_sha256)
        batch = temp/"batch"
        batch.mkdir()
        for s in sectors:
            (batch/s.id).mkdir()
        keys = terrain_keys(sectors, sources, cache_dir, write_cloud, assume_missing) if terrain_cache else {}
        pending, heights, manifests = [], {}, {}
        for s in sectors:
            if terrain_cache and restore_terrain(terrain_cache, keys[s.id], s, batch/s.id, write_cloud):
                manifests[s.id] = json.loads((batch/s.id/"area.json").read_text())
                with np.load(batch/s.id/"area.npz", allow_pickle=False) as data:
                    heights[s.id] = data["height"]
            else:
                pending.append(s)
        sheets = {sid: sources[sid] for s in pending for sid in s.sheets}
        if terrain_cache:
            LOG.info("Terrain reused %d/%d, rebuilding %s, scanning %d/%d sheets",
                     len(heights), len(sectors), [s.id for s in pending], len(sheets), len(sources))
        if pending:
            meta = scan_sources(pending, sheets, cache_dir, batch, write_cloud, assume_missing)
            for s in pending:
                heights[s.id] = s.heights()
                manifests[s.id] = export_sector(s, heights[s.id], batch/s.id, meta, write_cloud)
        reports = [manifests[s.id] for s in sectors]
        seams = [r for i,a in enumerate(sectors) for b in sectors[i+1:]
                 if (r:=seam(a,heights[a.id],b,heights[b.id])) is not None]
        summary = {"kind":"regional-area-report","schemaVersion":VERSION,
                   "sectors":[{"id":m["id"],"status":m["status"],"points":m["pointCount"],
                               "meshTriangles":m["terrain"]["triangles"],"knownVertices":m["terrain"]["knownVertices"],
                               "totalVertices":m["terrain"]["totalVertices"]} for m in reports],
                   "seams":seams}
        if admitted_plan_sha256 is not None:
            summary["admittedPlanSHA256"] = admitted_plan_sha256
            summary["receiptsSHA256"] = receipts_sha256
        if terrain_cache and all(edge["passed"] for edge in seams):
            for s in pending:
                if manifests[s.id]["status"] == "terrain-prepared":
                    save_terrain(terrain_cache, keys[s.id], s, batch/s.id)
        lc.write_json(batch/"report.json",summary)
        batch.rename(out)
    return summary


def main():
    logging.basicConfig(level=logging.INFO,format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan",type=Path,required=True)
    parser.add_argument("--cache-dir",type=Path,default=lc.DEFAULT_CACHE)
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--admitted-plan-sha256", help="Trusted preflight planSHA256 required for named batches")
    parser.add_argument("--receipts-sha256", help="Independent trusted digest required for regional_batch inputs")
    parser.add_argument("--terrain-cache", type=Path, default=os.getenv("REGIONAL_TERRAIN_CACHE"),
                        help="Dedicated directory for reusable, per-sector terrain and context clouds")
    parser.add_argument("--write-cloud",action="store_true",help="write contextual LAZ for later Roofer analysis")
    parser.add_argument("--assume-missing-crs",action="store_true",
                        help="explicitly assume EPSG:5382 for missing horizontal CRS metadata")
    parser.add_argument("--require-seams",action="store_true",
                        help="fail if no adjacent pair or an evaluated seam fails")
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text())
    report = run(plan,args.cache_dir,args.out,args.write_cloud,args.assume_missing_crs,
                 terrain_cache=args.terrain_cache, receipts_sha256=args.receipts_sha256,
                 admitted_plan_sha256=args.admitted_plan_sha256)
    print(json.dumps(report,indent=2))
    if args.require_seams and (not report["seams"] or not all(s["passed"] for s in report["seams"])):
        raise SystemExit("Adjacent terrain seam validation failed")


if __name__ == "__main__":
    main()
