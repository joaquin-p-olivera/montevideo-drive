"""Build the licensed C-Elysee family from Nieve5677's Sketchfab GLB."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from generate import Model, surface, cabin, livery, sign, fleet, optics, TRACK, ROOT

HASH = "55e4091755ee46a31c4d260c6a95ce2232b3d2fc2e223d54cd167945c96725d8"
CREDIT = (
    "Citroen C-elysee by Nieve5677 (https://sketchfab.com/niev), "
    "https://sketchfab.com/3d-models/citroen-c-elysee-365c36efd01f4ab094a61484de40b4a7 "
    "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ | Montevideo Drive: rescaled, simplified, new materials, wheels, interior and fleet equipment."
)


def read(b):
    """Decode the pinned uncompressed GLB and weld coincident UV splits.

    Group by source material mesh and island size. The indices below apply
    only to the exact file checked in main(), not arbitrary GLB exports.
    """
    n = int.from_bytes(b[12:16], "little")
    d = json.loads(b[20 : 20 + n])

    def array(k):
        a = d["accessors"][k]
        v = d["bufferViews"][a["bufferView"]]
        return np.frombuffer(
            b,
            offset=28 + n + v.get("byteOffset", 0) + a.get("byteOffset", 0),
            dtype={5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]],
            count=a["count"] * (1 if a["type"] == "SCALAR" else 3),
        ).reshape(-1, 3)

    for i, m in enumerate(d["meshes"]):
        if i not in parts:
            continue
        p = m["primitives"][0]
        v = array(p["attributes"]["POSITION"])
        f = array(p["indices"])
        norm = array(p["attributes"]["NORMAL"])
        pts, idx = np.unique(v.round(3), axis=0, return_inverse=True)
        tri = idx.ravel()[f]
        _, labels = connected_components(
            coo_matrix(
                (np.ones(3 * len(f)), (tri.ravel(), np.roll(tri, 1, axis=1).ravel())),
                shape=(len(pts),) * 2,
            ),
            directed=False,
        )
        groups = labels[tri[:, 0]]
        for j, k in enumerate(np.argsort(-np.bincount(groups))):
            sel = groups == k
            ids, t = np.unique(f[sel], return_inverse=True)
            yield i, j, v[ids], norm[ids], t.reshape(-1, 3)


# Budgets by source mesh and connected island. Axles, fine grille
# perforations, the source plate, upholstery and lettering are replaced.
parts = {
    3: ("Trim", [130, 0, 64, 96, 96]),
    4: ("Paint", [1440, 610, 478, 478]),
    5: ("Paint", [144, 144]),
    6: ("Paint", [1050, 774, 774, 760]),
    7: ("Paint", [348, 584, 584, 530, 530, 100, 100, 66, 66, 66, 66]),
    15: ("Trim", [0, 0, 44, 44]),
    13: ("Chrome", [38] * 2),
    19: ("Chrome", [0] * 6 + [40] * 4),
    25: ("Chrome", [0, 0, 132]),
    26: ("Chrome", [582]),
    27: ("Glass", [224, 205, 170, 170]),
    28: ("Lights", [272, 0, 50, 0]),
    2: ("Tail", [260]),
    32: ("Trim", [104, 104, 102, 102]),
    40: ("Trim", [0, 72, 72, 158]),
    41: ("Trim", [0, 108, 108, 108, 108, 40, 44, 44, 32]),
}


def prepare(source, folder):
    for i, j, p, n, f in source:
        _, budget = parts[i]
        if j >= len(budget) or not budget[j]:
            continue
        v, index = np.unique(p.round(3), axis=0, return_inverse=True)
        faces = index.ravel()[f]
        counts = np.array([1, 0.36, 0.125]) * budget[j]
        if (
            i in [5, 13, 15, 19, 25, 32, 40, 41]
            or i == 7
            and j >= 5
            or i == 28
            and j >= 2
        ):
            counts[2] = 0
        np.savez(
            folder / f"panel{i}-{j}.npz",
            points=v,
            faces=faces,
            counts=counts.astype(int),
        )
    subprocess.run(
        [
            "blender",
            "-b",
            "--factory-startup",
            "--python-exit-code",
            "1",
            "-P",
            str(ROOT / "decimate.py"),
            "--",
            str(folder),
        ],
        check=True,
    )


def reduce(p, n, v, faces):
    # Transfer the nearby high resolution normals from the same panel.
    # Normals on folded metal returns must not leak onto the door skin.
    tri = v[faces]
    face_norm = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    face_norm /= np.maximum(np.linalg.norm(face_norm, axis=1, keepdims=True), 1e-9)
    dist, idx = cKDTree(p).query(v, k=16)
    candidates = n[idx[faces]]
    dot = np.einsum("fcki,fi->fck", candidates, face_norm)
    weights = np.clip((dot - 0.4) / 0.45, 0.0, 1) ** 2 / (dist[faces] + 0.22)
    norm = np.sum(candidates * weights[:, :, :, None], axis=2)
    norm = np.where(
        np.linalg.norm(norm, axis=2, keepdims=True) < 1e-5, face_norm[:, None], norm
    )
    norm /= np.maximum(np.linalg.norm(norm, axis=2, keepdims=True), 1e-9)
    # Re-index by normal group so panel breaks stay sharp.
    tags = np.column_stack((faces.ravel(), np.rint(norm.reshape(-1, 3) * 15)))
    _, idx, inv = np.unique(tags, axis=0, return_index=True, return_inverse=True)
    v = v[faces.ravel()[idx]]
    norm = norm.reshape(-1, 3)[idx]
    faces = inv.reshape(-1, 3)
    # Original OBJ coordinates, before the GLB root transform. The hubs
    # are at -159.026 and 167.926, height -1.75, crown at -141.395.
    # Turn the nose toward +X and map the 326.952 span to the game axles.
    xyz = v.copy()
    xyz[:, 0] = (4.45 - v[:, 0]) * 2.6 / 326.952
    xyz[:, 1] = 0.31 - (v[:, 1] + 1.75) * 1.16 / 139.645
    xyz[:, 2] = v[:, 2] * 0.00798
    # Keep the mirrors inside the game's existing static footprint.
    xyz[:, 2] = np.clip(xyz[:, 2], -0.816, 0.816) + 0.36 * (
        xyz[:, 2] - np.clip(xyz[:, 2], -0.816, 0.816)
    )
    norm[:, :2] *= -1
    return xyz, norm, faces


def bake(source, folder, lod):
    for i, j, v, n, t in source:
        path = folder / f"{lod}-panel{i}-{j}.npz"
        if not path.exists():
            continue
        name = parts[i][0]
        with np.load(path) as d:
            if not len(d["f"]):
                continue
            p, n, f = reduce(v, n, d["v"], d["f"])
        yield name, i, j, p, n, f
        if name in ["Lights", "Tail"]:
            yield name, i, j, p * [1, 1, -1], n * [1, 1, -1], f[:, ::-1]


def liners(m, lod):
    """Replace the donor undertray with open wheel wells around the game hubs."""
    m.box("Trim", "17191a", (0, 0.286, 0), (3.85, 0.102, 0.77))
    count = (16, 10, 6)[lod]
    for side in [-1, 1]:
        for x in [-1.3, 1.3]:

            def edge(z):
                return [
                    (x + 0.361 * np.cos(t), 0.31 + 0.361 * np.sin(t), z * side)
                    for t in np.linspace(0, np.pi, count + 1)
                ]

            inner = edge(0.388)
            m.strip("Trim", "1c1d1f", inner, edge(0.823))
            m.face("Trim", "121315", *inner)


def build(panels, lod, taxi):
    m = Model(lod)
    m.credit = CREDIT
    m.atlas = livery(taxi, lod, imported=True)
    for name, i, j, p, n, f in panels:
        x, y, z = p.T
        color = {
            "Paint": [0.89, 0.88, 0.85] if taxi else [0.03, 0.112, 0.19],
            "Trim": [0.013, 0.015, 0.018],
            "Glass": [1, 1, 1],
            "Lights": [1, 1, 1],
            "Tail": [1, 1, 1],
            "Chrome": [0.57, 0.58, 0.59],
        }[name]
        rgb = np.tile(color, (len(x), 1)).astype(float)
        if name == "Paint":
            if (
                i == 7
                and j > 0
                and j < 5
                or i == 6
                and j in (1, 2)
                or i == 4
                and j in (2, 3)
            ):
                # Keep the upper seam visible beneath the windows.
                rgb *= 1 - 0.28 * np.exp(
                    -(((y[:, None] - 0.95 + 0.041 * x[:, None]) / 0.022) ** 2)
                )

            rgb *= np.clip(0.55 + (y[:, None] - 0.145) * 3, 0.55, 1)
            if (
                (i == 4 and j >= 2)
                or (i == 6 and j in [1, 2])
                or (i == 7 and 1 <= j <= 6)
            ):
                m.uv.extend(
                    np.column_stack(
                        (
                            1024 + np.sign(z) * 460 * x,
                            512 * (z > 0) + 460 * (1.045 - np.minimum(y, 1.04)),
                        )
                    )
                    / 2048
                )
            elif i == 6 and j == 3:
                m.uv.extend(
                    np.column_stack((1574 + 561 * z, 1030 + 550 * (1.05 - y))) / 2048
                )
            else:
                m.uv.extend([optics.WHITE] * len(p))
        if name in m.lenses:
            if i == 28 and j == 2:
                m.lenses[name].extend([optics.WHITE] * len(p))
                rgb[:] = [0.21, 0.24, 0.28]
            else:
                a = np.abs(z) + (-x if i == 28 else x) * 0.65
                m.lenses[name].extend(
                    optics.coordinates(
                        name, zip((a - a.min()) / np.ptp(a), (y - y.min()) / np.ptp(y))
                    )
                )
        surface(m, name, np.column_stack((p, n, rgb)), f.ravel())
    if lod == 2:
        m.box("Trim", "11151a", (2.032, 0.699, 0), (0.082, 0.147, 0.88))
        m.box("Trim", "101418", (2.044, 0.369, 0), (0.085, 0.179, 0.88))
    if lod < 2:
        for y in [0.318, 0.365, 0.412]:
            m.box("Trim", "464b50", (2.098, y, 0), (0.012, 0.009, 0.776))
    for side, x, y in [(1, 2.145, 0.481), (-1, -2.242, 0.563)]:
        m.box("Trim", "171819", (x - side * 0.039, y, 0), (0.08, 0.133, 0.526))
        m.face(
            "Paint",
            "ffffff",
            *[
                (x + side * 0.004, y + v * 0.058, -side * u * 0.248)
                for u, v in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            ],
        )
        m.uv.extend(
            [
                (a / 2048, b / 2048)
                for a, b in [(64, 1340), (1088, 1340), (1088, 1100), (64, 1100)]
            ]
        )
    liners(m, lod)
    cabin(m, taxi, lod)
    fleet.wheels(m, TRACK, (24, 16, 10))
    if taxi:
        fleet.equipment(m)
        sign(m, lod)
    else:
        m.tyres.clear()
    return m


def main():

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Sketchfab citroen_c-elysee.glb")
    b = parser.parse_args().source.read_bytes()
    if hashlib.sha256(b).hexdigest() != HASH:
        raise ValueError("Unexpected source GLB revision")
    source = list(read(b))
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        prepare(source, folder)
        export(source, folder)


def export(source, folder):
    for lod in range(3):
        panels = list(bake(source, folder, lod))
        for taxi in [True, False]:
            m = build(panels, lod, taxi)
            print(
                lod, taxi, sum(len(idx) // 3 for _, idx in m.parts.values()), flush=True
            )
            m.save(ROOT / f"{'taxi' if taxi else 'civil'}-{lod}.glb")


if __name__ == "__main__":
    main()
