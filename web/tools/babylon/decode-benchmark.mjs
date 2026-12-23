import * as Geo from '../../src/geometry/index.js';
// Run with Node from web/. Measure process CPU consumed by static GLB
// parsing. Network, GPU uploads and simulation initialization are excluded.
import { readFileSync, readdirSync } from 'node:fs';
import { assetStreams } from '../../src/babylon/asset-streams.js';

const root = new URL('../../public/models/', import.meta.url);
const files = [
  'hero-sedan.glb',
  ...readdirSync(new URL('buceo/', root))
    .filter((x) => x.endsWith('.glb'))
    .map((x) => 'buceo/' + x),
];
const models = files.map((file) => Uint8Array.from(readFileSync(new URL(file, root))).buffer);
async function pass(native) {
  const start = process.cpuUsage();
  let triangles = 0;
  for (const bytes of models) {
    if (native) {
      for (const p of assetStreams(bytes).parts) triangles += p.geometry.index.count / 3;
    } else {
      const model = await new Geo.AssetReader().parseAsync(bytes, '');
      model.scene.traverse((p) => {
        if (p.geometry) triangles += p.geometry.index.count / 3;
      });
    }
  }
  const cpu = process.cpuUsage(start);
  return { triangles, cpuMs: (cpu.user + cpu.system) / 1000 };
}
const results = [];
const warmup = 5;
for (let i = 0; i < warmup + 21; i++) {
  const pair = {};
  for (const native of [i % 2 === 0, i % 2 !== 0]) pair[native ? 'native' : 'assembly'] = await pass(native);
  if (pair.assembly.triangles !== pair.native.triangles) throw Error('Missing triangles');
  if (i >= warmup) results.push(pair);
}
const median = (field) =>
  results.map((p) => p[field].cpuMs).sort((a, b) => a - b)[Math.floor(results.length / 2)];
console.log(
  JSON.stringify(
    {
      files,
      node: process.version,
      warmup,
      description:
        'Process CPU milliseconds for decoding all vehicle GLBs as raw channels or building spatial assemblies, excluding transport, simulation setup, GPU upload and rendering.',
      assemblyMedianMs: median('assembly'),
      nativeMedianMs: median('native'),
      results,
    },
    null,
    2
  )
);
