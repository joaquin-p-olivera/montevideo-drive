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

export function solanoLoader(params, load, setup, timeout = 30000) {
  let enabled =
    params.get('rivera') === 'showcase' &&
    params.get('ktx2') === '1' &&
    typeof globalThis.WebAssembly === 'object';
  let configured = false;
  return async (file, scene) => {
    const original = () => load(png + file, scene, { pluginExtension: '.glb' });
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
      return await Promise.race([
        request,
        new Promise((_, reject) => {
          timer = globalThis.setTimeout(() => {
            expired = true;
            reject(Error('Solano decoder timeout'));
          }, timeout);
        }),
      ]);
    } catch (error) {
      enabled = false;
      globalThis.console.warn('Solano using PNG fallback', file, error);
      return original();
    } finally {
      globalThis.clearTimeout(timer);
    }
  };
}

export const loadSolano = solanoLoader(
  new globalThis.URLSearchParams(globalThis.location?.search),
  LoadAssetContainerAsync,
  configure
);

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
