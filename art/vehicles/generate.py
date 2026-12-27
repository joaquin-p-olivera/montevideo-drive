"""Build the Prado sedan family in metres. Uses the repository coachwork surfaces and DejaVu Sans."""

import io
import json
import logging
import subprocess
from math import sin, cos, tau
from pathlib import Path
from struct import pack

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import fleet
import optics

ROOT = Path(__file__).parent


def chunk(kind, data, pad):
    data += pad * (-len(data) % 4)
    return pack("<I", len(data)) + kind + data


class Model:
    def __init__(self, lod):
        self.lod = lod
        self.parts = {}
        self.uv = []
        self.tyres = {}
        self.lenses = {"Lights": [], "Tail": []}
        self.sign_uv = []
        self.origins = {}

    def face(self, part, color, *points):
        vertices, indices = self.parts.setdefault(part, ([], []))
        p = np.array(points)
        normal = np.cross(p[1] - p[0], p[2] - p[0])
        normal = normal / np.linalg.norm(normal)
        rgb = (np.array(bytes_to_rgb(color)) / 255.0) ** 2.2
        start = len(vertices)
        vertices.extend([*v, *normal, *rgb] for v in points)
        for i in range(2, len(points)):
            indices.extend([start, start + i - 1, start + i])

    def strip(self, part, color, a, b):
        for x, y, u, v in zip(a, a[1:], b, b[1:]):
            self.face(part, color, x, y, v, u)

    def box(self, part, color, center, size, angle=0):
        x, y, z = center
        w, h, d = (v / 2 for v in size)
        # Bevel upholstery, housings and bumper inserts in the near mesh.
        if not self.lod and min(w, h, d) > (0.035 if part == "Paint" else 0.018):
            r = min(0.04, 0.62 * min(w, h, d))
            half = np.array([w, h, d])

            def vertex(q):
                core = np.clip(q, r - half, half - r)
                a, b, c = core + (q - core) * r / np.linalg.norm(q - core)
                return (
                    x + a,
                    y + b * cos(angle) - c * sin(angle),
                    z + b * sin(angle) + c * cos(angle),
                )

            for axis in range(3):
                u, v = (axis + 1) % 3, (axis + 2) % 3
                for side in [-1, 1]:

                    def steps(i):
                        a = half[i]
                        return [-a, r - a, a - r, a]

                    grid = [
                        [
                            vertex(np.roll([side * half[axis], i, j], axis))
                            for j in steps(v)
                        ]
                        for i in steps(u)
                    ]
                    for a, b in zip(grid, grid[1:]):
                        self.strip(part, color, a, b)
            return

        def loop(t):
            return [
                (
                    x + s,
                    y + u * cos(angle) - v * sin(angle),
                    z + u * sin(angle) + v * cos(angle),
                )
                for s, v in [(-w, -d), (w, -d), (w, d), (-w, d)]
                for u in [t]
            ]

        a, b = loop(-h), loop(h)
        self.face(part, color, *a)
        self.face(part, color, *b[::-1])
        self.strip(part, color, b + b[:1], a + a[:1])

    def save(self, path):
        blob = bytearray()
        views, access, nodes, meshes, materials = [], [], [], [], []

        def buffer(data, kind):
            blob.extend(bytes(-len(blob) % 4))
            views.append(
                dict(
                    buffer=0,
                    target=34963 if kind == "SCALAR" else 34962,
                    byteOffset=len(blob),
                    byteLength=data.nbytes,
                )
            )
            blob.extend(data.tobytes())
            info = dict(
                bufferView=len(views) - 1,
                componentType=5123 if kind == "SCALAR" else 5126,
                count=len(data),
                type=kind,
            )
            if kind == "VEC3":
                assert np.isfinite(data).all()
                info.update(
                    min=data.min(axis=0).tolist(), max=data.max(axis=0).tolist()
                )
            access.append(info)
            return len(access) - 1

        for name, (verts, idx) in self.parts.items():
            assert len(verts) < 65536
            data = np.array(verts, dtype="<f4")
            if name == "Cabin" and self.lod < 2:
                # Share shading across matching paint stations, preserving colour boundaries.
                _, groups = np.unique(
                    data[:, [0, 1, 2, 6, 7, 8]], axis=0, return_inverse=True
                )
                groups = groups.ravel()
                normals = np.zeros((len(data), 3))
                np.add.at(normals, groups, data[:, 3:6])
                sums = normals[groups]
                norms = np.linalg.norm(sums, axis=1)
                ok = norms > 0.01
                data[ok, 3:6] = sums[ok] / norms[ok, None]
            attr = {
                key: buffer(data[:, i : i + 3], "VEC3")
                for i, key in zip((0, 3, 6), ("POSITION", "NORMAL", "COLOR_0"))
            }
            metal, rough = {
                "Paint": (0.32, 0.245),
                "Glass": (0.51, 0.085),
                "Chrome": (0.72, 0.26),
                "Lights": (0.18, 0.18),
                "Tail": (0.22, 0.19),
                "Cabin": (0.01, 0.79),
            }.get(name, (0.12, 0.51))
            mat = dict(
                name=name,
                doubleSided=True,
                pbrMetallicRoughness=dict(metallicFactor=metal, roughnessFactor=rough),
            )
            if name.startswith(("Front", "Rear")):
                mat["pbrMetallicRoughness"].update(
                    metallicFactor=0.32, roughnessFactor=0.52
                )
            if name == "Dispatch":
                attr["TEXCOORD_0"] = buffer(np.array(self.sign_uv, dtype="<f4"), "VEC2")
                mat["pbrMetallicRoughness"].update(
                    baseColorTexture={"index": 0},
                    metallicFactor=0,
                    roughnessFactor=0.27,
                )
                mat["emissiveTexture"] = {"index": 0}
                mat["emissiveFactor"] = [0.69, 0.61, 0.52]
            if name in self.tyres:
                assert len(self.tyres[name]) == len(verts)
                attr["TEXCOORD_0"] = buffer(
                    np.array(self.tyres[name], dtype="<f4"), "VEC2"
                )
                mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}
            if name in self.lenses:
                coords = self.lenses[name]
                coords.extend([optics.WHITE] * (len(verts) - len(coords)))
                assert len(coords) == len(verts)
                attr["TEXCOORD_0"] = buffer(np.array(coords, dtype="<f4"), "VEC2")
                mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}
                mat["emissiveTexture"] = {"index": 0}
                mat["extensions"] = {
                    "KHR_materials_clearcoat": {
                        "clearcoatFactor": 0.86,
                        "clearcoatRoughnessFactor": 0.094,
                    }
                }
            if name == "Tail":
                mat["emissiveFactor"] = [0.235, 0.012, 0.009]
            if name == "Lights":
                mat["emissiveFactor"] = [0.065, 0.063, 0.059]
            if name == "Glass":
                mat["alphaMode"] = "BLEND"
                mat["pbrMetallicRoughness"]["baseColorFactor"] = [
                    0.025,
                    0.058,
                    0.11,
                    0.835,
                ]
                mat["doubleSided"] = False
                mat["extensions"] = {
                    "KHR_materials_clearcoat": {
                        "clearcoatFactor": 0.97,
                        "clearcoatRoughnessFactor": 0.065,
                    }
                }
            if name == "Paint":
                assert len(self.uv) == len(verts)
                attr["TEXCOORD_0"] = buffer(np.array(self.uv, dtype="<f4"), "VEC2")
                mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}
                mat["extensions"] = {
                    "KHR_materials_clearcoat": {
                        "clearcoatFactor": 0.86,
                        "clearcoatRoughnessFactor": 0.105,
                    }
                }
            materials.append(mat)
            primitive = dict(
                attributes=attr,
                indices=buffer(np.array(idx, dtype="<u2"), "SCALAR"),
                material=len(materials) - 1,
            )
            nodes.append(
                dict(
                    name=name,
                    mesh=len(meshes),
                    translation=self.origins.get(name, [0, 0, 0]),
                )
            )
            meshes.append(dict(name=name, primitives=[primitive]))
        blob.extend(bytes(-len(blob) % 4))
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(self.atlas)))
        blob.extend(self.atlas)
        doc = dict(
            extensionsUsed=["KHR_materials_clearcoat"],
            textures=[dict(source=0)],
            images=[dict(mimeType="image/png", bufferView=len(views) - 1)],
            asset=dict(
                version="2.0",
                generator="Montevideo Drive V3D",
                copyright=getattr(self, "credit", "MIT · Montevideo Drive"),
            ),
            scene=0,
            scenes=[dict(nodes=list(range(len(nodes))))],
            nodes=nodes,
            meshes=meshes,
            materials=materials,
            buffers=[dict(byteLength=len(blob))],
            bufferViews=views,
            accessors=access,
        )
        payload = chunk(
            b"JSON", json.dumps(doc, separators=(",", ":")).encode(), b" "
        ) + chunk(b"BIN\0", blob, b"\0")
        path.write_bytes(pack("<4sII", b"glTF", 2, len(payload) + 12) + payload)
        logging.info(
            "%s: %d B, %d triangles, %d primitives",
            path.name,
            path.stat().st_size,
            sum(len(i) // 3 for _, i in self.parts.values()),
            len(nodes),
        )


def bytes_to_rgb(color):
    return list(bytes.fromhex(color))


TRACK = 0.87 * (1 - 0.105 * (2.6 / 4.45) ** 10) - 0.132
BLACK = "191d22"
STEEL = "b6c1c8"


def cabin(m, taxi, lod):
    if lod == 0:
        m.box("Cabin", "27292b", (-1.185, 0.927, 0), (0.47, 0.041, 1.36))
        m.box("Cabin", "292a28", (-1.314, 0.981, 0), (0.104, 0.055, 0.246))
        m.box("Tail", "c43a2e", (-1.37, 0.984, 0), (0.011, 0.021, 0.192))
    for side in [-1, 1]:
        if lod < 2:
            m.box("Cabin", BLACK, (-0.02, 0.58, side * 0.703), (1.85, 0.536, 0.049))
        if lod < 2:
            m.box(
                "Cabin",
                "343336",
                (0.048, 0.828, side * 0.367),
                (0.163, 0.59, 0.494),
                0.18,
            )
            m.box(
                "Cabin",
                "68625d",
                (0.12, 0.86, side * 0.367),
                (0.106, 0.44, 0.348),
                0.18,
            )
            m.box("Cabin", "393739", (0.27, 0.556, side * 0.367), (0.47, 0.165, 0.494))
            m.box(
                "Cabin", "383638", (-0.015, 1.18, side * 0.367), (0.136, 0.177, 0.256)
            )
            m.box("Cabin", "403e3c", (-0.93, 1.041, side * 0.37), (0.118, 0.15, 0.267))
            m.box("Cabin", BLACK, (0.79, 0.899, side * 0.463), (0.103, 0.053, 0.198))
    m.box("Cabin", "413f3e", (-0.92, 0.79, 0), (0.16, 0.489, 1.31), 0.22)
    m.box("Cabin", "363435", (-0.669, 0.54, 0), (0.535, 0.15, 1.31))
    m.box("Cabin", "282a2c", (0.76, 0.843, 0), (0.36, 0.19, 1.362))
    if lod == 2:
        return
    m.box("Cabin", BLACK, (0.279, 1.254, 0), (0.043, 0.075, 0.218))
    m.box("Chrome", STEEL, (0.254, 1.254, 0), (0.009, 0.059, 0.195))
    m.box("Cabin", BLACK, (0.48, 0.661, 0), (0.66, 0.25, 0.202))
    m.box("Cabin", "82969c", (0.684, 0.879, 0), (0.022, 0.105, 0.166))

    def loop(rad):
        return [
            (0.548 - 0.057 * cos(a), 0.905 + rad * cos(a), -0.382 + rad * sin(a))
            for a in np.linspace(0, tau, 25)
        ]

    m.strip("Cabin", BLACK, loop(0.13), loop(0.153))
    m.box("Cabin", BLACK, (0.548, 0.905, -0.382), (0.057, 0.055, 0.293))
    if taxi:
        m.box("Cabin", "161819", (0.788, 1.005, 0), (0.091, 0.074, 0.17))
        m.box("Cabin", "e63d2f", (0.739, 1.005, 0), (0.005, 0.032, 0.107))


def livery(taxi, lod, *, imported=False):
    """One sRGB atlas. Upper half is split into left/right body panels."""
    size = 2048
    atlas = Image.new("RGB", (size, size), "white")
    draw = ImageDraw.Draw(atlas)
    font = "DejaVuSansCondensed-Bold.ttf"

    def label(x, y, text, h, color):
        draw.text(
            (x, y), text, font=ImageFont.truetype(font, h), fill=color, anchor="mm"
        )

    # Separate left and right UV islands keep lettering readable from both sides.
    for k in range(2):

        def xy(x, y):
            return (
                round(1024 + (2 * k - 1) * 460 * x),
                round(k * 512 + (1.045 - y) * 460),
            )

        def stroke(fn, start, end, width, color):
            draw.line(
                (
                    [xy(start, fn(start)), xy(end, fn(end))]
                    if taxi
                    else [xy(x, fn(x)) for x in np.linspace(start, end, 150)]
                ),
                fill=color,
                width=width,
            )

        rng = np.random.default_rng(92 + k)
        if taxi:
            ink = "#17191d"
            for shift, width, col in [
                (0, 91, "#231f19"),
                (0, 84, "#fca900"),
                (0.015, 66, "#ffc31c"),
            ]:
                stroke(lambda x: 0.650 - 0.038 * x + shift, -2.12, 2.12, width, col)
            # Raked stripe ends follow the outer lamp cut lines on the wing.
            for side in (-1, 1):
                draw.polygon(
                    [
                        xy(side * x, y)
                        for x, y in (
                            (1.655, 0.85),
                            (2.2, 0.85),
                            (2.2, 0.43),
                            (2.018, 0.43),
                        )
                    ],
                    fill="white",
                )
            label(*xy(0.412, 0.637), "TAXI", 69, "#13191c")
            label(*xy(-0.665, 0.674), "MONTEVIDEO", 32, "#141a20")
            label(*xy(0.401, 0.472), "STX  1057", 29, ink)
            label(*xy(-0.665, 0.51), "1057", 47, ink)
            for x0 in [-0.007, 0.745 if imported else 0.819]:
                for i in range(4):
                    for j in range(2):
                        if (i + j) % 2 == 0:
                            x = x0 + (i - 1.5) * 0.038
                            a, b = xy(x, 0.666 - 0.038 * x - 0.038 * j)
                            draw.rectangle((a - 9, b - 9, a + 9, b + 9), fill="#161719")
            for arch in [-1.3, 1.3]:
                for _ in range(1350):
                    angle = rng.uniform(0, 3.142)
                    r = 0.383 + rng.exponential(0.042)
                    draw.point(
                        xy(arch + cos(angle) * r, 0.31 + sin(angle) * r),
                        fill="#ad9c84",
                    )
        for joint in (
            [
                lambda y: -0.231 - 0.038 * ((y - 0.28) / 0.72) ** 3,
                lambda y: np.interp(y, [0.25, 0.72, 1], [-0.793, -1.117, -1.217]),
                lambda y: 0.888 - 0.146 * (y - 0.584) ** 2,
            ]
            if imported
            else [
                lambda y: -0.21 - 0.033 * (1 - y),
                lambda y: -1.256 + 0.42 * (1 - y),
                lambda y: 1.022 - 0.082 * (1 - y),
            ]
        ):
            for dx, col, w in [
                (0, "#34363a", 3 if imported else 4),
                (0.007, "#d6d5cf", 1),
            ]:
                draw.line(
                    [
                        xy(joint(y) + dx, y)
                        for y in np.linspace(
                            0.275 if imported else 0.222, 0.952 if imported else 1, 120
                        )
                    ],
                    fill=col,
                    width=w,
                )
        if not imported:
            stroke(lambda x: 0.223, -0.955, 1.035, 3, "#6b6b6b")
        rng = np.random.default_rng(57 + k)
        if k == 1 and not imported:
            # Fuel filler door above the passenger-side rear arch.
            cx, cy = xy(-1.502, 0.814)
            draw.ellipse(
                (cx - 33, cy - 33, cx + 33, cy + 33), outline="#47413a", width=3
            )
            draw.arc(
                (cx - 30, cy - 30, cx + 30, cy + 30),
                25,
                140,
                fill="#eecc8a" if taxi else "#e4e5ea",
                width=2,
            )
        for x, y in zip(rng.uniform(-1, 1, 1800), rng.exponential(0.038, 1800) + 0.20):
            draw.point(xy(x, y), fill="#a49782")
    draw.rectangle((64, 1100, 1088, 1340), fill="#eeeee3")
    # Local occlusion for the pressed shoulder, rocker and door-handle wells.
    # Keep the graphics in their original sRGB hue.
    sheet = np.asarray(atlas)[:1024].copy()
    for k in range(2):
        x = (np.arange(2048)[None, :] - 1024) / (460 * (2 * k - 1))
        y = 1.045 - np.arange(512)[:, None] / 460

        def falloff(distance, width):
            return np.exp(-np.square(distance / width))

        area = falloff(x, 1.84)
        shade = 1 - area * (
            0.16 * falloff(y - 0.775 + 0.055 * x, 0.035)
            + 0.177 * falloff(y - 0.346 + 0.024 * x, 0.062)
        )
        shade -= 0.30 * falloff(y - 0.171, 0.082)
        for cx in ((-0.913, -0.04) if imported else (-1.06, -0.05)):
            shade -= (
                0.29
                * falloff(x - cx, 0.067)
                * falloff(y - (0.815 if imported else 0.798) + 0.042 * x, 0.037)
            )
        arch = np.hypot(np.abs(x) - 1.3, y - 0.31)
        shade -= 0.285 * falloff(arch - 0.364, 0.02)
        shade -= 0.14 * falloff(x - 0.786, 0.12) * falloff(y - 0.89, 0.041)
        row = sheet[k * 512 : (k + 1) * 512]
        row[:] = np.clip(row * shade[:, :, None], 0, 255)
    atlas.paste(Image.fromarray(sheet))
    draw.rectangle((64, 1100, 1088, 1144), fill="#26558c")
    label(576, 1120, "URUGUAY", 38, "white")
    label(576, 1238, "STX 1057" if taxi else "SMD 2457", 185, "#131a21")
    draw.rounded_rectangle((64, 1460, 832, 1660), radius=36, fill="#ffcf45")
    label(448, 1550, "TAXI", 186, "#181b1c")
    if taxi:
        draw.rectangle((1100, 1030, 2047, 1580), fill="#efefea")
        draw.rectangle((1100, 1159, 2047, 1216), fill="#191a1b")
        draw.rectangle((1100, 1162, 2047, 1210), fill="#ffb619")
        label(1468, 1183, "TAXI", 40, "#171818")
        label(1680, 1183, "1057", 40, "#171818")
        draw.rectangle((64, 1460, 832, 1660), fill="#ffda64")
        label(448, 1552, "T A X I", 179, "#12171c")
        draw.rectangle((64, 1700, 832, 1900), fill="#190d0e")
        label(448, 1794, "LIBRE", 196, "#ff3928")
    if taxi:
        # Staggered tread blocks and moulded sidewall text. No external logos.
        draw.rectangle((23, 1913, 841, 2038), fill="#ccccca")
        for y in [1928, 1941, 1952, 1964]:
            draw.line((25, y, 840, y), fill="#555551", width=3)
        for u in range(22, 845, 10):
            draw.line(
                [(u, 1918), (u + 4, 1938), (u, 1957), (u + 5, 1979)],
                fill="#747474",
                width=2,
            )
            draw.line((u + 2, 1980, u + 5, 1986), fill="#797976", width=2)
        for cx in [147, 547]:
            label(cx, 2002, "195/65 R15", 15, "#f6f6f1")
            label(cx + 194, 2002, "RADIAL", 18, "#858586")
        for y in (1986, 2016, 2024):
            draw.line((26, y, 838, y), fill="#959594", width=2)
    optics.install(atlas)
    buf = io.BytesIO()
    atlas.resize((size >> lod, size >> lod), Image.Resampling.LANCZOS).save(
        buf, format="PNG"
    )
    return buf.getvalue()


def surface(m, name, vertices, indices):
    verts, idx = m.parts.setdefault(name, ([], []))
    idx.extend(len(verts) + int(i) for i in indices)
    verts.extend(vertices)


def body(m, streams, taxi):
    paint = np.array([0.84, 0.835, 0.79] if taxi else [0.028, 0.123, 0.19])
    assert sum(item["trunk"] for item in streams) == 1
    for item in streams:
        key = item["key"]
        data = np.array(item["vertices"])
        idx = item["indices"]
        if taxi and key == "wheel":
            continue
        if key == "wheel":
            data[:, 6:] *= 0.79
            for x in (-1.3, 1.3):
                for side in (-1, 1):
                    name = ("Front" if x > 0 else "Rear") + (
                        "Left" if side < 0 else "Right"
                    )
                    m.origins[name] = [x, 0.31, side * TRACK]
                    wheel = data.copy()
                    wheel[:, [2, 5]] *= side
                    surface(
                        m,
                        name,
                        wheel,
                        (
                            idx
                            if side > 0
                            else np.array(idx).reshape(-1, 3)[:, ::-1].ravel()
                        ),
                    )
            continue
        name = {
            "front": "Lights",
            "rear": "Tail",
            "glass": "Glass",
            "body": "Trim",
            "paint": "Paint",
            "plate": "Paint",
        }[key]
        x, y, z = data[:, :3].T
        if key == "paint":
            rear_panel = taxi and item["trunk"]
            if rear_panel:
                assert np.ptp(y) > 0.52
                paint_color = [0.89, 0.88, 0.85]
            else:
                paint_color = paint
            data[:, 6:] *= paint_color
            # Dirt gathers at the sill. Keep the belt and roof clear.
            data[:, 6:] *= (1 - 0.38 * np.exp(-np.maximum(y - 0.185, 0) / 0.09))[
                :, None
            ]
            if rear_panel:
                m.uv.extend(
                    [
                        ((1574 + 561 * c) / 2048, (1030 + 550 * (1.05 - b)) / 2048)
                        for a, b, c in data[:, :3]
                    ]
                )
            elif item["side"]:
                m.uv.extend(
                    [
                        (
                            (1024 + (1 if c > 0 else -1) * 460 * a) / 2048,
                            ((512 if c > 0 else 0) + (1.045 - b) * 460) / 2048,
                        )
                        for a, b, c in data[:, :3]
                    ]
                )
            else:
                m.uv.extend([optics.WHITE] * len(data))
        if key == "plate":
            # Back the flat plate frame against the curved bumper.
            m.box(
                "Trim",
                BLACK,
                (x.mean() - np.sign(x.mean()) * 0.046, y.mean(), 0),
                (0.074, 0.112, 0.438),
            )
            m.uv.extend(
                [
                    (
                        (576 - np.sign(a) * c * 2000 / 0.967) / 2048,
                        (1220 - (b - y.mean()) * 2000) / 2048,
                    )
                    for a, b, c in data[:, :3]
                ]
            )
        if key == "body" and data[0, 6] > 0.47 and data[0, 8] > 0.45:
            name = "Chrome"
        if name in m.lenses:
            m.lenses[name].extend(
                optics.coordinates(name, item["lens"])
                if "lens" in item
                else [optics.WHITE] * len(data)
            )
        surface(m, name, data, idx)


def sign(m, lod):
    # Broad trapezoidal lamp with gasket and a separate fare indicator.
    m.box("Trim", BLACK, (-0.112, 1.472, 0), (0.236, 0.032, 0.602))
    ends = []
    for s in [-1, 1]:
        pts = [
            (-0.112 + s * w, y, s * z)
            for w, y, z in [
                (0.112, 1.483, 0.291),
                (0.111, 1.5, 0.29),
                (0.077, 1.609, 0.244),
                (0.072, 1.624, 0.226),
                (0.071, 1.628, 0.215),
                (0.071, 1.628, -0.215),
                (0.072, 1.624, -0.226),
                (0.077, 1.609, -0.244),
                (0.111, 1.5, -0.29),
                (0.112, 1.483, -0.291),
            ]
        ]
        m.face("Dispatch", "ffffff", *pts)
        ends.append(pts)
    m.strip("Dispatch", "ffffff", ends[0], ends[1][::-1])
    m.sign_uv.extend([(93 / 2048, 1555 / 2048)] * len(m.parts["Dispatch"][0]))
    if lod == 2:
        return

    def panel(points, top):
        for u, v in [(0, 1), (0, 0), (1, 0), (1, 1)]:
            m.sign_uv.append(((64 + 768 * u) / 2048, (top + 200 * v) / 2048))
        m.face("Dispatch", "ffffff", *points)

    for s in [-1, 1]:
        panel(
            [
                (-0.112 + s * w, y, s * z)
                for w, y, z in [
                    (0.115, 1.496, 0.223),
                    (0.079, 1.616, 0.198),
                    (0.079, 1.616, -0.198),
                    (0.115, 1.496, -0.223),
                ]
            ],
            1460,
        )
    panel(
        [
            (0.804, 0.975, 0.538),
            (0.804, 1.044, 0.538),
            (0.804, 1.044, 0.272),
            (0.804, 0.975, 0.272),
        ],
        1700,
    )


def build(streams, taxi, lod):
    model = Model(lod)
    model.atlas = livery(taxi, lod)
    body(model, streams, taxi)
    cabin(model, taxi, lod)
    if taxi:
        fleet.wheels(model, TRACK)
        fleet.equipment(model)
        sign(model, lod)
    return model


def main():
    import argparse

    parser = argparse.ArgumentParser(
        description="Export the earlier procedural Prado study to another folder. Use elysee.py for production assets."
    )
    parser.add_argument("destination", type=Path)
    out = parser.parse_args().destination.resolve()
    if out == ROOT.resolve():
        parser.error("Choose a separate directory for the study")
    out.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(level=logging.INFO)
    for lod in range(3):
        streams = json.loads(
            subprocess.check_output(["node", ROOT / "coachwork.mjs", str(lod)])
        )
        for taxi in (False, True):
            model = build(streams, taxi, lod)
            model.save(out / f"{'taxi' if taxi else 'civil'}-{lod}.glb")


if __name__ == "__main__":
    main()
