"""Sample a moving street at 12 Hz with five physics steps per frame."""

import argparse
from pathlib import Path

from solano_capture import capture, walk


def solano(s, t):
    return [
        -33.72234 - 0.59271852 * s + 0.80540968 * t,
        116.12997 + 0.80540968 * s + 0.59271852 * t,
    ]


def crossing(t):
    x, y, _, _, lift = walk(t)
    _, _, tx, ty, _ = walk(0.36 + 0.62 * t)
    return [x, y, tx, ty, lift]


def elevations(page, resize, snap, set_hour):
    resize(1920)
    snap('brick', 0, 1920, [*solano(104, -71), *solano(126, -80), 10.6])
    snap('exit', 305, 1920)
    snap('access', 460, 1920)


def route(page, resize, snap, set_hour):
    resize(1280)
    for i in range(40):
        snap(f'drive{i:03}', 90 + 5 * i, 1280)
    for i in range(36):
        snap(f'walk{i:03}', 5 * i, 1280, crossing(i / 35), steps=5)
    resize(1920)
    snap('turn', 0, 1920)
    snap('avenue', 210, 1920)
    snap('shop', 0, 1920, walk(0.5))
    snap('canopy', 0, 1920, [-98, 194, -75, 192, 1.76])
    snap('bins', 0, 1920, [-119, 198, -112, 199, 1.68])
    snap('homes', 0, 1920, [*solano(51, 6), *solano(38, -14), 5.4])
    snap('east', 0, 1920, [*solano(24, -6), *solano(30, 14), 3.6])
    set_hour(18.5)
    snap('sunset', 0, 1920, [*solano(51, 6), *solano(38, -14), 5.4], 18.5)
    set_hour(21.5)
    snap('night', 0, 1920, walk(0.5), 21.5)


def wet(page, resize, snap, set_hour):
    # Start a fresh adapter so wet reflection targets never coexist
    # with the accumulated day and night shader variants on SwiftShader.
    resize(1920)
    snap('wet', 0, 1920, [-92, 189, -74, 192, 1.74], weather='wet')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('version', choices=('before', 'after'))
    parser.add_argument(
        '--pass', dest='sequence', choices=('route', 'elevations', 'wet', 'all'), default='all'
    )
    args = parser.parse_args()
    for sequence in (route, elevations, wet):
        if args.sequence in ('all', sequence.__name__):
            capture(
                args.output / args.version,
                'coffee',
                'block',
                sequence,
                '&block=' + ('0' if args.version == 'before' else '1'),
                weather='wet' if sequence is wet else 'clear',
            )
