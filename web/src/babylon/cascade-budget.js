import '@babylonjs/core/ShadersWGSL/ShadersInclude/shadowsFragmentFunctions.js';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore.js';
import '@babylonjs/core/ShadersWGSL/ShadersInclude/lightVxUboDeclaration.js';
import '@babylonjs/core/ShadersWGSL/ShadersInclude/lightUboDeclaration.js';
import '@babylonjs/core/ShadersWGSL/ShadersInclude/lightFragment.js';
import '@babylonjs/core/ShadersWGSL/ShadersInclude/shadowsVertex.js';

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
  // Motion vectors take two more slots in Play. Depth is affine in light
  // space Z, so the fragment can recover it from the interpolated position.
  // Restrict the rewrite to two cascades and verify every include first.
  const vertex = store.shadowsVertex;
  const write = /vertexOutputs\.vDepthMetric\{X\}_[01]=[^;]+;/g;
  const read = /vDepthMetric\{X\}\[([01])\]=fragmentInputs\.vDepthMetric\{X\}_\1;/g;
  const declare = /varying vDepthMetric\{X\}_[01]: f32;/g;
  if (vertex?.match(write)?.length !== 4 || replacements.lightFragment.match(read)?.length !== 2)
    return false;
  const keep = '\n#if SHADOWCSMNUM_CASCADES{X}!=2\n$&\n#endif\n';
  replacements.shadowsVertex = vertex.replace(write, keep);
  for (const name of ['lightVxUboDeclaration', 'lightUboDeclaration']) {
    if (replacements[name].match(declare)?.length !== 2) return false;
    replacements[name] = replacements[name].replace(declare, keep);
  }
  replacements.lightFragment = replacements.lightFragment.replace(
    read,
    `
#if SHADOWCSMNUM_CASCADES{X}!=2
$&
#else
#ifdef USE_REVERSE_DEPTHBUFFER
vDepthMetric{X}[$1]=(-vPositionFromLight{X}[$1].z+light{X}.depthValues.x)/light{X}.depthValues.y;
#else
vDepthMetric{X}[$1]=(vPositionFromLight{X}[$1].z+light{X}.depthValues.x)/light{X}.depthValues.y;
#endif
#endif
`
  );
  Object.assign(store, replacements);
  installed.add(store);
  return true;
}

// Babylon selects full visibility *after* computing the entire PCSS filter
// even when the blocker search is empty. Keep the search, the two kernels
// and their taps identical. The map is single-level, so level zero also
// avoids implicit derivatives after a non-uniform early return.
export function skipEmptyPenumbra(store = ShaderStore.IncludesShadersStoreWGSL) {
  const source = store.shadowsFragmentFunctions;
  if (!source) return false;
  const start = source.indexOf('fn computeShadowWithCSMPCSS(');
  const end = source.indexOf('fn computeShadowWithPCSS(', start);
  if (start < 0 || end < 0) return false;
  const fn = source.slice(start, end);
  const divide = 'var avgBlockerDepth: f32=sumBlockerDepth/numBlocker;';
  const tap = 'textureSampleCompare(shadowTexture,shadowSampler,coords.xy,i32(coords.z),coords.w)';
  if (
    !fn.includes(divide) ||
    !fn.includes(tap) ||
    !fn.includes('return select(computeFallOff(shadow,clipSpace.xy,frustumEdgeFalloff),1.0,numBlocker<1.0);')
  )
    return false;
  const optimized = fn
    .replace(divide, 'if (numBlocker<1.0) { return 1.0; }\n' + divide)
    .replace(tap, tap.replace('textureSampleCompare', 'textureSampleCompareLevel'));
  store.shadowsFragmentFunctions = source.slice(0, start) + optimized + source.slice(end);
  return true;
}
