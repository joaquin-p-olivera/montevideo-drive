"""Capture the same fixed-step driving inputs on both revisions."""
import argparse
from pathlib import Path

from block_review import capture
from district_review import ROADS

ROUTES = {
    'rivera': (16, 92, 15, 12),
    'verdi': (16, 42, 14, 9),
    'pereyra': (15, 42, 14, 10),
}


def tracks(motion):
    if motion:
        for name, (hour, start, stride, count) in ROUTES.items():
            for i in range(count):
                yield (f'{name}{i:02}', hour, 'clear', start + i*stride), ROADS[name][0]
    else:
        yield ('rivera', 16, 'clear', 183), None
        yield ('verdi', 16, 'clear', 98), ROADS['verdi'][0]
        yield ('coast', 15, 'clear', 98), ROADS['pereyra'][0]
        yield ('fleet', 15, 'clear', 6), dict(x=-113.84, y=-119.65, heading=-2.654)
        yield ('night', 21.5, 'clear', 84), None
        yield ('wet', 21.5, 'wet', 132), None


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('folder', type=Path)
    cli.add_argument('mode', choices=['motion', 'stills'])
    args = cli.parse_args()
    moving = args.mode == 'motion'
    capture(args.folder, moving, True, tracks=list(tracks(moving)), profile='volume')
