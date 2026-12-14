"""Resolve street geometry independently, then select nearby camera positions."""
import json, math
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlencode
import unicodedata
import time
import os

def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFD',s.lower()) if not unicodedata.combining(c))
q='[out:json][timeout:60];way[highway][name](-34.900,-56.126,-34.893,-56.118);out geom;'
ways = None
for endpoint in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"):
    for attempt in range(2):
        try:
            with urlopen(Request(endpoint,data=urlencode({"data":q}).encode(),headers={"User-Agent":"MontevideoDrive/1.0"}),timeout=90) as res:
                ways=json.load(res)["elements"]
            break
        except Exception as exc:
            print("Street lookup retry:", type(exc).__name__)
            time.sleep(3)
    if ways is not None:
        break
if ways is None:
    raise SystemExit("All street geometry providers unavailable")
def nodes(term):
    return {n:(p["lon"],p["lat"]) for w in ways if term in norm(w.get("tags",{}).get("name","")) for n,p in zip(w["nodes"],w["geometry"])}
s=nodes("solano lopez")
r=nodes("rivera")
v=nodes("verdi")
a=[s[n] for n in s.keys() & r.keys()]
b=[s[n] for n in s.keys() & v.keys()]
if not a or not b:
    raise SystemExit("Could not resolve both intersections")
def xy(p):
    return (p[0]*111320*math.cos(math.radians(-34.896)),p[1]*111320)
def dist(p,q):
    return math.dist(xy(p),xy(q))
start,end=min(((p,q) for p in a for q in b),key=lambda t:dist(*t))
def near(p):
    x,y=xy(p); ax,ay=xy(start); bx,by=xy(end)
    dx,dy=bx-ax,by-ay
    t=((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)
    d=math.hypot(x-ax-t*dx,y-ay-t*dy)
    return -0.1<=t<=1.1 and d<=25
items=json.loads(Path("mapillary-survey.json").read_text())["images"]
selected=[i for i in items if near(i["computed_geometry"]["coordinates"])]
selected.sort(key=lambda i:i.get("captured_at",0),reverse=True)
report={"source":"OpenStreetMap contributors, ODbL","rivera":start,"verdi":end,"corridor_m":25,"count":len(selected),"images":selected}
Path("mapillary-target.json").write_text(json.dumps(report,indent=2))
print("Target endpoints:",start,end,"candidate images:",len(selected))
# Preserve broad survey separately; gallery can consume targeted metadata.
