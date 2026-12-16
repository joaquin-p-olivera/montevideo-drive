"""Measure review candidates on rectified wall patches. Source images stay in memory."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
import logging
import math
import os
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
from scipy import ndimage, signal
from shapely import LineString, STRtree, box

import regional_mapillary as m
from regional_pbr_context import verify
from regional_world import GRID, digest, encoded, read, require

SCALE = 24  # samples per metre


def projection(camera, wall, obstacles):
    """Metric wall grid to source pixels, with conservative occlusion and resolution masks."""
    a, b = np.asarray(wall["endpoints"])
    if wall["reverseAlong"]:
        a, b = b, a
    along = (b-a)/np.linalg.norm(b-a)
    outward = np.array([along[1], -along[0]])
    delta = camera.c[:2]-(a+b)/2
    distance = np.linalg.norm(delta)
    if not 3 < distance <= 45 or delta@outward < .40*distance:
        return None
    width, height = wall["sizeM"]
    x = (np.arange(int(width*SCALE))+.5)/SCALE
    y = (np.arange(int(min(12., height*.9)*SCALE))+.5)/SCALE
    if len(y) < 2*SCALE:
        return None
    xy = a+x[:, None]*along
    # A projected column behind another footprint cannot support a vote.
    clear = np.array([not len(obstacles.query(LineString([camera.c[:2], pt+.07*outward]),
                                              predicate="intersects")) for pt in xy])
    if not clear.any():
        return None
    coords = np.column_stack([np.tile(xy, (len(y),1)), np.repeat(y+wall["baseLocal"][1], len(x))])
    pixels, valid = camera.project(coords)
    uv = pixels.reshape(len(y), len(x), 2)
    support = valid.reshape(len(y), len(x)) & clear
    # Reject undersampling, including strongly foreshortened views.
    for axis in (0,1):
        resolution = np.linalg.norm(np.gradient(uv, axis=axis), axis=2)
        support &= (resolution >= .55) & (resolution <= 20)
    if support.sum() < SCALE**2:
        return None
    return uv, support


def rectify(camera, image, wall, obstacles):
    """Return luminance and valid support in metres from the viewer's left."""
    mapped = projection(camera, wall, obstacles)
    if mapped is None:
        return None
    uv, support = mapped
    patch = np.zeros(support.shape)
    xx, yy = uv[support].astype(int).T
    patch[support] = image[yy,xx]@m.LUMA
    return patch, support


def templates():
    # A vented, pale rectangular case with a darker circular fan, and
    # a narrow light vertical run with shaded sides. No identity matching.
    for w,h in ((20,14), (25,17)):
        y,x = np.indices((h+4,w+4))
        fan = np.zeros_like(y, dtype=float)
        fan[2:-2,2:-2] = 1
        fan[(x-2-w*.375)**2+(y-2-h*.5)**2 < (.37*h)**2] = -.45
        yield "condenser", fan
        yield "condenser", fan[:,::-1]
    yield "verticalRun", np.tile([0.,-.3,.65,1.,.6,-.45,0.], (40,1))


def detect(gray, valid):
    """Local normalized cross-correlation at physical sizes with full mask support."""
    found = []
    for kind, template in templates():
        h,w = template.shape
        if h > len(gray) or w > gray.shape[1]:
            continue
        kernel = template-template.mean()
        avg = ndimage.uniform_filter(gray, (h,w))
        power = np.maximum(0, ndimage.uniform_filter(gray**2, (h,w))-avg**2)
        score = signal.fftconvolve(gray, kernel[::-1,::-1], mode="same")
        score /= np.linalg.norm(kernel)*np.sqrt(h*w*np.maximum(power, 1.))
        keep = ndimage.minimum_filter(valid, (h,w), mode="constant", cval=0)
        keep &= (power > 12**2) & (score >= (.61 if kind == "condenser" else .68))
        keep &= score == ndimage.maximum_filter(score, (h,w))
        for j,i in zip(*np.nonzero(keep)):
            x,y = (i+.5)/SCALE, (j+.5)/SCALE
            if kind == "condenser" and y < 2.1:
                continue
            found.append((kind, x, y, round(float(score[j,i]),4)))
    return found


def base_ratio(gray, valid):
    """Relative base darkness. Shadows and parked cars are major confounders."""
    low, high = slice(4,18), slice(26,46)
    supported = valid[low].all(0) & valid[high].all(0)
    if supported.sum() < SCALE*1.5:
        return None
    base, wall = (np.percentile(gray[s, supported], 75, axis=0) for s in (low,high))
    ok = (base > 28) & (wall > 70) & (wall < 245)
    if ok.sum() < SCALE or np.mean(base[ok]/wall[ok] < .78) < .65:
        return None
    return float(np.median((base/wall.clip(1))[ok]))


def agree(views):
    """Keep the strongest independent pair per cue. Merge no votes across seasons."""
    pairs = {}
    for i,a in enumerate(views):
        for b in views[:i]:
            if (a["id"] == b["id"] or math.dist(a["xy"], b["xy"]) < 2
                    or abs((a["date"]-b["date"]).days) > 90):
                continue
            def offer(kind, score, **values):
                if kind not in pairs or score > pairs[kind][0]:
                    pairs[kind] = score, {"kind": kind, "imageIds": sorted([a["id"],b["id"]]),
                                         "status": "candidate", **values}
            if a["ratio"] is not None and b["ratio"] is not None and abs(a["ratio"]-b["ratio"]) <= .12:
                offer("darkBase", min(a["date"],b["date"]), ratio=round((a["ratio"]+b["ratio"])/2,3))
            for kind,x,y,s in a["matches"]:
                for k,u,v,t in b["matches"]:
                    if k != kind:
                        continue
                    if (kind == "verticalRun" and abs(x-u) <= .14 and abs(y-v) <= 1.2 or
                            kind == "condenser" and math.hypot(x-u,y-v) <= .28):
                        offer(kind, min(s,t), centerM=[round((x+u)/2,3),round((y+v)/2,3)],
                              minCorrelation=min(s,t))
    return [pairs[k][1] for k in sorted(pairs)]


def frames(root, lab, observations, token, stats, expand=None):
    verify(lab, "regional-facade-lab")
    verify(observations, "regional-wall-observations")
    require(lab["observationRevision"] == observations["revision"]
            and lab["worldRevision"] == observations["worldRevision"], "Incompatible survey")
    m.regional_archive.verify_world(root, lab["worldRevision"])
    world = read(root/"world.json")
    objects = m.regional_facades.owned(world, root)
    obstacles = STRtree([poly for _,poly in objects.values()])
    bounds = [box(*t["bounds"]).buffer(55) for t in lab["tiles"]]
    terrain = m.Terrain(root, [t for t in world["tiles"] if any(b.intersects(box(*t["bounds"])) for b in bounds)])
    walls = {w["wallId"]:w for t in lab["tiles"] for w in t["walls"]}
    sources = defaultdict(dict)
    for w in observations["walls"]:
        if expand is None and w["wallId"] not in walls:
            continue
        for source in w["sources"]:
            key = source["imageId"]
            require(key.isascii() and key.isdigit(), "Invalid source ID")
            if source["capturedDateUTC"]:
                sources[key][w["wallId"]] = date.fromisoformat(source["capturedDateUTC"])

    if expand is not None:
        for key in expand(lab, walls, obstacles, set(sources), token, stats):
            require(key.isascii() and key.isdigit(), "Invalid supplemental ID")
            sources.setdefault(key, {})

    def image_for(key):
        try:
            meta = m.fetch(m.GRAPH+key+"?"+urlencode({"fields":m.FIELDS}), token)
            if str(meta.get("id")) != key or m.location(meta) is None:
                return "metadata"
            return m.download(meta, token)
        except (RuntimeError, ValueError, KeyError):
            return "metadata"

    stats["requested"] = len(sources)
    with ThreadPoolExecutor(max_workers=4) as pool:
        # Bound decoded image memory even when a request takes several retries.
        keys = sorted(sources)
        for start in range(0,len(keys),8):
            for result in pool.map(image_for, keys[start:start+8]):
                if isinstance(result, str):
                    stats["unavailable"] += 1
                    continue
                meta, image = result
                if not meta.get("computed_rotation"):
                    stats["uncalibrated"] += 1
                    continue
                camera = m.Panorama if meta.get("is_pano") else m.photos.Camera
                cam = camera(meta, (0,0), terrain, m.PROJECT, image.shape[1], image.shape[0])
                if not np.isfinite(cam.c).all():
                    stats["unknownTerrain"] += 1
                    continue
                stats["calibrated"] += 1
                key = str(meta["id"])
                if expand is not None:
                    # Cross-project dated images onto all lab panels, including those
                    # that failed the original color measurement.
                    stamp = meta.get("captured_at")
                    if not isinstance(stamp, (float, int)) or not 0 < stamp < 4102444800000:
                        stats["undated"] += 1
                        continue
                    day = datetime.fromtimestamp(stamp/1000, timezone.utc).date()
                    yield key, cam, image, dict.fromkeys(walls, day), walls, obstacles
                else:
                    yield key, cam, image, sources[key], walls, obstacles


def survey(root, lab, observations, token):
    views = defaultdict(list)
    stats = Counter()
    for key, cam, image, sources, walls, obstacles in frames(root, lab, observations, token, stats):
        for wid, stamp in sources.items():
            patch = rectify(cam, image, walls[wid], obstacles)
            if patch is None:
                continue
            stats["patches"] += 1
            matches = detect(*patch)
            stats.update(k+"Votes" for k,_,_,_ in matches)
            ratio = base_ratio(*patch)
            stats["darkBaseVotes"] += int(ratio is not None)
            views[wid].append({"id":key, "xy":cam.c[:2], "date":stamp, "matches":matches, "ratio":ratio})
    require(stats["patches"] > 0, "No eligible calibrated views")
    stats["wallsSampled"] = len(views)
    cues = {wid:pair for wid, group in views.items() if (pair:=agree(group))}
    stats.update(c["kind"] for row in cues.values() for c in row)
    result = {"kind":"regional-facade-survey", "schemaVersion":1, "crs":GRID["crs"],
              "detailRevision":lab["revision"], "stats":dict(stats), "candidates":cues}
    result["revision"] = digest(encoded(result))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("world", "details", "observations", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    report = survey(args.world, read(args.details), read(args.observations), os.environ["MAPILLARY_ACCESS_TOKEN"])
    with args.out.open("xb") as output:
        output.write(encoded(report))
    logging.basicConfig(level=logging.INFO)
    logging.info("Facade survey %s", report["stats"])
