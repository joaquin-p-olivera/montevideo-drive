"""Bridge the regional DE generator and Buceo's legacy quantized wall stream."""
import base64
from collections import defaultdict
import gzip
import json
from pathlib import Path
import struct
import subprocess

import numpy as np
from shapely import contains_xy, polygons, union_all, box
from facades import trusted_colors
from regional_pbr import module, facade
from regional_pbr_details import decorate
from regional_pbr_glb import Sector
from verify_panels import verify

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT/'public/assets'


def load():
    city = json.loads((ASSETS/'city.json').read_text())
    blob = base64.b64decode((ASSETS/'city.b64.txt').read_bytes())
    arrays = {}
    for key, m in city['arrays'].items():
        quant = m['type'] == 'u16q'
        a = np.frombuffer(blob, '<u2' if quant else m['type'], m['count'], m['offset']).reshape(-1, m['itemSize'])
        if quant:
            a = (m['min'] + a/65535*m['span']).astype('float32').astype(float)
        arrays[key] = a.squeeze()
    manual = subprocess.check_output(['node','--no-warnings','tools/panel-sites.mjs'],cwd=ROOT,text=True)
    return city['buildings'], arrays, set(json.loads(manual.splitlines()[-1]))


def observations(a):
    # Footprint numbers are unrelated to indices of the LiDAR reconstruction.
    # Match only points contained by one roof and keep the pipeline quality gate.
    ref = json.loads((ROOT.parent/'pipeline/reference/facade_colors.json').read_text())['buildings']
    accepted = trusted_colors(ref)
    tri = a['roof_idx'].reshape(-1,3)
    roofs = polygons(a['roof_pos'][tri,:2])
    owners = a['roof_bld'][tri[:,0]]
    samples = defaultdict(list)
    for row in ref:
        if row['footprint'] in accepted:
            ids = np.unique(owners[contains_xy(roofs,row['x'],row['y'])])
            if len(ids)==1:
                samples[int(ids[0])].append(row)
    return {i:rows[0] for i,rows in samples.items() if len(rows)==1}


def rectangles(a):
    # Group co-planar triangles with the same two plan endpoints. Keep the
    # roof triangles and cap any residual wedge above the cut in the client.
    groups = defaultdict(list)
    for t in np.flatnonzero(a['wall_front'][::3]):
        start = int(t*3)
        pts = a['wall_pos'][start:start+3]
        if np.linalg.norm(np.ptp(pts[:,:2],axis=0)) < 4.8:
            continue
        ends = tuple(sorted(set(map(tuple,pts[:,:2]))))
        if len(ends)==2:
            groups[(int(a['wall_bld'][start]),ends)].append(start)
    for (i,ends), pair in groups.items():
        pts = a['wall_pos'][np.add.outer(pair,range(3))]
        left = (pts[:,:,0]==ends[0][0]) & (pts[:,:,1]==ends[0][1])
        uv = np.stack([left.astype(float),pts[:,:,2]],axis=2)
        geom = union_all(polygons(uv))
        low = pts[:,:,2].min()
        high = min(pts[left,2].max(),pts[~left,2].max())
        if high-low<2.7 or not geom.covers(box(0,low,1,high)):
            continue
        yield i,np.array(ends),pair,low,high


def sites():
    buildings, a, manual = load()
    known = observations(a)
    inventory = json.loads((ASSETS/'props.json').read_text())
    details = inventory['bdetails']
    garages = np.array(inventory['houses']['garages'])
    props = {key:np.array(details[key]) for key in ('doors','awnings','acs')}
    chosen = {}
    roads = polygons(a['road_pos'][np.concatenate([a['road_idx'],a['road_concrete_idx']]).reshape(-1,3),:2])
    from shapely import STRtree
    from shapely.geometry import LineString, Point
    road_index = STRtree(roads)
    roofs = a['roof_idx'].reshape(-1,3)
    owners = a['roof_bld'][roofs[:,0]]
    roof_index = STRtree(polygons(a['roof_pos'][roofs,:2]))
    # Keep ambiguous corners, interrupted planes and commercial imagery
    # from the corridor review on the existing representation.
    manual.update([131,462,469,791,1210,1235])
    for i, ends, pair, low, high in rectangles(a):
        base,height,_,tower,style,material,r,g,b,fh,gh,shop = buildings[i]
        if i in manual or tower or style>1 or material>2 or shop:
            continue
        # Match the other shop rule in facade.js, including avenues without a permit.
        if style>=1 and a['wall_front'][pair[0]]>1:
            continue
        if low>base+.25 or high-low>19 or low<base-.25:
            continue
        first, last = ends
        width = np.linalg.norm(last-first)
        if not 4.8 <= width <= 21:
            continue
        axis = (last-first)/width
        normal = np.array([axis[1],-axis[0]])
        center = ends.mean(axis=0)
        ref = known.get(i)
        if ref:
            if (np.array([ref['x'],ref['y']])-center)@normal>0:
                normal *= -1
        else:
            # A municipal entrance can anchor a frontage independently of a
            # colour observation. Require a unique roof on the inward side
            # and a clear outward strip across the width, not just the centre.
            if not len(props['doors']) or height > 14 or width > 16:
                continue
            def side(sign):
                points = [center+axis*width*v+normal*sign*.45 for v in (-.38,0,.38)]
                return [set(owners[roof_index.query(Point(p), predicate='intersects')]) for p in points]
            left, right = side(-1), side(1)
            if left==[{i}]*3 and not any(right):
                pass
            elif right==[{i}]*3 and not any(left):
                normal *= -1
            else:
                continue
        ray = LineString([center+.3*normal,center+25*normal])
        hits = road_index.query(ray, predicate='intersects')
        if not len(hits):
            continue
        distance = min(Point(center).distance(roads[h]) for h in hits)
        if distance < 2:
            continue
        sight = LineString([center+1.2*normal,center+distance*normal])
        if len(roof_index.query(sight, predicate='intersects')):
            continue
        def on_wall(points, tolerance=.34):
            rel = points[:,:2]-first
            return np.flatnonzero((abs(rel@normal)<tolerance) & (rel@axis>-.1) & (rel@axis<width+.1))
        doors = on_wall(props['doors'])
        if len(doors)>1 or len(on_wall(props['awnings'],.85)) or len(on_wall(props['acs'])):
            continue
        if not ref:
            if len(doors)!=1 or len(on_wall(garages,1.1)):
                continue
            access = (props['doors'][doors[0],:2]-first)@axis
            if not .72 <= access <= width-.72 or abs(props['doors'][doors[0],2]-low)>.24:
                continue
            if np.hypot((props['doors'][doors[0],:2]-first)@normal,props['doors'][doors[0],2]-low)>.35:
                continue
        floors = max(1,round(1+(high-low-gh)/fh))
        candidate = dict(distance=distance, building=i, triangles=pair, ends=ends.tolist(), normal=normal.tolist(),
                         bottom=low, height=high-low, width=width, floors=floors, fh=fh, gh=gh,
                         material=['plaster','brick','concrete'][material], color=[r,g,b],
                         footprint=ref['footprint'] if ref else None, photos=ref['photos'] if ref else 0,
                         door=int(doors[0]) if len(doors) else None)
        if len(doors):
            candidate['access'] = float((props['doors'][doors[0],:2]-first)@axis)
        if i not in chosen or (len(doors)>0,width) > (chosen[i]['door'] is not None,chosen[i]['width']):
            chosen[i]=candidate
    return list(chosen.values())


def design(site):
    i = site['building']
    segment = (*np.asarray(site['ends']), np.array(site['normal']))
    wall = dict(wallId=str(i), buildingId=str(i), endpoints=np.round(site['ends'],3).tolist(),
                estimatedMaterial=site['material'], tintSRGB=site['color'], confidence='limited')
    info = dict(floors=site['floors'], heightM=site['height'], floorHeightM=site['fh'], groundHeightM=site['gh'])
    item = module(wall,segment,[0,0,0],site['bottom'],info,False)
    # Keep the municipal access on its projection. Never add a synthetic door.
    if 'access' in site:
        x = site['access']  # facade() already reverses the apertures when needed.
        rows = [o for o in item['openings'] if o['rectM'][1]>2.45 or
                o['rectM'][0] > x+.73 or sum(o['rectM'][::2]) < x-.73]
        rows.append(dict(rectM=[x-.52,0,1.04,2.27], status='municipal', kind='door'))
        item['openings'] = rows
    decorate(item,'buceo',False)
    # Neutral wear at ground level and under the cornice. Do not invent
    # survey-specific fixtures, pipes or transitions to adjacent roofs.
    item['finish'] = dict(weathering=dict(wear=.35), fixtures=[], roofEdge=False)
    if not site['photos']:
        for opening in item['openings']:
            if opening.get('feature')=='balcony':
                del opening['feature'], opening['nearRectM']
    return item


def bake_access(sector, item):
    """Approximate short-range sky visibility in the wall's own depth field.

    Rasterize the outward faces in the facade plane, then integrate the
    horizon over eight directions. Save the result independently of albedo.
    """
    origin, right = np.array(item['baseLocal']), np.array(item['right'])
    basis = np.stack([right,[0,1,0],np.cross(right,[0,1,0])]).T
    scale = 16
    width, height = np.ceil(np.array(item['sizeM'])*scale).astype(int)+3
    depth = np.full((height,width),-.13)
    faces = {}
    for name, groups in sector.groups.items():
        corners = []
        for _,_,p,r,u,_ in groups:
            corners.append(np.array([p,p+r,p+r+u,p+u]))
        local = (np.asarray(corners)-origin)@basis
        uv = local[:,:,:2]*scale+1
        for xyz, rect in zip(local,uv):
            if np.ptp(xyz[:,2]) > .001:
                continue
            a,b = np.floor(rect.min(axis=0)+.0001).astype(int).clip(0)
            c,d = np.ceil(rect.max(axis=0)-.0001).astype(int)
            if c>a and d>b:
                patch = depth[b:d,a:c]
                np.maximum(patch,xyz[0,2],out=patch)
        faces[name] = local
    padded = np.pad(depth,24,constant_values=-.13)
    horizon = np.zeros_like(depth)
    for dx,dy in ((1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)):
        slope = np.zeros_like(depth)
        for k in (1,2,3,5,8,12,18,24):
            x,y = 24+dx*k,24+dy*k
            delta = padded[y:y+height,x:x+width]-depth
            np.maximum(slope,delta*scale/(k*np.hypot(dx,dy)),out=slope)
        horizon += slope**2/(1+slope**2)
    from scipy.ndimage import gaussian_filter
    shade = gaussian_filter(horizon/8,.85)
    for name, local in faces.items():
        sample = .85*local+.15*local.mean(axis=1,keepdims=True)
        x,y = np.moveaxis(np.rint(sample[:,:,:2]*scale+1).astype(int),2,0)
        occlusion = shade[y.clip(0,height-1),x.clip(0,width-1)]
        yield name, np.clip(1-.83*occlusion+.82*np.minimum(0,local[:,:,2]),.43,1)


def export():
    output = Sector()
    output.aged = True
    access = defaultdict(list)
    lamps = []
    panels = []
    for site in sites():
        item = design(site)
        panel = {k:site[k] for k in ('building','triangles','door','ends','footprint','photos','bottom','distance')}
        panel['cut'] = item['architecture']['cutLocal']
        for opening in item['openings']:
            if opening['kind']=='door':
                along = opening['rectM'][0]+opening['rectM'][2]/2
                if item['reverseAlong']:
                    along = site['width']-along
                panel['entry'] = (np.array(item['baseLocal'])+along*np.array(item['right'])).tolist()
        panel['features'] = [o.get('feature',o['kind']) for o in item['openings']]
        for level in ('near','far'):
            part = Sector()
            part.aged = True
            near = level=='near'
            # Keep threshold positions in both LODs.
            if not near:
                for o in item['openings']:
                    o['rectM'] = o.get('nearRectM',o['rectM'])
            facade(part,item,near)
            p, u = np.array(item['baseLocal']), np.array(item['right'])
            part.quad(item['wallId'],item['material'],item['tintSRGB'],p-[0,1.5,0],
                      u*item['sizeM'][0],np.array([0,1.5,0]),(0,1.5))
            for name,ao in bake_access(part,item):
                if name=='glass':
                    for _,_,origin,r,t,_ in part.groups[name]:
                        center = origin+.5*(r+t)
                        lit = np.linalg.norm(r)>.3 and np.linalg.norm(t)>.3 and abs(np.dot(np.round(center),[11,31,17]))%13 < 4
                        lamps.extend([255 if lit else 0]*4)
                access[name].append(ao)
                output.groups[name].extend((str(site['building'])+level,*q[1:]) for q in part.groups[name])
        panels.append(panel)
    data, stats, ranges = output.pack(compact=True)
    for panel in panels:
        for level in ('near','far'):
            panel[level] = ranges[str(panel['building'])+level]
    # Attach a normalized scalar per vertex. Reuse both materials and texture
    # images across levels, with one index stream per material.
    end = 20+struct.unpack_from('<I',data,12)[0]
    doc = json.loads(data[20:end])
    blob = bytearray(data[end+8:])
    for prim in doc['meshes'][0]['primitives']:
        name = doc['materials'][prim['material']]['name']
        raw = np.rint(np.concatenate(access[name])*255).astype('u1').tobytes()
        # glTF vertex data must be aligned to four bytes per element.
        doc['bufferViews'].append(dict(buffer=0,byteOffset=len(blob),byteLength=len(raw)*4,byteStride=4,target=34962))
        doc['accessors'].append(dict(bufferView=len(doc['bufferViews'])-1,componentType=5121,
                                     count=len(raw),type='SCALAR',normalized=True))
        prim['attributes']['_SKY'] = len(doc['accessors'])-1
        values = np.frombuffer(raw,'u1').astype('<u4')
        if name=='glass':
            doc['accessors'][-1]['type'] = 'VEC2'
            values |= np.asarray(lamps,dtype='<u4') << 8
        blob.extend(values.tobytes())
    doc['buffers'][0]['byteLength'] = len(blob)
    doc['extras'] = {'panels':panels}
    header = json.dumps(doc,separators=(',',':')).encode()
    header += b' '*(-len(header)%4)
    glb = struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(blob),len(header),b'JSON')
    glb += header+struct.pack('<I4s',len(blob),b'BIN\0')+blob
    binary = gzip.compress(glb, compresslevel=6,mtime=0)
    verify(binary, json.loads((ASSETS/'props.json').read_text())['bdetails']['doors'])
    (ASSETS/'panels.bin').write_bytes(binary)
    print(len(panels),'walls', stats, len(binary),'bytes compressed')


if __name__=='__main__':
    export()
