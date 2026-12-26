// Isolated test harness. The worker and its WASM dependencies stay on the same origin.
import { KhronosTextureContainer2 as KTX, EngineStore } from '@babylonjs/core';
const root = globalThis.location.origin + '/codec/';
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
globalThis.formats = () =>
  EngineStore.LastCreatedEngine.getLoadedTexturesCache()
    .filter((t) => t.url?.includes('.ktx2'))
    .map((t) => [t.url, t.format, t.isReady, t._gammaSpace]);
