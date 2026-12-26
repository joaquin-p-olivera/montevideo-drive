import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { fileURLToPath, URL } from 'node:url';
import { setup } from './scene.mjs';
import { vehicleBody } from '../../../web/src/vehicle-contact.mjs';

const { half, width } = vehicleBody(0, 0, 0);
for (const shot of ['horn', 'back', 'run', 'group']) {
  const sample = setup(shot),
    seconds = shot === 'group' ? 30 : 6;
  const file = fileURLToPath(
    new URL('../../../docs/art/characters/evasion/' + shot + '.mp4', import.meta.url)
  );
  const [video] = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', file])
  ).streams;
  assert.deepEqual(
    [video.codec_name, video.width, video.height, +video.duration, +video.nb_read_frames],
    ['h264', 800, 450, seconds, 20 * seconds]
  );
  const back = new Set(),
    run = new Set(),
    reasons = new Set();
  let clearance = Infinity,
    spacing = Infinity;
  for (let frame = 0; frame < seconds * 20; frame++) {
    const { car, walkers } = sample(frame);
    for (const [j, { p, x, z, reaction }] of walkers.entries()) {
      if (p.escape?.back) back.add(j);
      if (p.run > 0.5) run.add(j);
      reasons.add(reaction.reason);
      clearance = Math.min(
        clearance,
        Math.hypot(Math.max(0, Math.abs(x - car) - half), Math.max(0, Math.abs(z - 4.4) - width))
      );
      for (const other of walkers.slice(j + 1))
        spacing = Math.min(spacing, Math.hypot(other.x - x, other.z - z));
      if (frame === seconds * 20 - 1) assert.ok(!p.escape && !p.run && !reaction.stopped);
    }
  }
  assert.ok(clearance > 0.45 && spacing > 0.65);
  if (shot === 'horn') assert.ok(reasons.has('horn'));
  if (shot === 'back') assert.ok(reasons.has('brake'));
  assert.equal(back.size, shot === 'group' ? 2 : shot === 'run' ? 0 : 1);
  assert.equal(run.size, shot === 'group' ? 4 : shot === 'run' ? 1 : 0);
  console.log(shot, { seconds, clearance, spacing, back: [...back], run: [...run] });
}
