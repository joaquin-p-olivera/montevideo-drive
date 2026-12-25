"""Bake a tileable, linear albedo and relief field from the credited CC0 scans."""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parents[2] / 'public' / 'textures'


def scan(name):
    with Image.open(ROOT / (name + '_diff_1k.jpg')) as image:
        return np.asarray(image.convert('L'), dtype=np.float32)


def band(values, sigma):
    filtered = gaussian_filter(values, sigma, mode='wrap')
    return np.clip((filtered - filtered.mean()) / filtered.std(), -3, 3)


def bake():
    # Avoid making a recognisable crack repeat every few metres. Extract
    # broad variations from plaster and the higher frequencies from stone.
    plaster = scan('clay_plaster')
    stone = scan('gravel_concrete')
    coarse = band(plaster, 23)
    pores = band(stone, 1.15)
    grain = band(stone, .34)
    tone = .5 + .094 * coarse + .063 * band(plaster, 4) + .063 * pores + .05 * grain
    height = .3 * coarse + .54 * band(stone, 3.2) + .16 * pores

    def slope(axis):
        return .5 + .88 * (np.roll(height, -1, axis) - np.roll(height, 1, axis))

    channels = np.stack([tone, slope(1), slope(0)], axis=-1)
    packed = np.round(np.clip(channels, 0, 1) * 255).astype('uint8')
    Image.fromarray(packed).save(ROOT / 'rivera/minerals.jpg', quality=87, subsampling=0)


if __name__ == '__main__':
    bake()
