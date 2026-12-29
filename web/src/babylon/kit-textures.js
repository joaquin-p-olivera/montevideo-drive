import { RegisterKHR_texture_basisu } from '@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_basisu.pure.js';
import { KhronosTextureContainer2 as KTX, LoadAssetContainerAsync } from '@babylonjs/core';

const png = './models/buceo/solano/';
const mixed = './babylon/solano-ktx2/';

function configure() {
  RegisterKHR_texture_basisu();
  const root = new globalThis.URL(mixed + 'codec/', globalThis.location.href).href;
  KTX.DefaultNumWorkers = 1;
  KTX.URLConfig = {
    jsDecoderModule: root + 'decoder.js',
    jsMSCTranscoder: root + 'msc_basis_transcoder.js',
    wasmMSCTranscoder: root + 'msc_basis_transcoder.wasm',
    wasmZSTDDecoder: root + 'zstddec.wasm',
    wasmUASTCToASTC: root + 'uastc_astc.wasm',
    wasmUASTCToBC7: root + 'uastc_bc7.wasm',
    wasmUASTCToRGBA_UNORM: root + 'uastc_rgba8_unorm_v2.wasm',
    wasmUASTCToRGBA_SRGB: root + 'uastc_rgba8_srgb_v2.wasm',
    wasmUASTCToR8_UNORM: root + 'uastc_r8_unorm.wasm',
    wasmUASTCToRG8_UNORM: root + 'uastc_rg8_unorm.wasm',
  };
}

const reports = new WeakMap();
export function kitReport(scene) {
  return reports.get(scene);
}

export function solanoLoader(load, setup, timeout = 30000) {
  let enabled = typeof globalThis.WebAssembly === 'object';
  let configured = false;
  return async (file, scene) => {
    // Track the actual fallback path, including siblings already in flight.
    let report = kitReport(scene);
    if (scene && !report) {
      report = { basis: 0, png: 0, timeouts: 0 };
      reports.set(scene, report);
    }
    const original = () => {
      if (report) report.png++;
      return load(png + file, scene, { pluginExtension: '.glb' });
    };
    if (!enabled) return original();
    // A broken decoder must not strand the rest of the block behind its worker.
    let timer,
      expired = false;
    try {
      if (!configured) {
        setup();
        configured = true;
      }
      const request = load(mixed + file, scene, { pluginExtension: '.glb' }).then((kit) => {
        if (expired) kit.dispose();
        return kit;
      });
      const kit = await Promise.race([
        request,
        new Promise((_, reject) => {
          timer = globalThis.setTimeout(() => {
            expired = true;
            if (report) report.timeouts++;
            reject(Error('Solano decoder timeout'));
          }, timeout);
        }),
      ]);
      if (report) report.basis++;
      return kit;
    } catch (error) {
      enabled = false;
      globalThis.console.warn('Solano using PNG fallback', file, error);
      return original();
    } finally {
      globalThis.clearTimeout(timer);
    }
  };
}

export const loadSolano = solanoLoader(LoadAssetContainerAsync, configure);

// A district can have dozens of GLBs with shared atlases. Keep the set of
// unattached containers bounded and apply in survey order, even if LOD2
// arrives before LOD0. The first material is the one reused by later tiers.
export async function installKits(scene, files, attach, load = loadSolano) {
  const width = 6;
  for (let start = 0; start < files.length; start += width) {
    const batch = await Promise.allSettled(
      files.slice(start, start + width).map(async (file) => load(file, scene))
    );
    let i = 0;
    try {
      const failed = batch.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;
      for (; i < batch.length; i++) attach(batch[i].value, start + i);
    } finally {
      for (; i < batch.length; i++) batch[i].value?.dispose();
    }
  }
}

// glTF creates texture wrappers per import, even when Babylon reuses the
// underlying image. After material sharing, release only wrappers owned by
// this kit that no surviving submesh uses. Never dispose a shared atlas.
export function releaseUnusedMaps(kit) {
  const live = new Set();
  for (const mesh of kit.meshes) {
    if (mesh.material) for (const map of mesh.material.getActiveTextures()) live.add(map);
  }
  for (const map of [...kit.textures]) {
    if (!live.has(map)) map.dispose();
  }
}
