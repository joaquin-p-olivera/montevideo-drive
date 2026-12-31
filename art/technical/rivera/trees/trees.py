"""Seeded street tree meshes, in metres. Run with Python 3.12 and Pillow."""

import json
import logging
import math
import random
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
LOG = logging.getLogger(__name__)
UP = np.array([0.0, 1.0, 0.0])


def textures():
    rng = random.Random(374)
    # Four branch sprays. Keep green under transparent pixels for filtered edges.
    atlas = Image.new("RGBA", (1024, 1024), (83, 115, 48, 0))
    for tile in range(4):
        img = Image.new("RGBA", (512, 512), (83, 115, 48, 0))
        pen = ImageDraw.Draw(img)
        for j in range(11):
            angle = (j - 5) * 0.178 + rng.uniform(-0.08, 0.08)
            length = rng.uniform(335, 472) * (1 - 0.23 * abs(angle))
            dx, dy = math.sin(angle), -math.cos(angle)
            end = (256 + dx * length, 498 + dy * length)
            pen.line([(256, 498), end], (103, 85, 46, 255), 4)
            for i in range(3, 14):
                t = i / 14
                side = 1 if (i + j) % 2 else -1
                ax = 256 + dx * length * t
                ay = 498 + dy * length * t
                a = angle + side * rng.uniform(0.48, 1.22)
                ux, uy = math.sin(a), -math.cos(a)
                size = rng.uniform(54, 90)
                pen.line(
                    [(ax, ay), (ax + size * ux, ay + size * uy)], (97, 111, 48, 255), 2
                )
                for k in range(5):
                    x = ax + ux * size * (k + 1) / 6
                    y = ay + uy * size * (k + 1) / 6
                    b = a + (-1 if k % 2 else 1) * rng.uniform(0.51, 1.12)
                    d = rng.uniform(24, 49)
                    w = d * (0.23 if tile < 2 else 0.32)
                    if not (d + 5 < x < 507 - d and d + 5 < y < 507 - d):
                        continue
                    s, c = math.sin(b), -math.cos(b)
                    tone = rng.uniform(0.66, 1.13) * (0.76 + 0.34 * t)
                    base = (129, 166, 73) if tile % 2 else (152, 177, 76)
                    for face in (-1, 1):
                        pts = [
                            (
                                x + d * s * l - w * c * h * face,
                                y + d * c * l + w * s * h * face,
                            )
                            for l, h in [
                                (0, 0),
                                (0.28, 0.87),
                                (0.58, 1),
                                (0.82, 0.56),
                                (1, 0),
                            ]
                        ]
                        pen.polygon(
                            pts,
                            tuple(int(v * tone * (1 + 0.1 * face)) for v in base)
                            + (255,),
                        )
        atlas.paste(img, (tile % 2 * 512, tile // 2 * 512))
    atlas.quantize(128, method=Image.Quantize.FASTOCTREE).save(ROOT / "sprays.png")
    noise = np.random.default_rng(374)

    def field(x, y):
        return np.asarray(
            Image.fromarray(noise.standard_normal((y, x), dtype="f")).resize((512, 512))
        )

    furrows = field(77, 9) + field(42, 5) * 0.55
    grain = (
        field(512, 512) * 8
        + field(19, 18) * 10
        + field(183, 31) * 11
        + np.clip(furrows, -1, 1) * 19
    )
    grain -= np.maximum(0, 1 - np.abs(furrows) * 5) * 37
    # Blend the opposite edges of the bark tile for repeating trunk UVs.
    for axis in (0, 1):
        tiled = np.roll(grain, 256, axis=axis)
        ramp = np.clip(np.minimum(np.arange(512), 511 - np.arange(512)) / 48, 0, 1)
        weight = ramp[:, None] if axis == 0 else ramp[None, :]
        grain = grain * weight + tiled * (1 - weight)
    bark = grain[:, :, None] + [112, 99, 81]
    Image.fromarray(bark.clip(0, 255).astype("B")).quantize(96).save(ROOT / "bark.png")


def unit(p):
    return p / np.linalg.norm(p)


def radial(a):
    return np.array([math.cos(a), 0, math.sin(a)])


class Surface:
    def __init__(self):
        self.vertices = []
        self.indices = []

    def tube(self, points, radii, sides):
        first = len(self.vertices)
        axis = unit(points[-1] - points[0])
        u = unit(np.cross(axis, [0, 0, 1] if abs(axis[2]) < 0.88 else [1, 0, 0]))
        # The trunk widens at the root, and street pruning stretches its
        # lower segments. Tile twice around the stem, once on thin limbs.
        repeats = 2 if radii[0] > 0.45 else 1
        period = 0.69 if repeats == 2 else 0.97
        distance = 0
        for i, (pos, radius) in enumerate(zip(points, radii, strict=True)):
            if i:
                distance += np.linalg.norm(pos - points[i - 1])
            tangent = unit(points[min(i + 1, len(points) - 1)] - points[max(0, i - 1)])
            v = unit(np.cross(tangent, u))
            u = np.cross(v, tangent)
            for j in range(sides + 1):
                angle = j * math.tau / sides
                n = u * math.cos(angle) + v * math.sin(angle)
                vertex = pos + radius * n * (1 + 0.075 * math.sin(5 * angle + i * 0.48))
                ao = 0.52 + 0.42 * min(1, pos[1] / 1.7)
                self.vertices.append(
                    (*vertex, *n, repeats * j / sides, distance / period, ao, ao, ao)
                )
                if i and j < sides:
                    a = first + (i - 1) * (sides + 1) + j
                    b = a + sides + 1
                    self.indices.extend((a, a + 1, b, b, a + 1, b + 1))

    def soil(self, seed, lod):
        """Slope a small soil lip into the grade within the existing root span."""
        sides = (24, 16, 10)[lod]
        first = len(self.vertices)
        for level, (radius, height, slope) in enumerate(
            (
                (0.27, 0.115, 0.2),
                (0.54, 0.085, 0.14),
                (0.68, 0.066, 0.36),
                (0.72, 0, 1.5),
            )
        ):
            for j in range(sides):
                a = math.tau * j / sides
                ray = radial(a)
                wave = math.sin(5 * a + seed) + 0.6 * math.sin(8 * a)
                xy = ray * radius * (0.94 + 0.036 * wave)
                h = height * (1 + 0.09 * wave)
                shade = (0.45 + 0.078 * wave) if level in (1, 2) else 0.27
                self.vertices.append(
                    (
                        *(xy + UP * h),
                        *unit(UP + ray * slope),
                        0.5 + xy[0],
                        0.5 + xy[2],
                        shade,
                        shade * 0.81,
                        shade * 0.67,
                    )
                )
                if level:
                    left = first + (level - 1) * sides + j
                    right = first + (level - 1) * sides + (j + 1) % sides
                    self.indices.extend(
                        (left, right, left + sides, right, right + sides, left + sides)
                    )

    def cut(self, origin, axis, reach, radius, lod):
        """Seal a shortened limb with a bark lip and inset weathered end grain."""
        axis = unit(axis)
        end = origin + axis * reach
        sides = (10, 6, 4)[lod]
        self.tube(
            [origin, end - axis * 0.09, end],
            [radius * 1.46, radius * 0.85, radius],
            sides,
        )
        rim = len(self.vertices) - sides - 1
        inner = len(self.vertices)
        for j in range(sides + 1):
            edge = np.array(self.vertices[rim + j][:3]) - end
            pos = end + edge * 0.77 - axis * 0.016
            self.vertices.append(
                (*pos, *axis, 0.5 + edge[0], 0.5 + edge[1], 0.76, 0.56, 0.39)
            )
        center = len(self.vertices)
        self.vertices.append((*(end - axis * 0.018), *axis, 0.5, 0.5, 1.0, 0.91, 0.78))
        for j in range(sides):
            a, b = rim + j, inner + j
            self.indices.extend((a, a + 1, b, b, a + 1, b + 1, b, b + 1, center))

    def spray(self, root, direction, width, tile, brightness):
        # The stem of each cutout begins at the actual branch tip.
        right = unit(np.cross(direction, UP)) * width * 0.5
        normal = unit(np.cross(right, direction))
        start = len(self.vertices)
        for x, y in [(0, 0), (1, 0), (1, 1), (0, 1)]:
            pos = root + (2 * x - 1) * right + y * direction
            n = unit(normal * 0.28 + UP * 0.78 + unit(direction) * 0.5)
            uv = (
                (tile % 2 + 0.012 + 0.976 * x) / 2,
                (tile // 2 + 0.988 - 0.976 * y) / 2,
            )
            shade = brightness * (0.63 + 0.37 * y)
            # Use a coherent hue per branch instead of independent leaf noise.
            light = 0.5 + 0.5 * math.sin(
                root[0] * 1.53 + root[1] * 0.78 - root[2] * 1.91
            )
            warm = tile < 2
            tint = (
                (0.54 + 0.46 * light, 0.76 + 0.24 * light, 0.86 - 0.27 * light)
                if warm
                else (0.43 + 0.39 * light, 0.72 + 0.26 * light, 0.99 - 0.18 * light)
            )
            self.vertices.append((*pos, *n, *uv, *(shade * k for k in tint)))
        self.indices.extend(start + i for i in [0, 1, 2, 0, 2, 3])


def tree(seed, tipa, lod):
    rng = random.Random(seed)
    wood, leaves = Surface(), Surface()

    def limb(points, radii, res):
        if lod == 0 and res[0] >= 7:
            # Round the load-bearing junctions without moving branch endpoints.
            path = [points[0]]
            widths = [radii[0]]
            for i in range(1, len(points) - 1):
                for j in (i - 1, i + 1):
                    path.append(points[i] * 0.84 + points[j] * 0.16)
                    widths.append(radii[i] * 0.84 + radii[j] * 0.16)
            points = [*path, points[-1]]
            radii = [*widths, radii[-1]]
        wood.tube(points, radii, res[lod])

    lean = rng.uniform(-0.24, 0.24)
    fork = np.array([lean, 2.85 if tipa else 2.52, 0.08])
    limb(
        [UP * 0, UP * 0.32, UP * 1.52 + radial(1) * 0.1, fork, fork + UP * 0.23],
        [0.52, 0.36, 0.293, 0.282, 0.14],
        (13, 9, 6),
    )
    for i in range(6):
        ray = radial(i * math.tau / 6 + 0.2)
        limb(
            [UP * 0.57 + ray * 0.14, UP * 0.135 + ray * 0.37, ray * 0.72 + UP * 0.026],
            [0.17, 0.15, 0.018],
            (6, 4, 3),
        )
        if lod == 0:
            # Buttress side roots follow the grain and return below grade.
            angle = i * math.tau / 6 + 0.2
            length = 0.63 + 0.08 * math.sin(seed + i)
            wood.tube(
                [
                    UP * 0.27 + ray * 0.26,
                    UP * 0.136 + radial(angle + 0.17) * 0.51,
                    radial(angle + 0.43) * length + UP * 0.006,
                ],
                [0.10, 0.067, 0.005],
                5,
            )
    wood.soil(seed, lod)
    # Keep the original random sequence and surveyed crown envelope in every tier.
    wood.cut(fork - UP * 0.56, radial(0.37 * seed) + UP * 0.51, 0.54, 0.108, lod)
    phase = rng.uniform(-0.22, 0.22)
    for side in (-1, 1):
        shoulder = fork + np.array([0.77 * side, 1.38 + side * 0.29, side * 0.38])
        mid = fork + np.array([0.31 * side - 0.11, 0.53, side * 0.17])
        limb(
            [fork - UP * 0.24, mid, shoulder, shoulder + UP * 0.19],
            [0.212, 0.192, 0.162, 0.076],
            (10, 7, 5),
        )
        wood.cut(
            shoulder - UP * 0.12,
            radial(side * 1.32 + phase) + UP * 0.66,
            0.43,
            0.094,
            lod,
        )
        for j in range(6):
            angle = (j - 2.5) * 0.535 + phase + (math.pi if side == -1 else 0)
            ray = radial(angle)
            high = j in (1, 4)
            reach = rng.uniform(1.2, 1.65) if high else rng.uniform(2.45, 3.26)
            height = rng.uniform(3.85, 4.38) if high else rng.uniform(1.55, 2.68)
            height += (0.8, 0.12, -0.64, 0.39, -0.2, -0.5)[j] * side
            if tipa:
                reach *= 1.14
            start = shoulder if high or j % 2 else mid * 0.33 + shoulder * 0.67
            end = start + ray * reach + UP * height
            elbow = (
                start
                + ray * reach * 0.61
                + UP * (height * 0.36)
                + radial(angle + 1.57) * rng.uniform(-0.21, 0.21)
            )
            limb(
                [start, elbow, (elbow + end) * 0.5 + UP * 0.22, end],
                [0.128, 0.094, 0.061, 0.035],
                (7, 5, 3),
            )
            for k in range(8):
                a = angle + k * 2.4
                r = radial(a)
                origin = end if k < 5 else (elbow + end) * 0.5 + UP * 0.22
                tip = origin + r * rng.uniform(0.42, 1.24) + UP * rng.uniform(0.08, 1.5)
                bend = origin * 0.45 + tip * 0.55 + r * 0.14
                if lod == 0:
                    limb([origin, bend, tip], [0.041, 0.028, 0.012], (5, 4, 3))
                else:
                    limb([origin, tip], [0.037, 0.012], (4, 4, 3))
                # Keep the original seven-candidate RNG stride across revisions.
                # Only the first five sprays are retained, identically in every LOD.
                for m in range(7):
                    az = a + m * 2.4
                    lift = rng.uniform(-0.81, 1.05)
                    length = rng.uniform(0.84, 1.49)
                    vector = unit(radial(az) + UP * lift) * length
                    bright = rng.uniform(0.83, 1.0) * min(1, 0.52 + tip[1] * 0.065)
                    tile = rng.randrange(2) + (2 if tipa else 0)
                    if m < 5:
                        leaves.spray(tip, vector, length, tile, bright)
    return wood, leaves, fork


def export(name, parts, scale):
    data = bytearray()
    views, acc, prims = [], [], []

    def add(a, kind):
        data.extend(bytes(-len(data) % 4))
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": a.nbytes})
        data.extend(a.tobytes())
        entry = {
            "bufferView": len(views) - 1,
            "componentType": 5123 if kind == "SCALAR" else 5126,
            "count": len(a),
            "type": kind,
        }
        if kind == "VEC3":
            entry.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        acc.append(entry)
        return len(acc) - 1

    for i, mesh in enumerate(parts):
        v = np.array(mesh.vertices, dtype="<f4")
        assert len(v) < 65536 and np.isfinite(v).all()
        v[:, :3] *= scale
        v[:, 3:6] /= scale
        v[:, 3:6] /= np.linalg.norm(v[:, 3:6], axis=1)[:, None]
        attrs = {
            "POSITION": add(v[:, :3], "VEC3"),
            "NORMAL": add(v[:, 3:6], "VEC3"),
            "TEXCOORD_0": add(v[:, 6:8], "VEC2"),
            "COLOR_0": add(v[:, 8:], "VEC3"),
        }
        prims.append(
            {
                "attributes": attrs,
                "indices": add(np.array(mesh.indices, dtype="<u2"), "SCALAR"),
                "material": i,
            }
        )
    materials = [
        {
            "name": n,
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": i},
                "metallicFactor": 0,
                "roughnessFactor": 0.86,
            },
        }
        for i, n in enumerate(("Bark", "Sprays"))
    ]
    materials[1].update(alphaMode="MASK", alphaCutoff=0.36, doubleSided=True)
    doc = {
        "asset": {"version": "2.0", "generator": "Rivera trees"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": name}],
        "meshes": [{"primitives": prims}],
        "buffers": [{"byteLength": len(data)}],
        "bufferViews": views,
        "accessors": acc,
        "images": [{"uri": n + ".png"} for n in ("bark", "sprays")],
        "textures": [{"source": i} for i in range(2)],
        "materials": materials,
    }
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    data.extend(bytes(-len(data) % 4))
    glb = (
        struct.pack(
            "<4sIII4s", b"glTF", 2, 28 + len(header) + len(data), len(header), b"JSON"
        )
        + header
        + struct.pack("<I4s", len(data), b"BIN\0")
        + data
    )
    (ROOT / f"{name}.glb").write_bytes(glb)
    LOG.info(
        "%s: %d triangles, %d bytes",
        name,
        sum(len(m.indices) for m in parts) // 3,
        len(glb),
    )


def main():
    logging.basicConfig(level=logging.INFO)
    textures()
    inventory = json.loads(
        (ROOT.parents[3] / "web/public/assets/props.json").read_text()
    )["trees"]
    for seed in [273, 297, 172]:
        _, _, _, height, radius, species = inventory[seed]
        assert species == ("Tipa" if seed == 172 else "Fresno americano")
        levels = [tree(seed, seed == 172, lod) for lod in range(3)]
        points = np.vstack(
            [np.array(leaves.vertices)[:, :3] for _, leaves, _ in levels]
        )
        r = radius / np.linalg.norm(points[:, [0, 2]], axis=1).max()
        scale = np.array([r, height / points[:, 1].max(), r])
        for lod, (wood, leaves, fork) in enumerate(levels):
            assert leaves.vertices == levels[0][1].vertices
            assert np.array_equal(fork, levels[0][2])
            crown = np.asarray(leaves.vertices)[:, :3] * scale
            assert np.isclose(crown[:, 1].max(), height)
            assert np.isclose(np.linalg.norm(crown[:, [0, 2]], axis=1).max(), radius)
            export(f"tree-{seed}-{lod}", (wood, leaves), scale)
        LOG.info("fork %s", fork * scale)


if __name__ == "__main__":
    main()
