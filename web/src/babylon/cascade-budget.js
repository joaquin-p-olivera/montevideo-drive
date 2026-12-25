import { ShaderStore } from '@babylonjs/core/Engines/shaderStore.js';
import '@babylonjs/core/ShadersWGSL/ShadersInclude/lightVxUboDeclaration.js';
import '@babylonjs/core/ShadersWGSL/ShadersInclude/lightUboDeclaration.js';
import '@babylonjs/core/ShadersWGSL/ShadersInclude/lightFragment.js';

// Babylon writes the last two cascade outputs conditionally but declares
// and reads all four. Guard the corresponding WGSL interface on both sides
// to stay within 16 inter-stage variables including front_facing. Preserve
// other cascade counts and fall back to one map if the includes change.
const installed = new WeakSet();
export function fitCascades(store = ShaderStore.IncludesShadersStoreWGSL) {
  if (installed.has(store)) return true;
  const replacements = {};
  for (const name of ['lightVxUboDeclaration', 'lightUboDeclaration', 'lightFragment']) {
    const source = store[name];
    if (!source) return false;
    const pattern =
      name === 'lightFragment'
        ? /v(?:PositionFromLight|DepthMetric)\{X\}\[[23]\]=fragmentInputs\.v(?:PositionFromLight|DepthMetric)\{X\}_[23];/g
        : /varying v(?:PositionFromLight|DepthMetric)\{X\}_[23]: (?:vec4f|f32);/g;
    if (source.match(pattern)?.length !== 4) return false;
    replacements[name] = source.replace(pattern, '\n#if SHADOWCSMNUM_CASCADES{X}>2\n$&\n#endif\n');
  }
  Object.assign(store, replacements);
  installed.add(store);
  return true;
}
