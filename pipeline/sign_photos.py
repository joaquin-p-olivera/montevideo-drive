"""Temporary Mapillary review galleries. Never ship camera images or signed URLs."""
import io
import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from PIL import Image
from pyproj import Transformer

project = Transformer.from_crs(4326, 5382, always_xy=True)
fields = "id,computed_geometry,computed_compass_angle,captured_at,is_pano,sequence,thumb_2048_url"
root = Path("sign-review")
root.mkdir(exist_ok=True)


def graph(path, **args):
    url = "https://graph.mapillary.com/" + path + "?" + urlencode(args)
    req = Request(url, headers={"Authorization": "OAuth " + os.environ["MAPILLARY_ACCESS_TOKEN"]})
    with urlopen(req, timeout=35) as response:
        return json.load(response)


def photos(target):
    index, (x,y,h,*features) = target
    x += 580350
    y += 6137950
    lon,lat = project.transform(x-24*math.cos(h), y-24*math.sin(h), direction="INVERSE")
    frames = {}
    for feature in features:
        try:
            ids = graph(str(feature),fields="images")["images"]
            for item in ids.get("data",[])[:6]:
                ident = str(item["id"])
                if ident.isdigit():
                    frames[ident] = (graph(ident,fields=fields),True)
        except Exception:
            continue
    try:
        bbox = f"{lon-.00041},{lat-.00034},{lon+.00041},{lat+.00034}"
        for item in graph("images",bbox=bbox,fields=fields,limit=200)["data"]:
            frames.setdefault(item["id"],(item,False))
    except Exception as exc:
        print(index, type(exc).__name__)
    candidates = []
    for item,direct in frames.values():
        if item.get("is_pano") or not item.get("computed_geometry") or item.get("computed_compass_angle") is None:
            continue
        px,py = project.transform(*item["computed_geometry"]["coordinates"])
        angle = math.radians(90-item["computed_compass_angle"])
        delta = math.atan2(y-py,x-px)-angle
        dist = math.hypot(x-px,y-py)
        align = math.cos(angle-h)
        if not direct and (math.cos(delta)<.62 or not 5<dist<52):
            continue
        rank = (direct,align>.88,align>.45,item["captured_at"]//(180*86400000),-abs(dist-14)+6*math.cos(delta))
        candidates.append((rank,item,px,py,angle))
    selected = []
    sequences = {}
    for rank,item,px,py,angle in sorted(candidates,key=lambda c:c[0],reverse=True):
        if sequences.get(item.get("sequence"),0)>=2:
            continue
        if any(math.hypot(px-i["x"],py-i["y"])<4 and math.cos(angle-i["angle"])>.9 for i in selected):
            continue
        try:
            url=item["thumb_2048_url"]
            if not url.startswith("https://"):
                continue
            with urlopen(url,timeout=35) as response:
                image=Image.open(io.BytesIO(response.read(20_000_000)))
                image.thumbnail((1600,1100))
                image.convert("RGB").save(root/f"{index}-{len(selected)}.jpg",quality=89)
            sequences[item.get("sequence")]=sequences.get(item.get("sequence"),0)+1
            selected.append(dict(id=item["id"],x=px,y=py,angle=angle,date=item["captured_at"],direct=rank[0]))
        except Exception:
            continue
        if len(selected)>=(6 if features else 3):
            break
    print(index,len(selected),sum(i["direct"] for i in selected))
    return index,selected


if __name__ == "__main__":
    targets = [
        [-329.25,48.23,.56,318513029678354,1037857526768868],
        [305.83,436.23,-2.66,1752571002276312],
        [359.84,63.1,.02,1227150028910914,469954838025425],
        [-443.5,83.55,-.87,29861354070194661],
        [-450.35,130.61,2.27,741632743174090,1365087988459547],
    ]
    stops = json.loads(Path("web/public/assets/props.json").read_text())["furniture"]["stops"]
    # Link a machine observation directly to its source photos when possible.
    observed = {(-418,104):913208988016834, (-237,368):200985551859040,
                (-213,377):1412010674280341, (216,395):895644357654900}
    for s in stops:
        feature = observed.get((round(s["x"]),round(s["y"])))
        targets.append([s["x"],s["y"],s["heading"]] + ([feature] if feature else []))
    part = int(sys.argv[1])
    with ThreadPoolExecutor(max_workers=3) as pool:
        report = dict(pool.map(photos,list(enumerate(targets))[part*10:(part+1)*10]))
    (root/f"index-{part}.json").write_text(json.dumps(report))
    if not any(report.values()):
        raise SystemExit("No photos available")
