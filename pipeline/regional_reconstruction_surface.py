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
            for step in range(8, 37):
                distance = step*.25
                for u in directions[:16]:
                    if all(walk.covers(point(u, s*distance)) and road.covers(point(u, s*(distance-.75)))
                           for s in (-1, 1)):
                        # A wide boulevard may have a median or a traffic island.
                        # Require the entire painted strip to lie on continuous road.
                        line = geo.LineString([point(u, sign*(distance-.75)) for sign in (-1, 1)])
                        paint = line.buffer(1.2, cap_style="flat")
                        if road.covers(paint) and not walk.intersects(paint):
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


def align(location, frames, origin, terrain, road, walk):
    """Test nearby placements only when the original estimate lacks surface support."""
    import numpy as np
    from regional_pilot_location import evaluate, rays
    from world_grid import tile_at, tile_id

    by_key = {r.key: r for r in rays(frames, origin)}
    tracks = location["landmarks"]
    for item in tracks:
        if (item["owner"] != tile_id(*tile_at(*origin[:2])) or not item["refinement"]["stable"]
                or walk.is_empty or road.is_empty):
            continue
        placement = check(item, origin, road, walk)
        if placement["compatible"] and not any(placement.get("postOffsetXY", [])):
            continue
        group = [by_key[k] for k in item["support"]]
        pos = np.array(item["position"])
        xy = pos[:2]-origin[:2]
        center = geo.Point(xy)
        target = {"crossing": road, "curb-ramp": walk.boundary}.get(item["kind"], walk)
        limit = min(.65, max(.2, item["refinement"]["horizontalSigmaM"]))
        info = dict(applied=False, original=item["position"], originalRmsPx=item["rmsPx"], limitM=limit)
        item["alignment"] = info
        if placement["compatible"]:
            # A legacy curb offset must now pass the same camera checks.
            item["requiresAlignment"] = True
        if target.distance(center) > limit:
            info["reason"] = "out-of-range"
            continue
        closest = np.array(geo.shortest_line(center, target).coords[-1])
        options = [closest]
        for radius in (.08, .18, .32, .48, .64):
            for i in range(16):
                angle = i*math.pi/8
                options.append(closest+radius*np.array([math.cos(angle), math.sin(angle)]))
        best = None
        for point in options:
            distance = float(np.linalg.norm(point-xy))
            world = point+origin[:2]
            if not 0 < distance <= limit or tile_id(*tile_at(*world)) != item["owner"]:
                continue
            z = terrain.at(*world)
            if not math.isfinite(z) or abs(z-item["groundZ"]) > .2:
                continue
            xyz = np.r_[world, pos[2]+z-item["groundZ"]]
            score = evaluate(group, xyz, terrain)
            if not score or score[0] > min(item["rmsPx"]+.8, 2 if len(group) == 2 else 4):
                continue
            if any(o is not item and o["kind"] == item["kind"] and math.dist(o["position"], xyz) < .8
                   for o in tracks):
                continue
            trial = dict(item, position=xyz.tolist(), rmsPx=score[0], groundZ=z, spanM=score[2])
            placement = check(trial, origin, road, walk)
            if not placement["compatible"] or any(placement.get("postOffsetXY", [])):
                continue
            cost = score[0]+distance
            if best is None or cost < best[0]:
                best = cost, trial, distance
        if best is None:
            info["reason"] = "unsupported"
        else:
            item.update(best[1])
            info.update(applied=True, distanceM=best[2], reason="supported")
