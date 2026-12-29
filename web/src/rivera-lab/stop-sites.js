// Survey metres. Match the confirmed positions independently of export order.
const confirmed = [
  [-124.89, 176.66, 'pole'],
  [-124.98, 223.54, 'metal'],
  [-81.99, 219.28, 'timber'],
];

export function blockStops(stops, sites) {
  if (!sites || !stops) return stops;
  return stops.filter(([x, y, z, yaw, type]) => {
    const near = (u, v) => Math.hypot(x - u, y - v) < 0.25;
    // Keep the open-sided Asturias shelter and any advertising panels.
    if (near(147.58, 353.43)) return true;
    const match = confirmed.find(([u, v]) => near(u, v));
    if (!match && type === 3) return true;
    // The Buceo exporter reserves 1 for reported wood. 2 also covers unspecified shelters.
    const model = match?.[2] ?? (type === 1 ? 'timber' : type === 2 ? 'metal' : 'pole');
    sites.push({ family: 'stops', model, x, y, z, yaw, scale: [1, 1, 1] });
    return false;
  });
}
