"""Local contact sheets for a Mapillary gallery. No network or token required."""
import argparse
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from pyproj import Transformer


def review(target, gallery, out):
    data = json.loads(target.read_text())
    project = Transformer.from_crs(4326, 5382, always_xy=True)
    start = np.array(project.transform(*data['verdi']))
    axis = project.transform(*data['rivera']) - start
    axis /= np.linalg.norm(axis)
    across = np.array([axis[1], -axis[0]])
    out.mkdir(parents=True, exist_ok=True)
    images = {i['id']: i for i in data['images']}
    years = Counter()
    rows = []
    for item in sorted(images.values(), key=lambda i: -i['captured_at']):
        ident = str(item['id'])
        if not ident.isdecimal():
            raise ValueError('Expected numeric Mapillary ID')
        date = datetime.fromtimestamp(item['captured_at']/1000, timezone.utc).date()
        years[date.year] += 1
        coords = item['computed_geometry']['coordinates']
        delta = project.transform(*coords) - start
        rows.append(dict(id=ident, date=str(date), s=round(float(delta @ axis), 2),
                         t=round(float(delta @ across), 2), heading=item.get('computed_compass_angle'),
                         pano=item.get('is_pano'), sequence=item.get('sequence'),
                         source=f'https://www.mapillary.com/app/?pKey={ident}'))
    (out/'stations.json').write_text(json.dumps(rows, indent=2))
    print(len(rows), years)
    for first in range(0, len(rows), 12):
        sheet = Image.new('RGB', (1440, 1320), '#15191e')
        draw = ImageDraw.Draw(sheet)
        for k, row in enumerate(rows[first:first+12]):
            x, y = k%3*480, k//3*320
            path = gallery / (row['id']+'.jpg')
            if path.exists():
                with Image.open(path) as im:
                    sheet.paste(ImageOps.contain(im, (478, 270)), (x, y))
            label = '360' if row['pano'] else str(row['heading'])[:6]
            draw.text((x+6, y+275), f"{row['date']}   Mapillary {row['id']}   {label}°", fill='white')
            draw.text((x+6, y+295), f"s {row['s']} m    t {row['t']} m", fill='#96cfed')
        draw.text((6,1290), 'Mapillary contributors CC BY-SA 4.0 (resized) | Image links in stations.json | Axis © OpenStreetMap contributors ODbL')
        sheet.save(out/f'review-{first:03}.jpg', quality=91)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('target', 'gallery', 'out'):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    review(args.target, args.gallery, args.out)
