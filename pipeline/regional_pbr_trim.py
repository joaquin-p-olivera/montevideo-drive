"""Metric near-LOD geometry. Axes are right, up and outward from the street facade."""
import numpy as np


def fittings(front, quad, opening, design, x, y, w, h, substrate):
    accent = design["accentSRGB"]
    metal = ("metal", accent)
    stone = ("concrete", [.78,.75,.67])
    feature = opening.get("feature")

    def bar(x0, y0, width, height, start, end):
        front(metal, x0, y0, width, height, end, end-start)
        # Close the back of free-standing rails for oblique views.
        quad(metal, (x0+width, y0, start), (-width,0,0), (0,height,0))

    if feature == "grille":
        for xx in np.linspace(x+.06, x+w-.06, max(3, round(w/.155))):
            bar(xx-.012, y, .024, h, .022, .048)
        for yy in (y+.19, y+h-.22):
            front(metal, x-.045, yy, w+.09, .036, .063, .063)
    elif feature == "shutter":
        drop = h*opening["closedFraction"]
        front(metal, x, y+h-.105, w, .105, .072, .072)
        front(metal, x+.015, y+h-drop, w-.03, drop-.105, .016, .026)
        for offset in np.arange(.135, drop-.025, .066):
            front(("metal", [v*.67 for v in accent]), x+.02, y+h-offset, w-.04, .014, .017)
        front(metal, x+.008, y+h-drop, w-.016, .034, .041, .025)
    elif feature == "balcony":
        left, span = x-.18, w+.36
        front(stone, left, y-.15, span, .15, .84, .84)
        # Slab, continuous top rail, intermediate posts and side returns.
        bar(left, y+1.015, span, .045, .75, .81)
        if design["balustrade"] == "parapet":
            front(stone, left, y, span, .89, .82, .115)
            quad(stone, (left+span, y, .705), (-span,0,0), (0,.89,0))
            for side in (left, left+span-.115):
                front(stone, side, y, .115, .89, .705, .705)
                bar(side+.04, y+.89, .035, .125, .76, .8)
            return
        bar(left, y+.12, span, .035, .76, .8)
        for xx in np.linspace(left, left+span-.035, max(4, round(span/.16))):
            bar(xx, y, .035, 1.015, .76, .80)
        for side in (left, left+span-.035):
            for dy in (.12, 1.015):
                front(metal, side, y+dy, .035, .035, .75, .75)
            for zz in (.15, .30, .45, .60):
                bar(side, y, .035, 1.015, zz, zz+.03)
    elif feature == "shopfront":
        # Blank fascia and two-sided pitched canopy above the display window.
        top = y+h
        front(metal, x-.07, top+.46, w+.14, .29, .08, .08)
        fabric_map = "plaster" if substrate == "plaster" else "concrete"
        cloth = (fabric_map, accent)
        stripes = 9 if design["profile"] == "ciudad-vieja" else 1
        stripe = (w+.14)/stripes
        for i in range(stripes):
            fabric = cloth if i % 2 == 0 else (fabric_map, [.85,.79,.65])
            quad(fabric, (x-.07+i*stripe,top+.14,.83), (stripe,0,0), (0,.30,-.83))
        quad(cloth, (x+w+.07,top+.132,.83), (-w-.14,0,0), (0,.30,-.83))
        front(cloth, x-.07, top+.045, w+.14, .095, .83, .018)
        front(metal, x, top-.34, w, .045, -.06, .07)
        front(stone, x-.04, top+.47, w+.08, .026, .096, .016)
