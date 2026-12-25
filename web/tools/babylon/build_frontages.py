"""Build the two Rivera elevations with Blender 4.3, from the web directory.

The Blender axes are east, north, up. glTF conversion maps them to the
right-handed Babylon frame. Dimensions are in metres. Keep the survey
envelope intact so the city mesh can take over at the far distance.
"""
from collections import defaultdict
from math import cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np

DEST = Path('public/models/buceo/rivera').resolve()
FLOOR = 2.9
faces = defaultdict(list)
units = [(0, 0), (1, 0), (1, 1), (0, 1)]


class Elevation:
    """Walk along the wall looking out. Positive depth faces the street."""

    def __init__(self, site, start, end, base):
        self.site = site
        self.anchor = Vector((start[0]+116, start[1]-188, base-15))
        along = Vector((end[0]-start[0], end[1]-start[1], 0))
        self.length = along.length
        self.u = along.normalized()
        self.d = Vector((self.u.y, -self.u.x, 0))

    def point(self, x, z, depth):
        return self.anchor+self.u*x+self.d*depth+Vector((0, 0, z))

    def quad(self, mat, color, corners, fine=False, photo=False):
        points = [self.point(*p) for p in corners]
        width, height = [(points[i]-points[0]).length for i in (1, 3)]
        if min(width, height) < .0001:
            raise ValueError(corners)
        # Phase the scans by survey position rather than starting every
        # slab at the same texel. One full plaster repeat spans two metres.
        x, z, d = corners[0]
        uv = units if photo else [((x+d+s*width)/2, (z+t*height)/2) for s, t in units]
        key = self.site+('-fine' if fine else '-shell'), mat
        faces[key].append((points, color, uv, width, height))

    def box(self, mat, tone, l, r, b, t, back, front, fine=False):
        if not (r > l and t > b and front > back):
            raise ValueError((mat, l, r, b, t, back, front))
        p = [(l,b,front),(r,b,front),(r,t,front),(l,t,front),
             (l,b,back),(r,b,back),(r,t,back),(l,t,back)]
        for ids in [(0,1,2,3),(5,4,7,6),(4,0,3,7),(1,5,6,2),(3,2,6,7),(4,5,1,0)]:
            self.quad(mat, tone, [p[i] for i in ids], fine)

    def pane(self, mat, tone, l, r, b, t, d):
        self.quad(mat, tone, [(l,b,d),(r,b,d),(r,t,d),(l,t,d)], photo=True)


def casement(e, l, r, b, t, d, seed, timber=False):
    """A recessed track, photographic backing, folded curtains and two leaves."""
    mid = (l+r)*.5
    alloy = (0.19,0.108,0.064) if timber else (0.31,0.34,0.33)
    e.pane('room', (.86,.85,.81), l, r, b, t, d)
    for x in (l+.029,mid,r-.029):
        e.box('alloy', alloy, x-.029,x+.029,b,t,d+.03,d+.145)
    for y in (b+.033,t-.033):
        e.box('alloy', alloy, l,r,y-.033,y+.033,d+.03,d+.145)
    e.box('alloy', alloy, l,r,t-.43,t-.394,d+.065,d+.148,True)
    if seed % 5 != 1:
        fabric = [(0.58,.49,.34),(.37,.40,.37),(.78,.72,.59),(.35,.25,.19)][seed%4]
        # Two asymmetric gathered panels retain real depth at grazing angles.
        for side, amount in [(1,.11+.048*(seed%4)),(-1,.12+.05*((seed*3)%7))]:
            x0 = l if side == 1 else r-amount*(r-l)
            for j in range(8):
                x = x0+amount*(r-l)*j/8
                xx = x+amount*(r-l)/8
                a, c = d+.018+.03*(j%2), d+.048-.03*(j%2)
                e.quad('linen', fabric, [(x,b+.12,a),(xx,b+.12,c),(xx,t-.085,c),(x,t-.085,a)], True)
    for a, c in [(l+.053,mid-.023),(mid+.023,r-.053)]:
        e.pane('glass', (.22,.30,.34), a,c,b+.063,t-.063,d+.092)
    if seed%4 == 1:
        for i in range(6+(seed%3)*6):
            z = t-.085-i*.061
            e.quad('alloy', (.47,.43,.36), [(l,z-.045,d+.074),(r,z-.045,d+.074),
                                            (r,z,d+.039),(l,z,d+.039)], True)


def diamantis():
    # Two street-facing chords of municipal building 725. Repeat a four
    # storey section vertically on the original 2.9 m floor grid.
    corner = (-97.17,225.17)
    for side, (start, end, bays) in enumerate([
            (corner,(-87.41,230.57),3), ((-101.08,232.86),corner,2)]):
        e = Elevation('diamantis', start, end, 23.2)
        w = e.length
        for k in range(4):
            y = k*FLOOR
            ivory = (.84,.78,.66)
            e.box('stone', ivory, -.035,w+.035,y-.215,y+.055,-.03,1.49)
            e.box('stone', (.64,.57,.45), -.035,w+.035,y-.24,y-.194,1.37,1.506)
            e.box('alloy', (.19,.18,.15), 0,w,y+.055,y+.125,1.37,1.468)
            e.box('alloy', (.41,.43,.40), 0,w,y+1.035,y+1.088,1.38,1.47)
            for x in (0,w):
                e.box('stone', ivory, x-.07,x+.07,y+.054,y+2.69,-.01,1.37)
            for j in range(bays):
                l, r = j*w/bays, (j+1)*w/bays
                if j:
                    e.box('stone', ivory, l-.13,l+.13,y+.05,y+2.69,-.01,.70)
                e.box('stucco', (.76,.70,.59), l,r,y+2.34,y+2.69,0,.46)
                e.box('stone', (.36,.34,.29), l,r,y+.05,y+.19,0,.42)
                casement(e,l+.07,r-.07,y+.18,y+2.38,.211,k*3+j+side*7)
                if j and (j+k)%2:
                    e.box('alloy', (.2,.21,.20), l-.024,l+.024,y+.07,y+2.67,.69,1.39,True)
                for i in range(3):
                    x = l+i*(r-l)/3
                    e.pane('rail', (.24,.39,.43),x+.012,x+(r-l)/3-.012,y+.12,y+1.048,1.423)
                    e.box('alloy', (.26,.30,.30), x-.013,x+.013,y+.094,y+1.05,1.38,1.45,True)


def mural():
    # The lower fibre-cement mural, grade and parapet stay with solano.js.
    # Existing grilles project 13.5 cm. Build the reveal in front of them.
    e = Elevation('mural',(-112.794762,174.649643),(-124.875907,165.758865),15.7021)
    cream = (.88,.77,.59)
    last = 0
    for j, x in enumerate([1.9,5.5,9.1,12.7]):
        l, r = x-1.21, x+1.21
        e.box('stucco',cream,last,l,3,6.02,-.02,.35)
        e.box('stucco',cream,l,r,3,3.33,-.02,.35)
        e.box('stucco',cream,l,r,5.66,6.02,-.02,.35)
        casement(e,l,r,3.32,5.68,.143,j+2,True)
        for a in [l,r]:
            e.box('brick',(.60,.47,.39),a-.079,a+.079,3.28,5.82,.34,.421)
        e.box('stone',(.78,.69,.52),l-.13,r+.13,5.66,5.81,.34,.462)
        e.box('stone',(.57,.52,.42),l-.10,r+.10,3.235,3.34,.19,.58)
        # Shallow wrought-iron guards retain the four original openings.
        for k in range(18):
            u = l+.025+(r-l-.05)*k/17
            e.box('alloy',(.06,.052,.044),u-.009,u+.009,3.34,4.17,.504,.525,True)
        for z in [3.42,4.03,4.16]:
            e.box('alloy',(.069,.059,.047),l,r,z,z+.037,.49,.54)
        last = r
    e.box('stucco',cream,last,e.length,3,6.02,-.02,.35)
    for b,t,d in [(2.92,3.03,.407),(5.98,6.08,.439),(6.08,6.33,.37),(6.33,6.425,.51)]:
        e.box('stone',cream,0,e.length,b,t,-.025,d)


if __name__ == '__main__':
    diamantis()
    mural()
