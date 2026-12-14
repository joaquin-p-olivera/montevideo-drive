import os, json, html
from pathlib import Path
from datetime import datetime, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlencode, urlsplit

token = os.environ["MAPILLARY_ACCESS_TOKEN"]
root = Path("mapillary-gallery")
root.mkdir(exist_ok=True)
items = json.loads(Path("mapillary-survey.json").read_text())["images"]
items.sort(key=lambda i: i.get("captured_at") or 0, reverse=True)
cards = []
failed = 0
for item in items:
    ident = str(item["id"])
    if not ident.isdigit():
        continue
    try:
        url = "https://graph.mapillary.com/" + ident + "?" + urlencode({"fields":"thumb_2048_url"})
        with urlopen(Request(url, headers={"Authorization":"OAuth "+token}), timeout=30) as res:
            thumb = json.load(res)["thumb_2048_url"]
        if urlsplit(thumb).scheme != "https":
            raise ValueError("Invalid thumbnail URL")
        with urlopen(thumb, timeout=45) as res:
            data = res.read(20_000_001)
        if len(data)>20_000_000 or not data.startswith(b"\xff\xd8"):
            raise ValueError("Invalid JPEG")
        (root / (ident+".jpg")).write_bytes(data)
        date = datetime.fromtimestamp(item["captured_at"]/1000, timezone.utc).strftime("%Y-%m-%d") if item.get("captured_at") else "Unknown"
        coords = html.escape(str(item.get("computed_geometry",{}).get("coordinates",[])))
        angle = html.escape(str(item.get("computed_compass_angle","")))
        cards.append(f'<article><a href="{ident}.jpg"><img loading="lazy" src="{ident}.jpg"></a><p>{date} · {coords} · {angle}°</p><a href="https://www.mapillary.com/app/?pKey={ident}">Mapillary {ident}</a></article>')
    except Exception:
        failed += 1
(root/"index.html").write_text('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mapillary review</title><style>body{font:16px system-ui;background:#eee;margin:20px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}article{background:white;padding:12px}img{width:100%;aspect-ratio:4/3;object-fit:contain}</style><h1>Buceo — newest first</h1><p>Mapillary imagery; follow each source link for attribution. Broad survey, not yet street-filtered.</p><main>'+''.join(cards)+'</main>', encoding="utf-8")
(root/"metadata.json").write_text(json.dumps(items,indent=2))
print(f"Gallery: {len(cards)} images downloaded; {failed} failed")
if not cards:
    raise SystemExit("No images downloaded")
