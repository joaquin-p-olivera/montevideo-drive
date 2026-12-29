"""Prado fleet equipment and stamped steel wheels. Coordinates in metres."""

from math import tau, cos, sin
import numpy as np


def wheels(model, track, segments=(32, 20, 10)):
    lod = model.lod
    n = segments[lod]
    for x in [-1.3, 1.3]:
        for side in [-1, 1]:
            key = ("Front" if x > 0 else "Rear") + ("Left" if side < 0 else "Right")
            model.origins[key] = [x, 0.31, track * side]
            vertices, indices = [], []
            tyre_uv = []

            def ring(r, z, shade, offset=(0, 0), samples=n):
                return [
                    (
                        offset[0] + r * cos(tau * i / samples),
                        offset[1] + r * sin(tau * i / samples),
                        side * z,
                        shade,
                    )
                    for i in range(samples + 1)
                ]

            def band(a, b, rubber=False):
                first = len(vertices)
                for i in range(len(a)):
                    for row in [a, b]:
                        p, q, t = (
                            row[i][:3],
                            row[(i - 1) % (len(a) - 1)][:3],
                            row[(i + 1) % (len(a) - 1)][:3],
                        )
                        normal = (
                            np.cross(np.subtract(t, q), np.subtract(b[i][:3], a[i][:3]))
                            * side
                        )
                        normal /= np.linalg.norm(normal)
                        shade = row[i][3]
                        if rubber:
                            radius = np.hypot(*p[:2])
                            # Split the circumference at the existing duplicated
                            # seam. Top half of this strip wraps the tread.
                            if radius >= 0.309:
                                v = 1920 + (0.063 + p[2] * side) * 403
                            else:
                                v = 1976 + max(0, 0.303 - radius) * 535
                            tyre_uv.append(((32 + 800 * i / n) / 2048, v / 2048))
                            shade *= 1.35
                        else:
                            tyre_uv.append((964 / 2048, 1460 / 2048))
                        vertices.append(
                            [*p, *normal, shade * 0.98, shade, shade * 1.02]
                        )
                    if i:
                        k = first + i * 2
                        tri = [k - 2, k, k - 1, k, k + 1, k - 1]
                        indices.extend(tri if side > 0 else tri[::-1])

            def lathe(profile):
                for a, b in zip(profile, profile[1:]):
                    band(ring(*a), ring(*b), min(a[0], b[0]) > 0.2005 and lod < 2)

            # 15-inch rolled rim, recessed ventilation circle, raised hub.
            profile = [
                (0.23, -0.09, 0.014),
                (0.299, -0.08, 0.016),
                (0.31, -0.063, 0.013),
                (0.31, 0.063, 0.013),
                (0.302, 0.081, 0.025),
                (0.284, 0.094, 0.013),
                (0.266, 0.099, 0.025),
                (0.261, 0.1, 0.012),
                (0.246, 0.101, 0.022),
                (0.21, 0.096, 0.01),
                (0.201, 0.099, 0.005),
                (0.2, 0.103, 0.32),
                (0.19, 0.104, 0.36),
                (0.183, 0.098, 0.11),
                (0.176, 0.074, 0.055),
                (0.162, 0.071, 0.13),
                (0.117, 0.085, 0.22),
                (0.106, 0.097, 0.21),
                (0.081, 0.098, 0.28),
                (0.069, 0.093, 0.07),
                (0.064, 0.104, 0.29),
                (0.049, 0.111, 0.35),
                (0.036, 0.112, 0.14),
                (0.001, 0.112, 0.15),
            ]
            if lod == 1:
                profile = [
                    profile[i] for i in (1, 2, 3, 5, 9, 11, 13, 15, 17, 19, 21, 23)
                ]
            if lod == 2:
                profile = [profile[i] for i in (2, 3, 9, 11, 23)]
            lathe(profile)
            if lod < 2:
                for i in range(14):
                    a = i * tau / 14
                    offset = (0.143 * cos(a), 0.143 * sin(a))

                    def hole(r, z, shade):
                        result = []
                        for dx, dy, h, c in ring(
                            r, z, shade, samples=7 if lod == 0 else 5
                        ):
                            result.append(
                                (
                                    offset[0] + dx,
                                    offset[1] + dy,
                                    h - side * 0.32 * (dx * cos(a) + dy * sin(a)),
                                    c,
                                )
                            )
                        return result

                    if lod == 0:
                        band(hole(0.022, 0.079, 0.34), hole(0.018, 0.078, 0.013))
                    band(hole(0.018, 0.078, 0.009), hole(0.0001, 0.078, 0.005))
                if lod == 0:
                    for i in range(5):
                        offset = (0.083 * cos(tau * i / 5), 0.083 * sin(tau * i / 5))
                        band(
                            ring(0.013, 0.1, 0.018, offset, 6),
                            ring(0.009, 0.106, 0.24, offset, 6),
                        )
                        band(
                            ring(0.009, 0.106, 0.32, offset, 6),
                            ring(0.001, 0.106, 0.28, offset, 6),
                        )
            if lod < 2:
                model.tyres[key] = tyre_uv
            model.parts[key] = (vertices, indices)


def equipment(m):
    # Tinted panels above the steel partition with a central gap.
    if m.lod == 2:
        return
    m.box("Cabin", "292a28", (-0.206, 0.77, 0), (0.031, 0.36, 1.35))
    for z in [-0.61, -0.07, 0.61]:
        m.box("Trim", "171a1c", (-0.206, 1.15, z), (0.033, 0.46, 0.035))
    m.box("Trim", "212223", (-0.206, 1.38, 0), (0.036, 0.032, 1.24))
    m.box("Chrome", "a49d8a", (-0.206, 0.94, 0), (0.048, 0.02, 1.32))
    for s in [-1, 1]:
        m.face(
            "Glass",
            "869996",
            (-0.205, 0.951, s * 0.59),
            (-0.205, 1.37, s * 0.59),
            (-0.205, 1.37, s * 0.02),
            (-0.205, 0.951, s * 0.02),
        )
    m.box("Trim", "18181a", (0.762, 1.008, 0.405), (0.08, 0.098, 0.288))
    if m.lod == 1:
        return
    # Rubber aerial pedestal and a vertical mast on the rear deck.
    m.box("Trim", "141517", (-1.81, 1.007, 0.535), (0.065, 0.061, 0.053))
    m.box("Trim", "272b2b", (-1.81, 1.241, 0.535), (0.007, 0.445, 0.007), 0.0)
    # A wheel stays inside its hub-centred sphere for every combination of
    # steer and roll. Keep the full thickness of the flap behind that sphere.
    setback, thickness = 0.344, 0.023
    for name in ("RearLeft", "FrontLeft", "RearRight", "FrontRight"):
        x, y, z = m.origins[name]
        radius = np.linalg.norm(np.asarray(m.parts[name][0])[:, :3], axis=1).max()
        assert radius < setback - thickness / 2
        height = 0.247 if x > 0 else 0.257
        m.box(
            "Trim",
            "242627",
            (
                x - setback,
                y + (0.0405 if x > 0 else 0.0395) - height / 2,
                np.sign(z) * 0.761,
            ),
            (thickness, height, 0.184),
        )
