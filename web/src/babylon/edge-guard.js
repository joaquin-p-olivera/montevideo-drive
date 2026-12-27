// Babylon's sharpen already samples the four immediate neighbours. Use
// the same Laplacian to damp isolated bright peaks before the FXAA pass.
// Keep the stock expression if the bundled shader interface changes.
export function guardHighlights(name, stage, code) {
  if (name !== 'sharpen' || stage !== 'fragment' || !code.includes('edgeDetection.rgb')) return code;
  const wgsl = code.includes('uniforms.sharpnessAmounts.x');
  const amount = wgsl ? 'uniforms.sharpnessAmounts.x' : 'sharpnessAmounts.x';
  const vector = wgsl ? 'vec3f' : 'vec3';
  const peak = 'dot(-0.25*edgeDetection.rgb,' + vector + '(0.2126,0.7152,0.0722))';
  return code.replace(amount, 'mix(' + amount + ',-0.115,smoothstep(0.08,0.38,' + peak + '))');
}
