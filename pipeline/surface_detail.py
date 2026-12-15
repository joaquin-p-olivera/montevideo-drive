"""Generate seamless, linear PBR detail masks. Requires basisu 1.15 on PATH."""
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

OUT = Path(__file__).resolve().parents[1] / 'web/public/textures'


def generate(name, size, bands, rng):
    field = np.zeros((size, size), dtype=np.float32)
    for scale, weight in bands:
        base = rng.standard_normal((size // scale,) * 2, dtype=np.float32)
        field += weight * zoom(base, scale, order=1, mode='grid-wrap', grid_mode=True)
    if name == 'aggregate':
        # Rounded stones separated by narrow, lower binder.
        stones = gaussian_filter(field, .84, mode='wrap')
        field = .4 * field + np.tanh(3 * stones)
    else:
        # Broad shallow depressions with fine drainage channels.
        field -= .48 * np.exp(-abs(field * 6))
    data = np.clip(128 + field * 68, 0, 255).astype('uint8')
    with tempfile.TemporaryDirectory() as tmp:
        png = Path(tmp) / (name + '.png')
        Image.fromarray(data).save(png)
        subprocess.run(['basisu', '-ktx2', '-linear', '-mipmap', '-mip_linear',
                        '-q', '140', '-output_file',
                        str(OUT / (name + '.ktx2')), str(png)], check=True)


if __name__ == '__main__':
    rng = np.random.default_rng(4252)
    generate('drainage', 2048, [(256, .75), (64, .52), (16, .3), (4, .15), (1, .05)], rng)
    generate('aggregate', 4096, [(16, .18), (4, .36), (2, .48), (1, .38)], rng)
