import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { BindFogParameters } from '@babylonjs/core/Materials/materialHelper.functions.js';
import { weatherTransition, weatherReview } from '../../src/babylon/weather-transition.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { solar } from '../../src/babylon/solar.js';
import { eyeResponse } from '../../src/babylon/eye-light.js';
import { weatherFlags } from '../../src/babylon/session.js';
import {
  blendStreet,
  daylightBalance,
  gradeStreet,
  lightStreet,
  shopLight,
  streetEnergy,
} from '../../src/babylon/play-light.js';

function sample(hour, weather = 'clear', bounce = true) {
  const style = { ...weatherFlags(weather), bounce };
  const sun = solar(hour, style.storm, style.cloudy);
  const balance = daylightBalance(sun, style);
  const image = { colorGradingTexture: {}, colorCurves: {} };
  const exposure = gradeStreet(image, {}, sun, style);
  return { balance, exposure, energy: streetEnergy(sun, style) };
}

test('wet streets reduce ground return and dry cloud retains a legible background', () => {
  const dry = sample(16);
  const wet = sample(16, 'wet');
  const cloudy = sample(16, 'cloudy');
  const storm = sample(16, 'rain');
  assert.ok(wet.energy.wall < dry.energy.wall && wet.energy.ground < dry.energy.ground);
  assert.ok(storm.energy.wall > 0 && storm.energy.wall < cloudy.energy.wall);
  assert.ok(cloudy.energy.wall < dry.energy.wall);
  const transmission = ({ balance }) => Math.exp(-((balance.density * 200) ** 2));
  assert.ok(transmission(dry) > transmission(wet));
  assert.ok(transmission(wet) > transmission(cloudy));
  assert.ok(transmission(cloudy) > 0.5 && transmission(storm) < 0.25);
  assert.equal(sample(12, 'clear', false).energy.ground, 0);
  assert.equal(sample(22, 'clear', false).energy.wall, sample(22).energy.wall);
});

test('the same air, sun and penumbra reach the scene with and without PCSS', () => {
  const color = () => ({
    set(...values) {
      this.values = values;
    },
    copyFrom(c) {
      this.values = c.values;
    },
  });
  const scene = { fogColor: new Color3(), getEngine: () => ({ useExactSrgbConversions: false }) };
  const light = { diffuse: color(), specular: color() };
  const fill = { diffuse: color(), groundColor: color() };
  const shadow = {
    setDarkness(v) {
      this.value = v;
    },
  };
  const noon = sample(12).balance;
  const evening = sample(18.5).balance;
  lightStreet(scene, light, fill, shadow, noon);
  assert.equal(shadow.contactHardeningLightSizeUVRatio, undefined);
  shadow.useContactHardeningShadow = true;
  lightStreet(scene, light, fill, shadow, evening);
  assert.equal(shadow.contactHardeningLightSizeUVRatio, evening.sourceSize);
  assert.ok(
    noon.sourceSize < evening.sourceSize && evening.sourceSize < sample(12, 'cloudy').balance.sourceSize
  );
  assert.ok(evening.sunColor[0] > evening.sunColor[2] && evening.skyColor[0] < evening.skyColor[2]);
  assert.deepEqual(light.diffuse.values, light.specular.values);
  for (const exact of [false, true]) {
    scene.getEngine = () => ({ useExactSrgbConversions: exact });
    scene.fogEnabled = true;
    scene.fogMode = 2;
    for (const balance of [evening, sample(22).balance, sample(22, 'rain').balance, noon]) {
      const horizon = Color3.FromArray(balance.horizon);
      lightStreet(scene, light, fill, shadow, balance);
      assert.deepEqual(balance.horizon, horizon.asArray());
      assert.equal(scene.fogDensity, balance.density);
      for (const pbr of [true, false]) {
        let bound;
        const effect = {
          setFloat4() {},
          setColor3(_, color) {
            bound = new Color3(color.r, color.g, color.b);
          },
        };
        BindFogParameters(scene, { applyFog: true }, effect, pbr);
        const expected = pbr ? horizon : horizon.toGammaSpace(exact);
        assert.ok(bound.equalsWithEpsilon(expected, exact ? 1e-5 : 1e-12));
      }
    }
  }
});

test('switching weather and time leaves no cumulative grade or stale lamp tint', () => {
  const image = { colorGradingTexture: {}, colorCurves: {} };
  const post = {};
  const apply = (hour, name) => {
    const flags = weatherFlags(name);
    gradeStreet(image, post, solar(hour, flags.storm, flags.cloudy), flags);
    return structuredClone({ image, post });
  };
  const noon = apply(12, 'clear');
  apply(22, 'wet');
  apply(16, 'cloudy');
  assert.deepEqual(apply(12, 'clear'), noon);
  const day = Uint8Array.of(100, 80, 60, 180);
  const night = Uint8Array.of(20, 40, 80, 40);
  const out = new Uint8Array(4);
  assert.deepEqual([...blendStreet(out, day, night, { lamps: 0.5, cover: 0 })], [60, 60, 70, 110]);
  assert.deepEqual([...blendStreet(out, day, night, { lamps: 0, cover: 1 })], [100, 80, 60, 40]);
  assert.deepEqual(blendStreet(out, day, night, sample(22).energy), night);
  assert.deepEqual(blendStreet(out, day, night, sample(12).energy), day);
});

test('no binary dusk cut in street lighting, exposure or fog on any clock minute', () => {
  for (const weather of ['clear', 'cloudy', 'wet', 'rain']) {
    let prev = sample(0, weather);
    for (let i = 1; i <= 1440; i++) {
      const next = sample(i / 60, weather);
      assert.ok(Math.abs(next.balance.density - prev.balance.density) < 0.0002);
      assert.ok(Math.abs(next.exposure - prev.exposure) < 0.02);
      assert.ok(Math.abs(next.energy.ground - prev.energy.ground) < 0.02);
      assert.ok(Math.abs(next.energy.wall - prev.energy.wall) < 0.04);
      assert.ok(next.balance.horizon.every((v) => v > 0 && v < 1));
      prev = next;
    }
    assert.deepEqual(prev, sample(0, weather));
  }
});

test('shop lighting precedes the street switch, without lighting every home', () => {
  const flags = weatherFlags('clear');
  const evening = solar(18.5);
  assert.equal(shopLight(solar(12), flags), 0);
  assert.equal(evening.lamps, 0);
  assert.ok(shopLight(evening, flags) > 0 && shopLight(evening, flags) < 1);
  assert.equal(shopLight(solar(22), flags), 1);
  assert.ok(shopLight(solar(12, false, true), weatherFlags('cloudy')) > 0);
});

test('a paused weather or time edit re-evaluates exposure without advancing the player', () => {
  const eye = { x: 0, y: 1, z: 0 };
  const response = eyeResponse({ roofAt: () => 90 }, 0.16);
  const day = solar(12);
  const shaded = response(eye, day, 0, 0);
  assert.ok(shaded > 1 && shaded <= 1.16);
  assert.equal(response(eye, day, 0, 1), 1);
  assert.equal(response(eye, day, 0, 0), shaded);
  assert.equal(response(eye, solar(22), 0, 0), 1);
});

test('limit high-sun wash on dry roads without dimming wet reflections or the night pass', () => {
  assert.ok(sample(12).balance.roadDirect < sample(18.5).balance.roadDirect);
  assert.equal(sample(12, 'wet').balance.roadDirect, 0.69);
  assert.equal(sample(22).balance.roadDirect, 0.69);
});

test('clear evening has an amber horizon with cool fill and early window light', () => {
  const noon = sample(12).balance;
  const evening = sample(18.5).balance;
  const overcast = sample(18.5, 'cloudy').balance;
  assert.ok(noon.horizon[2] > noon.horizon[0]);
  assert.ok(evening.horizon[0] > 2 * evening.horizon[2]);
  assert.ok(overcast.horizon[0] < overcast.horizon[2]);
  assert.ok(evening.sunColor[0] > 4 * evening.sunColor[2]);
  assert.ok(evening.skyColor[2] > 2 * evening.skyColor[0]);
  assert.ok(shopLight(solar(18.5), weatherFlags('clear')) > 0.3);
});

test('weather fades start at the saved preset, tolerate pauses and retarget from the visible sky', () => {
  const fade = weatherTransition(2);
  fade.select(weatherFlags('clear'));
  assert.equal(fade.advance(0.5), false);
  fade.select(weatherFlags('rain'));
  assert.equal(fade.advance(0), false);
  assert.equal(fade.advance(-1), false);
  assert.equal(fade.advance(1), true);
  const halfway = { cloudy: 0, wet: 0.5, storm: 0.5 };
  assert.deepEqual(fade.current, halfway);
  fade.select(weatherFlags('cloudy'));
  assert.deepEqual(fade.current, halfway);
  fade.advance(1);
  fade.select(weatherFlags('cloudy'));
  assert.deepEqual(fade.current, { cloudy: 0.5, wet: 0.25, storm: 0.25 });
  fade.advance(3);
  assert.deepEqual(fade.current, { cloudy: 1, wet: 0, storm: 0 });
  assert.equal(fade.advance(1), false);
});

test('weather changes ease the sun, visibility, shop lights and street return without a hard switch', () => {
  const fade = weatherTransition();
  fade.select(weatherFlags('clear'));
  let previous;
  for (const mode of ['clear', 'cloudy', 'rain', 'wet', 'clear']) {
    fade.select(weatherFlags(mode));
    for (let i = 0; i <= 50; i++) {
      fade.advance(1 / 30);
      const air = { ...fade.current, bounce: true };
      const sun = solar(16, air.storm, air.cloudy);
      const light = daylightBalance(sun, air);
      const values = [
        light.density * 150,
        light.sunPower / 6,
        light.skyPower,
        shopLight(sun, air),
        streetEnergy(sun, air).wall,
      ];
      if (previous) assert.ok(values.every((value, k) => Math.abs(value - previous[k]) < 0.05));
      previous = values;
    }
    const end = sample(16, mode);
    assert.equal(previous[0], end.balance.density * 150);
    assert.equal(previous[4], end.energy.wall);
  }
});

test('clear nights carry the next block while rain still limits visibility', () => {
  const transmission = (mode) => Math.exp(-((sample(22, mode).balance.density * 180) ** 2));
  assert.ok(transmission('clear') > 0.6);
  assert.ok(transmission('cloudy') < transmission('clear'));
  assert.ok(transmission('rain') < 0.05);
});

test('pre-game weather switches the wet surface and sky together without a running clock', () => {
  const fade = weatherTransition();
  fade.select(weatherFlags('wet'));
  fade.select(weatherFlags('cloudy'), false);
  assert.deepEqual(fade.current, { cloudy: 1, storm: 0, wet: 0 });
  assert.equal(fade.advance(0), false);
  fade.select(weatherFlags('rain'));
  fade.advance(0.8);
  assert.deepEqual(fade.current, { cloudy: 0.5, storm: 0.5, wet: 0.5 });
  fade.select(weatherFlags('rain'), false);
  assert.deepEqual(fade.current, { cloudy: 0, storm: 1, wet: 1 });
});

test('the live GT review releases the throttle and completes both weather fades on the real loop', () => {
  for (const dt of [1 / 60, 1 / 30, 0.1]) {
    const run = weatherReview();
    const keys = new Set();
    const fade = weatherTransition();
    const transitions = [];
    fade.select(weatherFlags('clear'));
    for (let t = 0; t < 5 && !run.done; t += dt) {
      run.advance(
        dt,
        keys,
        (name) => {
          transitions.push([name, fade.current.wet]);
          fade.select(weatherFlags(name));
        },
        { mode: 'drive' }
      );
      if (t < 2.3) assert.ok(keys.has('KeyW'));
      fade.advance(dt);
    }
    assert.deepEqual(transitions, [
      ['rain', 0],
      ['clear', 1],
    ]);
    assert.equal(fade.current.wet, 0);
    assert.equal(keys.size, 0);
    assert.deepEqual(
      run.events.map((e) => e.action),
      ['start', 'rain', 'clear', 'end']
    );
    assert.ok(run.done);
  }
});
