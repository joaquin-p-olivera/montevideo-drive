"""Check the review pairs and report changes in render batches and GPU inputs."""
import json
from pathlib import Path

from PIL import Image, ImageStat

ROOT = Path(__file__).resolve().parent
VIEWS = 'roofs fork split pereyra batlle display drive sunset grido night more approach bluff donizetti espinosa'.split()


def record(side, view):
    path = ROOT / side / view
    data = json.loads(path.with_suffix('.json').read_text())
    state = data['state']
    net = state['network']
    assert state['webgpu'] and state['clock'] == 0 and state['level'] == 2
    assert (state['width'], state['height']) == (1920, 1080)
    assert net['loaded'] and not net['pending'] and not net['errors']
    with Image.open(path.with_suffix('.jpg')) as frame:
        assert frame.size == (1920, 1080)
        gray = frame.convert('L')
        assert ImageStat.Stat(gray).stddev[0] > 10
        if view == 'roofs':
            # Screen-space crop of the right-hand block. Counts include
            # all surfaces in this rectangle, not just the roof material.
            block = gray.crop((1080, 340, 1800, 760))
            bright = sum(block.histogram()[190:]) / (block.width * block.height)
            print(f'{side} · luma >= 190 in the right-hand block: {bright:.2%}')
    return data


def compare(view):
    before, after = (record(side, view) for side in ('before', 'after'))
    for key in ('camera', 'hour', 'weather'):
        assert before[key] == after[key], (view, key)
    a, b = before['state'], after['state']
    # The street furniture summary shares a field with facade counts.
    # The single new sign is the only expected inventory difference.
    expected = dict(a['facades'])
    expected['reviewedPosts'] += 1
    assert b['facades'] == expected, (view, 'facades')
    assert (a['parked'], b['parked']) == (539, 153), (view, 'parked population')
    for key in ('network', 'level', 'cars', 'people', 'heroTriangles', 'ssr', 'planar'):
        assert a[key] == b[key], (view, key)
    # Separating caps and enabling more glass batches changes mesh counts
    # inside the same geographic sectors. Account for those changes directly.
    print(view, {k: b[k] - a[k] for k in
                 ('residentTiles', 'residentBytes', 'meshCount', 'textures', 'indices')})


if __name__ == '__main__':
    for name in VIEWS:
        compare(name)
