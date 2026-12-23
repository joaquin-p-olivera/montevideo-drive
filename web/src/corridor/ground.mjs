import * as Geo from '../geometry/index.js';
// Public coordinates are EPSG:5382 metres. Keep all interpolation in tile
// space, independent of the renderer's floating origin and display meshes.
import { tileAt, tileId, worldGrid } from '../world/grid.mjs';

const span = worldGrid.tileSizeMeters;
const bin = (x) => Math.floor(x / 4);
const key = (i, j) => i * 65536 + j;
const identity = new Geo.Pose();

// Native GLB positions are [east, altitude, -north]. Ignore walls and
// points outside the triangle. A box around a roof would close courtyards.
function sample(p, a, b, c, x, y) {
  const dx = x - p[a],
    dy = y + p[a + 2];
  const bx = p[b] - p[a],
    by = p[a + 2] - p[b + 2];
  const cx = p[c] - p[a],
    cy = p[a + 2] - p[c + 2];
  const det = bx * cy - by * cx;
  if (Math.abs(det) < 1e-8) return;
  const u = (dx * cy - dy * cx) / det,
    v = (dy * bx - dx * by) / det;
  if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001)
    return p[a + 1] + u * (p[b + 1] - p[a + 1]) + v * (p[c + 1] - p[a + 1]);
}

function face(p, index, k, x, y) {
  return index
    ? sample(p, 3 * index[k], 3 * index[k + 1], 3 * index[k + 2], x, y)
    : sample(p, 3 * k, 3 * k + 3, 3 * k + 6, x, y);
}

// The regional-area exporter writes full tiles as two strips of triangles
// over a regular 2 m lattice. Reuse its buffers directly. Incomplete grids,
// cut-outs and other meshes fall back to the general triangle index.
function lattice(p, index) {
  const n = span / 2,
    stride = n + 1;
  if (p.length !== stride * stride * 3 || index?.length !== 6 * n * n) return;
  for (let k = 0; k < stride * stride; ++k)
    if (p[3 * k] !== 2 * (k % stride) || p[3 * k + 2] !== -2 * Math.floor(k / stride)) return;
  for (let k = 0; k < n * n; ++k) {
    const a = k + Math.floor(k / n),
      i = 3 * k,
      j = i + 3 * n * n;
    if (
      index[i] !== a ||
      index[i + 1] !== a + 1 ||
      index[i + 2] !== a + stride ||
      index[j] !== a + 1 ||
      index[j + 1] !== a + stride + 1 ||
      index[j + 2] !== a + stride
    )
      return;
  }
  return (x, y) => {
    const i = Math.floor(x / 2),
      j = Math.floor(y / 2);
    const a = 3 * (j * stride + i),
      b = a + 3,
      c = a + 3 * stride;
    return sample(p, a, b, c, x, y) ?? sample(p, b, c + 3, c, x, y);
  };
}

function insert(cells, x0, y0, x1, y1, value) {
  for (let i = bin(x0); i <= bin(x1); i++)
    for (let j = bin(y0); j <= bin(y1); j++) {
      const id = key(i, j);
      let list = cells.get(id);
      if (!list) cells.set(id, (list = []));
      list.push(value);
    }
}

// Streets have a handful of large meshes. Bin triangle offsets instead
// of duplicating vertices or materialising a collision mesh.
function surface(p, index) {
  const cells = new Map();
  const length = index?.length ?? p.length / 3;
  for (let k = 0; k < length; k += 3) {
    const a = 3 * (index ? index[k] : k),
      b = 3 * (index ? index[k + 1] : k + 1),
      c = 3 * (index ? index[k + 2] : k + 2);
    insert(
      cells,
      Math.min(p[a], p[b], p[c]),
      -Math.max(p[a + 2], p[b + 2], p[c + 2]),
      Math.max(p[a], p[b], p[c]),
      -Math.min(p[a + 2], p[b + 2], p[c + 2]),
      k
    );
  }
  return (x, y) => {
    const list = cells.get(key(bin(x), bin(y)));
    if (!list) return;
    for (const k of list) {
      const z = face(p, index, k, x, y);
      if (z !== undefined) return z;
    }
  };
}

// Buildings have individual bounds in the GLB. Index those bounds once,
// and test actual triangles only when inside a candidate's rectangle.
function roofAt(cells, x, y) {
  const list = cells.get(key(bin(x), bin(y)));
  if (!list) return;
  let top;
  for (const { node, p, index, min, max } of list) {
    if (!node.visible || x < min.x || x > max.x || -y < min.z || -y > max.z) continue;
    const length = index?.length ?? p.length / 3;
    for (let k = 0; k < length; k += 3) {
      const z = face(p, index, k, x, y);
      if (z !== undefined && (top === undefined || z > top)) top = z;
    }
  }
  return top;
}

function makeIndex(group, { layer, tile }) {
  const buildings = new Map(),
    roads = [],
    other = [];
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  for (const node of group.children)
    node.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const position = mesh.geometry.getAttribute('position');
      const local = new Geo.Pose().multiplyMatrices(inverse, mesh.matrixWorld);
      const unchanged = local.equals(identity);
      const p =
        unchanged && !position.isInterleavedBufferAttribute && !position.normalized
          ? position.array
          : position.clone().applyMatrix4(local).array;
      const index = mesh.geometry.index?.array;
      if (layer === 'buildings') {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const bounds = mesh.geometry.boundingBox;
        const { min, max } = unchanged ? bounds : bounds.clone().applyMatrix4(local);
        insert(buildings, min.x, -max.z, max.x, -min.z, { node, p, index, min, max });
      } else if (layer === 'streets' && (node.userData.name || node.name) === 'road') {
        roads.push(surface(p, index));
      } else {
        const grid = layer === 'terrain' && lattice(p, index);
        other.push(grid || surface(p, index));
      }
    });
  return {
    group,
    at(east, north, roadOnly = false) {
      const x = east - tile.origin[0],
        y = north - tile.origin[1];
      if (layer === 'buildings') return roofAt(buildings, x, y);
      for (const road of roads) {
        const z = road(x, y);
        if (z !== undefined) return z;
      }
      if (roadOnly) return;
      for (const ground of other) {
        const z = ground(x, y);
        if (z !== undefined) return z;
      }
    },
  };
}

export class CorridorGround {
  #tiles = new Map();
  #last;

  attach(group, task) {
    if (task.layer === 'props') return;
    const { tile, layer } = task;
    const entry = this.#tiles.get(tile.id) ?? { tile };
    entry[layer] = makeIndex(group, task);
    this.#tiles.set(tile.id, entry);
  }

  detach(group, { tile, layer }) {
    const entry = this.#tiles.get(tile.id);
    // An aborted decode can finish after a newer request for the same key.
    if (!entry || entry[layer]?.group !== group) return;
    delete entry[layer];
    if (!entry.terrain && !entry.streets && !entry.buildings) {
      this.#tiles.delete(tile.id);
      if (this.#last === entry) this.#last = undefined;
    }
  }

  #at(x, y) {
    const box = this.#last?.tile.bounds;
    if (box && x >= box[0] && x < box[2] && y >= box[1] && y < box[3]) return this.#last;
    this.#last = this.#tiles.get(tileId(...tileAt(x, y)));
    return this.#last;
  }

  roadAt(x, y) {
    return this.#at(x, y)?.streets?.at(x, y, true);
  }

  heightAt(x, y) {
    const entry = this.#at(x, y);
    return entry?.streets?.at(x, y) ?? entry?.terrain?.at(x, y) ?? 0;
  }

  readyAt(x, y) {
    const entry = this.#at(x, y);
    if (!entry?.streets || !entry.buildings || !Number.isFinite(entry.terrain?.at(x, y))) return false;
    for (const dep of entry.tile.buildingDependencies)
      if (!this.#tiles.get(dep.tile)?.buildings) return false;
    return true;
  }

  roofAt(x, y) {
    // Car's swept footprint treats a positive roof as impassable. A
    // missing layer must block entry, never teleport wheels to sea level.
    if (!this.readyAt(x, y)) return Infinity;
    const entry = this.#last;
    let top = entry.buildings.at(x, y) ?? 0;
    for (const dep of entry.tile.buildingDependencies) {
      const z = this.#tiles.get(dep.tile).buildings.at(x, y);
      if (z > top) top = z;
    }
    return top;
  }

  // Car, Rapier and drivingCamera all operate in small local metres.
  local([east, north]) {
    return {
      heightAt: (x, y) => this.heightAt(east + x, north + y),
      roadAt: (x, y) => this.roadAt(east + x, north + y),
      readyAt: (x, y) => this.readyAt(east + x, north + y),
      roofAt: (x, y) => this.roofAt(east + x, north + y),
    };
  }
}
