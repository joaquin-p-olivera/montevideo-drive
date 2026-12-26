"""Recover enclosed gaps on the shared two-metre grid of an inspection export."""
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.linalg import spsolve

from regional_area import STEP, write_glb
from regional_seams import primitives
from regional_world import digest, require
from world_grid import SIZE

SPAN = int(SIZE / STEP)
SIDES = ((1, 0), (-1, 0), (0, 1), (0, -1))


def neighbors(point):
    x, y = point
    return [(x + dx, y + dy) for dx, dy in SIDES]


def interpolate(holes, known):
    """Solve the discrete Laplace equation only inside bounded components."""
    pending = set(holes)
    result = {}
    while pending:
        start = min(pending)
        pending.remove(start)
        cells = [start]
        boundary = set()
        for point in cells:
            for other in neighbors(point):
                if other in pending:
                    pending.remove(other)
                    cells.append(other)
                elif other not in holes:
                    boundary.add(other)
        # Never extend beyond the survey or span large voids such as water.
        if len(cells) > 512 or not boundary <= known.keys():
            continue
        ring = boundary
        remaining = set(cells)
        for _ in range(6):
            ring = {q for p in ring for q in neighbors(p) if q in remaining}
            remaining -= ring
        if remaining:
            continue
        ids = {p: i for i, p in enumerate(cells)}
        rows, cols, values = [], [], []
        rhs = np.zeros(len(ids))
        for point, i in ids.items():
            rows.append(i)
            cols.append(i)
            values.append(4.)
            for q in neighbors(point):
                if q in ids:
                    rows.append(i)
                    cols.append(ids[q])
                    values.append(-1.)
                else:
                    rhs[i] += known[q]
        solution = spsolve(csr_matrix((values, (rows, cols)), shape=(len(ids), len(ids))), rhs)
        limits = [known[q] for q in boundary]
        require(np.isfinite(solution).all() and min(limits)-1e-5 <= solution.min()
                and solution.max() <= max(limits)+1e-5, "Invalid terrain interpolation")
        result.update(zip(cells, solution))
    return result


def terrain_grid(city, tile):
    coverage = tile["coverage"]
    source = tile["assets"]["terrain"]
    data = (city/source["path"]).read_bytes()
    require(digest(data) == source["sha256"], "Damaged terrain")
    v, _ = primitives(data)["terrain"]
    xy = v[:, [0, 2]] / [STEP, -STEP]
    grid = np.full((SPAN+1, SPAN+1), np.nan, dtype="<f4")
    require(grid.size == coverage["terrainTotal"] and len(v) == coverage["terrainKnown"]
            and np.array_equal(xy, xy.round()) and xy.min() >= 0 and xy.max() <= SPAN,
            "Unexpected terrain grid")
    x, y = xy.astype(int).T
    grid[y, x] = v[:, 1]
    require(np.isfinite(grid).sum() == len(v), "Duplicate terrain sample")
    return grid


def recover(city, tiles, out):
    grids, holes, known = {}, set(), {}
    for sid, tile in sorted(tiles.items()):
        coverage = tile["coverage"]
        if coverage["terrainKnown"] == coverage["terrainTotal"]:
            continue
        grid = terrain_grid(city, tile)
        ox, oy = (i*SPAN for i in tile["index"])
        missing = [(int(i), int(j)) for j, i in np.argwhere(np.isnan(grid))]
        grids[sid] = grid, ox, oy, missing
        for i, j in missing:
            holes.add((ox+i, oy+j))
            for a, b in neighbors((i, j)):
                if 0 <= a <= SPAN and 0 <= b <= SPAN and np.isfinite(grid[b, a]):
                    known[ox+a, oy+b] = float(grid[b, a])
    filled = interpolate(holes, known)
    patches = {}
    for sid, (grid, ox, oy, missing) in grids.items():
        repaired = []
        for i, j in missing:
            if (ox+i, oy+j) in filled:
                grid[j, i] = filled[ox+i, oy+j]
                repaired.append([i, j])
        if not repaired:
            continue
        dest = out/"recovered"/(sid+".glb")
        dest.parent.mkdir(exist_ok=True, parents=True)
        count, _ = write_glb(dest, grid)
        data = dest.read_bytes()
        vertices, _ = primitives(data)["terrain"]
        require(count == grid.size-len(missing)+len(repaired)
                and np.array_equal(vertices[:, 1], grid[np.isfinite(grid)]), "Terrain round trip failed")
        patches[sid] = dict(path=dest.relative_to(out).as_posix(), bytes=len(data), sha256=digest(data),
                            sourceSha256=tiles[sid]["assets"]["terrain"]["sha256"],
                            interpolatedXY=repaired)
    return patches
