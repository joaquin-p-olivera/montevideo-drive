import * as Geo from './geometry/index.js';

// Virtual rooms stay behind the glazing even when the LiDAR wall is solid.
// Dimensions and light tint are per opening. No photographic pixels are used.
export function shopGlass(openings) {
  const planes = openings.map(({ width, height, angle, position, tint, display }) => {
    const plane = Geo.quad(width, height);
    plane.rotateY(angle);
    plane.translate(...position);
    const color = new Geo.Pigment(tint);
    const repeat = (values) => new Geo.Floats(Array(4).fill(values).flat(), values.length);
    plane.setAttribute('roomSize', repeat([width, height]));
    plane.setAttribute('lamp', repeat([...color.toArray(), display ? 1 : 0]));
    return plane;
  });
  const material = new Geo.Finish({
    color: 0x24313a,
    roughness: 0.25,
    metalness: 0.24,
    envMapIntensity: 0.75,
  });
  const mesh = new Geo.Part(Geo.combine(planes), material);
  mesh.name = 'Solano shop glazing';
  mesh.userData.shopOpenings = openings;
  return mesh;
}
