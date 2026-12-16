"""Mask projected facade samples behind nearby street inventory in native XYZ metres."""
import numpy as np
from shapely import STRtree, box

from regional_world import read


def volumes(item):
    """Approximate opaque cores only. A LiDAR peak alone cannot locate a trunk."""
    kind = item["kind"]
    x, y, z = item["worldPosition"]
    if kind == "lamp":
        height = item["heightM"]
        yield (x,y,z+.5*height), (.10,.10,.5*height)
    elif kind in ("tree", "palm"):
        height = item["heightM"]
        if item["evidence"] != "inferred-lidar-canopy":
            yield (x,y,z+.4*height), (.16,.16,.4*height)
        cx, cy = item.get("canopyPeak", (x,y))
        radius = .70*item["radiusM"]
        depth = min(radius, height*(.15 if kind == "palm" else .30))
        yield (cx,cy,z+height-depth), (radius,radius,depth)


class Obstacles:
    def __init__(self, items):
        shapes = [shape for item in items for shape in volumes(item)]
        self.centers = np.array([c for c,r in shapes])
        self.radii = np.array([r for c,r in shapes])
        self.tree = STRtree([box(x-r,y-r,x+r,y+r) for (x,y,z),(r,_,_) in shapes])

    def blocked(self, camera, points):
        """Closest approach on the finite camera-to-sample segment in unit sphere space."""
        mask = np.zeros(len(points), dtype=bool)
        if not len(points) or not len(self.centers):
            return mask
        low = np.minimum(camera[:2], points[:,:2].min(axis=0))
        high = np.maximum(camera[:2], points[:,:2].max(axis=0))
        rays = points-camera
        for i in self.tree.query(box(*low, *high)):
            delta = (self.centers[i]-camera)/self.radii[i]
            directions = rays/self.radii[i]
            length2 = np.einsum("ij,ij->i", directions, directions)
            t = np.einsum("ij,j->i", directions, delta)/np.maximum(length2, 1e-12)
            nearest = np.clip(t, 0, 1)[:,None]*directions-delta
            mask |= np.einsum("ij,ij->i", nearest, nearest) <= 1
        return mask


def inventory(root, tiles):
    return Obstacles(item for tile in tiles
                     for item in read(root/tile["metadata"]["props"]["path"])["instances"])


class ClearView:
    """Apply the same sight lines to metric patches for openings and detector support."""
    def __init__(self, camera, obstacles):
        self.camera, self.obstacles, self.c = camera, obstacles, camera.c

    def project(self, points):
        uv, valid = self.camera.project(points)
        visible = valid.copy()
        visible[valid] = ~self.obstacles.blocked(self.c, points[valid])
        return uv, visible
