// Sample three fan rays in survey coordinates. Bilinear occupancy keeps
// the beam continuous as a building crosses a grid cell boundary.
export function headlightGain({ nx, ny, w, h, cell, roofTop, height }, x, y, heading) {
  const dx = Math.cos(heading),
    dy = Math.sin(heading);
  let center = 0,
    shoulder = 0;
  for (const side of [-0.29, 0, 0.29]) {
    for (let d = 2.5; d <= 12; d += 1.25) {
      const u = (x + (dx - side * dy) * d + w / 2) / cell - 0.5;
      const v = (h / 2 - y - (dy + side * dx) * d) / cell - 0.5;
      const i = Math.floor(u),
        j = Math.floor(v);
      if (i < 0 || i + 1 >= nx || j < 0 || j + 1 >= ny) continue;
      let occupancy = 0;
      for (let a = 0; a <= 1; a++)
        for (let b = 0; b <= 1; b++) {
          const k = i + a + (j + b) * nx;
          if (roofTop[k] > height[k] + 1.3)
            occupancy += (1 - Math.abs(u - i - a)) * (1 - Math.abs(v - j - b));
        }
      const proximity = occupancy * (1 - (d - 2.5) / 10);
      if (side) shoulder = Math.max(shoulder, proximity);
      else center = Math.max(center, proximity);
    }
  }
  // A parallel wall can fill one shoulder of the cone while the road
  // remains clear. Only use the shoulders to reinforce a central hit.
  return 1 - 0.78 * (center + center * (1 - center) * shoulder);
}
