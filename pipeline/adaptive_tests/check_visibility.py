"""Exercise the obstacle index on each restored sector, without acquiring photos."""
from pathlib import Path
import sys

import numpy as np

from regional_adaptive_visibility import inventory
from regional_world import read, require


def check(root):
    tiles = read(root/"world.json")["tiles"]
    total = tested = 0
    for tile in tiles:
        objects = inventory(root, [tile])
        total += len(objects.centers)
        if not len(objects.centers):
            continue
        require(np.isfinite(objects.centers).all() and np.isfinite(objects.radii).all()
                and (objects.radii > 0).all(), f"Invalid obstacle in {tile['id']}")
        # Aim across the center of a real inventory volume in this sector.
        center, radii = objects.centers[0], objects.radii[0]
        offset = np.array([2*radii[0], 0., 0.])
        require(objects.blocked(center-offset, np.array([center+offset]))[0],
                f"Failed sight line in {tile['id']}")
        tested += 1
    require(tested, "No survey obstacles in the regional inventory")
    print(f"Checked {total} obstacle volumes in {len(tiles)} sectors, {tested} with sight lines.")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
