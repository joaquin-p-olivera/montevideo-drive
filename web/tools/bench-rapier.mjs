// CPU-only control trace. Measures the JS/WASM boundary and simulation,
// excluding startup, scene rendering, city collisions and steering input devices.
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { start } from '../src/rapier-pilot.mjs';
import { nextCarSpeed } from '../src/car-speed.mjs';

const dt = 1 / 120;
const initial = { x: 0, y: 0, heading: 0, v: 0, steer: 0 };
const drive = await start({ heightAt: () => 0 });
const trace = Array.from({ length: 600 }, (_, i) => ({
  throttle: i < 360 ? 1 : 0,
  boost: false,
  steerIn: i >= 240 && i < 420 ? 0.6 : 0,
  brake: i >= 360,
}));

// Reproduce the default player integrator without initializing graphics.
function arcade(dt, s) {
  const v = nextCarSpeed(s.v, dt, s.throttle, s.brake, s.boost);
  const steer = s.steer + (s.steerIn - s.steer) * Math.min(1, dt * 6);
  const turnRate = steer * Math.min(1, Math.abs(v) / 4) * (1.25 - Math.min(Math.abs(v) / 50, 0.6));
  const heading = s.heading + turnRate * dt * Math.sign(v || 1);
  return { x: s.x + Math.cos(heading) * v * dt, y: s.y + Math.sin(heading) * v * dt, heading, v, steer };
}

console.log(process.version, os.arch(), os.cpus()[0].model);
for (const [name, advance] of [
  ['JS', arcade],
  ['Rapier', drive.advance],
]) {
  const timings = [];
  let state;
  for (let run = -5; run < 30; run++) {
    drive.reset();
    state = initial;
    for (const controls of trace) {
      const input = { ...state, ...controls };
      const t = performance.now();
      state = advance(dt, input);
      const ms = performance.now() - t;
      if (run >= 0) timings.push(ms);
    }
  }
  timings.sort((a, b) => a - b);
  const quantile = (p) => timings[Math.floor(timings.length * p)];
  console.log(name, { steps: timings.length, p50ms: quantile(0.5), p95ms: quantile(0.95), final: state });
}
drive.dispose();
