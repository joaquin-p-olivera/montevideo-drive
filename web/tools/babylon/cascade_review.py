"""Compare filtered shadow maps against the published Volume driving frames."""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

from block_review import WEB, capture
from continuity_review import tracks

REVIEW = WEB.parent / 'docs/buceo/rivera-trial/continuity'


def compare(folder, name):
    originals = json.loads((REVIEW / 'audit.json').read_text())['stills']
    original = next(sample for sample in originals if sample['name'] == name)
    frame = json.loads((folder / (name + '.json')).read_text())
    state = frame['state']
    if not state['webgpu'] or not state['districtReady'] or not state['volume']:
        raise ValueError(f'{name}: incomplete WebGPU Volume frame')
    for key in ('tick', 'hour', 'weather'):
        if frame[key] != original[key]:
            raise ValueError(f'{name}: changed {key}')
    expected = {**original['after'], **{key: original[key] for key in ('player', 'cars', 'people')}}
    before = expected.pop('indices')
    for key, value in expected.items():
        if state[key] != value:
            raise ValueError(f'{name}: changed {key}')
    passes = state['shadowPasses']
    if len(passes) != 2 or not any(layer['rejected'] for layer in passes):
        raise ValueError(f'{name}: missing cascade rejection')
    if before - state['indices'] != sum(layer['skippedIndices'] for layer in passes):
        raise ValueError(f'{name}: index delta differs from rejected geometry')
    with Image.open(REVIEW / 'after' / (name + '.jpg')) as a, Image.open(folder / (name + '.jpg')) as b:
        if a.size != b.size or a.size != (1920, 1080):
            raise ValueError(f'{name}: expected matched Full HD frames')
        difference = ImageChops.difference(a.convert('RGB'), b.convert('RGB'))
        return dict(name=name, tick=frame['tick'], activeIndicesBefore=before,
                    activeIndicesAfter=state['indices'], shadowPasses=passes,
                    meanAbsoluteChangeRGB=ImageStat.Stat(difference).mean,
                    maxChannelChange=max(high for _, high in difference.getextrema()))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('folder', type=Path)
    cli.add_argument('--reuse', action='store_true', help='Audit an existing capture directory')
    args = cli.parse_args()
    views = list(tracks(False))[:3]
    if not args.reuse:
        capture(args.folder, False, True, tracks=views, profile='volume')
    results = [compare(args.folder, view[0]) for view, _ in views]
    (args.folder / 'cascades.json').write_text(json.dumps(results, indent=2) + '\n')
