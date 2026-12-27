// An almost horizontal rail may have several bright samples in a row.
// Its Laplacian alone is small. Test both sides across each axis so a
// thin highlight is softened without treating a solid step as a glint.
export function guardHighlights(name, stage, code) {
  if (name !== 'sharpen' || stage !== 'fragment' || !code.includes('edgeDetection.rgb')) return code;
  const wgsl = code.includes('uniforms.sharpnessAmounts.x');
  const amount = wgsl ? 'uniforms.sharpnessAmounts.x' : 'sharpnessAmounts.x';
  const vector = wgsl ? 'vec3f' : 'vec3';
  const peak = 'dot(-0.25*edgeDetection.rgb,' + vector + '(0.2126,0.7152,0.0722))';
  const match = code.match(/(?:var edgeDetection: vec4f|vec4 edgeDetection)=([^;]+);/);
  if (!match || !code.includes(amount)) return code;
  const taps = match[1].match(/texture(?:Sample|2D)\([^;]+?\)\)/g);
  if (taps?.length !== 4 || !/[-]\s*color\*4\.0$/.test(match[1])) return code;
  const decl = wgsl ? 'let' : 'vec4';
  const scalar = wgsl ? 'let' : 'float';
  const names = ['upTap', 'leftTap', 'rightTap', 'downTap'];
  const reads = names.map((n, i) => decl + ' ' + n + '=' + taps[i] + ';').join('\n');
  return code
    .replace(
      match[0],
      `${reads}
  ${decl} edgeDetection=upTap+leftTap+rightTap+downTap-color*4.0;
  ${wgsl ? 'let' : 'vec3'} weights=${vector}(0.2126,0.7152,0.0722);
  ${scalar} acrossY=max(dot(upTap.rgb,weights),dot(downTap.rgb,weights));
  ${scalar} acrossX=max(dot(leftTap.rgb,weights),dot(rightTap.rgb,weights));
  ${scalar} ridge=dot(color.rgb,weights)-min(acrossX,acrossY);
  ${scalar} mask=smoothstep(0.04,0.16,ridge);
  ${decl} across=mix(leftTap+rightTap,upTap+downTap,step(acrossY,acrossX));
  color=mix(color,${wgsl ? 'vec4f' : 'vec4'}(across.rgb*0.5,color.a),mask*0.78);
  `
    )
    .replace(amount, 'mix(mix(' + amount + ',-0.115,smoothstep(0.08,0.38,' + peak + ')),0.0,mask)');
}

// The stock minimum of 0.0833 skips most of the shaded rail. Keep
// Babylon's original span search and avoid changing unrelated passes.
export function traceEdges(name, stage, code) {
  if (name !== 'fxaa' || stage !== 'fragment') return code;
  return code
    .replace(/(fxaaQualityEdgeThreshold(?:: f32)?=)0\.166;/, (_, prefix) => prefix + '0.105;')
    .replace(/(fxaaQualityEdgeThresholdMin(?:: f32)?=)0\.0833;/, (_, prefix) => prefix + '0.022;');
}
