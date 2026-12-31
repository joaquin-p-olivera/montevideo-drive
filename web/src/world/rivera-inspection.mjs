// Local inspection of DE's southern rivera40 package only. Keep the full base
// resident so abandoning the optional layer never requires another download.
import { planSelection, ResourceWindow, validateCatalog } from './streaming.mjs';

export const crossing = [580256, 6138151.6];
export const groupKey = 'rivera40';
const catalogHash = 'f39347c5942021f2841086cce90877efeb33b0b88ece6caff738da626db9bb5a';
const manifestHash = '1d2235a9267b2f6b21fde3c26b62c4f6aafdf930cfc5f53d6556a70a4e6b7022';
const props = ['x0_y-8/props', 'x1_y-8/props'];
const supplement = 'x1_y-8/fallbackBuildings';

export async function checkedBytes(response, expected) {
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const bytes = await response.arrayBuffer();
  if (expected.bytes !== undefined && bytes.byteLength !== expected.bytes)
    throw new Error('Tamaño inesperado');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('') !== expected.sha256)
    throw new Error('Checksum incorrecto');
  return bytes;
}

async function pinned(response, sha256) {
  return JSON.parse(new TextDecoder().decode(await checkedBytes(response, { sha256 })));
}

export const readRiveraCatalog = (response) => pinned(response, catalogHash);

export async function readRiveraGroup(response, catalog) {
  const manifest = await pinned(response, manifestHash);
  if (!manifest.inspectionOnly || manifest.worldRevision !== catalog.revision)
    throw new Error('Different Rivera revision');
  const tiles = validateCatalog(catalog);
  const plan = planSelection(tiles, ...crossing, { radius: 40 });
  if (plan.tasks.size !== Object.keys(manifest.base).length) throw new Error('Incomplete Rivera base');
  for (const [key, { asset }] of plan.tasks) {
    const base = manifest.base[key];
    if (base?.sha256 !== asset.sha256 || base.bytes !== asset.bytes) throw new Error('Different Rivera base');
  }
  const members = [...props, supplement].map((name) => {
    const tile = tiles.get(name.split('/')[0]);
    return Object.freeze({ ...manifest.pe[name], name, origin: Object.freeze([...tile.origin]) });
  });
  return Object.freeze({
    revision: manifest.worldRevision,
    members: Object.freeze(members),
    bytes: members.reduce((sum, m) => sum + m.bytes, 0),
    sha256: manifestHash,
  });
}

// The lab adapter invokes this synchronously after all three containers have
// attached, or after removing them. The supplement never hides base buildings.
export function syncRiveraProps(groups) {
  const byName = new Map([...groups].map((g) => [g.name, g]));
  const complete = [...props, supplement].every((key) => byName.has(groupKey + '/' + key));
  for (const key of props) byName.get(key)?.setEnabled(!complete);
}

export class RiveraInspection extends ResourceWindow {
  constructor(catalog, adapter, group, maxBytes = 32 * 1024 * 1024) {
    super(adapter, { maxBytes, maxConcurrent: 2 });
    this.tiles = validateCatalog(catalog);
    this.base = { ...planSelection(this.tiles, ...crossing, { radius: 40 }), revision: catalog.revision };
    if (this.base.bytes > maxBytes) throw new Error('Insufficient Rivera base budget');
    if (group && group.revision !== catalog.revision) throw new Error('Different Rivera revision');
    this.enabled = true;
    if (group && this.base.bytes + group.bytes <= maxBytes) {
      const tasks = new Map(this.base.tasks);
      tasks.set(groupKey, { key: groupKey, layer: groupKey, tile: this.tiles.get('x1_y-8'), asset: group });
      this.upgrade = { ...this.base, tasks, bytes: this.base.bytes + group.bytes };
    }
  }
  update(east, north, velocity = [0, 0]) {
    const plan = planSelection(this.tiles, east, north, { radius: 40, velocity });
    this.inside =
      !plan.missing &&
      !plan.skipped.length &&
      plan.tasks.size === this.base.tasks.size &&
      [...plan.tasks.keys()].every((key) => this.base.tasks.has(key));
    this.selectGroup(this.enabled);
  }
  selectGroup(enabled) {
    this.enabled = enabled;
    this.apply(
      this.inside && enabled && this.upgrade && this.loaded.size >= this.base.tasks.size
        ? this.upgrade
        : this.base
    );
  }
  pump() {
    // Re-evaluate once when the final base resource settles. A failed group
    // remains subject to the normal explicit retry policy.
    if (
      !this.closed &&
      this.selection === this.base &&
      this.inside &&
      this.enabled &&
      this.upgrade &&
      this.loaded.size === this.base.tasks.size
    ) {
      this.apply(this.upgrade);
      return;
    }
    super.pump();
  }
}
