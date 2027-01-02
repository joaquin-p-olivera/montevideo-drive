import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  drivingAudio,
  drivetrain,
  EngineResponse,
  soundSettings,
  synth,
  trafficLevel,
} from '../src/driving-audio.mjs';

test('audio preferences survive reload, clamp volume and ignore malformed data', () => {
  const settings = { volume: 0.23, muted: true };
  assert.deepEqual(soundSettings(JSON.stringify(settings)), settings);
  assert.deepEqual(soundSettings('{"volume":0}'), { volume: 0, muted: false });
  assert.equal(soundSettings('{"volume":2}').volume, 1);
  assert.equal(soundSettings('{"volume":-5}').volume, 0);
  for (const value of [null, 'oops', '{"volume":"50"}', '[]']) {
    assert.deepEqual(soundSettings(value), { volume: 0.45, muted: false });
  }
});

test('synthetic RPM rises under load, drops on upshift and avoids gear chatter', () => {
  const run = (v, gear) => drivetrain(v, 1, false, false, 0, gear);
  assert.ok(run(4).rpm > drivetrain(4, 0, false, false, 0).rpm);
  const high = run(8.1);
  assert.ok(high.rpm < run(8).rpm);
  assert.equal(run(7.9, high.gear).gear, 1);
  assert.equal(run(6, high.gear).gear, 0);
  assert.equal(run(33).gear, 3);
  assert.equal(run(0, 3).gear, 0);
});

test('brake and tyre sounds distinguish reversal, sliding and driving in reverse', () => {
  const reversing = drivetrain(-6, -1, false, false, 0);
  assert.equal(reversing.brake, 0);
  assert.equal(reversing.load, true);
  assert.ok(drivetrain(-6, 1, false, false, 0).brake > 0);
  assert.ok(drivetrain(11, -1, false, false, 0).brake > 0);
  assert.ok(drivetrain(11, 0, true, false, 0).brake > 0);
  assert.equal(drivetrain(11, 0, false, false, 0.3).skid, 0);
  assert.equal(drivetrain(11, 0, false, false, -2).skid, drivetrain(11, 0, false, false, 2).skid);
  assert.ok(drivetrain(11, 0, false, true, 0).skid > 0);
  const still = drivetrain(0, 1, true, true, 10);
  assert.equal(still.skid, 0);
  assert.equal(still.brake, 0);
});

test('tyre sounds fade in flight and return with the first contact without changing the engine', () => {
  const box = { gear: 2, rpm: 3600, torque: 0.7, spin: 0.6 };
  for (const wet of [0, 1]) {
    const run = (contacts) => drivetrain(20, 0, true, 0, 3, 0, wet, box, contacts);
    const road = run(4);
    assert.ok(road.rolling && road.brake && road.skid);
    assert.equal(road.spray, wet);
    assert.deepEqual(run(0), { ...road, rolling: 0, brake: 0, skid: 0, spray: 0 });
    assert.deepEqual(run(1), road);
    assert.deepEqual(run(), road);
  }
});

test('street mix is bounded and follows vehicle speed and listener distance', () => {
  const pos = { x: 1, y: 2 };
  const car = { body: { x: 11, y: 2 }, v: 8 };
  const near = trafficLevel(pos, [car]);
  assert.ok(near > trafficLevel({ ...pos, z: 60 }, [car]));
  assert.ok(near > trafficLevel({ x: 90, y: 2 }, [car]));
  assert.ok(near > trafficLevel(pos, [{ ...car, v: 0 }]));
  assert.ok(near < trafficLevel(pos, [{ ...car, bus: true }]));
  assert.equal(trafficLevel(pos, Array(50).fill(car)), 1);
  assert.equal(trafficLevel(pos, [{}]), 0);
});

test('holding full throttle settles into cruise at both speed caps', () => {
  for (const speed of [19, 33]) {
    for (const fps of [15, 60, 120]) {
      const response = new EngineResponse();
      const motor = drivetrain(speed, 1, false, false, 0);
      const acceleration = response.update(motor, 0);
      let cruise;
      for (let i = 1; i <= fps * 3; i++) cruise = response.update(motor, i / fps);
      assert.equal(acceleration.load, 1);
      assert.ok(cruise.load > 0.13 && cruise.load < 0.35);
      assert.ok(acceleration.rpm - cruise.rpm > (speed === 19 ? 1100 : 250));
      const held = response.update(motor, 3.5);
      assert.ok(Math.abs(held.rpm - cruise.rpm) > 1 && Math.abs(held.rpm - cruise.rpm) < 80);
      const coast = response.update(drivetrain(speed - 0.1, 0, false, false, 0), 3.6);
      assert.ok(coast.rpm < cruise.rpm);
      assert.equal(coast.load, 0);
      const resume = response.update(drivetrain(speed + 1, 1, false, false, 0), 3.9);
      assert.ok(resume.load > 0.9);
      response.update(undefined, 3.95);
      assert.deepEqual(response.update(motor, 4), acceleration);
    }
  }
});

test('steady acceleration is not mistaken for cruise, even at low frame rates', () => {
  const response = new EngineResponse();
  for (let i = 0; i < 40; i++) {
    const motor = drivetrain(15.1 + 0.09 * i, 1, false, false, 0);
    assert.equal(response.update(motor, i * 0.1).load, 1);
  }
});

function recordingContext() {
  const filters = [];
  const param = () => ({
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
    setTargetAtTime(value, time, seconds) {
      assert.ok(Number.isFinite(value));
      this.value = value;
      this.target = [value, time, seconds];
    },
  });
  const gains = [],
    oscillators = [];
  const node = () => ({
    frequency: param(),
    Q: param(),
    start() {},
    stop() {},
    setPeriodicWave() {},
    connect(n) {
      this.output = n;
      return n;
    },
  });
  const ctx = {
    currentTime: 1,
    state: 'running',
    async resume() {},
    createPeriodicWave() {},
    sampleRate: 8000,
    createBuffer: (_, size) => ({ getChannelData: () => new Float32Array(size) }),
    createBufferSource: node,
    createBiquadFilter() {
      const filter = node();
      filters.push(filter);
      return filter;
    },
    createOscillator() {
      const o = node();
      oscillators.push(o);
      return o;
    },
    createGain() {
      const g = param();
      gains.push(g);
      return { ...node(), gain: g };
    },
  };
  return { ctx, gains, oscillators, filters };
}

test('muted events allocate no voices and the next audible event keeps its volume ramp', () => {
  const { ctx, gains } = recordingContext();
  const audio = synth(ctx);
  const master = gains[0];
  audio.volume(0.45);
  audio.relay(true);
  const before = gains.length;
  audio.volume(0);
  assert.deepEqual(master.target, [0, ctx.currentTime, 0.01]);
  audio.relay(false);
  audio.busDoor(true, false);
  audio.mix({ rpm: 2400, torque: 1, speed: 12, impact: 0.7, bump: 0.5 }, 0);
  assert.equal(gains.length, before);
  ctx.currentTime += 0.05;
  audio.volume(0.23);
  assert.deepEqual(master.target, [0.23, ctx.currentTime, 0.01]);
  assert.equal(gains.length, before);
  audio.relay(true);
  assert.equal(gains.length, before + 2);
});

function installAudioUI(t) {
  const ui = { addEventListener() {}, setAttribute() {} };
  const browser = {
    window: {},
    document: { ...ui, getElementById: () => ({ ...ui }) },
    addEventListener() {},
    AudioContext: null,
  };
  for (const key of Object.keys(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => (previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]));
  }
  Object.assign(globalThis, browser);
  return (ctx) => {
    globalThis.AudioContext = browser.window.AudioContext = function () {
      return ctx;
    };
  };
}

test('walking traffic follows height above the street across exits, jumps and drone switches', (t) => {
  const { ctx, filters } = recordingContext();
  const install = installAudioUI(t);
  install(ctx);
  const car = { pos: { x: 0, y: 0 }, heading: 0, v: 0 };
  const input = { axis: () => 0, down: () => false };
  const sound = drivingAudio(car, input, { cars: [{ body: { x: 10, y: 0 }, v: 8 }] });
  sound.start();
  const street = filters.find((f) => f.frequency.value === 245).output.gain;
  const level = (player) => {
    ctx.currentTime += 1 / 30;
    sound.update(player, 1 / 30);
    return street.target[0];
  };
  const road = level(car);
  const walker = { onFoot: true, grounded: true, speed: 0, verticalSpeed: 0, pos: { ...car.pos, z: 15 } };
  assert.equal(level(walker), road);
  walker.floorZ = 15;
  assert.equal(level(walker), road);
  walker.grounded = false;
  walker.pos.z++;
  const jump = level(walker);
  assert.ok(jump < road && jump > level({ pos: walker.pos }));
  assert.equal(level(car), road);
});

test('Play restores wet road and brake ramps on the first tyre contact', async (t) => {
  const { createDrive } = await import('../src/babylon/drive.js');
  const install = installAudioUI(t);
  for (const model of ['gt', 'taxi', 'sedan']) {
    const { ctx, filters, oscillators } = recordingContext();
    install(ctx);
    // Lower the road, then restore only the front left patch before the rest.
    let roadAt = () => 10;
    const ground = { heightAt: () => 10, roofAt: () => 0, roadAt: (x, y) => roadAt(x, y) };
    const { car, input, step } = createDrive(
      { size: [1000, 1000] },
      ground,
      { x: 0, y: 0, heading: 0, model, axles: [1.3, 0.73] },
      true
    );
    car.v = 18;
    car.wet = 1;
    // Residual spin survives the first airborne tick in the automatic gearbox.
    if (car.automatic) car.automatic.spin = 0.5;
    const sound = drivingAudio(car, input, { cars: [] });
    sound.start();
    const road = filters.find((f) => f.frequency.value === 890).output.gain;
    const brake = oscillators.find((o) => o.frequency.value === 1650).output.gain;
    const squeal = oscillators.find((o) => o.frequency.value === 900).output.gain;
    const tick = (surface, contacts, rolling, braking) => {
      roadAt = surface;
      step(1 / 60, new Set(['Space']));
      assert.equal(car.corners?.contacts, model === 'sedan' ? undefined : contacts);
      ctx.currentTime += 1 / 60;
      sound.update(car, 1 / 60);
      assert.deepEqual(road.target, [rolling, ctx.currentTime, 0.05]);
      assert.deepEqual(brake.target, [braking, ctx.currentTime, 0.05]);
      if (car.automatic) assert.equal(squeal.target[0] > 0, contacts !== 0);
    };
    const wet = 0.16 + 0.18;
    tick(() => 10, 4, wet, 0.013);
    if (model === 'sedan') tick(() => 9.8, undefined, wet, 0.013);
    else tick(() => 9.8, 0, 0, 0);
    tick((x, y) => (x > 0 && y > 0 ? 10 : 9.8), 1, wet, 0.013);
    tick(() => 10, 4, wet, 0.013);
  }
});

test('BYD rotor follows road speed, changes timbre on recovery and fades on exit', async () => {
  const { electricVoice } = await import('../src/byd-audio.mjs');
  const { ctx, gains, oscillators } = recordingContext();
  const play = electricVoice(ctx, ctx.createBufferSource());
  play({ speed: 0, rpm: 0 });
  assert.ok(gains.slice(0, 4).every((g) => g.value === 0));
  play({ speed: 5, rpm: 965, load: 1 });
  const low = oscillators[0].frequency.value;
  play({ speed: 10, rpm: 1930, load: 1 });
  assert.equal(oscillators[0].frequency.value, 2 * low);
  const balance = gains[1].value / gains[0].value;
  play({ speed: 10, rpm: 1930, regen: 0.6, brake: 0.8, cabin: true });
  assert.ok(gains[1].value / gains[0].value > balance);
  play(undefined);
  assert.ok(gains.every((g) => g.value === 0));
});
