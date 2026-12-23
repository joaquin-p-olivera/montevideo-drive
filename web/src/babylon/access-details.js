// Inferred windows may fill an otherwise blank facade, but cannot take
// precedence over an exported entrance, garage or panel.
import { channel } from './surface-data.js';
import { buildBuildingDetails } from '../bdetails.js';
import { buildHouses } from '../houses.js';
import { pruneSolanoHouses, verdiDetails } from '../solano.js';

export function accessMask(doors, garages) {
  const cells = new Map();
  function insert([x, y, z, a], width) {
    const key = Math.floor(x / 8) + ':' + Math.floor(y / 8);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ x, y, z, c: Math.cos(a), s: Math.sin(a), width });
  }
  for (const row of doors) insert(row, row[4] === 0 ? 1.24 : 1.9);
  for (const row of garages) insert(row, row[4]);
  return (x, y, dx, dy, w, z, h) => {
    const cx = Math.floor(x / 8),
      cy = Math.floor(y / 8);
    const reach = Math.ceil((w * 0.5 + 4) / 8);
    for (let i = cx - reach; i <= cx + reach; i++)
      for (let j = cy - reach; j <= cy + reach; j++) {
        const candidates = cells.get(i + ':' + j);
        if (!candidates) continue;
        for (const row of candidates) {
          if (row.z >= h || row.z + 2.7 <= z || Math.abs(row.c * dx + row.s * dy) < 0.98) continue;
          const u = row.x - x,
            v = row.y - y;
          if (Math.abs(u * dy - v * dx) < 0.3 && Math.abs(u * dx + v * dy) < (w + row.width) * 0.5 + 0.07)
            return true;
        }
      }
    return false;
  };
}

function batches(mesh, add) {
  const { geometry: g, material: mat } = mesh;
  if (!mesh.isInstancedMesh) {
    const map = mat.map?.image;
    const kind = !map ? 'boundary' : mat.alphaTest ? 'gate-bars' : mat.metalness ? 'garage' : 'hedge';
    add(kind, g, mesh.matrix, mat.color, map);
    return;
  }
  // Keep the clipped boundary profile. Do not expand the individual
  // leaf sprays into static per-vertex buffers for the whole district.

  const kind = mat.roughness < 0.15 ? 'window' : mat.metalness > 0.1 ? 'metal' : 'paint';
  const { wood, color } = g.attributes;
  const variants = new Map();
  for (let i = 0; i < mesh.count; i++) {
    const matrix = { elements: mesh.instanceMatrix.array.subarray(16 * i, 16 * i + 16) };
    const rgb = mesh.instanceColor;
    const tint = rgb ? { r: rgb.getX(i), g: rgb.getY(i), b: rgb.getZ(i) } : mat.color;
    if (!wood) {
      add(kind, g, matrix, tint);
      continue;
    }
    // Only the door leaf receives the wood stain. Reuse one tinted
    // geometry per paint colour, leaving trim, hinges and pulls intact.
    const key = [tint.r, tint.g, tint.b].join();
    if (!variants.has(key)) {
      const data = color.array.slice();
      for (let j = 0; j < wood.count; j++)
        if (wood.getX(j)) {
          data[j * color.itemSize] *= tint.r;
          data[j * color.itemSize + 1] *= tint.g;
          data[j * color.itemSize + 2] *= tint.b;
        }
      const variant = {
        index: g.index,
        attributes: { ...g.attributes, color: channel(data, color.itemSize) },
      };
      variants.set(key, variant);
    }
    add(kind, variants.get(key), matrix);
  }
}

export function accessDetails(city, ground, surveyed, props, add, panelDoors) {
  const houses = pruneSolanoHouses(props.houses, surveyed, ground);
  const records = verdiDetails(props.bdetails, surveyed);
  const entrances = new Map();
  if (records) {
    // Duplicate municipal street numbers can share an entrance. Skip all
    // copies when the validated glTF door already occupies that location.
    const reserved = new Set(Array.from(panelDoors ?? [], (row) => row.join(',')));
    records.panelDoors = new Set();
    for (const row of records.doors) {
      const key = row.join(',');
      if (reserved.has(key)) records.panelDoors.add(row);
      else entrances.set(key, row);
    }
    for (const mesh of buildBuildingDetails(records)) batches(mesh, add);
  }
  if (houses)
    for (const mesh of buildHouses(houses)) {
      if (mesh.name === 'hedge-sprays') city.hedgeSprays = mesh;
      else batches(mesh, add);
    }
  city.accessMask = accessMask(entrances.values(), houses?.garages ?? []);
  return {
    entrances: entrances.size,
    awnings: records?.awnings.length ?? 0,
    rooms: records?.rooms.length ?? 0,
    acs: records?.acs.length ?? 0,
    tanks: records?.tanks.length ?? 0,
    gates: houses?.gates.length ?? 0,
    garages: houses?.garages.length ?? 0,
    fences: houses?.fences.length ?? 0,
  };
}
