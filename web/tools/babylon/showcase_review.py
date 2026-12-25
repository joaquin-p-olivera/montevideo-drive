"""Check matching full-resolution Rivera captures and publish the frame audit."""
import argparse
import json
import logging
import shutil
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

VIEWS = ('drive', 'passing', 'counter', 'solanoSide')
PROFILES = ('volume', 'showcase')


def check_view(root, name):
    captures = [json.loads((root / profile / (name + '.json')).read_text()) for profile in PROFILES]
    if captures[0]['camera'] != captures[1]['camera']:
        raise ValueError(f'{name}: camera mismatch')
    row = dict(name=name, camera=captures[0]['camera'])
    reference = captures[0]['state']
    for profile, capture in zip(PROFILES, captures):
        state = capture['state']
        if bool(state.get('showcase')) != (profile == 'showcase'):
            raise ValueError(f'{name}: incorrect profile')
        if not all(state.get(key) for key in ('volume', 'districtReady', 'webgpu', 'resident', 'civilian')):
            raise ValueError(f'{name}: incomplete WebGPU scene')
        for key in ('clock', 'player', 'film', 'network', 'sunMapSize', 'level', 'planar', 'ssr'):
            if reference[key] != state[key]:
                raise ValueError(f'{name}: mismatched {key}')
        if (state['width'], state['height'], state['cars'], state['people'], state['sunMaps']) != (1920, 1080, 100, 200, 2):
            raise ValueError(f'{name}: incorrect workload')
        if state['network']['errors'] or state['network']['pending']:
            raise ValueError(f'{name}: incomplete stream')
        row[profile] = {key: state[key] for key in (
            'indices', 'activeTiles', 'residentBytes', 'meshCount', 'textures', 'skinnedWalkers', 'shadowPasses')}
    row.update(clock=reference['clock'], player=reference['player'], network=reference['network'])
    with Image.open(root / 'volume' / (name + '.jpg')) as a, Image.open(root / 'showcase' / (name + '.jpg')) as b:
        if a.size != b.size or a.size != (1920, 1080):
            raise ValueError(f'{name}: invalid capture size')
        if name == 'passing':
            # Check the interiors of the two fixed printed signs in this
            # exact camera. A reversed sign rendered as a near-black plate.
            for rect in [(865, 567, 896, 618), (1391, 595, 1424, 652)]:
                if max(ImageStat.Stat(b.crop(rect)).mean) < 25:
                    raise ValueError(f'{name}: dark sign at {rect}')
        change = ImageStat.Stat(ImageChops.difference(a, b)).mean
        if max(change) < .1:
            raise ValueError(f'{name}: no visible change')
        row['meanAbsoluteChangeRGB'] = [round(v, 3) for v in change]
    return row


def publish(source, destination):
    frames = [check_view(source, name) for name in VIEWS]
    for profile in PROFILES:
        dest = destination / profile
        dest.mkdir(parents=True, exist_ok=True)
        for name in VIEWS:
            shutil.copyfile(source / profile / (name + '.jpg'), dest / (name + '.jpg'))
    audit = dict(resolution=[1920, 1080], hour=16, weather='clear', cars=100, pedestrians=200,
                 vehicle='gt', backend='Chromium WebGPU / SwiftShader', frames=frames)
    (destination / 'audit.json').write_text(json.dumps(audit, indent=2) + '\n')
    logging.info('Published %d matched frame pairs', len(frames))


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    publish(args.source, args.destination)
