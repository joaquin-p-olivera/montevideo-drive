"""Replay the Street daylight pass against the original #330 Street build."""
import argparse
import json
from pathlib import Path

from PIL import Image

from block_review import capture, check_pair
from district_review import samples


def groups():
    # Preserve streaming history within each sequence. These close approaches
    # originally appeared in the 720p clips. Replay them at native 1080p.
    yield [row for row in samples(True) if row[0][0] in ('rivera11', 'verdi08', 'pereyra03')]
    yield list(samples(False))


GLASS = {'rivera11': (1, 925, 105, 1030), 'pereyra03': (301, 737, 385, 799)}


def windshield_edges(path, rect):
    # Each patch stays inside the glass, clear of seals, wipers and
    # the sun glint. Count abrupt vertical jumps across the stepped edge.
    with Image.open(path) as frame:
        patch = frame.crop(rect).convert('L')
    pixels = patch.load()
    return sum(abs(pixels[x, y] - pixels[x, y - 1]) >= 12
               for x in range(patch.width) for y in range(1, patch.height))


def audit(root):
    rows = []
    for group in groups():
        for sample, start in group:
            name = sample[0]
            pair = check_pair(root / 'before', root / 'after', sample, False, district=True,
                              start=start, profiles=('street', 'street'))
            for side in ('before', 'after'):
                state = json.loads((root / side / (name + '.json')).read_text())['state']
                if not state['districtReady'] or state['facades']['streetBalconies'] != 8:
                    raise ValueError(f'{name}: incomplete Street assets')
                if name in ('rivera', 'rivera11') and not state.get('shopReflection'):
                    raise ValueError(f'{name}: storefront reflection pass missing')
                pair[side]['windows'] = state['facades']['streetWindows']
                pair[side]['shopMirror'] = state.get('shopReflection')
                if name in GLASS:
                    pair[side]['windshieldEdges'] = windshield_edges(root / side / (name + '.jpg'), GLASS[name])
            if name in GLASS and pair['after']['windshieldEdges'] >= pair['before']['windshieldEdges']:
                raise ValueError(f'{name}: stepped windshield edge did not improve')
            if pair['after']['windows'] <= pair['before']['windows']:
                raise ValueError(f'{name}: fitted openings missing')
            rows.append(pair)
    (root / 'audit.json').write_text(json.dumps(rows, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('mode', choices=['before', 'after', 'audit'])
    args = parser.parse_args()
    if args.mode == 'audit':
        audit(args.root)
    else:
        for tracks in groups():
            capture(args.root / args.mode, False, True, tracks=tracks, profile='street')
