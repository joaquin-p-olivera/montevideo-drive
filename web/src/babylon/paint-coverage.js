import { CityMaterial } from './city-material.js';

// Streamed markings are non-index-sharing triangles. Only expand complete
// A B C / A C D stripes. A clipped end, a junction or a cross-sector
// triangle must remain opaque and in exactly its original position.
export function preparePaint({ positions: p, colors }) {
  const same = (a, b) => p[a] === p[b] && p[a + 1] === p[b + 1] && p[a + 2] === p[b + 2];
  const length = (a, b) => Math.hypot(p[a] - p[b], p[a + 2] - p[b + 2]);
  // Expand each cross-section equally about its centre. The spare alpha
  // channel transports a signed coordinate, restored before PBR lighting.
  function expand(a, b) {
    for (let k = 0; k < 3; k++) {
      const d = (p[b + k] - p[a + k]) * 0.5;
      p[a + k] -= d;
      p[b + k] += d;
    }
    colors[(4 * a) / 3 + 3] = 0.25;
    colors[(4 * b) / 3 + 3] = 0.75;
  }
  let count = 0;
  for (let a = 0; a + 17 < p.length; a += 9) {
    const b = a + 3,
      c = a + 6,
      d = a + 15;
    if (!same(a, a + 9) || !same(c, a + 12)) continue;
    const ab = length(a, b),
      bc = length(b, c);
    const across = ab < bc;
    const r = across ? b : d,
      s = across ? d : b;
    const w = length(a, r),
      l = length(a, s);
    if (w < 0.065 || w > 0.42 || l < 2 * w) continue;
    // Curved roads can rotate the cross-section between endpoints. Test
    // the width separately so this does not admit tapered wedges.
    const dx = p[r] - p[a],
      dz = p[r + 2] - p[a + 2],
      ex = p[c] - p[s],
      ez = p[c + 2] - p[s + 2];
    if (
      Math.abs(dx * (p[s] - p[a]) + dz * (p[s + 2] - p[a + 2])) > 0.25 * w * l ||
      Math.abs(ex * (p[s] - p[a]) + ez * (p[s + 2] - p[a + 2])) > 0.25 * w * l ||
      Math.abs(Math.hypot(ex, ez) - w) > 0.15 * w ||
      dx * ex + dz * ez <= 0 ||
      Math.abs(p[r + 1] - p[a + 1]) > 0.25 * w ||
      Math.abs(p[c + 1] - p[s + 1]) > 0.25 * w
    )
      continue;
    expand(a, r);
    expand(s, c);
    p.copyWithin(a + 9, a, a + 3);
    p.copyWithin(a + 12, c, c + 3);
    colors[(4 * a) / 3 + 15] = 0.25;
    colors[(4 * a) / 3 + 19] = 0.75;
    a += 9;
    count++;
  }
  return count;
}

export class PaintCoverage extends CityMaterial {
  constructor(material, play = false) {
    super(material, 'Road paint coverage', 187, {}, true, true);
    this.play = play;
  }
  getClassName() {
    return 'PaintCoverage';
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying paintAcross: f32;',
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
      vertexOutputs.paintAcross=select(0.,8.*(colorUpdated.a-0.5),colorUpdated.a<1.);
      colorUpdated.a=1.;
      `,
      };
    if (stage === 'fragment')
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: 'varying paintAcross: f32;',
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: this.play
          ? `
      // Leave white paint untouched. Preserve amber chroma under ACES.
      let amber: f32 = smoothstep(.25,.62,fragmentInputs.vColor.r-fragmentInputs.vColor.b);
      surfaceAlbedo *= mix(vec3f(1.),vec3f(1.36,.69,.14),amber);
      `
          : '',
        CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
      let offsetPaint=fragmentInputs.paintAcross;
      let radiusPaint=max(0.0001,0.5*fwidth(offsetPaint));
      let overlapPaint=min(offsetPaint+radiusPaint,1.)-max(offsetPaint-radiusPaint,-1.);
      finalColor.a*=clamp(overlapPaint/(2.*radiusPaint),0.,1.);
      `,
      };
    return null;
  }
}
