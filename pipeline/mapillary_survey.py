"""Inventory public street imagery; never persist credentials or signed image URLs."""
import json
import os
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

# Initial broad search around Rivera/Solano Lopez toward the coast.
BBOX = "-56.126,-34.900,-56.118,-34.893"

def main():
    token = os.environ.get("MAPILLARY_ACCESS_TOKEN")
    if not token:
        raise SystemExit("Missing MAPILLARY_ACCESS_TOKEN")
    images = {}
    pages = 0
    saturated = 0
    def query(bounds, depth=0):
        nonlocal pages, saturated
        url = "https://graph.mapillary.com/images?" + urlencode({
            "bbox": ",".join(map(str,bounds)), "fields": "id,computed_geometry,computed_compass_angle,captured_at,is_pano,sequence", "limit": 200
        })
        count = 0
        local_pages = 0
        while url and local_pages < 20:
            if urlsplit(url).scheme != "https" or urlsplit(url).hostname != "graph.mapillary.com":
                raise SystemExit("Unexpected pagination host")
            try:
                with urlopen(Request(url, headers={"Authorization": "OAuth " + token}), timeout=60) as response:
                    payload = json.load(response)
            except HTTPError as exc:
                raise SystemExit(f"Mapillary HTTP status {exc.code}") from None
            except URLError:
                raise SystemExit("Mapillary network error") from None
            batch = payload.get("data", [])
            count += len(batch)
            for item in batch:
                images[item["id"]] = item
            pages += 1
            local_pages += 1
            url = payload.get("paging", {}).get("next")
        if count >= 200 or url:
            if depth >= 3:
                saturated += 1
                return
            w,s,e,n = bounds
            x,y = (w+e)/2,(s+n)/2
            for child in ((w,s,x,y),(x,s,e,y),(w,y,x,n),(x,y,e,n)):
                query(child,depth+1)
    query(tuple(map(float,BBOX.split(","))))
    report = {"bbox": BBOX, "pages": pages, "truncated": bool(saturated), "count": len(images), "images": list(images.values())}
    Path("mapillary-survey.json").write_text(json.dumps(report, indent=2))
    print(f"Found {len(images)} images across {pages} pages; saturated_tiles={saturated}")

if __name__ == "__main__":
    main()
