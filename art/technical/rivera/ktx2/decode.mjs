// Decode the full mip chain on CPU using the same Babylon version as the viewer.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { argv } from 'node:process';
const [, , modules, scratch, ...files] = argv;
const root = join(modules, '@babylonjs/ktx2decoder');
const k = await import(pathToFileURL(join(root, 'index.js')));
const wasm = (name) => readFileSync(join(root, 'wasm', name));
k.MSCTranscoder.UseFromWorkerThread = false;
k.MSCTranscoder.JSModule = (await import(pathToFileURL(join(scratch, 'msc.cjs')))).default;
k.MSCTranscoder.WasmBinary = wasm('msc_basis_transcoder.wasm');
k.ZSTDDecoder.WasmModuleURL = 'data:application/wasm;base64,' + wasm('zstddec.wasm').toString('base64');
for (const [tag, file] of Object.entries({
  RGBA_UNORM: 'rgba8_unorm_v2',
  RGBA_SRGB: 'rgba8_srgb_v2',
  ASTC: 'astc',
  BC7: 'bc7',
})) {
  k['LiteTranscoder_UASTC_' + tag].WasmBinary = wasm('uastc_' + file + '.wasm');
}
const decoder = new k.KTX2Decoder();
const report = [];
for (const [i, file] of files.entries()) {
  const src = new Uint8Array(readFileSync(file));
  const row = {};
  for (const [target, caps] of Object.entries({
    rgba: {},
    desktop: { bptc: true },
    mobile: { astc: true, etc2: true },
  })) {
    const data = await decoder.decode(src, caps, { forceRGBA: target === 'rgba' });
    if (data.errors || data.mipmaps.some((m) => !m.data)) throw new Error(file + ' ' + data.errors);
    if (target === 'rgba') {
      writeFileSync(join(scratch, i + '.rgba'), data.mipmaps[0].data);
      row.srgb = data.isInGammaSpace;
      row.alpha = data.hasAlpha;
      row.levels = data.mipmaps.length;
    }
    row[target] = {
      format: data.transcodedFormat,
      bytes: data.mipmaps.reduce((n, m) => n + m.data.byteLength, 0),
    };
  }
  report.push(row);
}
writeFileSync(join(scratch, 'report.json'), JSON.stringify(report));
