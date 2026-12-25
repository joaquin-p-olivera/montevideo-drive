"""Check matching full-resolution Rivera captures and publish the frame audit."""
import argparse
import json
import logging
import shutil
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

VIEWS = ('drive', 'passing', 'counter', 'solanoSide')
PROFILES = ('volume', 'showcase')


def check_view(root, name, profiles=PROFILES, materials=False):
    captures = [json.loads((root / profile / (name + '.json')).read_text()) for profile in profiles]
    if captures[0]['camera'] != captures[1]['camera']:
        raise ValueError(f'{name}: camera mismatch')
    row = dict(name=name, camera=captures[0]['camera'])
    reference = captures[0]['state']
    for profile, capture in zip(profiles, captures):
        state = capture['state']
        if bool(state.get('showcase')) != (profile != 'volume'):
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
        if materials:
            for key in ('riveraModels', 'indices', 'meshCount', 'heroTriangles', 'activeTiles', 'shadowPasses'):
                if reference[key] != state[key]:
                    raise ValueError(f'{name}: geometry or shadows changed ({key})')
        if profile == 'control' and not materials and state.get('riveraModels') is not None:
            raise ValueError(f'{name}: expected the earlier showcase as control')
        if profile == 'after' or materials:
            pack = state.get('riveraModels') or {}
            if not (0 < pack.get('activeTrees', 0) <= 8 and pack.get('terraces') == 2
                    and pack.get('planters') == 5 and pack.get('triangles') == 77795):
                raise ValueError(f'{name}: missing or unexpected street models')
            row[profile]['riveraModels'] = pack
    row.update(clock=reference['clock'], player=reference['player'], network=reference['network'])
    with Image.open(root / profiles[0] / (name + '.jpg')) as a, Image.open(root / profiles[1] / (name + '.jpg')) as b:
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


def publish(source, destination, models=False, materials=False):
    models = models or materials
    profiles = ('control', 'after') if models else PROFILES
    views = (*VIEWS, 'understory', 'grido') if models else VIEWS
    frames = [check_view(source, name, profiles, materials) for name in views]
    for profile in profiles:
        dest = destination / profile
        dest.mkdir(parents=True, exist_ok=True)
        for name in views:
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
    trial = parser.add_mutually_exclusive_group()
    trial.add_argument('--materials', action='store_true', help='Require identical Showcase geometry in both builds')
    trial.add_argument('--models', action='store_true', help='Compare the earlier and current Showcase builds')
    args = parser.parse_args()
    publish(args.source, args.destination, args.models, args.materials)
