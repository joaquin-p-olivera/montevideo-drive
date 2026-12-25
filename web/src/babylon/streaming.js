import { distant } from './horizon.js';
import { sectorCache } from './sectors.js';
import { Mesh, VertexData } from '@babylonjs/core';

const reach = [105, 157, 218, 260, 157];
const reflectionReach = [39, 63, 95, 115, 63];
const skipShadow = new Set([
  'ground',
  'sea',
  'sand',
  'grass',
  'road',
  'road_concrete',
  'mark',
  'shop-glass',
  'balcony-rail',
  'shelter-pane',
]);
const skipReflection = new Set([
  'verge-grass',
  'hedge-sprays',
  'ground',
  'sea',
  'sand',
  'grass',
  'road',
  'road_concrete',
  'contact',
  'mark',
  'npc-contact',
]);

// The common grid and downloaded groups share residency rules. Create
// Babylon meshes (and thus GPU buffers) only within the residency envelope.
// Cell ownership is by first vertex, visibility by the actual bounds so a
// long roof / road triangle cannot disappear halfway across a cell edge.
function describe({ g, materials }) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  const p = g.positions;
  for (let i = 0; i < p.length; i += 3) {
    left = Math.min(left, p[i]);
    right = Math.max(right, p[i]);
    top = Math.min(top, p[i + 2]);
    bottom = Math.max(bottom, p[i + 2]);
  }
  const bytes =
    p.byteLength +
    g.normals.byteLength +
    g.indices.byteLength +
    g.uv.byteLength +
    g.colors.byteLength +
    (g.uv2?.byteLength ?? 0);
  return { left, right, top, bottom, g, materials, bytes, mesh: null, backdrop: distant(g.kind) };
}

function upload(scene, { g, materials }) {
  const mesh = new Mesh(g.kind, scene);
  const data = new VertexData();
  data.positions = g.positions;
  data.normals = g.normals;
  data.indices = g.indices;
  data.uvs = g.uv;
  if (g.uv2) data.uvs2 = g.uv2;
  data.colors = g.colors;
  data.applyToMesh(mesh);
  mesh.material = materials.get(g.kind);
  mesh.receiveShadows = !distant(g.kind);
  mesh.freezeWorldMatrix();
  return mesh;
}

export function streaming(scene, sources, shadow, mirror) {
  const tiles = sources.map(describe);
  const dynamicReflection = scene.meshes.filter(
    (m) => !skipReflection.has(m.name) && !m.name.startsWith('npc-lamp') && !m.name.startsWith('hub')
  );
  const shadowMap = shadow.getShadowMap();
  const casterRadius = shadow.getLight?.().shadowFrustumSize > 63 ? 70 : 52;
  const dynamicCasters = shadowMap.renderList.slice();
  let activeTiles = 0,
    residentTiles = 0,
    uploadedTiles = 0,
    evictedTiles = 0,
    residentBytes = 0,
    residentTriangles = 0;
  let remote,
    focus,
    compactIndexBytesSaved = 0,
    backdropTiles = 0;
  function release(tile) {
    if (!tile.mesh) return;
    tile.mesh.dispose(false, false);
    tile.mesh = null;
    evictedTiles++;
    residentTiles--;
    residentBytes -= tile.bytes;
    if (tile.g.indices.BYTES_PER_ELEMENT === 2) compactIndexBytesSaved -= tile.g.indices.byteLength;
    residentTriangles -= tile.g.indices.length / 3;
  }
  function connect(index, source) {
    let scheduled = false;
    function refresh() {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (!scene.isDisposed) render(focus.center, focus.level);
      });
    }
    remote = sectorCache(
      index,
      (groups) => {
        const batch = groups.map((g) => describe(source(g)));
        tiles.push(...batch);
        refresh();
        return batch;
      },
      (batch) => {
        for (const tile of batch) {
          release(tile);
          tiles.splice(tiles.indexOf(tile), 1);
        }
      }
    );
  }
  function select(center, level) {
    focus = { center: { x: center.x, z: center.z }, level };
    remote?.select(center, reach[level]);
    render(center, level);
  }
  function render(center, level) {
    const { x, z } = center;
    const mirrorRange = reflectionReach[level];
    const reflect = dynamicReflection.slice(),
      casters = dynamicCasters.slice();
    activeTiles = backdropTiles = 0;
    for (const tile of tiles) {
      const d2 =
        Math.max(0, tile.left - x, x - tile.right) ** 2 + Math.max(0, tile.top - z, z - tile.bottom) ** 2;
      const { g, bytes, backdrop } = tile;
      const range = backdrop ? 685 : g.kind === 'sea' || g.kind === 'sand' ? 285 : reach[level];
      // A short prefetch ring ahead of reveal, plus hysteresis so backing
      // up or turning near a threshold doesn't churn the same GPU buffers.
      if (!tile.mesh) {
        if (d2 > (range + 22) ** 2) continue;
        tile.mesh = upload(scene, tile);
        uploadedTiles++;
        residentTiles++;
        residentBytes += bytes;
        if (g.indices.BYTES_PER_ELEMENT === 2) compactIndexBytesSaved += g.indices.byteLength;
        residentTriangles += g.indices.length / 3;
      } else if (d2 > (range + 48) ** 2) {
        release(tile);
        continue;
      }
      // Stop drawing each shell as its detailed facade cell arrives.
      const active = d2 <= range ** 2 && (g.kind !== 'distant-city' || d2 > (reach[level] - 18) ** 2);
      tile.mesh.setEnabled(active);
      if (!active) continue;
      activeTiles++;
      if (backdrop) {
        backdropTiles++;
        continue;
      }
      if (d2 < casterRadius ** 2 && !skipShadow.has(g.kind)) casters.push(tile.mesh);
      if (d2 < mirrorRange ** 2 && !skipReflection.has(g.kind)) reflect.push(tile.mesh);
    }
    shadowMap.renderList = casters;
    mirror.renderList = reflect;
  }
  return {
    select,
    connect,
    ready: () => remote?.ready(),
    stats: () => ({
      network: remote?.stats(),
      tiles: tiles.length,
      activeTiles,
      backdropTiles,
      residentTiles,
      uploadedTiles,
      evictedTiles,
      residentBytes,
      residentTriangles,
      compactIndexBytesSaved,
    }),
  };
}
