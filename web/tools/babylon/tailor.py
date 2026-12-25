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


# Landmarks in the original 1254-square albedo sheet. The upper row
# follows three independent faces. The lower row supplies cloth and hair.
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
        u = 619-1610*z+350*x
        v = 588+(1.8-y)*1830
    if material == "coat":
        u = 218-775*z if x>0 else 107-365*z
        v = 634+(1.508-y)*995
    if material == "sleeve":
        u = 110+795*x
        v = 720+(1.47-y)*745
    if material == "jeans":
        u = 1041-1570*(abs(z)-.092)
        v = 599+(.998-y)*708
    return (max(9,min(1244,u))/1254,min(v,1242)/1254)


class Tailor:
    def __init__(self, style):
        self.p, self.col, self.ids, self.w, self.tri = [], [], [], [], []
        self.style = style
        self.panels = []
        self.eyes = []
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
        self.loft([(1.446,.084,.079,-.006,0),(1.501,.062,.064,-.004,0),
                   (1.565,.054,.052,-.003,0)],skin*.78,1)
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
            end = 1.622+.079*cos(a)+.038*front**3+.006*sin(11*a)+.006*sin(3*a)
            if self.style == 1:
                end = 1.65+.081*cos(a)+.011*front**2+.002*sin(14*a)
            if self.style == 2:
                end -= .121*(1-front)
            for i in range(13):
                t = i/12
                top = 1.79 if self.style == 1 else 1.804
                y = end + (top-end)*sin(t*pi/2)
                k = max(.02,min(.998,(y-1.706)/(top-1.706)))
                r = (1-k*k)**.5*(1+.015*cos(a*17)-.025*(1-t)**18)
                if self.style == 2:
                    r *= 1+.17*(1-t)
                if self.style == 1:
                    r *= .965+.017*sin(38*a+5*t)
                self.vertex((-.006+(.116+.016*front)*r*cos(a),y,.09*r*sin(a)),hair*(.95+.16*cos(5*a)),2)
                if j and i:
                    q=len(self.p)-1
                    self.tri.extend([(q-14,q-13,q),(q-14,q,q-1)])
        for j in range(1,40):
            self.tri.append((start+12,start+12+13*j,start+25+13*j))
        if self.style == 0:
            # Tapered temple strands sweep forward and then back to the crown.
            for d in (-1,1):
                for i in range(5):
                    t = .004*i
                    self.loft([(1.603+t,.001,.001,.039-t,d*.076),
                               (1.665,.006,.006,.048+t,d*(.077-t*.45)),
                               (1.712,.011,.009,.069+t,d*(.06-t*.6)),
                               (1.754,.014,.012,.065,d*(.045-t)),
                               (1.793,.018,.015,.018,d*(.031-t))],
                              hair*(.65+.41*(i%3)),2,7)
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
            return (.103*delta.dot(front)-.032*curl,.883-.104*length+.016*curl,
                    .209*d+.096*delta.dot(lateral)-d*.028*curl), skin*(.86+.12*sin(length*11))
        self.patch(source, (x*d>3.64) & ((source[0]-pivot)@axis>-.22), hand, bone)

    def outfit(self, source):
        coat, denim, skin, hair, accent = map(rgb, [
            (0xb94f2d,0x313f55,0xd39372,0x392421,0xc6bc9c),
            (0x4d655d,0x373943,0x995d3d,0x2b201b,0x927351),
            (0x714347,0x465774,0xb97f63,0x877363,0xc5a990),
        ][self.style])
        self.portrait(source, skin, hair)
        self.panel(0, coat)
        self.mapping = "coat"
        width = [1,1.09,.98][self.style]
        def blend(a,b,mid,r):
            return lambda y: (a,b,min(1,max(0,.5+(mid-y)/r)))
        body = blend(1,0,1.017,.205)
        hem = [.919,.931,.854][self.style]
        self.loft([(y,x,z*width,c,0) for y,x,z,c in [
            (hem,.151,.212,-.012),(hem+.017,.153,.215,-.012),(hem+.045,.149,.208,-.01),
            (1.023,.143,.196,-.012),(1.055,.129,.18,-.013),(1.094,.133,.168,-.008),
            (1.142,.116,.158,0),(1.18,.115,.159,.003),(1.205,.12,.163,.006),
            (1.29,.137,.178,.011),(1.334,.141,.19,.013),(1.365,.144,.196,.01),
            (1.419,.127,.216,.001),(1.453,.115,.185,0),(1.477,.102,.158,-.003),(1.498,.09,.112,-.005),
            (1.515,.084,.079,-.003)]],coat,body,fold=.055)
        self.mapping="solid"
        if self.style == 1:
            self.panel(-1)
            # T-shirt visible between the open lapels.
            self.loft([(1.07,.014,.026,.125,0),(1.172,.014,.046,.121,0),
                       (1.265,.017,.057,.146,0),(1.353,.021,.069,.155,0),
                       (1.425,.022,.073,.123,0),(1.499,.017,.071,.083,0),(1.516,.014,.066,.08,0)],rgb(0xb4b2a7),1,14,fold=.052)
            self.panel(0,coat)
            self.mapping="sleeve"
            # Fold-over work shirt and contrast placket.
            for d in (-1,1):
                self.loft([(1.266,.008,.008,.165,d*.059),
                           (1.355,.019,.038,.159,d*.092),
                           (1.452,.034,.041,.105,d*.095),
                           (1.504,.05,.032,.027,d*.058)],coat*1.1,1,10)
        else:
            self.loft([(1.45,.12,.122,-.016,0),(1.49,.12,.109,-.019,0),
                   (1.524,.095,.094,-.015,0),(1.538,.092,.092,-.012,0)],
                  coat*.69,1,fold=.027)
        self.mapping="solid"
        # Tape and zipper teeth follow the jacket front through the waist.
        for side in (-1,1):
            self.loft([(y,.003,.003,x,side*(.009 if self.style!=1 else max(.009,(y-1.05)*.2))) for y,x in [
                (hem,.118),(1.02,.129),(1.14,.119),(1.205,.127),
                (1.334,.157),(1.365,.153),(1.42,.128),(1.49,.086)]],coat*.42,body,8)
            # Piped diagonal pockets follow the hips and share the jacket weights.
            for y0, shade in [(0,.29),(.009,.72)]:
                self.loft([(y+y0,.005,.007,x,side*z) for y,x,z in [
                    (hem+.065,.074,.161),(1.035,.086,.128),(1.078,.093,.096),
                    (1.112,.105,.067)]],coat*shade,body,7)
            self.panel(-1)
            self.oval((.094,1.473,side*.006),(.01,.02,.005),accent,1,8)
            self.panel(0, coat)
        if self.style == 0:
            self.panel(-1)
            pack = rgb(0x235259) if not self.style else rgb(0x483631)
            self.loft([(1.033,.056,.105,-.16,0),(1.051,.093,.134,-.16,0),
                       (1.133,.096,.148,-.169,0),(1.294,.097,.143,-.17,0),
                       (1.402,.078,.132,-.167,0),(1.438,.051,.094,-.167,0)],
                      pack,1,fold=.026)
            self.mapping="sleeve"
            self.oval((-.254,1.139,0),(.042,.085,.134),pack*.82,1,20)
            for d in [-1,1]:
                self.loft([(1.06,.044,.015,-.136,d*.133),(1.114,.053,.014,.077,d*.134),
                           (1.325,.029,.026,.117,d*.128),(1.433,.039,.02,.085,d*.137),
                           (1.489,.104,.02,-.024,d*.137),(1.467,.078,.019,-.019,d*.137)],
                          pack*.43,1,10)
            self.mapping="solid"
            self.oval((-.268,1.302,0),(.005,.029,.033),accent,1,14)
            for y,r in [(1.205,.114),(1.213,.109)]:
                self.oval((-.278,y,0),(.005,.003,r),pack*.33,1,12)
        for d,j in [(-1,4),(1,9)]:
            self.panel(1, denim)
            self.mapping="jeans"
            z = d*.092
            knee = blend(j,j+1,.531,.125)
            self.loft([(y,rx,rz,x,z) for y,rx,rz,x in [
                (.109,.052,.046,0),(.135,.063,.055,-.006),(.155,.057,.055,.001),
                (.184,.068,.06,-.006),(.215,.064,.061,0),(.353,.083,.07,-.018),
                (.418,.081,.068,-.013),(.48,.073,.062,.005),(.505,.08,.068,.009),
                (.548,.082,.069,.005),(.568,.078,.066,.003),(.606,.081,.072,0),
                (.713,.097,.082,-.013),(.818,.101,.081,-.012),(.862,.105,.078,-.012),(.952,.088,.069,-.008),
                (.998,.064,.053,0)]],denim,lambda y: (j,0,max(0,(y-.81)/.2)) if y>.81 else knee(y),fold=.035)
            for y in [.14,.158]:
                radius = .061 if y<.2 else .08
                self.loft([(y,radius,radius*.86,0,z),(y+.013,radius+.004,radius*.88,.003,z)],
                          denim*.77,knee,fold=.038)
            self.mapping="solid"
            # The insole sits nine centimetres beneath the animated ankle.
            self.panel(-1)
            shoe = rgb(0x756d64) if not self.style else rgb(0x3b2c26)
            self.loft([(0,.137,.055,.056,z),(.009,.145,.058,.056,z),
                       (.034,.147,.059,.056,z),(.04,.142,.055,.056,z)],rgb(0x5a534c),j+2)
            self.panel(4, shoe)
            self.loft([(.033,.142,.057,.056,z),(.056,.14,.058,.055,z),
                       (.074,.128,.056,.044,z),(.104,.08,.055,.01,z),
                       (.145,.066,.054,-.012,z)],shoe,j+2)
            self.panel(-1)
            for k in range(5):
                self.oval((.044+.014*k,.121-.008*k,z),(.005,.005,.042),accent,j+2,8)
            self.panel(2, skin)
            self.hands(source,skin,d,j+4)
            self.panel(0, coat)
            elbow = blend(j+3,j+4,1.129,.154)
            self.mapping = "sleeve"
            def sleeve(y):
                if y > 1.351:
                    return (j+3,1,min(1,(y-1.351)/.112))
                return elbow(y)
            self.loft([(y,r,r*.92,x,d*(.209-max(0,y-1.16)*.088-max(0,y-1.36)*.29)) for y,r,x in [
                (.866,.042,0),(.882,.047,0),(.908,.045,0),(.925,.053,.001),
                (.972,.06,.001),(1.046,.065,0),(1.08,.059,0),(1.103,.066,-.005),
                (1.127,.072,-.008),(1.155,.067,0),(1.192,.081,0),(1.201,.074,.004),(1.224,.08,-.001),(1.327,.075,.004),
                (1.37,.079,.002),(1.409,.075,0),(1.43,.068,-.01),(1.454,.054,-.01),(1.468,.015,-.01)]],
                      coat,sleeve,fold=.052)
            self.mapping="solid"
            self.loft([(.851,.05,.047,0,.209*d),(.889,.05,.047,0,.209*d)],coat*.49,elbow)

    def save(self, name):
        p, idx = np.asarray(self.p, '<f4'), np.asarray(self.tri, '<u2')
        a,b,c = p[idx].transpose(1,0,2)
        normals = np.zeros_like(p)
        cross = np.cross(b-a,c-a)
        for v in idx.T:
            np.add.at(normals,v,cross)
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
