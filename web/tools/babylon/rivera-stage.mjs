// Bundled only by rivera-stage.py. Never import this probe into Play.
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import '@babylonjs/loaders/glTF/index.js';
import { checkedBytes, readRiveraCatalog, readRiveraGroup } from '../../src/world/rivera-inspection.mjs';
import { loadGroups } from '../../src/world/regional-near.mjs';
import { ResourceWindow } from '../../src/world/streaming.mjs';

const params = new URLSearchParams(globalThis.location?.search);
if (params.get('test') === '1' && params.get('riveraStage') === '1') {
  globalThis.riveraStage = async () => {
    const catalog = await readRiveraCatalog(await fetch('./__rivera40/world.json'));
    const asset = await readRiveraGroup(await fetch('./__rivera40/selection.json'), catalog);
    const task = {
      key: 'rivera40',
      layer: 'rivera40',
      tile: catalog.tiles.find((t) => t.id === 'x1_y-8'),
      asset,
    };
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    return async (mode) => {
      const samples = [];
      let peak = 0,
        disposed = 0,
        prepared = false;
      const start = performance.now();
      const queue = new ResourceWindow(
        {
          load(t, signal) {
            return loadGroups(t, signal, async (member) => {
              const begin = performance.now();
              const res = await fetch('./__rivera40/' + member.path, { signal, cache: 'no-store' });
              const data = new Uint8Array(await res.arrayBuffer());
              const fetched = performance.now();
              if (mode === 'corrupt' && member.name.endsWith('fallbackBuildings')) data[0] ^= 1;
              const row = { name: member.name, bytes: data.byteLength, fetchMs: fetched - begin };
              samples.push(row);
              const bytes = await checkedBytes(
                { ok: res.ok, status: res.status, arrayBuffer: () => data.buffer },
                member
              );
              const checked = performance.now();
              const container = await LoadAssetContainerAsync(new Uint8Array(bytes), scene, {
                pluginExtension: '.glb',
              });
              row.checkMs = checked - fetched;
              row.decodeMs = performance.now() - checked;
              row.nodes = container.meshes.length;
              // Count distinct CPU backing stores retained by geometry, not GPU allocations.
              const buffers = new Set();
              for (const geometry of container.geometries) {
                const index = geometry.getIndices();
                if (ArrayBuffer.isView(index)) buffers.add(index.buffer);
                for (const kind of geometry.getVerticesDataKinds()) {
                  const array = geometry.getVertexBuffer(kind)?.getData();
                  if (ArrayBuffer.isView(array)) buffers.add(array.buffer);
                }
              }
              row.geometryBytes = [...buffers].reduce((n, b) => n + b.byteLength, 0);
              return {
                container: {
                  dispose() {
                    container.dispose();
                    disposed++;
                  },
                },
              };
            });
          },
          // A successful load is only a receipt. No scene or Play mount callback.
          attach() {
            prepared = true;
          },
          dispose(resource) {
            for (const g of resource.groups) g.container.dispose();
          },
          change(state) {
            peak = Math.max(peak, state.residentAndReservedBytes);
          },
        },
        { maxConcurrent: 1, maxBytes: asset.bytes }
      );
      try {
        if (mode !== 'control')
          queue.apply({
            revision: asset.revision,
            tasks: new Map([[task.key, task]]),
            active: [],
            skipped: [],
            bytes: asset.bytes,
          });
        while (queue.pending.size) await new Promise((resolve) => setTimeout(resolve, 0));
        const state = queue.snapshot();
        const heldMs = performance.now() - start;
        queue.close();
        return {
          samples,
          peak,
          prepared,
          heldMs,
          disposed,
          elapsedMs: performance.now() - start,
          error: state.errors.rivera40,
          remaining: queue.snapshot().residentAndReservedBytes,
          sceneMeshes: scene.meshes.length,
          sceneGeometry: scene.geometries.length,
        };
      } finally {
        queue.close();
      }
    };
  };
}
