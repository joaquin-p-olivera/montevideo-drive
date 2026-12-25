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
    """Local x follows the wall. Positive depth faces the street."""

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
    # The lower mural, grade and parapet stay with solano.js.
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



def returns():
    # The street photograph shows a continuous parapet around the exposed
    # corner. Connect the two non-orthogonal deck edges with a chamfer.
    x,y = -97.17,225.17
    west = (x-1.49*.891, y-1.49*.453)
    south = (x+1.49*.484, y-1.49*.875)
    e = Elevation('diamantis',west,south,23.2)
    w = e.length
    ivory = (.84,.78,.66)
    for k in range(4):
        y = k*FLOOR
        e.box('stone',ivory,0,w,y-.215,y+.055,-.12,.001)
        # Taper the deck back to the pier, leaving the two side decks clear.
        for z,top in [(y+.055,True),(y-.215,False)]:
            points = [(0,z,-.12),(w,z,-.12),(.52*w,z,-1.03),(.48*w,z,-1.03)]
            e.quad('stone',ivory,points if top else points[::-1])
        e.pane('rail',(.24,.39,.43),.03,w-.03,y+.12,y+1.048,-.048)
        for b,t in [(.055,.125),(1.035,1.088)]:
            e.box('alloy',(.32,.33,.30),0,w,y+b,y+t,-.104,-.016)


def pediment():
    # The small gable in the October 2026 street views sits above Grido.
    # Use the shop baseline, not the neighbouring house's higher datum.
    e = Elevation('mural',(-109.8953,176.783),(-112.794762,174.649643),14.95244)
    light, trim = (.81,.75,.65),(.24,.19,.148)
    e.box('stucco',light,0,3.6,3.62,5.95,-2.42,.125)
    for sign in [-1,1]:
        a,b = sorted([1.8,1.8+sign*1.85])
        z1,z2 = (5.93,6.52) if sign < 0 else (6.52,5.93)
        e.quad('stucco',light,[(a,5.9,.129),(b,5.9,.129),(b,z2,.129),(a,z1,.129)])
        for off in [0,.13]:
            e.quad('stone',trim,[(a,z1+off,.32),(b,z2+off,.32),
                                 (b,z2+.125+off,.32),(a,z1+.125+off,.32)])
        e.quad('stone',trim,[(a,z1+.255,.32),(b,z2+.255,.32),
                             (b,z2+.255,-2.42),(a,z1+.255,-2.42)])
        e.quad('stone',trim,[(a,z1,-2.42),(b,z2,-2.42),(b,z2,.32),(a,z1,.32)])
    e.pane('room',(.57,.54,.46),1.26,2.34,4.36,5.42,.147)
    for x in (1.2,2.4):
        e.box('stone',trim,x-.074,x+.074,4.28,5.42,.126,.306)
    for j in range(22):
        a,b = pi*j/22,pi*(j+1)/22
        def at(t,r,d):
            return (1.8+r*cos(t),5.42+r*sin(t),d)
        e.quad('stone',trim,[at(a,.53,.306),at(a,.68,.306),at(b,.68,.306),at(b,.53,.306)])
        e.quad('stone',trim,[at(a,.53,.15),at(a,.53,.306),at(b,.53,.306),at(b,.53,.15)])
        e.quad('alloy',(.091,.112,.135),[at(a,.002,.149),at(a,.54,.149),at(b,.54,.149),at(b,.002,.149)])
    e.box('alloy',trim,1.78,1.82,4.36,5.956,.16,.212)
    e.box('alloy',trim,1.26,2.34,5.38,5.43,.16,.212)
    e.box('stone',trim,1.025,2.575,4.238,4.36,.121,.373)


SIZE = 1024
SAMPLES = 32


def bake():
    """Bake open-sky irradiance and one diffuse return, without direct sun.

    Only broad surfaces get charts. The first white texel block is shared
    by small trim. Pad every chart before mip filtering. The scene BVH
    includes one more deck overhead at the four-storey repeat boundary.
    """
    verts, polygons, albedo, charts = [], [], [], []
    for (section, mat), group in faces.items():
        if mat in ('glass', 'rail'):
            continue
        for points, color, uv, width, height in group:
            offsets = [0]
            if section == 'diamantis-shell' and mat == 'stone' and points[0].z < 8.4:
                offsets.append(4*FLOOR)
            for z in offsets:
                polygons.append(tuple(range(len(verts), len(verts)+4)))
                verts.extend(p+Vector((0,0,z)) for p in points)
                albedo.append(Vector(color))
            if mat in ('stone','stucco','brick') and width*height > .10:
                charts.append((points, width, height))
    bvh = BVHTree.FromPolygons(verts,polygons)
    atlas = np.ones((SIZE,SIZE,4), dtype=np.float32)
    layout = {}
    # A cosine-weighted spiral keeps every texel reproducible.
    kernel = []
    for i in range(SAMPLES):
        u = (i+.5)/SAMPLES
        angle = i*pi*(3-sqrt(5))
        kernel.append((sqrt(u)*cos(angle),sqrt(u)*sin(angle),sqrt(1-u)))
    x, y, row = 0, 16, 0
    for p, w, h in sorted(charts,key=lambda entry:-entry[2]):
        m,n = max(2,round(18*w)),max(2,round(18*h))
        if x+m+6 > SIZE:
            x,y,row = 0,y+row,0
        if y+n+6 > SIZE:
            raise ValueError('Increase lightmap capacity')
        a, b = p[1]-p[0], p[3]-p[0]
        normal = a.cross(b).normalized()
        directions = [a.normalized()*s + b.normalized()*t + normal*f for s,t,f in kernel]
        pixels = np.ones((n,m,3), dtype=np.float32)
        for j in range(n):
            for i in range(m):
                pos = p[0]+a*((i+.5)/m)+b*((j+.5)/n)+normal*.008
                light = Vector((0,0,0))
                for ray in directions:
                    _,_,idx,dist = bvh.ray_cast(pos,ray,4.8)
                    if idx is None:
                        light += Vector((1,1,1))
                    else:
                        light += Vector((.14,.14,.14))+albedo[idx]*.34
                # Rain streaks gather below projecting edges and at joints.
                u = pos.x*.78 + pos.y*.62
                track = sin(8.1*u)+.53*sin(23*u)+.38*sin(40.5*u)
                streak = max(0,track-.43)*max(0,1-abs(normal.z))
                wash = min(1,.28+.44*((j+.5)/n)+.44*(1-light.x/SAMPLES))
                pixels[j,i] = light*(max(.52,1-.19*streak*wash)/SAMPLES)
        atlas[y:y+n+6,x:x+m+6,:3] = np.pad(pixels, ((3,3),(3,3),(0,0)),mode='edge')
        layout[id(p)] = [((x+3+s*m)/SIZE,(y+3+t*n)/SIZE) for s,t in units]
        x += m+6
        row = max(row,n+6)
    print('Irradiance charts',len(charts),'height',y+row)
    image = bpy.data.images.new('Rivera diffuse',width=SIZE,height=SIZE,alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(atlas.ravel())
    image.filepath_raw = str(DEST/'frontages-light.png')
    image.file_format = 'PNG'
    image.save()
    return layout


def export():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    layout = bake()
    palette = {}
    for (section, mat), group in faces.items():
        mesh = bpy.data.meshes.new(section+'-'+mat)
        mesh.from_pydata([v for p,*_ in group for v in p],[],
                         [tuple(range(4*i,4*i+4)) for i in range(len(group))])
        if mat not in palette:
            palette[mat] = bpy.data.materials.new('Rivera '+mat)
        mesh.materials.append(palette[mat])
        mesh.uv_layers.new(name='Surface')
        mesh.uv_layers.new(name='Light')
        colors = mesh.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='CORNER')
        mesh.color_attributes.active_color = colors
        for i,(points,color,uv,_,_) in enumerate(group):
            chart = layout.get(id(points),[(.005,.005)]*4)
            for j in range(4):
                mesh.uv_layers[0].data[4*i+j].uv = uv[j]
                mesh.uv_layers[1].data[4*i+j].uv = chart[j]
                colors.data[4*i+j].color = (*color,1)
        obj = bpy.data.objects.new(mesh.name,mesh)
        bpy.context.collection.objects.link(obj)
    bpy.ops.export_scene.gltf(filepath=str(DEST/'frontages.glb'),export_format='GLB',
                              export_vertex_color='ACTIVE',export_yup=True,
                              export_animations=False,export_cameras=False,export_lights=False)


if __name__ == '__main__':
    diamantis()
    returns()
    mural()
    pediment()
    export()
