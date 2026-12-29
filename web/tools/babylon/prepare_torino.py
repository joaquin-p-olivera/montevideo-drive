"""Convert FrankFkN's pinned Torino to the local +X forward, +Y up body rig.

Run with the original GLB, output file and a local meshoptimizer 0.24.0
installation, as documented in public/models/buceo/torino.md.
"""

import argparse, gzip, hashlib, io, json, struct, subprocess
from collections import defaultdict
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.ndimage import find_objects
from PIL import Image, ImageDraw, ImageFont

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
b = args.source.read_bytes()
if (
    hashlib.sha256(b).hexdigest()
    != "e28b47541e54aea09d11ab5ad14b03c348ebdd22b15cf390e8769d370b1d0596"
):
    raise ValueError(
        "Expected original VW17-230 GLB. The material indices and door measurements depend on this version."
    )
n = struct.unpack_from("<I", b, 12)[0]
g = json.loads(b[20 : 20 + n])
data = b[28 + n :]


def view(i):
    v = g["bufferViews"][i]
    s = v.get("byteOffset", 0)
    return data[s : s + v["byteLength"]]


def attr(i):
    a = g["accessors"][i]
    return np.frombuffer(
        view(a["bufferView"]),
        {5126: "f", 5123: "H", 5125: "I"}[a["componentType"]],
        count=a["count"] * {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]],
        offset=a.get("byteOffset", 0),
    ).reshape(a["count"], -1)


def read(i):
    p = g["meshes"][i]["primitives"][0]
    a = p["attributes"]
    return (
        attr(a["POSITION"]),
        attr(p["indices"]).reshape(-1, 3),
        attr(a["NORMAL"]),
        attr(a["TEXCOORD_0"]) if "TEXCOORD_0" in a else None,
    )


def tex(i):
    m = g["materials"][i]["pbrMetallicRoughness"]
    t = m.get("baseColorTexture")
    if t:
        return Image.open(
            io.BytesIO(
                view(g["images"][g["textures"][t["index"]]["source"]]["bufferView"])
            )
        )


def components(i):
    p, f, no, u = read(i)
    _, ids = np.unique(np.round(p, 4), axis=0, return_inverse=True)
    ids = ids.ravel()
    a = ids[f].ravel()
    c = coo_matrix(
        (np.ones(len(a)), (a, ids[np.roll(f, 1, 1)].ravel())),
        shape=(ids.max() + 1,) * 2,
    )
    labels = connected_components(c, directed=False)[1][a.reshape(-1, 3)[:, 0]]

    order = np.argsort(labels)
    for r in find_objects(labels[order] + 1):
        if r:
            ix = order[r[0]]
            v = p[f[ix].ravel()]
            yield ix, v.min(0), v.max(0)


atlas = Image.new("RGB", (2048, 2048), "#191d23")
scale = 2048 / 960
# CUTCSA fleet sheet in the source UV space, bottom up
skin = Image.new("RGB", (2048, 1024), "#e1e3e3")
d = ImageDraw.Draw(skin)
navy = "#112447"
red = "#cc1427"
ink = "#172644"


def box(x, y, w, h, c):
    d.rectangle([round(q * scale) for q in (x, y, x + w, y + h)], fill=c)


def label(x, y, t, size, c=ink):
    f = ImageFont.truetype("DejaVuSans-Bold.ttf", round(size * scale))
    a = Image.new("RGBA", (int(scale * size * len(t)), int(2 * size * scale)))
    ImageDraw.Draw(a).text((a.width / 2, a.height / 2), t, font=f, anchor="mm", fill=c)
    a = a.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    skin.paste(a, (int(x * scale - a.width / 2), int(y * scale - a.height / 2)), a)


for y, x in [(0, 362), (164, 768)]:
    box(205, y, 680, 35, navy)
    box(205, y + 35, 680, 0.9, "#b1b7bf")
    box(205, y + 78, 680, 5, red)
    if y == 0:
        box(x - 13, y + 76, 26, 9, "#e1e3e3")

    for j in [298, 425, 535, 645, 775]:
        box(j, y + 2, 0.6, 72, "#999c9d")
        box(j + 1, y + 2, 0.5, 72, "#fff")
        box(j + 6, y + 21, 6, 2, "#c1c5bc")
    for j in [222, 481, 700, 797]:
        box(j, y + 26, 5, 2, "#ec8c14")
    box(205, y + 151, 678, 2, "#7f8589")
    box(205, y + 154, 678, 1, "#ffffff")
for x in [302, 813]:
    box(x, 168, 66, 132, "#eeeeed")
    box(x, 168, 66, 6, navy)
# Front and rear sweeps
box(0, 0, 204, 41, navy)
box(0, 235, 204, 28, navy)
box(0, 306, 204, 5, red)
box(0, 323, 204, 118, "#172132")
box(6, 82, 191, 147, "#111720")
for j in range(4):
    box(61, 277 + 4 * j, 83, 2, "#545d65")
label(44, 295, "027", 9)
for a in range(204):
    y = 53 + 29 * (max(0, abs(a - 102) - 33) / 69) ** 1.28
    box(a, y, 1, 3.5, red)


box(73, 10, 58, 15, "#101928")
box(78, 12, 48, 11, "#165478")
label(102, 17, "STP 0027", 6, "#fdde82")
box(870, 408, 90, 72, "#eceeed")
# Solid swatches for aperture reveals, rubber and aluminium sliders.
box(710, 417, 25, 25, "#14191d")
box(740, 417, 25, 25, "#555a60")
atlas.paste(skin)
tiles = {31: (0, 0, 2048, 1024)}
ids = [
    i
    for i in range(47)
    if i not in (0, 1, 2, 3, 4, 8, 16, 19, 29, 31, 32, 36, 37, 38, 39, 40, 41)
]
for j, i in enumerate(ids):
    x = j % 8 * 256
    y = 1024 + j // 8 * 256
    a = tex(i).convert("RGB").resize((252, 252))
    if (x, y) == (768, 1792):
        # Both the horn pad and the separate raised medallion have UVs here.
        pad = ImageDraw.Draw(a)
        for cx, cy, radius in [(128, 118, 14), (127, 188, 26)]:
            for r in range(radius, 0, -1):
                shade = 29 if r == radius else 69 if r == radius - 1 else 48 + 9 * r // radius
                pad.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(shade, shade + 1, shade + 2))
    atlas.paste(a, (x + 2, y + 2))
    tiles[i] = (x + 2, y + 2, 252, 252)
print("tiles", len(ids))
atlas_bytes = io.BytesIO()
atlas.save(atlas_bytes, format="JPEG", quality=91)
groups = defaultdict(list)
batch = []
raw = io.BytesIO()


def add(key, p, f, n, u, fraction=1):
    if not len(f):
        return
    use, idx = np.unique(f.ravel(), return_inverse=True)
    v = p[use]
    idx = idx.astype("I")
    raw.write(struct.pack("<III", len(use), len(idx), 3 * int(len(f) * fraction)))
    raw.write(v.astype("f").tobytes())
    raw.write(idx.tobytes())
    batch.append((key, v, n[use], u[use]))


# The Sketchfab export combines disconnected islands by material.
# Split hinges, glazing and lighting before reducing individual surfaces.
for i in range(47):
    if i in (0, 1, 2, 4, 8, 16, 19, 29, 36, 38, 39, 40, 41):
        continue
    p, f, n, u = read(i)
    part = np.full(len(f), "body", dtype="<U24")
    if i == 32:
        part[:] = "glass"
    if i in (35, 42):
        part[:] = "backAxle"
        part[p[f, 1].mean(1) > 7] = "frontAxle"
    if i in (7, 12, 14, 17, 18, 24, 27, 28, 31, 32, 37):
        for ix, l, h in components(i):
            # Remove the recessed destination cassette, including its lens.
            if (i in (12, 17, 18, 32) and l[0] > 2.62 and l[1] > 9.47
                    and h[1] < 10.45 and 1.51 < l[2] < h[2] < 1.75):
                part[ix] = "skip"
                continue
            if i in (27, 28):
                if l[1] > 12 and h[2] < 1.115:
                    part[ix] = "headlights"
                if h[1] < 0.28 and l[2] > 1.16 and h[2] < 1.4:
                    part[ix] = "brakes"
            if l[0] < 2.39 or h[2] > 2.74:
                continue
            for door, (a, b) in enumerate(
                [(10.746, 11.9), (1.911, 3.068), (6.175, 7.332)]
            ):
                if l[1] < a - 0.012 or h[1] > b + 0.012:
                    continue
                if door == 2:
                    part[ix] = "skip"
                    continue
                if l[1] < a + 0.009 or h[1] > b - 0.009 or h[1] - l[1] > 0.58:
                    continue
                side = int((l[1] + h[1]) > (a + b))
                part[ix] = "leaf%d%d" % (door, side) + ("glass" if i == 32 else "")
    if i in tiles:
        x, y, w, h = tiles[i]
        u = u.copy()
        if i == 35:
            u[:, 0] = abs(u[:, 0])
        u = (np.clip(u, 0, 1) * [w - 2, h - 2] + [x + 1, y + 1]) / 2048
    else:
        u = np.tile([0.659, 0.397] if i == 3 else [0.052, 0.091], (len(p), 1))
    # Reject inward, coincident faces of the double-sided glass before the depth pass.
    if i == 32:
        side = np.abs(p[f, 0].mean(1) - 1.452) > 1.07
        inward = (p[f, 0].mean(1) - 1.452) * n[f, 0].mean(1) < -0.55
        part[side & inward] = "skip"
    # Remove the original right-hand sashes, the narrow quarter-light
    # and the lintel over the third door. Keep the roof and sill intact.
    if i in (12, 14, 17, 24, 31, 32, 37):
        z, station, height = p[f].mean(1).T
        band = (z > 2.54) & (station > 3.075) & (station < 10.735)
        part[band & (height > 1.825) & (height < 2.969)] = "skip"
    if i == 31:
        # Replace the belt below the new windows, including the sign recess.
        q = p[f]
        part[(q[:, :, 0].min(1) > 2.57) & (q[:, :, 1].min(1) > 3.06)
             & (q[:, :, 1].max(1) < 10.76) & (q[:, :, 2].min(1) > 1.285)
             & (q[:, :, 2].max(1) < 1.86)] = "skip"
    p = (p[:, [1, 2, 0]] - [6.15, 0, 1.4524]) * [0.966, 1, 1]
    n = n[:, [1, 2, 0]]
    if i == 12:
        # The rear quarter window also has a thin seal prone to bridging.
        for ix, l, h in components(i):
            if l[0] > 2.55 and h[1] < 1.80 and l[2] > 1.83:
                add("body", p, f[ix], n, u, 0.78)
                part[ix] = "skip"
    for key in np.unique(part):
        if key == "skip":
            continue
        ratio = {
            31: 1,
            32: 1,
            27: 0.45,
            28: 0.44,
            35: 0.5,
            42: 0.065,
            6: 0.055,
            14: 0.05,
            24: 0.09,
            30: 0.33,
            23: 1,
            37: 0.22,
        }.get(i, 0.13)
        if key.startswith("leaf"):
            ratio = 0.47
        add(key, p, f[part == key], n, u, ratio)


# Rebuild the closed centre bay using the same cross section and UV
# stations as the skirt on either side, including its rolled lower edge.
profile = [
    (0.401, 1.160), (0.426, 1.178), (0.452, 1.187), (0.704, 1.213),
    (0.982, 1.235), (1.290, 1.235),
]


def side_strip(lo, hi, profile):
    skirt, skin_uv = [], []
    for y, z in profile:
        for x in (lo, hi):
            skirt.append([(x - 6.15) * 0.966, y, z])
            skin_uv.append([548.24 + (x - 6.179) * 57.74, 167.39 + (y - 0.401) * 57.71])
    strip = [[i, i + 1, i + 2] if i % 2 == 0 else [i, i + 2, i + 1]
             for i in range(len(skirt) - 2)]
    add("body", np.array(skirt), np.array(strip), np.tile([0, 0, 1], (len(skirt), 1)),
        np.array(skin_uv) / 960)


side_strip(6.178, 7.331, profile)
side_strip(3.065, 10.749, [(1.289, 1.235), (1.837, 1.232)])


def surface(points, faces, swatch, key="body"):
    # The belt leans inward toward the roof. Offset along Z for the
    # raised seals and recessed glass, in metres in the local bus frame.
    vertices = np.array([[x, y, 1.232 - 0.065 * (y - 1.84) + offset]
                         for x, y, offset in points])
    add(key, vertices, np.array(faces), np.tile([0, 0.065, 0.998], (len(points), 1)),
        np.tile([swatch / 960, 430 / 960], (len(points), 1)))


def rail(x0, x1, y0, y1, d, swatch):
    surface([(x0, y0, d), (x1, y0, d), (x1, y1, d), (x0, y1, d)],
            [(0, 1, 2), (0, 2, 3)], swatch)


def window(a, b):
    # Concentric rounded contours share the same corner samples. Generate
    # the surround as a ring so simplification cannot span a pane.
    def ring(inset, radius, depth):
        loop = []
        for corner, (sx, sy) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
            cx = (b if sx > 0 else a) - sx * (inset + radius)
            cy = (2.978 if sy > 0 else 1.837) - sy * (inset + radius)
            for angle in np.linspace(corner, corner + 1, 5) * np.pi / 2:
                loop.append((cx + radius * np.cos(angle), cy + radius * np.sin(angle), depth))
        return loop

    outer = ring(0, 0.002, 0)
    count = len(outer)
    faces = []
    for i in range(count):
        j = (i + 1) % count
        faces.extend([(i, j, count + i), (j, count + j, count + i)])
    for inset, radius, depth, color in [
        (0.024, 0.091, 0, 900), (0.036, 0.079, 0.009, 722),
        (0.057, 0.058, 0.009, 722), (0.064, 0.051, -0.008, 722)
    ]:
        inner = ring(inset, radius, depth)
        surface(outer + inner, faces, color)
        outer = inner
    surface(outer + [((a + b) / 2, 2.405, -0.008)],
            [(i, (i + 1) % count, count) for i in range(count)], 722, "glass")
    mid = (a + b) / 2
    rail(a + 0.049, b - 0.049, 2.379, 2.424, 0.004, 722)
    rail(a + 0.053, b - 0.053, 2.413, 2.420, 0.005, 750)
    rail(mid - 0.009, mid + 0.009, 2.424, 2.923, 0.002, 722)


# Divide the space between the two passenger doors into five equal bays.
edges = (np.linspace(3.190, 10.665, 6) - 6.15) * 0.966
for left, right in zip(edges, edges[1:]):
    window(left, right)
rail((3.064 - 6.15) * 0.966, edges[0], 1.837, 2.978, 0, 900)
rail(edges[-1], (10.750 - 6.15) * 0.966, 1.837, 2.978, 0, 900)

r = io.BytesIO(
    subprocess.run(
        ["node", Path(__file__).with_name("reduce-torino.cjs")],
        input=raw.getvalue(),
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
)
for key, v, n, u in batch:
    m = struct.unpack("<I", r.read(4))[0]
    if m:
        use, idx = np.unique(np.frombuffer(r.read(4 * m), "I"), return_inverse=True)
        groups[key].append((v[use], n[use], u[use], idx))
j = dict(
    asset=g["asset"],
    scenes=[{"nodes": []}],
    scene=0,
    nodes=[],
    meshes=[],
    accessors=[],
    bufferViews=[],
    images=[],
    textures=[dict(source=0)],
    materials=[
        dict(
            pbrMetallicRoughness=dict(
                baseColorTexture=dict(index=0), metallicFactor=0.11
            ),
            doubleSided=True,
        )
    ],
)
j["asset"]["generator"] = "Montevideo Drive / CUTCSA conversion"
binbuf = bytearray()


def push(b):
    j["bufferViews"].append(dict(buffer=0, byteLength=len(b), byteOffset=len(binbuf)))
    binbuf.extend(b)
    binbuf.extend(bytes(-len(b) % 4))
    return len(j["bufferViews"]) - 1


def acc(a, t):
    k = dict(
        bufferView=push(a.tobytes()),
        componentType={"f": 5126, "H": 5123, "I": 5125}[a.dtype.char],
        count=len(a),
        type=t,
    )
    if t == "VEC3":
        k.update(min=a.min(0).tolist(), max=a.max(0).tolist())
    j["accessors"].append(k)
    return len(j["accessors"]) - 1


j["images"].append(dict(bufferView=push(atlas_bytes.getvalue()), mimeType="image/jpeg"))
for key, rows in groups.items():
    p, n, u = [np.concatenate(x).astype("f") for x in list(zip(*rows))[:3]]
    indices = np.concatenate(
        [
            row[3] + offset
            for row, offset in zip(rows, np.cumsum([0] + [len(t[0]) for t in rows]))
        ]
    ).astype("H" if len(p) < 65536 else "I")
    print(key, len(p), len(indices) // 3)
    j["scenes"][0]["nodes"].append(len(j["nodes"]))
    j["nodes"].append(dict(name=key, mesh=len(j["meshes"])))
    j["meshes"].append(
        dict(
            primitives=[
                dict(
                    material=0,
                    indices=acc(indices, "SCALAR"),
                    attributes=dict(
                        POSITION=acc(p, "VEC3"),
                        NORMAL=acc(n, "VEC3"),
                        TEXCOORD_0=acc(u, "VEC2"),
                    ),
                )
            ]
        )
    )
j["buffers"] = [dict(byteLength=len(binbuf))]
s = json.dumps(j).encode()
s += b" " * (-len(s) % 4)
args.output.write_bytes(
    gzip.compress(
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(s) + len(binbuf), len(s), b"JSON")
        + s
        + struct.pack("<I4s", len(binbuf), b"BIN\0")
        + binbuf,
        mtime=0,
    )
)
