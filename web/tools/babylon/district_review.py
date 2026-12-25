"""Replay each district with the actual driving camera and identical inputs."""
import argparse
import json
from tempfile import TemporaryDirectory
from pathlib import Path

from block_review import capture, check_pair, encode

ROADS = {
    'rivera': (None, 12, 104, 16),
    'verdi': (dict(x=-45.5, y=109.7, heading=-2.578), 16, 42, 14),
    'pereyra': (dict(x=-167.8, y=-150.6, heading=0.548), 15, 42, 14),
}


def samples(motion):
    for road, (start, hour, tick, stride) in ROADS.items():
        if motion:
            for i in range(12):
                yield (road + f'{i:02}', hour, 'clear', tick + i * stride), start
        else:
            yield (road, hour, 'clear', tick + 4 * stride), start
    if not motion:
        # The westbound drive looks away from the surveyed café. Turn
        # around to verify the historic windows and the forecourt sign.
        yield ('return', 14, 'clear', 6), dict(x=-56, y=103.085, heading=0.56359)
        # Existing parking bays with a sedan and a van on the coastal road.
        yield ('fleet', 15, 'clear', 6), dict(x=-113.84, y=-119.65, heading=-2.654)


def compare(root, candidate='district'):
    profiles = ('district', 'street') if candidate == 'street' else ('block', 'district')
    out = root / candidate
    out.mkdir(exist_ok=True)
    report = {}
    for mode in ['stills', 'motion']:
        motion = mode == 'motion'
        left, right = (root / (profile + mode) for profile in profiles)
        report[mode] = []
        for sample, start in samples(motion):
            # The unsteered Verdi run reaches a collision in the baseline.
            # Keep the same pre-impact range for both edits.
            if sample[0] in ('verdi09', 'verdi10', 'verdi11'):
                continue
            report[mode].append(check_pair(left, right, sample, motion, district=True, start=start,
                                             profiles=profiles))
    (out / 'audit.json').write_text(json.dumps(report, indent=2) + '\n')
    credit = ('Adapted Verdi materials: Mapillary 948623405680440 and 815500779350938 (CC BY-SA 4.0). '
              'Milk Truck and Cesium Man adaptations: Cesium (CC BY 4.0). '
              f'See docs/buceo/rivera-trial/{candidate}.')
    with TemporaryDirectory(dir=root) as temp:
        sides = []
        for folder in (left, right):
            side = Path(temp) / folder.name
            side.mkdir()
            sides.append(side)
            for index, row in enumerate(report['motion']):
                (side / f'f{index:03}.jpg').symlink_to((folder / (row['name'] + '.jpg')).resolve())
        for inputs, name in [([sides[0]], 'before'), ([sides[1]], 'after'), (sides, 'split')]:
            encode(inputs, out / (name + '.mp4'), rate=4, count=len(report['motion']),
                   labels=tuple(name.upper() for name in profiles), credit=credit)


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('directory', type=Path)
    cli.add_argument('mode', choices=['motion', 'stills', 'compare'])
    cli.add_argument('profile', choices=['block', 'district', 'street'], nargs='?')
    args = cli.parse_args()
    if args.mode == 'compare':
        if args.profile == 'block':
            cli.error('Choose district or street as the comparison candidate')
        compare(args.directory, args.profile or 'district')
        raise SystemExit
    if not args.profile:
        cli.error('Capture requires a profile')
    motion = args.mode == 'motion'
    capture(args.directory, motion, True, tracks=list(samples(motion)), profile=args.profile)
