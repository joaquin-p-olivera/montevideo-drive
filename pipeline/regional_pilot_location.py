"""Estimate street landmarks in EPSG:5382 from rectified camera detections."""
from dataclasses import dataclass
from itertools import combinations
import math

import numpy as np

from regional_pilot_vision import HEIGHT, WIDTH, LABELS
from regional_world import digest, encoded, require
from world_grid import tile_at, tile_id

GROUND = {"curb-ramp", "crossing"}
CENTER = np.array([WIDTH/2, HEIGHT/2])


@dataclass(eq=False)
class Ray:
    key: str
    image: str
    kind: str
    eye: np.ndarray
    rotation: np.ndarray
    direction: np.ndarray
    focal: float
    pixel: np.ndarray
    size: float
    clipped: bool

    def error(self, xyz):
        x, y, depth = self.rotation @ (xyz-self.eye)
        if not 2 <= depth <= 55:
            return math.inf
        return float(np.linalg.norm(CENTER+self.focal*np.array([x, y])/depth-self.pixel))

    def span(self, xyz):
        return self.size * float(self.rotation[2] @ (xyz-self.eye)) / self.focal


def rays(frames, origin):
    result, seen = [], set()
    for frame in frames:
        image = frame["imageId"]
        require(image.isascii() and image.isdigit() and image not in seen, "Repeated or invalid camera")
        seen.add(image)
        pose = frame["pose"]
        eye = np.add(origin, pose["position"])
        rotation = np.asarray(pose["rotation"])
        require(eye.shape == (3,) and np.isfinite(eye).all() and 0 < pose["fov"] < math.pi
                and rotation.shape == (3, 3) and np.allclose(rotation @ rotation.T, np.eye(3), atol=1e-6)
                and np.linalg.det(rotation) > 0, "Invalid camera pose")
        focal = HEIGHT/(2*math.tan(pose["fov"]/2))
        for index, item in enumerate(frame["candidates"]):
            a, b, c, d = item["boxXYXY"]
            require(item["kind"] in LABELS and 0 <= a < c <= WIDTH and 0 <= b < d <= HEIGHT, "Invalid detection")
            pixel = np.array([(a+c)/2, (b+d)/2])
            direction = np.append(pixel-CENTER, focal) @ rotation
            direction /= np.linalg.norm(direction)
            result.append(Ray(f"{image}/{index}", image, item["kind"], eye, rotation, direction,
                              focal, pixel, max(c-a, d-b), min(a, b, WIDTH-c, HEIGHT-d) <= 1))
    return sorted(result, key=lambda r: r.key)


def intersect_ground(ray, terrain):
    """Stop at missing support. Never intersect an elevated sign with the ground."""
    if ray.kind not in GROUND or ray.direction[2] >= -.035:
        return None
    for distance in np.arange(.5, 55, .5):
        x, y, z = ray.eye+distance*ray.direction
        height = terrain.at(x, y)
        if not math.isfinite(height):
            return None
        if height >= z:
            return [float(x), float(y), float(height)]
    return None


def solve(group):
    # Minimize squared distance perpendicular to each ray in a local frame.
    origin = group[0].eye
    matrices = [np.eye(3)-np.outer(r.direction, r.direction) for r in group]
    system = sum(matrices)
    if np.linalg.cond(system) > 600:
        return None
    delta = np.linalg.solve(system, sum(m @ (r.eye-origin) for r, m in zip(group, matrices)))
    return origin + delta


def evaluate(group, xyz, terrain):
    if xyz is None:
        return None
    errors = [r.error(xyz) for r in group]
    if max(errors) > 7:
        return None
    sizes = [r.span(xyz) for r in group]
    if max(sizes) > 2.3*min(sizes):
        return None
    z = terrain.at(*xyz[:2])
    if not math.isfinite(z):
        return None
    ground = group[0].kind in GROUND
    if ground:
        if abs(xyz[2]-z) > .5:
            return None
    elif not (1.2 <= xyz[2]-z <= 7 and .1 <= np.median(sizes) <= 2.5):
        return None
    return float(np.sqrt(np.mean(np.square(errors)))), float(z), float(np.median(sizes))


def hypotheses(candidates, terrain):
    by_group = {}
    for a, b in combinations(candidates, 2):
        if a.image == b.image or np.linalg.norm(a.eye[:2]-b.eye[:2]) < 3:
            continue
        angle = math.degrees(math.acos(np.clip(a.direction @ b.direction, -1, 1)))
        if not 5 <= angle <= 90:
            continue
        xyz = solve([a, b])
        if evaluate([a, b], xyz, terrain) is None:
            continue
        extras = {}
        for other in candidates:
            if other.image in (a.image, b.image) or min(
                    np.linalg.norm(other.eye[:2]-r.eye[:2]) for r in (a, b)) < 2:
                continue
            err = other.error(xyz)
            if err <= 7 and err < extras.get(other.image, (math.inf,))[0]:
                extras[other.image] = err, other
        group = [a, b]
        for _, other in sorted(extras.values(), key=lambda pair: (pair[0], pair[1].key)):
            extended = group+[other]
            if min(np.linalg.norm(other.eye[:2]-r.eye[:2]) for r in group) >= 2 and evaluate(
                    extended, solve(extended), terrain):
                group = extended
        keys = tuple(sorted(r.key for r in group))
        if keys in by_group and by_group[keys]["angleDeg"] >= angle:
            continue
        xyz = solve(group)
        rms, z, span = evaluate(group, xyz, terrain)
        by_group[keys] = dict(kind=a.kind, position=xyz.tolist(), groundZ=z, spanM=span, angleDeg=angle,
                              support=list(keys), rmsPx=rms, owner=tile_id(*tile_at(*xyz[:2])),
                              id=digest(encoded([a.kind, keys]))[:24], status="triangulated")
    return sorted(by_group.values(), key=lambda h: (-len(h["support"]), h["rmsPx"], h["id"]))


def locate(frames, origin, terrain):
    observations = rays(frames, origin)
    landmarks, used, ambiguous = [], set(), set()
    for kind in LABELS:
        pool = [r for r in observations if r.kind == kind and not r.clipped]
        matches = hypotheses(pool, terrain)
        for h in matches:
            keys = set(h["support"])
            if used & keys:
                continue
            # A second plausible explanation of a pair is insufficient evidence.
            if len(keys) == 2 and any(
                    other is not h and not used.intersection(other["support"])
                    and keys.intersection(other["support"]) and other["rmsPx"] < h["rmsPx"]+1.5
                    and math.dist(other["position"], h["position"]) > .8 for other in matches):
                ambiguous.update(keys)
                continue
            if ambiguous & keys:
                continue
            if any(m["kind"] == kind and math.dist(m["position"], h["position"]) < .8 for m in landmarks):
                continue
            used.update(keys)
            landmarks.append(h)
    pending = []
    for r in observations:
        if r.key in used:
            continue
        ground = None if r.clipped else intersect_ground(r, terrain)
        reason = "clipped" if r.clipped else "ambiguous" if r.key in ambiguous else "insufficient-consensus"
        pending.append(dict(key=r.key, kind=r.kind, reason=reason, groundEstimate=ground,
                            camera=r.eye.tolist(), direction=r.direction.tolist()))
    return dict(crs="EPSG:5382", verticalReference="native-terrain", inspectionOnly=True,
                observations=len(observations), landmarks=landmarks, pending=pending)
