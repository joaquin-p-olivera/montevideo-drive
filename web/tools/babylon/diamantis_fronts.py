"""Capture matching views of all three Rivera fronts and the separate Solano stairs."""

import argparse
from pathlib import Path

from solano_capture import capture

VIEWS = {
    'corner': [-98.1, 207, 17.15, -88.75, 228, 17.2],
    '725': [-81.56, 214.84, 16.52, -88.75, 228, 17.05],
    '606': [-46.28, 231.05, 13.56, -53.94, 246.52, 16.05],
    '568': [-12.12, 248.74, 11.78, -19.57, 265.61, 15.35],
    'solano': [-131.78, 242.62, 14.53, -119.7, 251.52, 16.3],
    'avenue': [8.4, 261.35, 12.85, -58.56, 244.36, 18.5],
}


def fronts(page, resize, snap, set_hour):
    resize(1920)
    for name, pose in VIEWS.items():
        snap(name, None, 1920, pose, hour=16)
    set_hour(22)
    snap('night', None, 1920, VIEWS['corner'], hour=22)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    args = parser.parse_args()
    capture(args.folder, None, 'play', fronts, play=True, fixed_exposure=False)
