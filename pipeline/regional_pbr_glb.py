"""Pack sector-local facade quads into glTF 2.0 with embedded repeating PBR maps."""
from collections import defaultdict
from functools import lru_cache
from io import BytesIO
import struct

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from regional_world import encoded, require

PERIOD = 1.0  # metres per UV repeat
ROUGHNESS = {"brick": .82, "plaster": .78, "concrete": .86, "metal": .38, "glass": .14, "wood": .59}


@lru_cache(maxsize=None)
def textures(material, aged=False):
    """Generate seamless noise, running bond and grain in a one-metre square."""
    size = 256
    rng = np.random.default_rng(5382)
    y, x = np.indices((size, size))
    grain = rng.standard_normal(x.shape)
    cloud = gaussian_filter(grain, 10, mode="wrap")
    cloud /= cloud.std()
    joint = np.zeros_like(cloud)
    detail = .024*grain + .018*cloud
    depth_mm = .23*grain
    if material == "brick":
        row = y//16
        col = (x + row*32) % size
        joint = ((y % 16 < 2) | (col % 64 < 2)).astype(float)
        joint = gaussian_filter(joint, .6, mode="wrap")
        detail += rng.uniform(-.09, .05, (16, 4))[row, col//64] - .21*joint
        depth_mm -= 3.5*joint
    elif material == "concrete":
        detail += .04*cloud
        depth_mm += .8*cloud
    elif material == "wood":
        streaks = gaussian_filter(grain, (17, .9), mode="wrap")
        detail += .7*streaks
        depth_mm += 1.5*streaks
    elif material in ("glass", "metal"):
        detail *= .1
        depth_mm *= .02
    # Periodic fine-scale flaking and vertical wash, shared by near masonry.
    erosion = np.zeros_like(cloud)
    if aged and material in ("plaster","brick","concrete"):
        streaks = gaussian_filter(grain, (17,1.5), mode="wrap")
        streaks /= streaks.std()
        erosion = np.clip((cloud+.58*grain+.38*streaks-1.77)*1.7, 0, 1)
        detail -= .095*erosion + .019*np.maximum(0,streaks)
        depth_mm -= .78*erosion
    base = np.repeat((.955+detail)[..., None], 3, axis=2)
    base[:,:,2] -= .035*erosion
    def slope(axis):
        return (np.roll(depth_mm, 1, axis)-np.roll(depth_mm, -1, axis))*size/(2000*PERIOD)
    normal = np.stack([slope(1), slope(0), np.ones_like(cloud)], axis=2)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    orm = np.stack([1-.28*joint-.13*erosion, ROUGHNESS[material]-.45*detail+.035*erosion,
                    np.full_like(cloud, .9 if material == "metal" else 0)], axis=2)
    def png(pixels):
        out = BytesIO()
        Image.fromarray(np.rint(np.clip(pixels, 0, 1)*255).astype(np.uint8)).save(out, "PNG")
        return out.getvalue()
    return png(base), png(.5+.5*normal), png(orm)


class Sector:
    """All quads for a wall are submitted together. One indexed primitive per material."""
    def __init__(self):
        self.groups = defaultdict(list)
        self.aged = False

    def quad(self, wall, material, color, origin, right, up, uv):
        if self.aged and np.shape(color) == (3,):
            color = [color]*4
        self.groups[material].append((wall, color, origin, right, up, uv))

    def pack(self, compact=False):
        blob = bytearray()
        primitives = []
        ranges = defaultdict(list)
        doc = {"asset": {"version": "2.0", "generator": "Montevideo Drive regional-pbr/1"},
               "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
               "meshes": [{"primitives": primitives}], "materials": [], "accessors": [],
               "bufferViews": [], "images": [], "textures": [],
               "samplers": [{"wrapS": 10497, "wrapT": 10497, "minFilter": 9987, "magFilter": 9729}]}

        def store(data, **extra):
            doc["bufferViews"].append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), **extra})
            blob.extend(data)
            blob.extend(bytes(-len(blob) % 4))
            return len(doc["bufferViews"])-1

        def attribute(values, position=False, indices=False, color=False):
            # Core glTF attributes. No quantization extensions or custom shaders.
            component = 5126
            if indices:
                component = 5123 if compact and np.max(values) < 65535 else 5125
            if color and compact:
                # VEC4 keeps the vertex stride aligned to four bytes.
                values = np.column_stack([np.rint(np.clip(values, 0, 1)*255), np.full(len(values), 255)])
                component = 5121
            array = np.asarray(values, dtype={5121:"u1", 5123:"<u2", 5125:"<u4", 5126:"<f4"}[component])
            require(np.isfinite(array).all(), "Invalid GLB data")
            bounds = {"min": array.min(0).tolist(), "max": array.max(0).tolist()} if position else {}
            doc["accessors"].append({"bufferView": store(array.tobytes(), target=34963 if indices else 34962),
                                     "type": "SCALAR" if indices else f"VEC{array.shape[1]}",
                                     "componentType": component, "count": len(array), **bounds,
                                     **({"normalized": True} if component == 5121 else {})})
            return len(doc["accessors"])-1

        def texture(data):
            doc["images"].append({"bufferView": store(data), "mimeType": "image/png"})
            doc["textures"].append({"sampler": 0, "source": len(doc["images"])-1})
            return {"index": len(doc["textures"])-1}

        total = 0
        for number, (material, items) in enumerate(sorted(self.groups.items())):
            base, normal, orm = map(texture, textures(material, self.aged))
            doc["materials"].append({"name": material, "normalTexture": normal, "occlusionTexture": orm,
                                     "pbrMetallicRoughness": {"baseColorTexture": base, "metallicRoughnessTexture": orm}})
            ids, color, p, r, u, uv = zip(*items)
            for i, wid in enumerate(ids):
                if not i or ids[i-1] != wid:
                    ranges[wid].append({"primitive": number, "firstTriangle": 2*i, "count": 0})
                ranges[wid][-1]["count"] += 2
            p, r, u, uv, color = map(np.asarray, (p, r, u, uv, color))
            w = np.linalg.norm(r, axis=1, keepdims=True)
            h = np.linalg.norm(u, axis=1, keepdims=True)
            require(w.min() > 0 and h.min() > 0, "Empty quad")
            tangent = r/w
            normals = np.cross(tangent, u/h)
            linear = np.where(color <= .04045, color/12.92, ((color+.055)/1.055)**2.4)
            corners = np.array([[0,0], [1,0], [1,1], [0,1]])
            st = uv[:, None] + corners*np.column_stack([w, -h])[:, None]
            attrs = {
                "POSITION": attribute(np.stack([p, p+r, p+r+u, p+u], axis=1).reshape(-1, 3), True),
                "NORMAL": attribute(normals.repeat(4, axis=0)),
                "TANGENT": attribute(np.column_stack([tangent, -np.ones(len(p))]).repeat(4, axis=0)),
                "COLOR_0": attribute(linear.reshape(-1,3) if self.aged else linear.repeat(4, axis=0), color=True),
                "TEXCOORD_0": attribute(st.reshape(-1, 2)/PERIOD)}
            indices = (4*np.arange(len(p))[:, None] + [0,1,2,0,2,3]).ravel()
            primitives.append({"attributes": attrs, "indices": attribute(indices, indices=True), "material": number})
            total += 2*len(p)
        require(total, "No faces in sector")
        doc["buffers"] = [{"byteLength": len(blob)}]
        header = encoded(doc)
        header += b" " * (-len(header) % 4)
        glb = (struct.pack("<4sIII4s", b"glTF", 2, 28+len(header)+len(blob), len(header), b"JSON")
               + header + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
        return glb, {"triangles": total, "primitives": len(primitives), "bytes": len(glb)}, ranges
