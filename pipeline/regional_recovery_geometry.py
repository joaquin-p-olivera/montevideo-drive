"""Generate review-only solids and reconcile overlapping local and regional models."""
from collections import Counter

import numpy as np
import shapely as sh

from regional_rivera import BOUNDARY_BAND_M, compare, project, roof_triangles
from regional_urban import sample_height
from regional_world import require


def validate_solid(vertices, faces, area):
    """Check the actual float32 mesh, including winding, closure and roof area."""
    triangles = vertices[faces]
    normal = np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
    edges = Counter((a, b) for face in faces for a, b in zip(face, np.roll(face, -1)))
    require(np.isfinite(normal).all() and np.all(np.linalg.norm(normal, axis=1) > 1e-7)
            and all(n == edges[b, a] == 1 for (a, b), n in edges.items()), "Invalid recovered solid")
    require(np.isclose(normal[:, 1].clip(min=0).sum()/2, area, atol=.002, rtol=.0001),
            "Recovered roof differs from footprint")


def solid(outline, height, terrain, neighbors):
    """Defer unsupported or conflicting buildings instead of inventing dimensions."""
    if not (isinstance(height, (int, float)) and 2 <= height <= 150):
        return None, "unsupported-height"
    if outline.geom_type != "Polygon" or not outline.is_valid or outline.area < 4:
        return None, "unsupported-footprint"
    if not sh.box(*terrain["meta"]["bounds"]).covers(outline):
        return None, "needs-neighbor-terrain"
    interior = outline.buffer(-BOUNDARY_BAND_M)
    if interior.is_empty or any(interior.intersection(other).area > 0 for other in neighbors):
        return None, "footprint-conflict"
    polygon = sh.orient_polygons(outline)
    rings = [list(r.coords)[:-1] for r in [polygon.exterior, *polygon.interiors]]
    points = [p for ring in rings for p in ring]
    n = len(points)
    index = {p: i for i, p in enumerate(points)}
    if len(index) != n:
        return None, "touching-rings"
    ground = sample_height(terrain, np.array(points))
    if not np.isfinite(ground).all() or np.ptp(ground) > min(2, height/2):
        return None, "unsupported-ground"
    low, high = float(ground.min()), float(np.median(ground)+height)
    return extrude(polygon, terrain["meta"]["origin"], low, high), None


def extrude(polygon, origin, base, high):
    rings = [list(r.coords)[:-1] for r in [polygon.exterior, *polygon.interiors]]
    points = [p for ring in rings for p in ring]
    n = len(points)
    index = {p: i for i, p in enumerate(points)}
    x, y = (np.array(points) - origin[:2]).T
    vertices = np.vstack([np.column_stack((x, np.broadcast_to(z, n), -y))
                          for z in (base, high)]).astype("<f4")
    faces = []
    for tri in sh.constrained_delaunay_triangles(polygon).geoms:
        a, b, c = [index[p] for p in list(sh.orient_polygons(tri).exterior.coords)[:-1]]
        faces.extend([(c, b, a), (a+n, b+n, c+n)])
    for ring in rings:
        for p, q in zip(ring, ring[1:] + ring[:1]):
            i, j = index[p], index[q]
            faces.extend([(i, j, j+n), (i, j+n, i+n)])
    faces = np.array(faces, dtype="<u4")
    validate_solid(vertices, faces, polygon.area)
    return dict(v=vertices, f=faces, color=[.68, .65, .60, 1.])


def reconcile(outlines, models, scoped):
    """Include context footprints as possible blockers, never as new assignments."""
    keys = sorted(models)
    tree = sh.STRtree([models[k][1] for k in keys])
    rows = []
    for local, outline in outlines:
        nearby = {keys[i]: models[keys[i]] for i in tree.query(outline)}
        if not nearby.keys() & scoped:
            continue
        row = compare(outline, nearby, local_id=local)
        if any(c["id"] in scoped for c in row["candidates"]):
            rows.append(row)
    claims = Counter(c["id"] for row in rows for c in row["candidates"] if c["interiorOverlap"])
    for row in rows:
        bid = row["proposedId"]
        if bid not in scoped or claims[bid] != 1:
            row["proposedId"] = None
    return rows


def matches(assets, models, scoped, bounds):
    ids, xy = roof_triangles(assets)
    # Filter before union, but always project complete roofs across sector boundaries.
    lo, hi = xy.min(axis=1), xy.max(axis=1)
    selected = np.zeros(len(ids), dtype=bool)
    for x, y, east, north in bounds:
        selected |= (lo[:, 0] <= east) & (hi[:, 0] >= x) & (lo[:, 1] <= north) & (hi[:, 1] >= y)
    outlines = ((int(k), project(xy[ids == k])) for k in np.unique(ids[selected]))
    return reconcile(outlines, models, scoped)
