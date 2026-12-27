// Distances in metres, speeds in m/s. Measure the rendered camera as well
// as the player so a paused review or a fixed observer stays sharp.
export function motionSample(previous, eye, aim, mode, speed) {
  const direction = aim.map((v, i) => v - eye[i]);
  const length = Math.hypot(...direction) || 1;
  const axis = direction.map((v) => v / length);
  const distance = previous ? Math.hypot(...eye.map((v, i) => v - previous.eye[i])) : Infinity;
  const alignment = previous ? axis.reduce((d, v, i) => d + v * previous.axis[i], 0) : 0;
  const cut = previous?.mode !== mode || distance > 3 || alignment < 0.94;
  const moving = distance > 0.001 || alignment < 0.999999;
  // During a turn, favour the current sample at newly revealed edges.
  const turn = Math.min(1, Math.sqrt(Math.max(0, 2 - 2 * alignment)) * 42);
  const t = cut || !moving || mode !== 'drive' ? 0 : Math.min(1, Math.max(0, (Math.abs(speed) - 10) / 18));
  return {
    eye: [...eye],
    axis,
    mode,
    cut,
    factor: cut ? 1 : moving ? 0.52 + 0.15 * t + 0.24 * turn : 0.28,
    pixels: 2.25 * t * t * (3 - 2 * t),
  };
}

// Symmetric radial shutter, restricted to the outer edges. The centre
// strip protects the chase vehicle, road signs and vanishing point.
export const shutterShader = `
varying vUV: vec2f;
var textureSamplerSampler: sampler;
var textureSampler: texture_2d<f32>;
uniform radius: f32;
@fragment
fn main(input: FragmentInputs)->FragmentOutputs {
  let uv = input.vUV;
  let ray = uv - vec2f(.5);
  let extent = smoothstep(.19,.48,abs(ray.x))*uniforms.radius;
  let stepUV = ray*extent / max(length(ray),.001) / vec2f(textureDimensions(textureSampler,0));
  let center = textureSample(textureSampler,textureSamplerSampler,uv);
  let a = textureSample(textureSampler,textureSamplerSampler,uv-stepUV);
  let b = textureSample(textureSampler,textureSamplerSampler,uv+stepUV);
  fragmentOutputs.color = .5*center+.25*(a+b);
}`;
