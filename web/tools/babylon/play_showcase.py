"""Capture regular Play on two independently built revisions, without a study selector."""

import argparse
from pathlib import Path

from block_capture import crossing
from solano_capture import capture


def passage(page, resize, snap, set_hour):
    resize(1280)
    for i in range(12):
        snap(f'drive{i:03}', 110 + 10 * i, 1280, steps=10)
    for i in range(12):
        snap(f'walk{i:03}', 10 * i, 1280, crossing(i / 11), steps=10)
    resize(1920)
    snap('drive', 0, 1920)
    snap('walk', 0, 1920, crossing(0.45), steps=10)
    snap('tower', None, 1920, [-99, 190, 17.8, -100, 229, 30])
    snap('corner', None, 1920, [-98, 191, 16.8, -118, 176, 20.4])
    set_hour(21.5)
    snap('night', 0, 1920, crossing(0.45), 21.5, steps=10)


def diamantis(page, resize, snap, set_hour):
    resize(1920)
    for name, pose in [
        ('corner', [-99, 190, 17.8, -100, 229, 30]),
        ('avenue', [-39, 201, 38, -64, 260, 39]),
        ('east', [-1, 241, 25, -39, 267, 39]),
        ('rear', [-103, 322, 62, -64, 267, 46]),
    ]:
        snap(name, None, 1920, pose)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--diamantis', action='store_true', help='Inspect all three towers from four sides')
    args = parser.parse_args()
    capture(args.output, None, 'play', diamantis if args.diamantis else passage, play=True)
