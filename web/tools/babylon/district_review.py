"""Replay each district with the actual driving camera and identical inputs."""
import argparse
from pathlib import Path

from block_review import capture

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


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('directory', type=Path)
    cli.add_argument('mode', choices=['motion', 'stills'])
    cli.add_argument('profile', choices=['block', 'district'])
    args = cli.parse_args()
    motion = args.mode == 'motion'
    capture(args.directory, motion, True, tracks=list(samples(motion)), profile=args.profile)
