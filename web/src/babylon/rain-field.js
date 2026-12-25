// Tileable low frequency depressions and broken edges. The mask describes
// surface water after rain, not surveyed drainage. G = roughness, B = F0 proxy.
export function rainField(size = 512, threshold = 0.46) {
  let state = 721;
  const noise = Float32Array.from(
    { length: 256 ** 2 },
    () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  );
  const fade = (t) => t * t * (3 - 2 * t);
  const mix = (a, b, t) => a + (b - a) * t;
  function octave(u, v, n) {
    const x = Math.floor(u * n),
      y = Math.floor(v * n);
    const get = (i, j) => noise[(i % n) + 256 * (j % n)];
    const fx = fade(u * n - x),
      fy = fade(v * n - y);
    return mix(mix(get(x, y), get(x + 1, y), fx), mix(get(x, y + 1), get(x + 1, y + 1), fx), fy);
  }
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size;
      const h =
        0.44 * octave(u, v, 4) +
        0.28 * octave(u, v, 8) +
        0.15 * octave(u, v, 16) +
        0.08 * octave(u, v, 32) +
        0.04 * octave(u, v, 64) +
        0.01 * octave(u, v, 128);
      const water = fade(Math.max(0, Math.min(1, (h - threshold) / 0.094)));
      const i = (x + y * size) * 4;
      out[i] = 255;
      out[i + 1] = Math.round(217 - 193 * water);
      out[i + 2] = Math.round(3 + 113 * water);
      out[i + 3] = 255;
    }
  return out;
}

// 12 m repeat in the municipal metre grid, shared by concrete and asphalt.
// Local relief changes how the film breaks up around exposed aggregate.
// The authored fracture mask is a representative detail, not a damage survey.
export function pavementField(size, roughness, fractures, pooled = false) {
  const wet = rainField(size, 0.505);
  const deposits = new Uint8Array(size * size);
  for (let i = 0; i < deposits.length; i++) deposits[i] = wet[4 * i + 2];
  const dry = new Uint8ClampedArray(wet.length);
  const paint = new Uint8ClampedArray(wet.length);
  let state = 91572;
  for (let i = 0; i < wet.length; i += 4) {
    const grit = (roughness[i] - 196) / 65;
    const crack = fractures[i] / 255;
    const water = Math.max(0, Math.min(1, (wet[i + 2] - 3) / 113 - 0.17 * grit - 0.34 * crack));
    // Sample the periodic field across the grain to vary old bitumen
    // and sediment independently of the current puddles. No extra map.
    const sediment = (deposits[((i / 4) % size) * size + Math.floor(i / (4 * size))] - 3) / 113;
    const cavity = 252 - 109 * crack - 36 * Math.max(0, grit);
    const aggregate = 209 + 41 * grit + 22 * crack - 17 * sediment;
    // Keep dry aggregate and standing water in separate specular regimes.
    // Blue is an artistic F0 control for the reduced planar pass.
    dry[i] = wet[i] = cavity;
    dry[i + 1] = aggregate;
    dry[i + 2] = 3;
    // A thin continuous sheen connects deeper puddles. Compress the
    // high-frequency roughness response so aggregate cannot cut holes
    // in the reflection. Leave the dry channels entirely unchanged.
    const filmDepth = pooled ? water ** 2 : water + 0.44 * water * (1 - water);
    wet[i + 1] = ((pooled ? 192 : 149) + 24 * grit) * (1 - filmDepth) + 24 * filmDepth;
    wet[i + 2] = pooled ? 3 + filmDepth * 57 : 9 + filmDepth * 51;
    const wear = (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    const tone = Math.min(255, 244 - 111 * crack - 49 * grit - 25 * wear - 12 * water);
    // Store the linear attenuation in the otherwise unused ORM alpha.
    // Keep a floor beneath crack edges to avoid black speckles at grazing angles.
    const film = Math.max(0.22, (tone * (0.99 - 0.14 * sediment)) / 255);
    wet[i + 3] = dry[i + 3] = 255 * film * film;
    // Speckled thermoplastic fragments follow the same cracks as the road.
    const depth = Math.min(1, crack + Math.max(0, grit) * 0.7 + (wear > 0.93 ? 0.64 : 0));
    paint[i] = paint[i + 1] = paint[i + 2] = 236 - 142 * depth - 27 * wear;
    paint[i + 3] = 255;
  }
  return { wet, dry, paint };
}
