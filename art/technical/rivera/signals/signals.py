"""Rivera group 34. Geometry dimensions follow web/src/traffic.js."""

import json
import logging
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
LOGGER = logging.getLogger(__name__)
NAMES = ("Body", "Red", "Yellow", "Green")
# Atlas rows: hoods, lower sleeves, case fronts, common details.
STEEL, BLACK, POST, LENS = 12, 13, 14, 15
YELLOW = (214, 151, 67)
GREEN = (51, 113, 58)


def textures():
    rng = np.random.default_rng(381)
    color = Image.new("RGB", (1024, 1024))
    surface = color.copy()
    y, x = np.mgrid[:256, :256] / 255
    for tile in range(16):
        row = tile // 4
        base = (
            [YELLOW, GREEN, YELLOW][row]
            if row < 3
            else [(155, 151, 138), (32, 33, 29), (43, 47, 51), (255, 255, 255)][
                tile - 12
            ]
        )
        rgb = np.full((256, 256, 3), base, dtype=float)
        metal = np.full(x.shape, 175 if tile in (STEEL, POST) else 5)
        rough = np.full(x.shape, 98 if tile == STEEL else 163)
        grain = rng.normal(size=x.shape)
        if row < 3:
            # Wear grows in islands near the leading edge, collar and case fasteners.
            field = np.array(
                Image.fromarray(rng.standard_normal((45, 37), dtype="f")).resize(
                    (256, 256)
                )
            )
            edge = (
                np.abs(y - 0.975)
                if row == 0
                else np.minimum(abs(y - 0.976), abs(y - 0.024))
            )
            if row == 2:
                edge = np.minimum(edge, np.minimum(abs(x - 0.025), abs(x - 0.975)))
                for u in (0.087, 0.913):
                    for v in (0.06, 0.94):
                        spot = np.hypot((x - u) * 0.34, y - v)
                        edge = np.minimum(edge, spot)
                        rgb -= np.exp(-spot[:, :, None] * 60) * 36
                        rgb -= (
                            np.exp(-abs(x - u) * 125 - np.maximum(y - v, 0) * 30)[
                                :, :, None
                            ]
                            * (y >= v)[:, :, None]
                            * 35
                        )
            patches = np.array(
                Image.fromarray(rng.standard_normal((8, 9), dtype="f")).resize(
                    (256, 256)
                )
            )
            depth = (
                field * 0.36
                + grain * 0.15
                + patches * 0.47
                + 0.81
                - edge * (28 if row == 0 else 110)
            )
            if row == 0:
                depth += 0.24
            rust = depth > 0.93
            chip = depth > 1.25
            rgb[rust] = [112, 62, 34]
            rgb[chip] = [177, 171, 163]
            rough[rust] = 217
            rough[chip] = 102
            metal[chip] = 159
            rgb += field[:, :, None] * 2
        rgb += grain[:, :, None] * 1.5
        if tile == LENS:
            # A neutral diffuser pattern lets PE drive the three colours independently.
            r = np.hypot((x * 26) % 1 - 0.5, (y * 26) % 1 - 0.5)
            rgb[:] = (177 + 76 * np.exp(-(r**2) * 9))[:, :, None]
        mr = np.stack([x * 0, rough, metal], axis=2)
        for img, values in [(color, rgb), (surface, mr)]:
            img.paste(
                Image.fromarray(values.clip(0, 255).astype("B")),
                (tile % 4 * 256, tile // 4 * 256),
            )
    for img, name in [(color, "paint"), (surface, "surface")]:
        img.quantize(128, dither=Image.Dither.NONE).save(ROOT / f"{name}.png")


class Signal:
    def __init__(self):
        self.vertices = []
        self.groups = [[] for _ in NAMES]

    def face(self, tile, positions, uv, group=0):
        start = len(self.vertices)
        p = np.asarray(positions)
        normal = np.cross(p[1] - p[0], p[2] - p[0])
        normal /= np.linalg.norm(normal)
        for point, (u, v) in zip(p, uv, strict=True):
            self.vertices.append(
                (
                    *point,
                    *normal,
                    (tile % 4 * 256 + 6 + 244 * u) / 1024,
                    (tile // 4 * 256 + 6 + 244 * v) / 1024,
                )
            )
        for i in range(1, len(p) - 1):
            self.groups[group].extend((start, start + i, start + i + 1))

    def strip(self, tile, ring1, ring2):
        n = len(ring1) - 1
        for i in range(n):
            self.face(
                tile,
                [ring1[i], ring1[i + 1], ring2[i + 1], ring2[i]],
                [(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)],
            )

    def post(self, tile, bottom, top, r0, r1, n):
        def ring(y, r):
            return [
                (r * math.sin(a), y, r * math.cos(a))
                for a in np.linspace(0, math.tau, n + 1)
            ]

        self.strip(tile, ring(bottom, r0), ring(top, r1))

    def disk(self, tile, x, y, z, r, n, group=0):
        points = [
            (math.cos(a), math.sin(a))
            for a in np.linspace(0, math.tau, n, endpoint=False)
        ]
        self.face(
            tile,
            [(x + r * c, y + r * s, z) for c, s in points],
            [(0.5 + 0.5 * c, 0.5 - 0.5 * s) for c, s in points],
            group,
        )

    def tube(self, tile, x, y, back, z, r, n):
        self.strip(tile, arc(x, y, r, back, n), arc(x, y, r, z, n))
        self.disk(tile, x, y, z, r, n)

    def case(self, tile, lod):
        # Rounded rectangle, 320 x 940 x 260 mm. Centre 230 mm in front of the pole.
        points = []
        for i, (x, y) in enumerate(
            [(0.137, 0.447), (-0.137, 0.447), (-0.137, -0.447), (0.137, -0.447)]
        ):
            for a in np.linspace(
                i * math.pi / 2, (i + 1) * math.pi / 2, (5, 3, 2)[lod]
            ):
                points.append((x + 0.023 * math.cos(a), y + 0.023 * math.sin(a)))
        front = [(x, y + 3.05, 0.36) for x, y in points]
        back = [(x, y + 3.05, 0.10) for x, y in points]
        uv = [(0.5 + x / 0.32, 0.5 - y / 0.94) for x, y in points]
        self.face(tile, front, uv)
        self.face(tile, back[::-1], uv[::-1])
        # Project the shell sides in metres. A narrow joint separates the removable face.
        layers = (
            [(0.10, 0.36, tile)]
            if lod == 2
            else [(0.10, 0.332, tile), (0.332, 0.336, BLACK), (0.336, 0.36, tile)]
        )
        for z0, z1, finish in layers:
            for (x, y), (xx, yy) in zip(points, points[1:] + points[:1], strict=True):
                quad = [
                    (x, y + 3.05, z0),
                    (xx, yy + 3.05, z0),
                    (xx, yy + 3.05, z1),
                    (x, y + 3.05, z1),
                ]
                if abs(xx - x) > abs(yy - y):
                    coords = [
                        (0.5 + px / 0.32, (pz - 0.10) / 0.26) for px, _, pz in quad
                    ]
                else:
                    coords = [
                        ((pz - 0.10) / 0.26, 0.5 - (py - 3.05) / 0.94)
                        for _, py, pz in quad
                    ]
                self.face(finish, quad, coords)

    def save(self, name):
        vertices = np.array(self.vertices, dtype="<f4")
        assert np.isfinite(vertices).all() and len(vertices) < 65536
        data = bytearray(vertices.tobytes())
        views = [
            {
                "buffer": 0,
                "byteOffset": 0,
                "byteLength": len(data),
                "byteStride": 32,
                "target": 34962,
            }
        ]
        access = []
        for offset, kind in [(0, "VEC3"), (12, "VEC3"), (24, "VEC2")]:
            access.append(
                {
                    "bufferView": 0,
                    "byteOffset": offset,
                    "componentType": 5126,
                    "type": kind,
                    "count": len(vertices),
                }
            )
        access[0].update(
            min=vertices[:, :3].min(0).tolist(), max=vertices[:, :3].max(0).tolist()
        )
        prims = []
        for i, indices in enumerate(self.groups):
            data.extend(bytes(-len(data) % 4))
            views.append(
                {
                    "buffer": 0,
                    "byteOffset": len(data),
                    "byteLength": len(indices) * 2,
                    "target": 34963,
                }
            )
            data.extend(np.array(indices, dtype="<u2").tobytes())
            access.append(
                {
                    "bufferView": len(views) - 1,
                    "componentType": 5123,
                    "count": len(indices),
                    "type": "SCALAR",
                }
            )
            prims.append(
                {
                    "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
                    "indices": len(access) - 1,
                    "material": i,
                }
            )
        pbr = {
            "baseColorTexture": {"index": 0},
            "metallicRoughnessTexture": {"index": 1},
        }
        materials = [{"name": "Body", "pbrMetallicRoughness": pbr}]
        for lamp in NAMES[1:]:
            materials.append(
                {
                    "name": lamp,
                    "extensions": {"KHR_materials_unlit": {}},
                    "pbrMetallicRoughness": {
                        "baseColorTexture": {"index": 0},
                        "baseColorFactor": [0.012, 0.018, 0.016, 1],
                    },
                }
            )
        doc = {
            "asset": {"version": "2.0", "generator": "Rivera signals"},
            "extensionsUsed": ["KHR_materials_unlit"],
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"mesh": 0, "name": name}],
            "meshes": [{"primitives": prims}],
            "buffers": [{"byteLength": len(data)}],
            "bufferViews": views,
            "accessors": access,
            "images": [{"uri": n + ".png"} for n in ("paint", "surface")],
            "textures": [{"source": i} for i in range(2)],
            "materials": materials,
        }
        header = json.dumps(doc, separators=(",", ":")).encode()
        header += b" " * (-len(header) % 4)
        data.extend(bytes(-len(data) % 4))
        glb = (
            struct.pack(
                "<4sIII4s",
                b"glTF",
                2,
                28 + len(header) + len(data),
                len(header),
                b"JSON",
            )
            + header
            + struct.pack("<I4s", len(data), b"BIN\0")
            + data
        )
        (ROOT / f"{name}.glb").write_bytes(glb)
        LOGGER.info(
            "%s %d triangles %d bytes", name, sum(map(len, self.groups)) // 3, len(glb)
        )


def arc(x, y, r, z, n, span=math.tau):
    return [
        (x + r * math.cos(a), y + r * math.sin(a), z)
        for a in np.linspace(0, span, n + 1)
    ]


def build(variant, lod):
    signal = Signal()
    n = (32, 20, 12)[lod]
    # The repeater sits in front of the mast. The upper head and arm stay with PE.
    signal.post(POST, 2.45, 5.8, 0.09 - 0.02 * 2.45 / 5.8, 0.07, n // 2)
    signal.post(4 + variant, 0, 2.45, 0.098, 0.091, n)
    signal.post(STEEL, 2.44, 2.45, 0.092, 0.079, n)
    signal.post(POST, 5.794, 5.8, 0.07, 0.0001, n // 2)
    signal.case(8 + variant, lod)
    for y in (2.68, 3.42):
        signal.post(POST, y - 0.032, y + 0.032, 0.09, 0.09, n // 2)
        signal.tube(POST, 0, y, 0.071, 0.108, 0.042, n // 2)
        if lod == 0:
            for s in (-1, 1):
                signal.tube(STEEL, s * 0.074, y, 0.024, 0.062, 0.012, 6)
    if lod < 2:
        for y in (0.07, 2.39):
            for s in (-1, 1):
                signal.tube(STEEL, s * 0.046, y, 0.072, 0.091, 0.011, 6)
        for x in (-0.132, 0.132):
            for y in (2.635, 3.465):
                signal.tube(STEEL, x, y, 0.359, 0.364, 0.012, 8)
                signal.tube(POST, x, y, 0.364, 0.369, 0.008, 6)
    for i, y in enumerate((3.35, 3.05, 2.75)):
        # Continuous black gasket and a curved, open-bottom visor.
        outer = arc(0, y, 0.133, 0.37, n)
        inner = arc(0, y, 0.099, 0.37, n)
        signal.strip(BLACK, arc(0, y, 0.133, 0.36, n), outer)
        signal.strip(BLACK, outer, inner)
        signal.strip(BLACK, inner, arc(0, y, 0.099, 0.3749, n))
        signal.disk(LENS, 0, y, 0.375, 0.1, n, i + 1)
        key = (variant + i) % 4
        rim = arc(0, y, 0.129, 0.52, n // 2, math.pi)
        back = arc(0, y, 0.129, 0.36, n // 2, math.pi)
        underside = arc(0, y, 0.123, 0.52, n // 2, math.pi)
        signal.strip(key, back, rim)
        signal.strip(BLACK, underside, arc(0, y, 0.123, 0.36, n // 2, math.pi))
        # Keep the worn edge continuous across the return.
        for j in range(n // 2):
            u, v = 2 * j / n, 2 * (j + 1) / n
            signal.face(
                key,
                [rim[j], rim[j + 1], underside[j + 1], underside[j]],
                [(u, 1), (v, 1), (v, 0.969), (u, 0.969)],
            )
        for k in [0, -1]:
            p = [back[k], rim[k], underside[k], (underside[k][0], y, 0.36)]
            signal.face(key, p if k == 0 else p[::-1], [(0, 0), (0, 1), (1, 1), (1, 0)])
        if lod == 0:
            for x in (-0.142, 0.142):
                signal.tube(POST, x, y + 0.014, 0.36, 0.367, 0.009, 8)
                signal.tube(STEEL, x, y + 0.014, 0.367, 0.372, 0.006, 6)
    signal.save(f"signal-{variant}-{lod}")


def main():
    logging.basicConfig(level=logging.INFO)
    textures()
    for variant in range(3):
        for lod in range(3):
            build(variant, lod)


if __name__ == "__main__":
    main()
