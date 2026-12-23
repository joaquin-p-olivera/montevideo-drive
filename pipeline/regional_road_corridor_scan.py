"""Collect narrow paint responses along curved street axes and across surveyed controls."""
import argparse
import gzip
import logging
import tempfile
from pathlib import Path

import numpy as np
import shapely as geo
from scipy.ndimage import maximum_filter1d

from regional_road_paint import STEP, runs, zebra_paths
from regional_world import digest, encoded, index_of, read, require
from world_grid import tile_id

OFFSETS = np.arange(-6., 6.01, .5)


def frame(points, count):
    """Sample arc-length bin centres with a local normal. Retain curves through tile seams."""
    pts = np.asarray(points)
    chain = np.r_[0., np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    distance = (np.arange(count)+.5)*chain[-1]/count

    def at(stations):
        return np.column_stack([np.interp(stations, chain, col) for col in pts.T])

    tangent = at(distance+1)-at(distance-1)
    norm = np.linalg.norm(tangent, axis=1)
    normal = np.column_stack((-tangent[:, 1], tangent[:, 0]))/np.maximum(norm[:, None], .001)
    return at(distance), normal, norm


def sample(image, road, xy):
    rgb, covered = image.sample(xy)
    valid = covered & geo.contains_xy(road, xy[..., 0], xy[..., 1])
    light = rgb.mean(axis=2)
    r, g, b = rgb.transpose(2, 0, 1)
    white = (np.ptp(rgb, axis=2) < 50) & (light > 105)
    yellow = (r-b > 50) & (g-b > 23)
    return valid, light, white, yellow


def measure_axis(image, road, axis):
    pts = axis["pts"]
    count = max(1, round(geo.LineString(pts).length/STEP))
    center, normal, norm = frame(pts, count)
    offsets = np.arange(-7., 7.01, STEP)
    xy = center[:, None, :] + normal[:, None, :]*offsets[None, :, None]
    valid, light, white, yellow = sample(image, road, xy)
    # Suppress broad bright surfaces. Both lateral shoulders must be darker.
    core = np.s_[:, 3:-3]
    shoulders = np.maximum(light[:, :-6], light[:, 6:])
    ok = valid[core] & valid[:, :-6] & valid[:, 6:] & (norm[:, None] > .1)
    white = ok & white[core] & (light[core] > shoulders+25)
    yellow = ok & yellow[core] & (light[core] > shoulders+8)
    # Tolerate 25 cm of lateral registration error, never a missing centre sample.
    def hit(mask):
        return maximum_filter1d(mask, 3, axis=1)[:, 1::2]

    domain = valid[core][:, 1::2]
    codes = np.where(domain, np.where(hit(white), 49, np.where(hit(yellow), 50, 48)), 46)
    profiles = [row.tobytes().decode("ascii") for row in codes.astype(np.uint8).T]
    return dict(axis=axis["axis"], pts=pts, profiles=profiles)


def extend_stripes(cores, bright, coords, road):
    """Follow each verified core until the first dark or unsupported pixel."""
    result = []
    for line in cores:
        a, b = (np.unravel_index(np.argmin(np.linalg.norm(coords-p, axis=2)), bright.shape) for p in line)
        i, lo = a
        hi = b[1]
        while lo > 0 and bright[i, lo-1]:
            lo -= 1
        while hi+1 < bright.shape[1] and bright[i, hi+1]:
            hi += 1
        path = coords[i, [lo, hi]]
        if (hi-lo)*STEP <= 5 and road.covers(geo.LineString(path)):
            result.append(path.round(3).tolist())
        else:
            result.append(line)
    return result


def transverse(image, road, xy, normal):
    """Test three headings and save bright intervals, including interrupted boundaries."""
    frames = []
    for angle in (-3, 0, 3):
        c, s = np.cos(np.deg2rad(angle)), np.sin(np.deg2rad(angle))
        u = np.array([[c, -s], [s, c]]) @ normal
        v = np.array([-u[1], u[0]])
        coords = xy + np.arange(-7., 7.01, STEP)[:, None, None]*u + np.arange(-6., 6.01, STEP)[None, :, None]*v
        valid, light, white, _ = sample(image, road, coords)
        if valid.sum() < 100:
            return []
        bright = valid & white & (light > np.median(light[valid])+36)
        lines = []
        strength = bright.sum(axis=0)
        for a, b in runs(strength >= 9):
            if b-a > 3:
                continue
            i = a+int(np.argmax(strength[a:b]))
            lit = np.flatnonzero(bright[:, i])
            lo, hi = lit[0], lit[-1]
            if not valid[lo:hi+1, i].all() or not road.covers(geo.LineString(coords[[lo, hi], i])):
                continue
            lines.append(dict(offsetM=float(i-24)*STEP, span=[int(lo), int(hi)],
                              pathsXY=[coords[[j, k-1], i].round(3).tolist()
                                       for j, k in runs(bright[:, i]) if k-j >= 2]))
        stripes = zebra_paths(bright, coords, road)
        frame = dict(lines=lines, stripes=stripes)
        if angle == 0 and stripes:
            frame["extended"] = extend_stripes(stripes, bright, coords, road)
        frames.append(frame)
    return frames


def measure(tile, neighbors, image, routes, road=None, interior=None):
    from regional_road_survey import axis_normal
    if road is None:
        road = geo.union_all([geo.geometry.shape(t["road"]) for t in neighbors])
        interior = road.buffer(-.5)
        geo.prepare(road)
        geo.prepare(interior)
    axes = [a for t in neighbors for a in t["axes"]]
    parts = [measure_axis(image, interior, a) for a in tile["axes"]]
    probes = []

    def add(ref, point, normal):
        if normal is not None and road.covers(geo.Point(point)):
            frames = transverse(image, road, point, normal)
            if frames:
                probes.append(dict(source=ref, frames=frames))

    for node in tile["nodes"]:
        if node["tags"].get("highway") in ("stop", "crossing", "traffic_signals"):
            add(["controls", node["id"]], node["xy"], axis_normal(axes, node["xy"]))
    for edge in routes:
        a, b = np.asarray(edge["pathXY"])
        if np.linalg.norm(b-a):
            add(["crossings", edge["id"]], edge["worldXY"], (b-a)/np.linalg.norm(b-a))
    return dict(id=tile["id"], image=image.source, parts=parts, probes=probes)


def collect(recovery, sid, image):
    require(image and image.source == recovery.tiles[sid]["image"], f"Wrong corridor image for {sid}")
    x, y = index_of(sid)
    neighbors = [recovery.street(tile_id(i, j)) for i in range(x-1, x+2) for j in range(y-1, y+2)
                 if tile_id(i, j) in recovery.tiles]
    return measure(recovery.street(sid), neighbors, image, recovery.routes.get(sid, []))


def save(pack, records, path):
    require(set(records) == {t["id"] for t in pack["tiles"] if t["image"]}, "Incomplete corridor scan")
    payload = dict(kind="road-corridor-scan", schemaVersion=1, reviewRevision=pack["revision"], tiles=records)
    payload["revision"] = digest(encoded(payload))
    # A downstream reader must never observe a partial compressed file.
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        staged = Path(tmp)/"scan.gz"
        with staged.open("wb") as handle:
            with gzip.GzipFile(filename="", mode="wb", fileobj=handle, mtime=0) as stream:
                stream.write(encoded(payload))
        path.hardlink_to(staged)


def main():
    import lidar_catalog as lidar
    import regional_road_raster as raster
    import regional_road_survey as survey
    from regional_road_review import load_pack
    from regional_road_samples import Recovery
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("pack", "streets", "world", "cache", "catalog", "out"):
        parser.add_argument("--"+key, type=Path, required=key in ("pack", "streets", "out"))
    parser.add_argument("--cloud", type=Path, action="append", default=[])
    parser.add_argument("--buceo", action="store_true")
    args = parser.parse_args()
    pack = load_pack(args.pack)
    recovery = Recovery(pack, args.streets, args.world)
    cells = {sid for sid, tile in recovery.tiles.items() if tile["image"]}
    inherited = {sid for sid in cells if "checkpoint" not in recovery.tiles[sid]["survey"]}
    records = {}
    for sid, image in survey.images(inherited, args.cloud, args.buceo, {}):
        records[sid] = collect(recovery, sid, image)
    if cells-inherited:
        catalog = read(args.catalog) if args.catalog else lidar.fetch_catalog()
        for sid, image, _ in raster.rasters(sorted(cells-inherited), catalog, args.out.parent, args.cache):
            records[sid] = collect(recovery, sid, image)
    save(pack, records, args.out)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()
