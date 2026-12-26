import { Pedestrians } from '../../../web/src/pedestrians.js';
import { vehicleBody } from '../../../web/src/vehicle-contact.mjs';
import { honk, updateReactions } from '../../../web/src/babylon/pedestrian-reactions.mjs';

export function setup(shot) {
  const group = shot === 'group',
    horn = shot === 'horn';
  const player = {
    mesh: { visible: horn },
    pos: { x: 1.6, y: -4.4 },
    heading: 0,
    v: 0,
    vehicleShape: vehicleBody(0, 0, 0),
  };
  const car = { body: vehicleBody(-7, -4.4, 0), v: 0 };
  const traffic = { cars: horn ? [] : [car], player };
  const paths = [3.78, 4.68, 5.56].map((x) => [
    [-40, -(x - 3) * 0.76, 0],
    [x, -(x - 3) * 0.76, 0],
    [x, -(9.6 + (x - 3) * 1.05), 0],
    [x < 5 ? -48 : 48, -(9.6 + (x - 3) * 1.05), 0],
  ]);
  paths.push(
    [
      [-45, -13.32, 0],
      [45, -13.32, 0],
    ],
    [
      [45, -14.28, 0],
      [-45, -14.28, 0],
    ]
  );
  const crowd = new Pedestrians(paths, group ? 8 : 1, traffic);
  const camera = { position: { x: 4, y: 2, z: 0 } };
  const starts = group
    ? [
        [0, 1.43, 1.25, 0],
        [1, 2.25, 1.35, 0],
        [2, 1.96, 1.35, 0],
        [0, 1.37, 1.31, 10],
        [1, 2.28, 1.25, 10],
        [2, 2.18, 1.32, 20],
        [3, -7, 1.1, 0],
        [4, 20, 1.15, 0],
      ]
    : [[1, horn ? 3.82 : shot === 'run' ? 2.21 : 1.45, 1.3, horn ? 1.1 : 0]];
  crowd.people.forEach((p, i) => {
    const [path, z, speed, pause] = starts[i];
    Object.assign(p, {
      path: crowd.paths[path],
      s:
        path < 3
          ? paths[path][1][0] + 40 + z + paths[path][1][1] - speed * (horn ? 0 : pause)
          : path === 3
            ? 45 + z
            : 45 - z,
      side: 0,
      dir: 1,
      speed,
      pause: horn ? pause : 0,
      scale: i % 2 ? 1 : 0.98,
    });
  });
  let tick = 0;
  return (frame) => {
    while (tick <= frame * 3) {
      const t = tick / 60;
      const elapsed = Math.max(0, (t % 10) - 1.35);
      // One sedan accelerates from rest. Subsequent passes begin out of frame.
      const speed = Math.min(10, elapsed * 8);
      car.v = speed;
      car.body.x = -7 + speed * (elapsed - speed / 16);
      if (shot === 'back' && t >= 2.2) {
        const braking = Math.min(0.95, t - 2.2);
        const roll = t - 2.2 - braking;
        car.v = 6.8 - 2.8 * braking;
        car.body.x = -7 + 4 * 0.85 ** 2 + 6.8 * braking - 1.4 * braking ** 2 + car.v * roll;
      }
      if (horn && tick === 60) honk(traffic);
      if (horn) {
        player.v = Math.min(7, Math.max(0, t - 1.95) * 5);
        player.pos.x = 1.6 + player.v * (t - 1.95 - player.v / 10);
      }
      crowd.update(tick ? 1 / 60 : 0, t, camera);
      updateReactions(crowd, camera.position, t, false);
      tick++;
    }
    return {
      car: horn ? player.pos.x : car.body.x,
      walkers: crowd.people.map((p, id) => {
        const k = 16 * id,
          m = crowd.torso.instanceMatrix.array;
        return {
          p,
          x: m[k + 12],
          z: m[k + 14],
          yaw: Math.atan2(-m[k + 2], m[k]),
          reaction: crowd.reactions.get(p),
        };
      }),
    };
  };
}
