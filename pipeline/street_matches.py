"""Match snapped traffic polylines to IM axes and explicit OSM one-way tags.

Run after audit_roads.py. Local metres, X east, Y north. Only the network
section of props.json is updated. Keep the source way IDs for attribution.
"""
import json
import math
import unicodedata
from collections import Counter
import config


def normalized(s):
    words = ''.join(c for c in unicodedata.normalize('NFD',s.upper()) if not unicodedata.combining(c)).replace('.','').split()
    drop = {'AV','AVENIDA','RBLA','RAMBLA','BV','BULEVAR','PSJE','PASAJE','MCAL','MARISCAL','GRAL','GENERAL','ING','INGENIERA'}
    return ' '.join(w for w in words if w not in drop)


def axes():
    x0,y0,x1,y1 = config.BBOX
    source = json.loads((config.WFS_DIR/'cb_v_sig_vias.geojson').read_text())
    for row in source['features']:
        name = row['properties']['nom_calle']
        if not name or name.startswith('CIRC') or 'S/D' in name or 'SIN DENOM' in name:
            continue
        geom = row['geometry']
        for part in [geom['coordinates']] if geom['type']=='LineString' else geom['coordinates']:
            yield name, [(x-(x0+x1)/2,y-(y0+y1)/2) for x,y,*_ in part]


def samples(line):
    # Snapping to pavement introduces sub-metre kinks at the ends.
    # Use a centred 6 m chord for the tangent and sample inside the junctions.
    lengths = [0.]
    for a,b in zip(line,line[1:]):
        lengths.append(lengths[-1]+math.dist(a[:2],b[:2]))
    total = lengths[-1]
    if total < 4:
        return

    def point(s):
        from bisect import bisect_right
        i = min(len(line)-2,bisect_right(lengths,s)-1)
        t = (s-lengths[i])/max(.001,lengths[i+1]-lengths[i])
        return tuple(a+(b-a)*t for a,b in zip(line[i][:2],line[i+1][:2]))

    n = max(3,math.ceil(total/5))
    for i in range(n):
        s = total*(i+.5)/n
        a,b = point(max(0,s-3)),point(min(total,s+3))
        length = math.dist(a,b)
        if length > .5:
            yield *point(s),(b[0]-a[0])/length,(b[1]-a[1])/length


def nearest(sample,line):
    x,y,u,v = sample
    best = (float('inf'),0)
    for (a,b),(c,d) in zip(line,line[1:]):
        dx,dy = c-a,d-b
        norm = math.hypot(dx,dy)
        if norm < .01:
            continue
        t = max(0,min(1,((x-a)*dx+(y-b)*dy)/(norm*norm)))
        best = min(best,(math.hypot(x-a-t*dx,y-b-t*dy),(dx*u+dy*v)/norm))
    return best


def im_name(points,lines):
    matches = {}
    x,y,*_ = points[len(points)//2]
    for name,line in lines:
        if nearest((x,y,0,0),line)[0]>5:
            continue
        distances = [nearest(p,line) for p in points]
        core = distances[1:-1] if len(distances)>3 else distances
        if max(d for d,_ in distances)<=5 and min(abs(dot) for _,dot in core)>.8:
            matches[name]=True
    return next(iter(matches)) if len(matches)==1 else None


def direction(points,ways):
    # Opposing carriageways can share a name. Reject ambiguous matches,
    # changes of direction within a segment and absent oneway tags.
    result, ids = set(), set()
    for pt in points:
        candidates = []
        for key,_,tag,_,junction,line in ways:
            distance,dot = nearest(pt,line)
            if distance<=5 and abs(dot)>.8:
                candidates.append((distance,key,tag,junction,dot))
        if not candidates:
            return None
        candidates.sort()
        if len(candidates)>1 and candidates[1][0]-candidates[0][0]<1:
            return None
        _,key,tag,junction,dot = candidates[0]
        if tag not in ('yes','no','-1') or junction:
            return None
        result.add('both' if tag=='no' else 'forward' if (dot>0)==(tag=='yes') else 'reverse')
        ids.add(key)
    if len(result)==1:
        return result.pop(),sorted(ids)


def enrich(network):
    lines = list(axes())
    osm = json.loads((config.WFS_DIR/'osm.json').read_text())
    for r in network:
        pts = list(samples(r['pts']))
        if not pts:
            continue
        if not r.get('name'):
            name = im_name(pts,lines)
            if not name:
                continue
            r['name'] = name
        if r.get('osmWays'):
            r.pop('direction',None)
            del r['osmWays']
        if not r.get('direction'):
            key = normalized(r['name'])
            match = direction(pts[1:-1] if len(pts)>4 else pts,[w for w in osm if normalized(w[1])==key])
            if match:
                r['direction'],r['osmWays'] = match


if __name__ == '__main__':
    file = config.WEB_ASSETS_DIR/'props.json'
    raw = file.read_text()
    start = raw.index('"network":')+len('"network":')
    roads,end = json.JSONDecoder().raw_decode(raw,start)
    enrich(roads)
    print(Counter(r.get('direction','unknown') for r in roads))
    file.write_text(raw[:start]+json.dumps(roads,ensure_ascii=False,separators=(',',':'))+raw[end:])
