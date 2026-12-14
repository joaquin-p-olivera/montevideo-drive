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
    url = "https://graph.mapillary.com/images?" + urlencode({
        "bbox": BBOX, "fields": "id,computed_geometry,computed_compass_angle,captured_at,is_pano,sequence", "limit": 200
    })
    images = {}
    pages = 0
    while url and pages < 20:
        if urlsplit(url).scheme != "https" or urlsplit(url).hostname != "graph.mapillary.com":
            raise SystemExit("Unexpected pagination host")
        try:
            with urlopen(Request(url, headers={"Authorization": "OAuth " + token}), timeout=60) as response:
                payload = json.load(response)
        except HTTPError as exc:
            raise SystemExit(f"Mapillary HTTP status {exc.code}") from None
        except URLError:
            raise SystemExit("Mapillary network error") from None
        for item in payload.get("data", []):
            images[item["id"]] = {k: item[k] for k in ("id", "computed_geometry", "computed_compass_angle", "captured_at", "is_pano", "sequence") if k in item}
        pages += 1
        url = payload.get("paging", {}).get("next")
    report = {"bbox": BBOX, "pages": pages, "truncated": bool(url), "count": len(images), "images": list(images.values())}
    Path("mapillary-survey.json").write_text(json.dumps(report, indent=2))
    print(f"Found {len(images)} images across {pages} pages; truncated={bool(url)}")

if __name__ == "__main__":
    main()
