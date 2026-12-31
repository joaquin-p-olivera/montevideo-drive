"""Street-aligned apartment blocks. Front centre at grade, Y up, street +Z."""

import itertools
import logging
from pathlib import Path
from typing import ClassVar

import numpy as np

from art.technical.rivera.balconies.balconies import Module
from art.technical.rivera.generate import Kit
from art.technical.rivera.roofs.roofs import Roof

from .materials import COLORS, PANES, add_normal, atlas

ROOT = Path(__file__).resolve().parent
# Width, depth, storeys including ground floor.
PROFILES = {
    "plaster": (8.8, 12.8, 4),
    "brick": (10.1, 22.4, 8),
    "terrace": (21.4, 29.1, 12),
}


class Building(Kit):
    rects: ClassVar = {
        k: (i % 4 * 256, i // 4 * 256, 256, 256) for i, k in enumerate(COLORS)
    }
    rects.update(wall=rects["white"], lip=rects["cement"])
    rects.update(
        base=rects["cement"],
        plastic=rects["iron"],
        rim=rects["shade"],
        pipe=rects["iron"],
    )

    def __init__(self, style, lod, width, depth, floors, *, frontage=False):
        super().__init__()
        if not (
            4 <= floors <= 12
            and 8 <= width <= 24
            and 12 <= depth <= 35
            and lod in (0, 1, 2)
        ):
            raise ValueError("Unsupported apartment dimensions or detail")
        self.lod = lod
        self.n = (16, 10, 6)[lod]
        self.style = style
        self.half = width / 2
        self.depth = depth
        self.wall = {"plaster": "lime", "brick": "brick", "terrace": "white"}[style]
        # In Buceo the cadastral shell already supplies the back, roof and
        # party walls. The brick site also retains its surveyed shop below.
        self.frontage = frontage
        if frontage:
            self.depth = 1.12 if style == "plaster" else 0.08
        if not frontage or style == "plaster":
            self.ground()
        for i in range(1, floors):
            self.level(i, floors - i)
        if not frontage:
            self.roof(3.4 + 2.92 * (floors - 1))

    def face(self, key, points, u_span=(0, 1)):
        super().face(key, points, u_span)
        # Preserve the pattern scale on narrow piers and shallow lintels.
        if key in PANES or key in (
            "garage",
            "screen",
            "iron",
            "pipe",
            "rim",
            "plastic",
        ):
            return
        part = self.parts[0]
        p = np.array(points)
        width, height = np.linalg.norm(p[[1, 3]] - p[0], axis=1)
        span = 3.1 if key in ("brick", "stone") else 2.85
        du, dv = np.clip([width / span, height / span], 0.035, 1)
        center = p.mean(0)
        phase = (center @ np.array([0.71, 0.231, 0.483])) % 1
        left, top, w, h = self.rects[key]
        # Avoid carrying vertical rain marks across soffits and paving.
        offset = 0.0
        if key in ("white", "cement", "lime", "wall", "lip", "base"):
            if abs(part[-1][4]) > 0.9:
                dv = min(0.49, dv)
                offset = 0.48
            else:
                offset = (1 - dv) * phase * 0.19
                if phase > 0.5:
                    du = -du
        for i, (u, v) in enumerate(((0, 1), (1, 1), (1, 0), (0, 0)), start=-4):
            a = (
                left
                + 7
                + (w - 14)
                * (phase * (1 - abs(du)) + (u if du > 0 else 1 - u) * abs(du))
            )
            b = top + 7 + (h - 14) * (offset + v * dv)
            part[i] = (*part[i][:6], a / 1024, b / 1024)

    def occlusion(self, a):
        y, z = a[:, 1], a[:, 2]
        base = np.interp(
            y, [0, 0.45, 2.7, 3.25, 3.4], [0.53, 0.97, 0.94, 0.54, 1]
        ) * np.interp(z, [-self.depth, -2, -0.7, 0.9], [1, 0.92, 0.74, 1])

        # Contact shading beneath projections, inside portals and at grade.
        phase = (y - 3.4) % 2.92
        high = np.clip((phase - 1.33) / 1.42, 0, 1)
        recess = np.clip((1.18 - z) / 1.17, 0, 1)
        facade = (a[:, 5] > 0.9) & (y > 3.4)
        base *= np.where(facade, 1 - 0.49 * high * recess, 1)
        base *= np.where(a[:, 4] < -0.9, 0.64, 1)
        base *= np.where((y < 3.23) & (z < -0.1) & (z > -1.2), 0.74, 1)
        return base

    def turn(self, start, x, y, z, angle):
        # Place a local facade or fitting without changing winding.
        c, s = round(np.cos(angle)), round(np.sin(angle))
        part = self.parts[0]
        for i in range(start, len(part)):
            u, v, w, a, b, d, *uv = part[i]
            part[i] = (
                x + c * u + s * w,
                y + v,
                z - s * u + c * w,
                c * a + s * d,
                b,
                -s * a + c * d,
                *uv,
            )

    def panel(self, key, l, r, b, t, z):
        self.block(key, l, r, b, t, z, z, True)

    def portico(self):
        a = self.half
        box = self.block
        box("white", -3.25, 3.25, 2.85, 3.11, -1.09, 1.44)
        box("wood", -3.16, 3.16, 2.81, 2.85, -1.09, 1.31)
        for sign in (-1, 1):
            for x in (sign * 1.83, sign * (a - 0.32)):
                box("cement", x - 0.21, x + 0.21, 0, 3.22, -0.38, 0.31)
                box("iron", x - 0.22, x + 0.22, 0, 0.24, -0.39, 0.32)
            l, r = sorted((sign * 2.13, sign * (a - 0.58)))
            n = max(1, round((r - l) / (3.6 if sign > 0 else 1.58)))
            for u, v in itertools.pairwise(np.linspace(l, r, n + 1)):
                self.panel("garage" if sign > 0 else "open", u, v, 0.04, 2.83, -1.08)
                box("iron", u - 0.052, u + 0.052, 0, 2.89, -1.07, -0.88)
            if sign < 0:
                box("stone", l, r, 0, 0.52, -1.02, -0.17)
                box("cement", l, r, 0.52, 0.6, -1.04, -0.12)
            x = sign * 1.23
            self.panel("screen", x - 0.16, x + 0.16, 0.06, 2.71, -1.035)
            box("iron", x - 0.035, x + 0.035, 0.06, 2.75, -1.03, -0.92)
            u = sign * 0.12
            box("cement", u - 0.02, u + 0.02, 0.61, 1.86, -1.04, -0.88)

    def ground(self):
        a = self.half
        box = self.block
        box("shade", -a, a, 0, 3.22, -self.depth, -1.1)
        box("cement", -a, a, 3.22, 3.4, -self.depth, 0.18)
        box(
            "tile" if self.style == "plaster" else "wood",
            -1.65,
            1.65,
            0.02,
            3.21,
            -1.09,
            -1.05,
        )
        self.panel("lobby", -1.04, 1.04, 0.06, 2.72, -1.04)
        box("cement", -1.43, 1.43, 0, 0.055, -1.1, 0.08)
        if self.style == "terrace":
            self.portico()
            return
        box("iron", -1.7, 1.7, 2.85, 3, -1.1, 0.85)
        for sign in (-1, 1):
            x = sign * 1.54
            box(
                "brick" if self.style == "brick" else "stone",
                x - 0.14,
                x + 0.14,
                0,
                3.22,
                -1.04,
                0.04,
            )
            l, r = sorted((sign * 1.68, sign * (a - 0.28)))
            box("stone", l, r, 0, 3.22, -1.1, -0.24)
            box("stone", r if sign > 0 else -a, a if sign > 0 else l, 0, 3.22, -1.1, 0)
            if sign > 0:
                self.panel("garage", l, r, 0.02, 2.65, -0.23)
            else:
                edges = np.linspace(l, r, max(2, round((r - l) / 2) + 1))
                for p, q in itertools.pairwise(edges):
                    self.panel("open", p, q, 0.43, 2.69, -0.23)
                    if not self.lod:
                        for u in np.arange(p + 0.07, q, 0.145):
                            box("iron", u - 0.012, u + 0.012, 0.42, 2.71, -0.13, -0.1)
                box("cement", l, r, 0.34, 0.43, -0.24, 0.035)
            box(self.wall, l, r, 2.7, 3.22, -0.24, 0.01)
            if not self.lod:
                for u in (sign * 1.04, sign * 0.04):
                    box("iron", u - 0.035, u + 0.035, 0.055, 2.74, -1.04, -0.94)
                u = sign * 0.14
                box("cement", u - 0.015, u + 0.015, 0.88, 1.49, -0.95, -0.85)
        if not self.lod:
            box("iron", -1.32, -1.13, 1.12, 1.54, -1.05, -1)
            for j in range(6):
                self.panel(
                    "cement", -1.29, -1.17, 1.16 + j * 0.06, 1.19 + j * 0.06, -0.99
                )

    def window(self, x, w, y, state, door=False, secondary=False):
        l, r = x - w / 2, x + w / 2
        b, t = y + (0.07 if door else 0.83), y + 2.49
        self.panel(
            ("open", "half", "linen", "closed", "open")[state % 5], l, r, b, t, 0.018
        )
        if self.lod == 2 or (secondary and self.lod):
            return
        box = self.block
        box("cement", l - 0.06, r + 0.06, b - 0.06, b, 0, 0.24)
        if self.lod == 0 and not secondary:
            for u in (l, r):
                box("white", u - 0.043, u + 0.043, b, t, 0, 0.16)
            box("iron", x - 0.022, x + 0.022, b, t, 0.019, 0.077)
            box("white", l - 0.05, r + 0.05, t, t + 0.14, 0, 0.19)

    def balcony(self, l, r, y):
        box = self.block
        style = self.style
        if style == "terrace" and self.lod == 2:
            box("screen", l, r, y - 0.14, y + 0.96, 0, 1.2)
            self.panel("white", l, r, y - 0.14, y + 0.04, 1.21)
            return
        box("white" if style != "plaster" else "cement", l, r, y - 0.18, y, 0, 1.24)
        if style == "brick" and self.lod < 2:
            start = len(self.parts[0])
            Module.railing(self, "solid", r - l, 1.16, 1)
            self.turn(start, (r + l) / 2, y, 0, 0)
        elif style == "plaster":
            if self.lod < 2:
                for x in np.linspace(
                    l + 0.03,
                    r - 0.03,
                    round((r - l) / (0.14 if not self.lod else 0.35)),
                ):
                    box("iron", x - 0.014, x + 0.014, y, y + 0.98, 1.14, 1.18)
            box("iron", l, r, y + 0.08, y + 0.14, 1.13, 1.2)
            box("wood", l, r, y + 0.94, y + 1, 1.13, 1.2)
        else:
            key = "screen" if style == "terrace" else "white"
            box(key, l, r, y + 0.04, y + 0.98, 1.14, 1.19)
            if self.lod < 2:
                box("iron", l, r, y + 0.98, y + 1.025, 1.12, 1.21)
        for x in (l + 0.05, r - 0.05):
            box(
                "white" if style != "plaster" else "lime",
                x - 0.05,
                x + 0.05,
                y,
                y + 1,
                0,
                1.13,
            )

    def level(self, i, remaining):
        a = self.half
        y = 3.4 + 2.92 * (i - 1)
        tower = self.style == "terrace"
        setback = 1.65 * (
            max(0, 3 - remaining)
            if tower
            else int(remaining == 1 and self.style == "brick" and not self.frontage)
        )
        box = self.block
        box(
            "cement" if not tower else "white",
            -a,
            a,
            y,
            y + 2.92,
            -self.depth,
            -setback,
        )
        start = len(self.parts[0])
        # Divide the front into two wings either side of the stair.
        for sign in (-1, 1):
            l, r = sorted((sign * 0.78, sign * (a - 0.2)))
            n = max(1, round((r - l) / 3.25))
            step = (r - l) / n
            for j in range(n):
                x = l + (j + 0.5) * step
                deck = self.style != "plaster" or sign == 1
                self.panel(self.wall, x - step / 2, x + step / 2, y, y + 2.92, 0.009)
                self.window(
                    x, step * (0.79 if deck else 0.64), y, i * 3 + j + sign, deck
                )
            if deck:
                self.balcony(l, r, y)
                if tower and n > 1:
                    u = l + step if sign > 0 else r - step
                    box("white", u - 0.08, u + 0.08, y, y + 2.74, 0.02, 1.22)
                    if self.lod < 2:
                        for offset in (0.16, 0.34, 0.52):
                            x = u + sign * offset
                            box("wood", x - 0.032, x + 0.032, y, y + 2.74, 0.89, 1.11)
            if self.lod < 2:
                x = sign * (a - 0.18)
                box(
                    self.wall,
                    x - 0.17,
                    x + 0.17,
                    y,
                    y + 2.92,
                    0,
                    0.58 if tower else 0.29,
                )
        box("wood" if tower else self.wall, -0.78, 0.78, y, y + 2.92, 0, 0.42)
        # PuntoColor 856. The pale inset between brick piers reads as a
        # light strip in both oblique views (1493956002566764, 2261184518145316).
        inset = "white" if self.frontage and self.style == "brick" else "open"
        self.panel(inset, -0.48, 0.48, y + 0.42, y + 2.58, 0.435)
        if not self.lod:
            for x in (-0.54, 0.54):
                box("cement", x - 0.035, x + 0.035, y, y + 2.92, 0.42, 0.49)
        self.turn(start, 0, 0, -setback, 0)
        if self.frontage:
            return
        start = len(self.parts[0])
        n = round(2 * a / 3)
        for j in range(n):
            self.window(-a + (j + 0.5) * 2 * a / n, 1.55, y, i + j, secondary=True)
        self.turn(start, 0, 0, -self.depth, np.pi)
        if tower:
            for sign in (-1, 1):
                start = len(self.parts[0])
                for j, z in enumerate(np.arange(2, self.depth - 1, 3.5)):
                    if z - 1.56 < setback:
                        continue
                    loggia = j == 0 or j == 3
                    self.window(
                        sign * z,
                        2.34 if loggia else 1.61,
                        y,
                        i + j + sign,
                        loggia,
                        True,
                    )
                    if loggia:
                        x = sign * z
                        self.balcony(x - 1.56, x + 1.56, y)
                        box("wood", x - 1.55, x - 1.41, y + 1, y + 2.74, 0, 1.12)
                self.turn(start, sign * a, 0, 0, sign * np.pi / 2)
        elif not self.lod:
            for x in (-a, a):
                for z in (-self.depth + 0.18, -self.depth * 0.45):
                    box("cement", x - 0.045, x + 0.045, y, y + 2.92, z - 0.12, z + 0.12)

    def roof(self, y):
        a = self.half
        back = -self.depth
        front = {"plaster": 0, "brick": -1.65, "terrace": -3.3}[self.style]
        box = self.block
        for z in (back, front - 0.18):
            box(self.wall, -a, a, y, y + 0.68, z, z + 0.18)
        for x in (-a, a - 0.18):
            box("cement", x, x + 0.18, y, y + 0.68, back + 0.18, front - 0.18)
        z = (back + front) / 2
        box(self.wall, -1.8, 1.8, y, y + 2.35, z - 2, z + 2)
        box("cement", -1.98, 1.98, y + 2.35, y + 2.52, z - 2.17, z + 2.17)
        self.panel("tile", -0.5, 0.5, y + 0.02, y + 2.12, z + 2.01)
        if self.style == "terrace":
            for x in np.linspace(-a + 0.4, a - 0.4, 9):
                box(
                    "white",
                    x - 0.085,
                    x + 0.085,
                    y + 0.68,
                    y + 2.35,
                    front - 0.18,
                    front,
                )
            box("white", -a, a, y + 2.35, y + 2.51, front - 0.52, front + 0.35)
        if self.lod < 2:
            for x in (-0.82, 0.82):
                start = len(self.parts[0])
                Roof.tank(self)
                self.turn(start, x, y + 2.52, z, 0)
        else:
            box("iron", -1.47, 1.47, y + 2.52, y + 4.01, z - 0.65, z + 0.65)

    vessel = Roof.vessel
    beam = Roof.beam
    plinth = Roof.plinth


def generate(output=ROOT):
    atlas(output, Building.rects)
    for name, spec in PROFILES.items():
        for lod in range(3):
            model = Building(name, lod, *spec)
            model.output = output
            model.save(f"{name}-{lod}")
            add_normal(output / f"{name}-{lod}.glb")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    generate()
