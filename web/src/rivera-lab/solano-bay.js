// The opening replaces part of the long Solano return, never the chamfer.
// Coordinates are measured along the matched terrace wall from its first vertex.
export const bay = { left: 1.5, right: 6.9, depth: 3.14, height: 3.6 };

export function bayAnchor(x, y, dx, dy, base) {
  const u = (bay.left + bay.right) / 2;
  return {
    x: x + dx * u - dy * bay.depth,
    y: y + dy * u + dx * bay.depth,
    dx,
    dy,
    base,
  };
}

// Cut the old glass, sign tray, profiles, stock and soffit at both jambs.
// Keep the structural wall behind the display and the terrace slab above.
export function cutBay(emit, u, bottom, depth, width, ...rest) {
  const left = u - width / 2;
  const right = u + width / 2;
  if (depth < 2 || bottom >= 5.2 || left >= bay.right || right <= bay.left)
    return emit(u, bottom, depth, width, ...rest);
  if (left < bay.left) emit((left + bay.left) / 2, bottom, depth, bay.left - left, ...rest);
  if (right > bay.right) emit((right + bay.right) / 2, bottom, depth, right - bay.right, ...rest);
}
