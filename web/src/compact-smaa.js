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

// Resolve low-contrast texture after the last anti-aliasing blend. The
// four neighbours are already addressed by the SMAA vertex shader. Use
// luma only and taper at silhouettes, so cables don't acquire bright rims.
export function daylightDetail(pass, night) {
  const mat = pass._materialBlend;
  const output = 'gl_FragColor = SMAANeighborhoodBlendingPS( vUv, vOffset, tColor, tDiffuse );';
  if (!mat.fragmentShader.includes(output)) throw Error('Unexpected SMAA output');
  const gain = { value: 0 };
  mat.uniforms.dayDetail = gain;
  mat.onBeforeRender = renderer => {
    // Read the effective ratio, including any change made by DynamicResolution.
    const reduction = Math.min(1, Math.max(0, (1 - renderer.getPixelRatio()) / .45));
    gain.value = (.44 + .41 * reduction) * (1 - night.value);
  };
  mat.fragmentShader = 'uniform float dayDetail;\n' + mat.fragmentShader.replace(output, output + /* glsl */ `
    if (dayDetail > .001) {
      const vec3 luma = vec3(.2126, .7152, .0722);
      vec4 taps = vec4(dot(texture2D(tColor,vOffset[0].xy).rgb,luma),
                       dot(texture2D(tColor,vOffset[0].zw).rgb,luma),
                       dot(texture2D(tColor,vOffset[1].xy).rgb,luma),
                       dot(texture2D(tColor,vOffset[1].zw).rgb,luma));
      float c = dot(gl_FragColor.rgb,luma);
      float low = min(min(taps.x,taps.y),min(taps.z,taps.w));
      float high = max(max(taps.x,taps.y),max(taps.z,taps.w));
      float span = max(c,high)-min(c,low);
      float limit = min(.058, .21*span);
      float mask = (1.-smoothstep(.24,.65,span))*smoothstep(.025,.15,c)
                  *(1.-smoothstep(.82,.98,c));
      float detail = (c-dot(taps,vec4(.25)))*dayDetail;
      gl_FragColor.rgb = clamp(gl_FragColor.rgb+mask*clamp(detail,-limit,limit),0.,1.);
    }
  `);
  return pass;
}
