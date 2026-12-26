import { Vector3 as V } from '@babylonjs/core';
import { performer, ramp, pulse, travel } from './street-life.js';

// A visit gets one decision, independent of render rate and appearance.
export function outcome(roll, { persistence = 0.65, hostility = 0.22, tension = 1 } = {}) {
  const follow = Math.min(1, persistence * tension);
  if (roll >= follow) return 'leave';
  return roll < follow * hostility ? 'fight' : 'argue';
}

// Local seconds from the coin request. Reuse the settled bin and the two
// performers from streetLife. Witnesses share the high-detail crowd budget.
export function confrontation(life, first, second, helper, witness) {
  const { root, a, b } = life;
  const c = performer(helper, root);
  witness.mesh.parent = root;
  const people = [first, second, helper, witness];
  let staged = false;
  function sample(t, distance, choice, witnesses = true) {
    const r = (start, end) => ramp(t, start, end);
    const p = (...times) => pulse(t, ...times);
    const walk = (start, end) => p(start, start + 0.35, end - 0.35, end);
    const move = (start, end, metres) => travel(t, start, end, metres);
    const point = (x, y, z) => V.TransformCoordinates(new V(x, y, z), root.computeWorldMatrix(true));
    const fight = choice === 'fight';
    const quiet = choice === 'leave';
    const split = fight ? 20 : 14;
    if (t < 6 || quiet) {
      life.sample(Math.min(35, 19 + t), distance, false);
      staged = false;
    } else {
      // Initialise props on a seek directly into the confrontation.
      if (!staged || !life.props.bag.isEnabled()) {
        life.sample(25, distance, false);
        staged = true;
      }
      const pursue = move(7, 9.4, 2.25);
      const turn = p(6, 6.95, 8.72, 9.77);
      const press = move(12.7, 13.65, 0.22);
      const push = fight ? p(14.62, 15, 15.16, 15.72) : 0;
      const stagger = fight ? r(15, 15.68) * 0.48 : 0;
      const step = fight ? move(15.56, 16.57, 0.45) : 0;
      const strike = fight ? p(16.76, 17, 17.08, 17.46) : 0;
      const flinch = fight ? p(17, 17.23, 17.42, 18.35) : 0;
      const retreat = fight ? r(17, 17.86) * 0.55 : 0;
      const away = move(split, split + 1.3, 0.8);
      const exit = move(split + 2, split + 9, 8.1);
      const go = move(split + 1, split + 8, 8.8);
      const az = 2.45 + pursue + press + step - away - exit;
      const bz = 3.25 + move(6.55, 8.95, 2.29) + stagger + retreat + go;
      const ax = -0.16 - 0.88 * r(split + 1, split + 3.2);
      const bx = 0.016 - 0.176 * r(6.4, 9);
      a.place(
        ax,
        az,
        -Math.PI / 2 +
          Math.PI * r(split + 1, split + 2.18) +
          0.36 * p(split + 1.9, split + 2.4, split + 2.95, split + 3.5),
        5.63 + pursue + press + step - away + exit,
        walk(7, 9.4) +
          0.49 * walk(12.7, 13.65) +
          (fight ? 0.79 * walk(15.56, 16.57) : 0) +
          walk(split, split + 1.3) +
          walk(split + 2, split + 9),
        t + 19
      );
      b.place(
        bx,
        bz,
        Math.PI / 2 + 0.14 * (1 - r(6, 6.52)) - Math.PI * (turn + r(split + 0.25, split + 1.34)),
        6.04 + move(6.55, 8.95, 2.29) - stagger - retreat + go,
        walk(6.55, 8.95) +
          (fight ? 0.61 * p(15, 15.25, 15.48, 15.78) + 0.76 * walk(17, 17.86) : 0) +
          walk(split + 1, split + 8),
        t + 19
      );
      const insist = p(7.35, 8.1, 9.14, 9.89);
      const argue = p(9.45, 10.16, 13.56, 14.34);
      const guard = p(12.75, 13.58, split + 0.1, split + 1);
      const answer = p(10.6, 11.29, 12.59, 13.12);
      const windup = fight ? p(16.16, 16.72, 16.76, 17) : 0;
      a.talk(t - 9, 0.89 * argue, 0.13 * argue * Math.sin(5 * t), true);
      b.talk(t - 10, 0.85 * answer, -0.11 * answer * Math.sin(6 * t), true);
      a.lean(0.1 * insist + 0.13 * argue + 0.16 * guard + 0.11 * push - 0.19 * windup + 0.12 * strike);
      b.lean(-0.09 * guard - 0.21 * p(15, 15.23, 15.41, 16) * Number(fight) - 0.25 * flinch);
      a.reach('R', point(ax - 0.17, 1.2 + 0.13 * Math.sin(6 * t), az + 0.47), insist, true);
      for (const side of ['R', 'L']) {
        const s = side === 'R' ? -1 : 1;
        const wave = 0.5 + 0.5 * Math.sin(5 * t + s);
        const reach = side === 'R' ? strike : 0;
        const prepare = side === 'R' ? windup : 0;
        const arm = guard + argue * (1 - guard);
        const release = fight ? p(17.45, 18.45, 19.7, 20.87) : 0;
        const contact = Math.max(push, reach);
        const target = V.Lerp(
          point(
            ax + s * (0.25 + 0.15 * argue * wave + 0.21 * release),
            1.11 + 0.38 * argue * wave + 0.27 * prepare - 0.26 * release,
            az + 0.29 + 0.16 * wave * argue - 0.28 * prepare
          ),
          point(bx + s * (0.135 - 0.09 * reach), 1.31 + 0.14 * reach, bz - 0.145),
          contact
        );
        a.reach(side, target, arm, !(side === 'R' && fight && t >= 16.1 && t < 17.6));
        b.reach(
          side,
          point(
            bx - s * (0.22 + 0.13 * answer - 0.09 * flinch + 0.12 * push),
            1.22 + 0.24 * wave * answer + 0.24 * guard + 0.09 * flinch,
            bz - 0.29 + 0.15 * flinch + 0.11 * push
          ),
          Math.max(answer, guard),
          true
        );
      }
    }
    const showWitness = witnesses && t >= 7.2 && t < (fight ? 19.85 : quiet ? 18 : 22);
    const showHelper = witnesses && t >= 10 && t < split + 10;
    if (showWitness) {
      // A passer turns to watch, then runs. The other approaches with open
      // hands, holds the gap until the pair separate, and resumes walking.
      const startle = fight ? p(14.92, 15.31, 15.86, 16.62) : 0;
      const escape = fight ? r(15.6, 16.36) : 0;
      const flight = fight ? move(15.85, 19.85, 11) : 0;
      const past = quiet ? move(10, 18, 9) : fight ? 0 : move(14, 22, 9);
      const watch = quiet ? 0 : p(10.2, 11, 14.8, 15.94);
      const arrival = move(7.2, 10.65, 3.95);
      witness.mesh.position.set(-1.93, 0, 10.25 - arrival + flight - past);
      witness.mesh.rotation.y = Math.PI / 2 - 1.03 * watch - Math.PI * escape;
      witness.animate(
        t,
        !walk(7.2, 10.65) && !flight && !past,
        true,
        { travel: arrival + flight + past, run: escape },
        { turn: 0.32 * watch, lean: 0.14 * escape, startle }
      );
      witness.detail(distance);
    }
    if (showHelper) {
      const intervene = fight ? p(15.25, 17.8, 20.3, 21.8) : 0;
      const advance = move(10, 14.15, 4.75);
      const close = fight ? move(15.45, 18.1, 2.05) : 0;
      const onward = move(split + 2, split + 10, 9.55);
      const cx = (fight ? -1.76 : -1.23) + 1.16 * intervene,
        cz = -1.22 + advance + close + onward;
      c.place(
        cx,
        cz,
        -Math.PI / 2 + (quiet ? 0 : 0.53 * p(13, 14.43, split, split + 2)) + 1.06 * intervene,
        advance + close + onward,
        walk(10, 14.15) + (fight ? walk(15.45, 18.1) : 0) + walk(split + 2, split + 10),
        t
      );
      c.talk(t - 17, intervene, 0.08 * intervene * Math.sin(6 * t), true);
      for (const s of [-1, 1])
        c.reach(
          s < 0 ? 'L' : 'R',
          point(cx + 0.27, 1.31 + 0.05 * Math.sin(t * 5), cz + s * 0.52),
          intervene,
          true
        );
      helper.detail(distance);
    }
    if (t >= 6 && !quiet) {
      first.detail(distance);
      second.detail(distance);
    }
    first.mesh.setEnabled(t < split + 9 && (!quiet || t < 13));
    second.mesh.setEnabled(t < split + 8 && (!quiet || t < 13));
    helper.mesh.setEnabled(showHelper);
    witness.mesh.setEnabled(showWitness);
  }
  return { sample, people };
}
