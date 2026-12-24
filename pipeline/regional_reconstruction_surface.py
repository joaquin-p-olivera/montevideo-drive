"""Check inferred visual assets against the verified road and sidewalk triangles."""
import math

import shapely as geo

from regional_seams import primitives


def surfaces(path):
    layers = primitives(path.read_bytes())

    def footprint(name):
        if name not in layers:
            return geo.Polygon()
        vertices, indices = layers[name]
        xy = vertices[:, [0, 2]].astype(float)*[1, -1]
        return geo.union_all(geo.polygons(xy[indices]), grid_size=.001)
    return footprint("road"), footprint("sidewalk")


def check(item, origin, road, walk):
    x, y = [a-b for a, b in zip(item["position"][:2], origin[:2])]
    center = geo.Point(x, y)
    result = dict(compatible=False, roadDistanceM=road.distance(center) if not road.is_empty else None,
                  sidewalkDistanceM=walk.distance(center) if not walk.is_empty else None)
    directions = [(math.cos(i*math.pi/16), math.sin(i*math.pi/16)) for i in range(32)]

    def point(direction, distance):
        return geo.Point(x+distance*direction[0], y+distance*direction[1])

    if item["kind"] == "crossing":
        # Orient the long axis across the carriageway, toward opposing sidewalks.
        if road.covers(center):
            for distance in (2., 2.5, 3., 3.5, 4., 4.5, 5., 5.5, 6.):
                for u in directions[:16]:
                    if all(walk.covers(point(u, s*distance)) and road.covers(point(u, s*(distance-.75)))
                           for s in (-1, 1)):
                        return dict(result, compatible=True, acrossXY=u, paintLengthM=2*distance-1.5)
    elif item["kind"] == "curb-ramp":
        if not walk.is_empty and not road.is_empty and max(walk.distance(center), road.distance(center)) <= .45:
            valid = []
            for u in directions:
                if (road.covers(point(u, .68)) and walk.covers(point(u, -.68))
                        and not walk.covers(point(u, .68)) and not road.covers(point(u, -.68))):
                    valid.append(u)
            if valid:
                direction = max(valid, key=lambda d: min(road.distance(point(d, -.68)),
                                                         walk.distance(point(d, .68))))
                return dict(result, compatible=True, downhillXY=direction)
    elif walk.covers(center) and not road.contains(center):
        # Keep a 75 mm post off the road even at a near-boundary estimate.
        for distance in (0., .08, .16):
            for u in directions:
                post = point(u, distance).buffer(.055)
                if walk.covers(post) and not road.intersects(post):
                    return dict(result, compatible=True, postOffsetXY=[a*distance for a in u])
    return result
