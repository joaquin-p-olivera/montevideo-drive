// Two short-range diffuse transfers from sunlit paving and the existing
// directional facade field. Stop at roof cells and steep grade breaks.
// Only exchange newly arrived light on the second hop.
export function interreflection({ nx, ny, roofTop, height, cell }) {
  const length = nx * ny;
  const links = new Uint8Array(length);
  const steps = [1, -1, nx, -nx];
  for (let i = 0; i < length; i++) {
    if (roofTop[i] > height[i] + 1) continue;
    for (let k = 0; k < 4; k++) {
      const j = i + steps[k];
      if (j < 0 || j >= length || (k === 0 && i % nx === nx - 1) || (k === 1 && i % nx === 0)) continue;
      if (roofTop[j] <= height[j] + 1 && Math.abs(height[i] - height[j]) < cell * 0.65) links[i] |= 1 << k;
    }
  }
  const first = new Uint8Array(length * 3);
  return (rgba) => {
    for (let hop = 0; hop < 2; hop++) {
      const stride = hop ? 3 : 4,
        src = hop ? first : rgba;
      for (let i = 0; i < length; i++) {
        if (!links[i]) continue;
        let red = 0,
          green = 0,
          blue = 0;
        for (let k = 0; k < 4; k++) {
          if (!(links[i] & (1 << k))) continue;
          const j = stride * (i + steps[k]);
          red += src[j];
          green += src[j + 1];
          blue += src[j + 2];
        }
        if (!hop) {
          first[3 * i] = Math.round(red * 0.092);
          first[3 * i + 1] = Math.round(green * 0.083);
          first[3 * i + 2] = Math.round(blue * 0.075);
        } else {
          const j = 4 * i;
          const shade = rgba[j + 3] / 255;
          rgba[j] = Math.min(255, rgba[j] + Math.round(shade * (first[3 * i] + red * 0.092)));
          rgba[j + 1] = Math.min(255, rgba[j + 1] + Math.round(shade * (first[3 * i + 1] + green * 0.083)));
          rgba[j + 2] = Math.min(255, rgba[j + 2] + Math.round(shade * (first[3 * i + 2] + blue * 0.075)));
        }
      }
    }
  };
}
