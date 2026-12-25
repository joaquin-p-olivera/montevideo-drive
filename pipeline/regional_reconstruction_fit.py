"""Fit procedural facade finishes and window dimensions on visible masonry."""
from copy import deepcopy
import math

import numpy as np

from regional_pbr import conflicts
from regional_pbr_utilities import overlaps, reserved
from regional_pilot_vision import WIDTH, HEIGHT

UP = np.array([0., 0., 1.])


def local_rect(wall, entry):
    x, y, w, h = entry.get("nearRectM", entry["rectM"])
    if wall.get("reverseAlong"):
        x = wall["sizeM"][0]-x-w
    return x, y, w, h


def sample(wall, frame, photo):
    # Convert right-handed glTF east/up/south into the local east/north/up camera frame.
    base, right = [np.array(wall[k])[[0, 2, 1]]*[1, -1, 1] for k in ("baseLocal", "right")]
    width, height = wall["sizeM"]
    pose = frame["pose"]
    eye = np.array(pose["position"])
    middle = base+right*width/2+UP*min(3, height/2)
    toward = eye-middle
    if not 3 <= np.linalg.norm(toward) <= 35 or toward @ np.cross(right, UP) < .35*np.linalg.norm(toward):
        return None
    rgb, mask, building = photo
    rotation = np.asarray(pose["rotation"])
    focal = HEIGHT/(2*math.tan(pose["fov"]/2))

    def project(x, y):
        points = base+x[..., None]*right+y[..., None]*UP
        a, b, z = np.moveaxis((points-eye) @ rotation.T, -1, 0)
        u = (WIDTH/2+focal*a/np.maximum(.1, z)).astype(int)
        v = (HEIGHT/2+focal*b/np.maximum(.1, z)).astype(int)
        on = (z > 2) & (u >= 0) & (u < WIDTH) & (v >= 0) & (v < HEIGHT)
        u, v = u.clip(0, WIDTH-1), v.clip(0, HEIGHT-1)
        return rgb[v, u], on & mask[v, u] & building[v, u]

    x, y = np.meshgrid(np.linspace(.15, width-.15, 40), np.linspace(.5, min(9, height-.2), 36))
    pixels, valid = project(x, y)
    for entry in wall["openings"]:
        a, b, w, h = local_rect(wall, entry)
        valid &= ~((a-.1 <= x) & (x <= a+w+.1) & (b-.1 <= y) & (y <= b+h+.1))
    if valid.sum() < 160:
        return None
    tint = np.median(pixels[valid], axis=0)/255
    adjustments = {}
    for i, entry in enumerate(wall["openings"]):
        if (entry["kind"] != "window" or entry["status"] != "procedural" or "nearRectM" in entry
                or "placement" in entry or entry.get("feature") in ("balcony", "shopfront")):
            continue
        a, b, w, h = local_rect(wall, entry)
        # Symmetric edge search around the procedural width. Preserve the bay center.
        factors = np.arange(.90, 1.101, .025)
        samples = np.linspace(b+.18*h, b+.82*h, 9)
        edges = a+w/2+factors[:, None]*np.array([-.5, .5])*w
        u = edges[:, :, None, None]+np.array([-.06, .06])
        strip, supported = project(u, samples[None, None, :, None])
        diff = np.abs(strip[..., 0, :].astype(float)-strip[..., 1, :]).mean(axis=-1)
        strength = np.where(supported.all(axis=-1), diff, 0).mean(axis=2).min(axis=1)
        best = int(strength.argmax())
        if strength[best] > max(15, strength[4]+5):
            adjustments[i] = float(factors[best])
    return int(valid.sum()), tint, adjustments


def proposal(wall, samples):
    """Fit on the strongest view. The gate requires improvement on another camera."""
    if len(samples) < 2:
        return None
    samples.sort(key=lambda row: (-row[1][0], row[0]))
    source, (_, tint, adjustments) = samples[0]
    result = deepcopy(wall)
    old = np.asarray(wall["tintSRGB"])
    result["tintSRGB"] = np.clip(old+.65*np.clip(tint-old, -.32, .32), .05, .96).round(4).tolist()
    if wall["material"] in ("plaster", "brick", "concrete"):
        red, green, blue = tint
        if red-green > .105 and red-blue > .15:
            result["material"] = "brick"
        elif np.ptp(tint) < .055:
            result["material"] = "concrete" if tint.mean() < .58 else "plaster"
    changes = []
    for i, factor in adjustments.items():
        window = result["openings"][i]
        x, y, w, h = window["rectM"]
        rect = [round(x+(1-factor)*w/2, 4), y, round(w*factor, 4), h]
        if (rect[0] < .12 or rect[0]+rect[2] > wall["sizeM"][0]-.12 or rect[2] < .55
                or any(o is not window and conflicts(rect, o.get("nearRectM", o["rectM"])) for o in result["openings"])):
            continue
        window["nearRectM"] = rect
        if any(overlaps(f["rectM"], r) for f in result.get("finish", {}).get("fixtures", [])
               for r in reserved(result)):
            del window["nearRectM"]
            continue
        changes.append(dict(index=i, nearRectM=rect))
    return dict(id=wall["wallId"], kind="facade", fitImage=source, changes=changes,
                material=result["material"], tintSRGB=result["tintSRGB"],
                validationImages=[k for k, _ in samples[1:]]), result


def fit(walls, frames, photos, limit=4):
    ranked = []
    for wall in walls:
        if wall["appearanceSource"] != "procedural" or min(wall["sizeM"]) < 2:
            continue
        samples = [(k, s) for k, frame in frames.items() if (s := sample(wall, frame, photos[k]))]
        if len(samples) >= 2:
            ranked.append((sum(s[0] for _, s in samples), wall, samples))
    return [proposal(w, samples) for _, w, samples in sorted(
        ranked, key=lambda row: (-row[0], row[1]["wallId"]))[:limit]]
