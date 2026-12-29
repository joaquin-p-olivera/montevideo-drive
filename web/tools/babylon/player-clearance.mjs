// Measure the actual F08 toe joints, in metres, rather than the IK targets.
// Follow a synthetic ground profile through nine metres of grounded sprint.
export function playerClearance(actor, avatar) {
  const toes = ['L', 'R'].map((side) =>
    actor.assets.transformNodes.find((joint) => joint.name === 'Bip01 ' + side + ' Toe0')
  );
  const profiles = {
    downhill: (x) => -0.0562 * x,
    uphill: (x) => 0.0562 * x,
    level: () => 0,
    curb: (x) => (x > 0 ? 0.15 : 0),
  };
  const result = {};
  for (const [name, surface] of Object.entries(profiles)) {
    const floorAt = (x) => surface(x + 116) + 15;
    const pos = { x: -118, y: 188, z: floorAt(-118) };
    const walker = { pos, speed: 5.4, heading: 0, grounded: true, physics: { floorAt } };
    avatar.update(walker, 0);
    let penetration = 0,
      contacts = 0;
    for (let tick = 0; tick < 100; tick++) {
      pos.x += walker.speed / 60;
      pos.z = floorAt(pos.x);
      avatar.update(walker, 1 / 60);
      for (const toe of toes) {
        const { x, y } = toe.computeWorldMatrix(true).getTranslation();
        const gap = y - surface(x);
        penetration = Math.max(penetration, -gap);
        if (Math.abs(gap) < 0.01) contacts++;
      }
    }
    result[name] = { maxPenetrationMm: Math.round(penetration * 10000) / 10, contacts };
  }
  return result;
}
