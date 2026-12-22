"""Check scene inventory and retain matched facade crops for human review."""
import json
from PIL import Image, ImageChops, ImageFilter, ImageStat

# Normalized bounds on the fixed cameras, independent of display scaling.
REGIONS = {
    'rivera': ('TaTa glazing and pillars', (.52,.19,1,.78)),
    'more': ('More Buceo balconies and pharmacy', (.36,0,.75,.81)),
    'solano': ('Solano openings and garages', (.15,.31,.81,.81)),
    'day-verdi-east': ('Verdi brick bays', (.38,.04,.75,.81)),
    'day-asturias': ('Asturias windows and street wall', (.16,.27,.54,.74)),
    'day-asamblea': ('Asamblea corner frontage', (.57,.36,.84,.64)),
    'day-ramos': ('Ramos fences and entrances', (0,.35,.4,.76)),
    'day-solano-south': ('Solano balconies and doors', (.09,.13,.94,.72)),
}


def detail(image):
    # Compare local edge energy independently of a global exposure change.
    mono = image.convert('L')
    edges = mono.filter(ImageFilter.FIND_EDGES)
    core = (2, 2, image.width - 2, image.height - 2)
    return ImageStat.Stat(edges.crop(core)).mean[0] / max(1, ImageStat.Stat(mono).mean[0])


def audit(stills):
    out = stills / 'audit'
    out.mkdir(exist_ok=True)
    rows = []
    losses = {}
    for ref in sorted((stills / 'before').glob('*.json')):
        key = ref.stem
        paths = [stills / version / ref.name for version in ('before', 'after')]
        a, b = [json.loads(path.read_text())['state']['facades'] for path in paths]
        if not a or not b:
            raise ValueError('Missing facade inventory')
        for name, count in a.items():
            if b.get(name, 0) < count:
                losses[name] = [count, b.get(name, 0)]
        if key not in REGIONS:
            continue
        title, rect = REGIONS[key]
        box = tuple(round(n * scale) for n, scale in zip(rect, (1920, 1080, 1920, 1080)))
        crops = []
        for path in paths:
            with Image.open(path.with_suffix('.jpg')) as im:
                crops.append(im.convert('RGB').crop(box))
        old, new = crops
        delta = ImageChops.difference(old, new)
        ratio = detail(new) / max(.001, detail(old))
        sheet = Image.new('RGB', (old.width * 3, old.height))
        for i, panel in enumerate([old, new, delta.point(lambda v: min(255, 3 * v))]):
            sheet.paste(panel, (old.width * i, 0))
        sheet.save(out / (key + '.jpg'), quality=94)
        rows.append(dict(view=key, subject=title, box=box, edgeRatio=round(ratio, 4),
                         inspect=ratio < .72 or ratio > 1.45))
    report = {'inventoryLosses': losses, 'regions': rows,
              'panels': ['base', 'head', 'absolute difference x3'],
              'note': 'Edge changes flag crops for review. They cannot prove architectural accuracy.'}
    (out / 'review.json').write_text(json.dumps(report, indent=2))
    print('Facade review', len(rows), 'regions, inspect', [r['view'] for r in rows if r['inspect']])
    if losses or len(rows) != len(REGIONS):
        raise ValueError(('Missing scene detail or review camera', losses, len(rows)))
