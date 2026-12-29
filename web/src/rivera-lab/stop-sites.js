// Survey metres. Match the confirmed positions independently of export order.
const confirmed = [
  [-124.89, 176.66, 'pole'],
  [-124.98, 223.54, 'metal'],
  [-81.99, 219.28, 'timber'],
];

export function stopModel([x, y, , , type]) {
  const near = (u, v) => Math.hypot(x - u, y - v) < 0.25;
  if (near(147.58, 353.43)) return 'asturias';
  const match = confirmed.find(([u, v]) => near(u, v));
  if (match) return match[2];
  // The Buceo exporter reserves 1 for reported wood. 2 also covers unspecified shelters.
  if (type === 3) return 'advertising';
  return type === 1 ? 'timber' : type === 2 ? 'metal' : 'pole';
}

export function blockStops(stops, sites) {
  if (!sites || !stops) return stops;
  return stops.filter((stop) => {
    const model = stopModel(stop);
    if (model === 'asturias' || model === 'advertising') return true;
    const [x, y, z, yaw] = stop;
    sites.push({ family: 'stops', model, x, y, z, yaw, scale: [1, 1, 1] });
    return false;
  });
}
