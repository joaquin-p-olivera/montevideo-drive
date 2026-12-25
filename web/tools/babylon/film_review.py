"""Render the Street and Film profiles with the same deterministic drive."""
import argparse
import json
from pathlib import Path
from shutil import copyfile

from PIL import Image, ImageStat

from block_review import capture, check_pair, encode
from district_review import ROADS

VERDI = ROADS['verdi'][0]
COAST = ROADS['pereyra'][0]
STILLS = [
    (('rivera', 12, 'clear', 168), None),
    (('verdi', 16, 'clear', 98), VERDI),
    (('coast', 18.75, 'clear', 84), COAST),
    (('rain', 16, 'wet', 145), None),
    (('night', 21.5, 'clear', 84), None),
]
# Sample the simulation at fixed ticks. Keep real source frames, even across
# the edit from the end of the turn to the second street.
RIDE = [((f'f{i:03}', 12, 'clear', 90 + i * 16), None) for i in range(12)]
RIDE += [((f'f{i+12:03}', 16, 'clear', 28 + i * 14), VERDI) for i in range(10)]
TRACKS = {'stills': STILLS, 'ride': RIDE}
PROFILES = {'before': 'street', 'after': 'film'}
GROUPS = {'bounce', 'shadows', 'color', 'materials', 'sky', 'glass', 'trees', 'detail'}


def compare(root, stage, output):
    motion = stage == 'ride'
    paths = [root / side / stage for side in PROFILES]
    results = []
    for sample, start in TRACKS[stage]:
        name = sample[0]
        row = check_pair(*paths, sample, motion, district=True, start=start,
                         profiles=tuple(PROFILES.values()))
        for side, path in zip(PROFILES, paths):
            state = json.loads((path / f'{name}.json').read_text())['state']
            flags = state.get('film', {})
            if {k for k, enabled in flags.items() if enabled} != (GROUPS if side == 'after' else set()):
                raise ValueError(f'{side}/{name}: unexpected effect groups')
            if not state['districtReady'] or state['facades']['streetWindows'] != 64:
                raise ValueError(f'{side}/{name}: fallback geometry')
            if state['planar'] != (sample[2] == 'wet'):
                raise ValueError(f'{side}/{name}: unexpected road reflection state')
            if not motion:
                (output / side).mkdir(parents=True, exist_ok=True)
                image = path / f'{name}.jpg'
                with Image.open(image) as source:
                    # Eight-bit display values, not scene illuminance.
                    luma = source.convert('L')
                    row[side]['meanLuma'] = round(ImageStat.Stat(luma).mean[0], 2)
                    low = sum(luma.histogram()[:13])
                    row[side]['lumaBelow13Percent'] = round(100 * low / (luma.width * luma.height), 3)
                copyfile(image, output / side / f'{name}.jpg')
        results.append(row)
    if motion:
        for stem, sources in [('before', paths[:1]), ('after', paths[1:]), ('split', paths)]:
            encode(sources, output / f'{stem}.mp4', count=len(RIDE), rate=4,
                   labels=('STREET', 'FILM'), credit='Sampled replay at 4 fps. Poly Haven scans (CC0).')
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('action', choices=[*PROFILES, 'audit'])
    parser.add_argument('--stage', choices=TRACKS)
    args = parser.parse_args()
    stages = [args.stage] if args.stage else TRACKS
    if args.action == 'audit':
        output = args.root / 'review'
        output.mkdir(exist_ok=True)
        data = {key: compare(args.root, key, output) for key in stages}
        (output / 'audit.json').write_text(json.dumps(data, indent=2) + '\n')
        return
    for key in stages:
        capture(args.root / args.action / key, key == 'ride', True,
                tracks=TRACKS[key], profile=PROFILES[args.action])


if __name__ == '__main__':
    main()
