"""Compare Street traffic against the previous Street render, in addition to District."""
import argparse
import json
from pathlib import Path
from statistics import mean, median

from PIL import Image, ImageChops, ImageStat

from district_review import samples

# The same rectangles in both frames, at the native capture resolution.
CROPS = {
    'rivera11': (0, 368, 480, 720),
    'pereyra03': (0, 368, 480, 720),
}


def compare(before, after, out):
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    for motion in (False, True):
        folder = 'streetmotion' if motion else 'streetstills'
        for (name, hour, weather, tick), start in samples(motion):
            if name in ('verdi09', 'verdi10', 'verdi11'):
                continue
            a, b = [root / folder / name for root in (before, after)]
            states = []
            for path in (a, b):
                record = json.loads(path.with_suffix('.json').read_text())
                if (record['profile'], record['hour'], record['weather'], record['tick'], record['start']) != (
                        'street', hour, weather, tick, start):
                    raise ValueError(f'Wrong traffic input for {name}')
                state = record['state']
                if not state['districtReady'] or not state['webgpu'] or state['player']['collided']:
                    raise ValueError(f'Invalid traffic frame for {name}')
                states.append(state)
            left, right = states
            for field in ('network', 'clock', 'cars', 'people', 'parked', 'level', 'player', 'chase',
                          'heroTriangles', 'textures', 'width', 'height', 'facades'):
                if left[field] != right[field]:
                    raise ValueError(f'Changed {field} for {name}')
            counts = right['nearbyBodies']
            with Image.open(a.with_suffix('.jpg')) as old, Image.open(b.with_suffix('.jpg')) as new:
                if old.size != new.size or old.size != (left['width'], left['height']):
                    raise ValueError(f'Changed size for {name}')
                diff = ImageChops.difference(old, new)
                row = dict(name=name, motion=motion, before=left['indices'], after=right['indices'],
                           nearbyBodies=counts, meanRGB=mean(ImageStat.Stat(diff).mean))
                if name in CROPS:
                    if not counts['suv']:
                        raise ValueError(f'Missing SUV for {name}')
                    crop = CROPS[name]
                    row['crop'] = crop
                    row['cropMeanRGB'] = mean(ImageStat.Stat(diff.crop(crop)).mean)
                    pair = Image.new('RGB', (960, 352))
                    for x, frame in enumerate((old, new)):
                        pair.paste(frame.crop(crop), (480 * x, 0))
                    pair.save(out / (name + '.png'))
                rows.append(row)
    for route in ('rivera', 'verdi', 'pereyra', ''):
        group = [row for row in rows if row['motion'] and row['name'].startswith(route)]
        print(route or 'combined', len(group), 'median change (%)',
              round(median(100 * (row['after'] / row['before'] - 1) for row in group), 2))
    (out / 'traffic.json').write_text(json.dumps(rows, indent=2) + '\n')


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('before', type=Path)
    cli.add_argument('after', type=Path)
    cli.add_argument('out', type=Path)
    args = cli.parse_args()
    compare(args.before, args.after, args.out)
