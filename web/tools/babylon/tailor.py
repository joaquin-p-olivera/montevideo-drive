"""Build the original Buceo outfits over CC0 MakeHuman head and hand geometry.

Usage: python tools/babylon/tailor.py /path/to/base.obj
All positions are metres in the playable avatar's bind pose (+X forward).
"""
import gzip
import hashlib
import json
from math import cos, sin, pi, exp
from pathlib import Path
import struct
import sys

import numpy as np

OUT = Path(__file__).resolve().parents[2] / 'public/models/buceo'
SOURCE = 'd26635e9326e3cca30778fd7b9c00062b03cce09'


def anatomy(path):
    raw = path.read_bytes()
    if hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest() != SOURCE:
        raise ValueError('Expected the CC0 MakeHuman community base mesh')
    verts, faces, group = [], [], ''
    for line in raw.decode().splitlines():
        if line.startswith('v '):
            verts.append([float(s) for s in line.split()[1:4]])
        if line.startswith('g '):
            group = line.split()[1]
        if line.startswith('f ') and group == 'body':
            faces.append([int(i.split('/')[0])-1 for i in line.split()[1:]])
    return np.array(verts), faces


JOINTS = [('hips', None, (0, .986, 0)), ('windbreaker', 0, (0, 0, 0)),
          ('head', 1, (.006, .548, 0)), ('ponytail', 2, (-.166, .215, 0))]
for side, sign in [('left', -1), ('right', 1)]:
    j = len(JOINTS)
    JOINTS.extend([(side+'-thigh', 0, (0, 0, .092*sign)),
                   (side+'-calf', j, (0, -.455, 0)),
                   (side+'-shoe', j+1, (0, -.455, 0)),
                   (side+'-sleeve', 1, (0, .441, .209*sign)),
                   (side+'-forearm', j+3, (0, -.298, 0))])


def rgb(value):
    return np.array([(value >> shift & 255)/255 for shift in (16, 8, 0)])**2.2


# The top band contains three 418-pixel face charts and a shared hair swatch.
# Each garment chart below uses landmarks in a 540 by 360 fitting frame.
# Rows encode bind height, photograph ordinate and the left/right edges
# of the front and back pieces. Sleeves and legs use mirrored patterns.
PATTERNS = [
    dict(body=[
        (.921,169,117,196,339,420),(1.06,145,120,194,344,419),
        (1.18,120,124,190,350,412),(1.32,95,124,190,347,412),
        (1.444,73,122,192,345,414),(1.493,62,132,183,352,407),
        (1.55,55,141,174,358,402)],
        arm=[(.85,172,80,93,440,455),(.93,159,81,100,436,454),
             (1.13,127,92,116,422,447),(1.31,94,107,127,408,431),
             (1.43,77,116,131,405,422),(1.473,70,122,132,406,416)],
        leg=[(.11,329,116,136,396,417),(.53,260,119,141,391,414),(.65,230,121,144,388,412),
             (.78,209,120,150,386,415),(.94,179,119,154,381,417)]),
    dict(body=[
        (.906,171,112,188,348,426),(1.16,121,114,184,353,423),
        (1.325,92,112,188,353,425),(1.44,70,113,187,350,426),
        (1.49,61,124,178,361,415),(1.533,54,132,169,368,409)],
        arm=[(.85,171,68,79,456,468),(.95,154,73,91,446,464),
             (1.12,125,84,106,429,454),(1.33,94,98,115,420,439),
             (1.43,75,107,119,420,433),(1.47,68,112,120,417,424)],
        leg=[(.11,327,109,132,404,427),(.53,260,111,135,400,425),
             (.8,207,111,146,390,427),(.94,179,114,148,389,422)]),
    dict(body=[
        (.777,204,110,194,341,428),(.95,173,113,194,344,425),
        (1.16,128,127,178,358,410),(1.31,100,125,180,357,411),
        (1.44,70,122,183,352,417),(1.49,61,126,179,356,412),
        (1.563,51,130,175,365,404)],
        arm=[(.85,173,79,91,445,458),(.94,157,84,100,438,453),
             (1.12,126,95,114,422,442),(1.3,94,106,122,411,431),
             (1.429,77,114,126,407,423),(1.469,67,121,128,405,415)],
        leg=[(.11,338,117,136,400,421),(.53,267,118,140,397,418),
             (.8,216,117,148,389,419),(.96,212,117,148,389,419)]),
]


def uv(style, material, point):
    x,y,z = point
    u,v = 27,31
    if material == "face":
        center, gap, eye, nose, lips = [(218,67,249,335,400),(629,73,242,326,393),
                                        (1053,68,250,335,401)][style]
        breadth = [.096,.104,.099][style]
        u = center - gap*max(-1.97,min(1.97,z/(.31*breadth)))
        v = np.interp(y,[1.521,1.545,1.598,1.624,1.673,1.742,1.794],
                        [535,498,lips,nose,eye,106,92])
        # At grazing angles sample the temples instead of projecting
        # a second mouth and eyes through the back of the head.
        if x < .05:
            w = max(0,min(1,(.05-x)/.03))
            u = u*(1-w)+(center-(1 if z>0 else -1)*gap*1.78)*w
            v = v*(1-w)+305*w
    if material == "hair":
        u = max(1260,min(1666,1455-1610*z+350*x))
        v = max(6,min(550,18+(1.8-y)*1650))
    return (u/2048,v/2048)


class Tailor:
    def __init__(self, style):
        self.p, self.col, self.ids, self.w, self.tri = [], [], [], [], []
        self.style = style
        self.panels = []
        self.eyes = []
        self.seams = []
        self.uv = []
        self.mapping = "solid"
        self.n = 28 if style == 0 else 14

    def panel(self, part, tint=None):
        # Runs are only consumed when a pooled mesh changes occupant.
        if self.panels and self.panels[-1][0] == len(self.p):
            self.panels.pop()
        self.panels.append([len(self.p), part, tint.tolist() if tint is not None else None])

    def vertex(self, p, colour, joint):
        a, b, t = joint if isinstance(joint, tuple) else (joint, 0, 0)
        self.uv.append(uv(self.style, self.mapping, p))
        if a in (2, 3):
            p = (p[0],p[1],p[2]*1.045)
        self.p.append(p)
        self.ids.append([a, b, 0, 0])
        self.w.append([1-t, t, 0, 0])
        self.col.append([*colour, 1])
        return len(self.p)-1

    def loft(self, rings, colour, bone, n=None, fold=0):
        n = n or self.n
        base = len(self.p)
        for k, (y, rx, rz, x, z) in enumerate(rings):
            for j in range(n):
                a = 2*pi*j/n
                ripple = sin(6*a+14*y)*sin(3*a-20*y) + .47*cos(55*y+3*a)
                scale = 1+fold*ripple
                # The straight bind ankle is at 76 mm. GE places it at 90 mm in stance.
                height = y-.014 if bone in (6, 11) else y
                point = (x+rx*scale*cos(a), height, z+rz*scale*sin(a))
                shade = .92+.08*sin(pi*k/(len(rings)-1)) + fold*3*ripple
                if fold:
                    shade *= .89+.11*cos(2*a)
                    if bone == 1 or callable(bone):
                        shade *= 1-.22*exp(-((y-1.464)/.055)**2)
                self.vertex(point, colour*shade, bone(y) if callable(bone) else bone)
                if k:
                    i = base+(k-1)*n+j
                    r = base+(k-1)*n+(j+1) % n
                    self.tri.extend([(i, i+n, r), (r, i+n, r+n)])
        last = base+(len(rings)-1)*n
        for j in range(1, n-1):
            self.tri.extend([(base, base+j, base+j+1), (last, last+j+1, last+j)])

    def garment(self, part, rings, colour, bone, side=1):
        # Separate front and rear islands share positions, weights and
        # normals along both side seams. No triangle spans atlas charts.
        pattern = np.asarray(PATTERNS[self.style][part])
        half = 14 if self.style == 0 else 10 if part == "body" else 9
        offset = [(0,560),(1024,560),(0,1296)][self.style]
        for k,(y,rx,rz,x,z) in enumerate(rings):
            v,l,r,b,c = [np.interp(y,pattern[:,0],col) for col in pattern.T[1:]]
            first = len(self.p)
            for back,(left,right) in enumerate([(l,r),(b,c)]):
                lining = False
                for j in range(half+1):
                    a = pi*(j/half-.5+back)
                    ripple = sin(4*a+27*y)*cos(5*a-14*y)+.5*cos(61*y+3*a)
                    scale = 1+(.022 if part == 'body' else .043)*ripple
                    depth = rx*scale*cos(a)
                    pigment = colour
                    # Keep the knitted scarf and undershirt independent of
                    # the jacket pigment when a new walker claims the slot.
                    if self.style and part == "body" and not back:
                        accent = abs(sin(a)) < (.316 if self.style == 1 else .69) and (
                            self.style == 1 or y>1.416)
                        if accent != lining:
                            if accent:
                                self.panel(-1)
                            else:
                                self.panel(0,colour)
                            lining = accent
                        if accent:
                            pigment = rgb(0x796f63 if self.style == 1 else 0x958568)
                            depth -= .008 if self.style == 1 else -.009
                    h = y
                    shade = (.78+.22*abs(cos(a))) * (1+.068*ripple)
                    if part == 'body':
                        if self.style == 2 and not lining:
                            shade *= .62
                        if self.style == 2 and y>1.42:
                            depth += .024*cos(a)+.009*sin(y*135+4*a)
                            shade *= .67+.33*cos(y*126+3*a)
                        if self.style == 1 and y>1.444:
                            h -= max(0,cos(a))**4*(y-1.444)*.43
                        if not self.style and y>1.42:
                            depth -= .044*max(0,-cos(a))
                            h -= max(0,1-abs(cos(a)))*.015
                        # Offset the rear panel around the padded daypack.
                        if self.style == 0 and back:
                            padding = min(1,max(0,(y-.965)*12),max(0,(1.458-y)*10))
                            depth -= (.242+rx*cos(a)+x-.32*abs(y-1.205)**1.45)*padding*min(1,abs(cos(a))*1.57)**4
                        if y>1.47:
                            h += .029 * (1-cos(a)) * min(1,(y-1.47)*14)
                        shade *= 1-.38*exp(-((y-1.515)/.077)**2)
                    if part == 'arm':
                        if self.style == 2:
                            shade *= .62
                        shade *= .85+.15*side*sin(a)
                        h -= max(0,y-1.38)*.17*side*sin(a)
                    if part == 'leg':
                        if self.style == 2:
                            shade *= .82
                        shade *= 1-.54*min(1,max(0,(y-rings[-1][0]+.13)/.11))
                    joint = bone(y)
                    if part == 'body' and self.style == 2 and y < .86:
                        # Below the pelvis both sides travel with the thighs.
                        # Interpolate across the centre instead of tearing the
                        # front placket when one leg leads the other.
                        joint = (4, 9, min(1,max(0,.5+sin(a)*1.35)))
                    i = self.vertex((x+depth,h,z+rz*scale*sin(a)),pigment*shade,joint)
                    inset = .85 if part != 'body' else .975
                    u = (left+right+(right-left)*inset*sin(a)*side*(1 if back else -1))*.5
                    ordinate = v
                    if not back and part == 'body' and not self.style:
                        ordinate = max(v,73-6*abs(sin(a)))
                        if y > 1.45:
                            self.p[i] = (self.p[i][0],h-(y-1.45)*.38*max(0,cos(a))**4,self.p[i][2])
                    self.uv[i] = ((offset[0]+u*1024/540)/2048,(offset[1]+ordinate*736/360)/2048)
                    if k and j:
                        prev = previous + (i-first)
                        self.tri.extend([(prev-1,i-1,prev),(prev,i-1,i)])
            previous = first
            self.seams.extend([(first,first+2*half+1),(first+half,first+half+1)])
            if k == len(rings)-1 and part == 'body':
                # Fold the collar back against the neck with a dark lining.
                # A flat cap here would bridge the V in front of the chin.
                for j in range(2*(half+1)):
                    i = first+j
                    px,py,pz = self.p[i]
                    point = (px*.53,py-.029,pz*.51)
                    inner = self.vertex(point,colour*.064,bone(y))
                    self.uv[inner] = self.uv[i]
                    if j % (half+1):
                        self.tri.extend([(i-1,inner-1,i),(i,inner-1,inner)])
            elif k in (0,len(rings)-1):
                # Duplicate cap vertices with a constant UV to keep shadows
                # inside the opening and avoid pulling in the opposite panel.
                rim = []
                for i in [*range(first,first+half),*range(first+half+1,first+2*half+1)]:
                    value = .048 if part == 'body' else .18
                    joint = (*self.ids[i][:2],self.w[i][1])
                    rim.append(self.vertex(self.p[i],colour*value,joint))
                for j in range(1,len(rim)-1):
                    face = (rim[0],rim[j],rim[j+1])
                    self.tri.append(face[::-1] if k else face)

    def oval(self, pos, radii, colour, joint, n=12):
        x, y, z = pos
        a, b, c = radii
        steps = max(5, n//2)
        self.loft([(y+b*sin(u), a*cos(u), c*cos(u), x, z)
                   for u in np.linspace(-1.54, 1.54, steps+1)], colour, joint, n)

    def patch(self, source, valid, convert, joint):
        vertices, faces = source
        ids = {}
        for face in faces:
            if not all(valid[k] for k in face):
                continue
            for k in face:
                if k not in ids:
                    ids[k] = self.vertex(*convert(*vertices[k]), joint)
            for i in range(1, len(face)-1):
                self.tri.append((ids[face[0]], ids[face[i]], ids[face[i+1]]))

    def portrait(self, source, skin, hair):
        x, y, z = source[0].T
        breadth = [.096, .104, .099][self.style]
        def face(u, v, w):
            # Broader jaw and lower cheeks on the commuter. Keep the eye
            # and mouth landmarks fixed while fitting the three heads.
            jaw = exp(-((v-6.54)/.34)**2)
            scale = [1-.04*jaw,1+.16*jaw,1+.02*jaw][self.style]
            tint = skin*(.72+.28*min(1,max(0,(v-6.12)*2)))
            y = 1.534+(v-5.97)*.106
            y -= max(0,y-1.72)*(.32 if self.style == 1 else .22)
            return ((w-.52)*.104,y,-u*breadth*scale),tint
        self.panel(2, skin)
        self.mapping = "face"
        self.patch(source, (y>6.05) & (abs(x)<.66+(y>6.25)), face, 2)
        self.mapping = "solid"
        self.loft([(1.446,.083,.087,-.006,0),(1.489,.064,.067,-.009,0),
                   (1.519,.059,.058,-.012,0),(1.557,.053,.051,-.009,0),
                   (1.587,.061,.057,-.008,0)],skin*.63,1)
        for i in range(len(self.p)-3*self.n,len(self.p)):
            px,py,pz = self.p[i]
            # Bake a soft occlusion crescent under the jaw, following
            # the throat around to the sides without a horizontal band.
            falloff = .93-.61*exp(-((py-1.553+.39*abs(pz))/.04)**2)
            self.col[i][:3] = list(skin*falloff)
        for d in (-1, 1):
            self.mapping = "face"
            zz = d*breadth*.31
            first = len(self.p)
            self.oval((.076,1.673,zz),(.016,.012,.015),skin,2,16)
            self.eyes.append([first,len(self.p)])
        self.panel(3,hair)
        self.mapping = "hair"
        # A single curved scalp with a temple cutout replaces the stacked cap.
        start = len(self.p)
        for j in range(41):
            a = (j/40-.5)*2*pi
            front = max(0, cos(a))
            end = 1.628+.082*cos(a)+.026*front**3+.004*sin(19*a)+.009*sin(4*a)
            if self.style == 1:
                end = 1.645+.112*cos(a)+.006*sin(19*a)-.006*cos(7*a)
            if self.style == 2:
                end -= .014*(1-front)+.014*sin(4*a)
            for i in range(13):
                t = i/12
                top = 1.79 if self.style == 1 else 1.804
                y = end + (top-end)*sin(t*pi/2)
                k = max(.02,min(.998,(y-1.706)/(top-1.706)))
                r = (1-k*k)**.5*(1+.015*cos(a*17)-.025*(1-t)**18)
                if self.style == 2:
                    r *= 1+.31*(1-t)+.084*sin(11*a+8*t)+.05*cos(14*a-10*t)
                if self.style == 1:
                    r *= .984+.018*sin(31*a+5*t)
                if not self.style:
                    r *= 1-.116*(1-t)**1.5+.025*sin(18*a+7*t)
                sweep = [.007,.004,-.014][self.style]*t**2
                self.vertex((-.006+(.116+.016*front)*r*cos(a),y,.09*r*sin(a)+sweep),
                            hair*(.91+.2*cos(5*a)+.16*sin(18*a+7*t)),2)
                if j and i:
                    q=len(self.p)-1
                    self.tri.extend([(q-14,q-13,q),(q-14,q,q-1)])
        for j in range(1,40):
            self.tri.append((start+12,start+12+13*j,start+25+13*j))
        if self.style == 2:
            # Short curls turn out at the jaw and cast into the scarf.
            for d in (-1,1):
                for i in range(9):
                    t = .018*i
                    knots = []
                    for k in range(8):
                        f = k/7
                        wave = sin(k*2+i)
                        size = [.003,.019,.023,.026,.02,.025,.019,.013][k]
                        knots.append((1.524+.22*f+.017*sin(i)*(1-f),size,size*.82,
                                      .068-t+.012*wave-.028*f*f,
                                      d*(.091+.023*sin(f*pi)+.012*wave-.018*f*f)))
                    self.loft(knots,hair*(.4+.31*(i%4)),2,6)
        if self.style == 0:
            # Tapered temple strands sweep forward and then back to the crown.
            for d in (-1,1):
                for i in range(5):
                    t = .004*i
                    self.loft([(1.589+t+i*.009,.001,.001,.046-t,d*(.066+t)),
                               (1.665,.006,.006,.048+t,d*(.077-t*.45)),
                               (1.712,.011,.009,.069+t,d*(.06-t*.6)),
                               (1.754,.014,.012,.065,d*(.045-t)),
                               (1.793,.018,.015,.018,d*(.031-t))],
                              hair*(.65+.41*(i%3)),2,7)
                for i in range(8):
                    a = .011*i
                    self.loft([(1.628+a,.001,.001,.012+a,d*(.077-.13*a)),
                               (1.671+a,.009,.006,.033+a,d*(.083-.33*a)),
                               (1.725+.6*a,.018,.01,.046+.45*a,d*(.076-.55*a)),
                               (1.785,.019,.009,-.012,d*(.045-.4*a))],
                              hair*(.6+.22*(i%4)),2,6)
            self.oval((-.105,1.728,0),(.066,.063,.052),hair,2)
            self.oval((-.153,1.733,0),(.023,.041,.036),rgb(0x29394d),2)
            for j in range(12):
                a = j*pi/6
                self.loft([(1.46+.03*sin(a),.009,.008,-.20+.022*cos(a),.022*sin(a)),
                           (1.55,.026,.018,-.189+.03*cos(a),.032*sin(a)),
                           (1.66,.026,.021,-.204+.027*cos(a),.03*sin(a)),
                           (1.746,.017,.017,-.157+.013*cos(a),.018*sin(a))],
                          hair*(.65+.45*abs(sin(5*a))),3,10)

    def hands(self, source, skin, d, bone):
        x, y, z = source[0].T
        pivot = np.array([d*4.3118,2.4518,1.7566])
        axis = np.array([d*.47,-1.15,1.25])
        axis /= np.linalg.norm(axis)
        lateral = np.cross(axis, [0,0,1])
        lateral /= np.linalg.norm(lateral)
        front = np.cross(lateral, axis)
        def hand(u,v,w):
            delta = np.array([u,v,w])-pivot
            length = delta.dot(axis)
            curl = max(0, length-.84)**2
            # Relax the thumb toward the index finger and turn the palm
            # toward the thigh instead of displaying a splayed hand.
            palm = .094*delta.dot(front)-.027*curl
            edge = .083*delta.dot(lateral)*d
            edge -= .51*max(0,edge-.014)+.015*curl
            return (palm+.4*edge,.887-.102*length+.008*curl,
                    d*(.209+.87*edge-.4*palm)), skin*(.78+.14*sin(length*11))
        self.patch(source, (x*d>3.64) & ((source[0]-pivot)@axis>-.22), hand, bone)

    def outfit(self, source):
        coat, denim, skin, hair, accent = map(rgb, [
            (0xb94f2d,0x313f55,0xd39372,0x241c18,0xc6bc9c),
            (0x673538,0x403f42,0xbb815d,0x362b26,0x927351),
            (0x303033,0x846545,0xbd8566,0x2a1e18,0xc5a990),
        ][self.style])
        self.portrait(source, skin, hair)
        self.mapping = "solid"
        if not self.style:
            coat = denim = np.ones(3)
        self.panel(0, coat)
        width = [.9,1.04,.93][self.style]
        def blend(a,b,mid,r):
            return lambda y: (a,b,min(1,max(0,.5+(mid-y)/r)))
        body = blend(1,0,1.017,.205)
        hem = [.921,.906,.777][self.style]
        flare = 1.19 if self.style == 2 else 1
        self.garment('body',[(y,x*flare if y<.86 else x,z*width,c,0) for y,x,z,c in [
            (hem,.132,.201,-.012),(hem+.017,.14,.207,-.012),(hem+.045,.14,.207,-.01),
            (1.016,.131,.184,-.012),(1.062,.128,.174,-.013),(1.094,.129,.169,-.008),
            (1.14,.117,.162,0),(1.18,.119,.161,.003),(1.205,.123,.165,.006),
            (1.29,.132,.178,.011),(1.334,.14,.186,.013),(1.365,.137,.192,.01),
            (1.419,.116,.197,.001),(1.453,.106,.188,0),(1.477,.102,.158,-.003),
            (1.492,.087,.116,-.005),(1.502,.085,.096,-.003),
            ([1.513,1.511,1.546][self.style],.08,.081,-.002)]],coat,body)
        # The trouser seat bridges the moving thighs under the hem.
        self.panel(1,denim)
        self.loft([(.839,.043,.038,-.012,0),(.866,.069,.086,-.01,0),
                   (.903,.094,.126,-.009,0),(.963,.095,.137,-.008,0)],
                  denim*.051 if not self.style else denim*.45,0,14)
        for d,j in [(-1,4),(1,9)]:
            self.panel(1, denim)
            z = d*.092
            knee = blend(j,j+1,.531,.125)
            def leg(y):
                return (j,0,min(1,(y-.81)/.2)) if y>.81 else knee(y)
            # Trim hidden trousers inside the resident's long coat. The
            # tucked ends use the same thigh transform as the moving hem.
            trouser = [
                (.092,.067,.059,0),(.116,.071,.064,-.006),(.145,.063,.058,.001),
                (.184,.068,.06,-.006),(.215,.064,.061,0),(.353,.077,.064,-.018),
                (.418,.076,.064,-.013),(.48,.071,.061,.005),(.505,.075,.064,.009),
                (.548,.076,.065,.005),(.568,.075,.064,.003),(.606,.081,.072,0),
                (.713,.091,.077,-.013),(.818,.1,.083,-.012),(.862,.105,.088,-.012),
                (.952,.097,.086,-.008),(.998,.064,.053,0)]
            if self.style == 2:
                trouser = [row for row in trouser if row[0]<.77]
                trouser.extend([(.773,.078,.066,-.005),(.808,.065,.05,-.003)])
            self.garment('leg',[(y,rx,rz,x,z-d*.015*min(1,max(0,(y-.61)/.24)))
                                for y,rx,rz,x in trouser],denim,leg,d)
            # The insole sits nine centimetres beneath the animated ankle.
            self.panel(-1)
            shoe = rgb(0x423d39) if not self.style else rgb(0x3b2c26)
            start = len(self.p)
            self.loft([(0,.137,.055,.056,z),(.009,.145,.058,.056,z),
                       (.024,.147,.059,.056,z),(.031,.142,.055,.056,z)],rgb(0x817966) if not self.style else rgb(0x25201c),j+2)
            self.panel(4, shoe)
            self.loft([(.025,.142,.057,.056,z),(.056,.138,.055,.056,z),
                       (.074,.128,.056,.044,z),(.104,.095,.055,.013,z),
                       (.145,.066,.054,-.012,z)],shoe,j+2)
            self.panel(-1)
            for k in range(5):
                self.oval((.052+.017*k,.14-.009*k,z),(.004,.004,.037),accent*.65,j+2,7)
            # Welts and stitched toe caps follow the taper of the shoe.
            self.loft([(.039,.035,.042,.157,z),(.061,.038,.046,.15,z),
                       (.077,.026,.039,.143,z)],shoe*.72,j+2,10)
            # A mild toe-out angle keeps both shoes aligned with each ankle.
            for i in range(start,len(self.p)):
                px,py,pz = self.p[i]
                self.p[i] = (px-.14*d*(pz-z),py,pz+.14*d*px)
            self.panel(2, skin)
            self.hands(source,skin,d,j+4)
            self.panel(0, coat)
            elbow = blend(j+3,j+4,1.129,.154)
            def sleeve(y):
                if y > 1.351:
                    return (j+3,1,min(1,(y-1.351)/.112))
                return elbow(y)
            self.garment('arm',[(y,r,r*.816,x,d*(.209-max(0,y-1.08)*.084-max(0,y-1.36)*.39))
                                for y,r,x in [
                (.85,.045,0),(.866,.048,0),(.902,.046,0),(.912,.056,.001),
                (.972,.06,.001),(1.046,.062,0),(1.08,.059,0),(1.103,.064,-.005),
                (1.127,.068,-.008),(1.155,.065,0),(1.192,.069,0),(1.201,.067,.004),
                (1.224,.07,-.001),(1.327,.07,.004),(1.37,.071,.002),(1.409,.069,0),
                (1.43,.065,-.01),(1.454,.054,-.01),(1.472,.018,-.01)]],coat,sleeve,d)

    def save(self, name):
        p, idx = np.asarray(self.p, '<f4'), np.asarray(self.tri, '<u2')
        a,b,c = p[idx].transpose(1,0,2)
        normals = np.zeros_like(p)
        cross = np.cross(b-a,c-a)
        for v in idx.T:
            np.add.at(normals,v,cross)
        for left,right in self.seams:
            normals[left] = normals[right] = normals[left]+normals[right]
        normals /= np.maximum(1e-10,np.linalg.norm(normals,axis=1)[:,None])
        raw = bytearray()
        nodes, bind = [], []
        for key,parent,xyz in JOINTS:
            pos = np.array(xyz, dtype=float)
            if parent is not None:
                nodes[parent].setdefault('children',[]).append(len(nodes))
                pos -= bind[parent][3,:3]
            nodes.append(dict(name=key,translation=list(xyz)))
            inv = np.eye(4)
            inv[3,:3] = -pos
            bind.append(inv)
        nodes.append(dict(mesh=0,skin=0,name=name))
        views, accessors = [], []
        def put(array, kind, component=5126):
            raw.extend(bytes(-len(raw)%4))
            view = dict(buffer=0, byteOffset=len(raw), byteLength=array.nbytes)
            a = dict(bufferView=len(views),componentType=component,count=len(array),type=kind)
            if kind == 'VEC3':
                a.update(min=array.min(0).tolist(),max=array.max(0).tolist())
            views.append(view)
            accessors.append(a)
            raw.extend(array.tobytes())
            return len(views)-1
        attrs = dict(TEXCOORD_0=put(np.array(self.uv,'<f4'),'VEC2'),POSITION=put(p,'VEC3'), NORMAL=put(normals,'VEC3'),
                     COLOR_0=put(np.clip(self.col,0,1).astype('<f4'),'VEC4'),
                     JOINTS_0=put(np.array(self.ids,'u1'),'VEC4',5121),
                     WEIGHTS_0=put(np.array(self.w,'<f4'),'VEC4'))
        skin = dict(joints=list(range(len(bind))),skeleton=0,
                    inverseBindMatrices=put(np.array(bind,'<f4'),'MAT4'))
        primitive = dict(attributes=attrs,indices=put(idx.flatten(),'SCALAR',5123))
        raw.extend(bytes(-len(raw)%4))
        if self.style:
            primitive["extras"] = dict(panels=self.panels)
        else:
            primitive["extras"] = dict(eyes=self.eyes)
        data = dict(asset=dict(version='2.0',generator='Buceo Tailor'),scene=0,
                    scenes=[dict(nodes=[0,len(bind)])],nodes=nodes,skins=[skin],
                    meshes=[dict(primitives=[primitive])],buffers=[dict(byteLength=len(raw))],
                    bufferViews=views,accessors=accessors)
        text = json.dumps(data,separators=(',',':')).encode()
        text += b' '*(-len(text)%4)
        glb = struct.pack('<4sIIII',b'glTF',2,28+len(text)+len(raw),len(text),0x4e4f534a)
        glb += text+struct.pack('<II',len(raw),0x004e4942)+raw
        out = OUT/(name+'.glb.gz')
        out.write_bytes(gzip.compress(glb,mtime=0))
        print(name,len(p),len(idx),out.stat().st_size)


if __name__ == '__main__':
    source = anatomy(Path(sys.argv[1]))
    for style, name in enumerate(('runner','commuter','resident')):
        artist = Tailor(style)
        artist.outfit(source)
        artist.save(name)
