import { HalfFloatType, RGBAFormat, RGFormat, UnsignedByteType } from 'three';

// Configure once, before the first render. Three r187's SMAA edge pass writes
// two binary flags; the search pass reads only .rg, including filtered taps.
// Leave both the floating-point blend weights and the scene color untouched.
export function compactSMAA(pass, enabled) {
  const edges = pass._edgesRT?.texture;
  if (enabled && edges?.format === RGBAFormat && edges.type === HalfFloatType &&
      pass._uniformsWeights?.tDiffuse?.value === edges) {
    edges.format = RGFormat;
    edges.type = UnsignedByteType;
  }
  return pass;
}
