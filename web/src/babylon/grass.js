// Rotate the drainage grid off the street axes. Binary fractions keep
// the hash identical in the instance stream and both shader dialects.
const fract = (x) => x - Math.floor(x);
const ease = (x) => x * x * (3 - 2 * x);
const seed = (x, y) => fract((x * 73 + y * 151 + x * y * 29 + x * x * 47 - y * y * 19) / 256);
export function strawAt(east, south) {
  const u = 0.047 * east + 0.023 * south,
    v = 0.041 * south - 0.026 * east;
  const x = Math.floor(u),
    y = Math.floor(v);
  const a = ease(u - x),
    b = ease(v - y);
  const row = (j) => seed(x, j) * (1 - a) + seed(x + 1, j) * a;
  return row(y) * (1 - b) + row(y + 1) * b;
}

// Interpolate all four corners in parallel. Do not add another terrain
// sampler on the WebGL path.
export const moisture = `
  let gridUV: vec2f =vec2f(dot(metre,vec2f(.047,.023)),dot(metre,vec2f(-.026,.041)));
  let cellX: vec4f =vec4f(floor(gridUV.x))+vec4f(0.,1.,0.,1.);
  let cellY: vec4f =vec4f(floor(gridUV.y))+vec4f(0.,0.,1.,1.);
  let fieldKeys: vec4f =fract((cellX*73.+cellY*151.+cellX*cellY*29.+cellX*cellX*47.-cellY*cellY*19.)/256.);
  let blendUV: vec2f =smoothstep(vec2f(0.),vec2f(1.),fract(gridUV));
  let levels: vec2f =mix(fieldKeys.xz,fieldKeys.yw,blendUV.x);
  let swale: f32 =mix(levels.x,levels.y,blendUV.y);
`;

export function grassTint(buffer, j, east, south) {
  const straw = strawAt(east, south);
  buffer[j] = 0.82 + 0.78 * straw;
  buffer[j + 1] = 0.96 + 0.19 * straw;
  buffer[j + 2] = 0.86 + 0.23 * straw;
  buffer[j + 3] = 1;
}

// The LOD buckets are refreshed every three metres. Taper the last
// six metres of each subset without moving roots or adding instances.
export function bladeHeight(distance, limit) {
  const t = Math.min(1, Math.max(0, (limit - distance) / 6));
  return 0.09 + 0.91 * ease(t);
}
