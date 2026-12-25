"""Verify the previous Showcase and the architecture build, then publish the evidence."""

from pathlib import Path
import argparse
import json
import shutil

from architecture_review import TICKS, VIEWS
from rivera_pairs import check, comparison, encode, preview, verify_clip

RATE = 60 / (TICKS[1] - TICKS[0])


def sample(root, name, tick, pose=None, hour=16, weather='clear', size=(1280, 720)):
    pair = check(root, name, tick, hour, weather, size, pose)
    old, new = [
        json.loads((root / s / (name + '.json')).read_text())['state'] for s in ('before', 'after')
    ]
    if old.get('architecture') or old['riveraQuality'] != new['riveraQuality']:
        raise ValueError(f'{name}: baseline is not the previous Showcase profile')
    arch = new['architecture']
    if not arch or not arch['triangles'] or arch['texturePixels'] < 1024**2:
        raise ValueError(f'{name}: missing model or lightmap')
    pair.update(architecture=arch, totalMeshes=[old['meshCount'], new['meshCount']])
    return pair


def publish_motion(root, dest):
    dest.mkdir(exist_ok=True, parents=True)
    frames = [sample(root, f'f{i:03}', t) for i, t in enumerate(TICKS)]
    for version in ('before', 'after'):
        encode(root / version, dest / (version + '.mp4'), RATE, len(frames))
        verify_clip(dest / (version + '.mp4'), 1, RATE, len(frames))
    comparison(dest)
    verify_clip(dest / 'compare.mp4', 3, RATE, len(frames))
    preview(dest, RATE, len(frames))
    return frames


def publish(root, dest):
    frames = publish_motion(root, dest)
    stills = [sample(root, k, 108, pose, h, w, (1920, 1080)) for k, pose, h, w in VIEWS]
    for version in ('before', 'after'):
        (dest / version).mkdir(exist_ok=True)
        for name, *_ in VIEWS:
            shutil.copyfile(root / version / (name + '.jpg'), dest / version / (name + '.jpg'))
    result = dict(
        renderer='Chromium WebGPU / SwiftShader',
        captureHz=RATE,
        cars=100,
        people=200,
        images=[1920, 1080],
        video=[1280, 720],
        stills=stills,
        frames=frames,
    )
    (dest / 'audit.json').write_text(json.dumps(result, indent=2) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('dest', type=Path)
    args = parser.parse_args()
    publish(args.root, args.dest)
