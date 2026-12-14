"""Select recent frames per 9 m and viewing direction on the five Buceo approaches."""
import json
import math
from pathlib import Path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
# Ordered from Solano on the two transverse roads. Local IM network indices.
ROUTES = {
    'rambla': [(62, False), (59, False)],
    'norte': [(85, False)],
    'rivera-oeste': [(81, False), (68, True)],
    'rivera-este': [(83, True)],
    'verdi': [(80, True)],
}


def routes():
    network = json.loads((ROOT/'web/public/assets/props.json').read_text())['network']
    for name, links in ROUTES.items():
        points = []
        for idx, reverse in links:
            coords = network[idx]['pts']
            points.extend(p[:2] for p in (reversed(coords) if reverse else coords))
        yield name, points


def station(points, x, y):
    total = 0
    best = None
    for (a, b), (c, d) in zip(points, points[1:]):
        length = math.hypot(c-a, d-b)
        if length < .01:
            continue
        u, v = (c-a)/length, (d-b)/length
        along = min(length, max(0, (x-a)*u + (y-b)*v))
        distance = math.hypot(x-a-along*u, y-b-along*v)
        if best is None or distance < best[0]:
            best = (distance, total+along, (x-a)*v-(y-b)*u, math.degrees(math.atan2(u, v)))
        total += length
    return best


def select(images, points):
    project = Transformer.from_crs(4326, 5382, always_xy=True)
    chosen = {}
    for photo in sorted(images, key=lambda p: p.get('captured_at') or 0, reverse=True):
        coords = (photo.get('computed_geometry') or {}).get('coordinates')
        angle = photo.get('computed_compass_angle')
        if not coords or angle is None or not photo.get('captured_at'):
            continue
        x, y = project.transform(*coords)
        distance, s, t, heading = station(points, x-580350, y-6137950)
        if distance > 15:
            continue
        view = 'pano' if photo.get('is_pano') else ['forward','right','back','left'][round((angle-heading)/90)%4]
        chosen.setdefault((int(s//9), view), dict(photo, s=round(s, 2), t=round(t, 2), view=view))
    return sorted(chosen.values(), key=lambda p: (p['s'], p['view']))


if __name__ == '__main__':
    survey = json.loads(Path('mapillary-survey.json').read_text())
    for name, points in routes():
        images = select(survey['images'], points)
        print(name, len(images), points[0], points[-1])
        Path(f'{name}.json').write_text(json.dumps(dict(images=images, route=points,
            survey_truncated=survey.get('truncated')), indent=2))
