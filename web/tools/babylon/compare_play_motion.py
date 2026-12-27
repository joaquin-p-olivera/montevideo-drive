"""Compare two play_stability.py --motion captures. Offline only (numpy, opencv-python-headless).

The average of both renders determines one motion field and one edge mask.
Report contrast as well as temporal error: defocusing also reduces the latter.
This is an image comparison, not a GPU timing test or ground truth motion.
"""
import argparse
import csv
import json
from pathlib import Path

import cv2 as cv
import numpy as np


def load_pair(folders, track, index):
    paths = [folder / f'{track}{index}.png' for folder in folders]
    if track == 'drive':
        a, b = [json.loads(p.with_suffix('.json').read_text()) for p in paths]
        if a['player'] != b['player']:
            raise ValueError(f'Mismatched trajectory at {index}')
        for state in (a, b):
            if not (state['webgpu'] and state['motionAA']) or state['network']['errors']:
                raise ValueError(f'Incomplete WebGPU capture at {index}')
    images = [cv.imread(str(path), cv.IMREAD_GRAYSCALE) for path in paths]
    if any(image is None or image.shape != (540, 960) for image in images):
        raise ValueError(f'Expected paired 960x540 images at {track}{index}')
    return images, cv.addWeighted(images[0], .5, images[1], .5, 0)


def warp(image, coords):
    return cv.remap(image, coords, None, cv.INTER_LINEAR, borderMode=cv.BORDER_REPLICATE)


def gradient(image):
    return cv.magnitude(cv.Sobel(image, cv.CV_32F, 1, 0, scale=1/8),
                        cv.Sobel(image, cv.CV_32F, 0, 1, scale=1/8))


def compare(folders, track, start, stop):
    flow = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_MEDIUM)
    old, previous = load_pair(folders, track, start)
    h, w = previous.shape
    grid = np.dstack(np.meshgrid(np.arange(w), np.arange(h))).astype(np.float32)
    for i in range(start + 1, stop):
        current, mid = load_pair(folders, track, i)
        backward = flow.calc(mid, previous, None)
        forward = flow.calc(previous, mid, None)
        sample = grid + backward
        # Exclude unreliable matches (including occlusions) in both versions.
        cycle = backward + warp(forward, sample)
        speed = np.linalg.norm(backward, axis=-1)
        mask = (np.abs(cycle).max(axis=-1) < 1) & (speed > .45) & (gradient(mid) > 8)
        mask &= (sample[:, :, 0] > 6) & (sample[:, :, 0] < w-6)
        mask &= (sample[:, :, 1] > 6) & (sample[:, :, 1] < h-6)
        mask[:6] = mask[-6:] = False
        mask[:, :6] = mask[:, -6:] = False
        if track == 'drive':
            mask[250:455, 355:605] = False  # exclude the follow camera's car
        if mask.sum() < 100:
            raise ValueError(f'Not enough moving edges at {track}{i}')
        row = [track, i, int(mask.sum()), np.median(speed[mask])]
        for before, after in zip(old, current):
            projected = warp(before.astype(np.float32), sample)
            error = (after.astype(np.float32) - projected)[mask]
            row.extend([np.abs(error).mean(), np.percentile(np.abs(error), 95),
                        100*np.mean(error > 40), gradient(after)[mask].mean()])
        yield row
        old, previous = current, mid


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before', type=Path)
    parser.add_argument('after', type=Path)
    parser.add_argument('csv', type=Path)
    args = parser.parse_args()
    cv.setNumThreads(1)
    metrics = ['error', 'p95', 'brightening_over_40_pct', 'gradient']
    with args.csv.open('w', newline='') as output:
        writer = csv.writer(output)
        writer.writerow(['track', 'frame', 'samples', 'median_motion_px'] +
                        [f'{version}_{metric}' for version in ('before', 'after') for metric in metrics])
        for track, start, stop in [('bus', 4, 15), ('drive', 0, 105)]:
            rows = list(compare((args.before, args.after), track, start, stop))
            writer.writerows(rows)
            print(track, metrics, np.mean([row[4:] for row in rows], axis=0).reshape(2, -1))
