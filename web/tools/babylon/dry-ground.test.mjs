import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine, PBRMaterial, Scene, ShaderLanguage } from '@babylonjs/core';
import { cornerFinish } from '../../src/babylon/corner-finish.js';
import { dampPaving } from '../../src/babylon/ground.js';
import { DryGround, sections } from '../../src/rivera-lab/dry-ground.js';
import { walkSites } from '../../src/rivera-lab/walk-kit.js';
import { streetSurvey } from './street-survey.mjs';

test('dry finishes follow the material weather switch, including paint', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const mats = new Map();
  for (const key of ['road', 'road_concrete', 'mark', 'sidewalk', 'curb']) {
    const mat = new PBRMaterial(key, scene);
    const finish = new DryGround(mat);
    mats.set(key, mat);
    assert.equal(finish.getCustomCode('vertex', ShaderLanguage.WGSL), null);
    for (const language of [ShaderLanguage.GLSL, ShaderLanguage.WGSL]) {
      const code = Object.values(finish.getCustomCode('fragment', language)).join('\n');
      assert.doesNotMatch(code, /textureSample|texture2D/);
      if (language === ShaderLanguage.GLSL) assert.doesNotMatch(code, /fragmentInputs|uniforms\.|vec[234]f/);
    }
  }
  for (const wet of [false, true, false]) {
    dampPaving(mats, wet, true);
    const tile = mats.get('sidewalk');
    assert.equal(tile.roughness, wet ? 0.645 : 0.94);
    assert.equal(tile.environmentIntensity, wet ? 1.06 : 1);
    assert.equal(mats.get('curb').roughness, wet ? 0.73 : 0.94);
    for (const mat of mats.values()) {
      const finish = mat.pluginManager.getPlugin('Dry ground');
      let weight;
      finish.bindForSubMesh({ updateFloat: (_, v) => (weight = v) });
      assert.equal(weight, wet ? 0 : 1);
    }
  }
  dampPaving(mats, 0.5, true);
  assert.equal(mats.get('sidewalk').roughness, (0.94 + 0.645) / 2);
  assert.equal(mats.get('sidewalk').pluginManager.getPlugin('Dry ground').dry, 0.5);
  engine.dispose();
});

test('only the detailed curb gives the corner paint a shared dry wear mask', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  for (const kind of ['curb', 'sidewalk', 'road']) {
    const mat = new PBRMaterial(kind, scene);
    cornerFinish(mat, () => ({}));
    const corner = mat.pluginManager.getPlugin('Rivera weathering');
    const source = (plugin, language) =>
      plugin.getCustomCode('fragment', language).CUSTOM_FRAGMENT_BEFORE_LIGHTS;
    assert.doesNotMatch(source(corner, ShaderLanguage.WGSL), /tataWear/);
    const dry = new DryGround(mat);
    assert.ok(dry.priority < corner.priority);
    for (const language of [ShaderLanguage.GLSL, ShaderLanguage.WGSL]) {
      const pigment = source(corner, language);
      const weather = source(dry, language);
      assert.equal(pigment.includes('tataWear'), kind === 'curb');
      assert.equal(weather.includes('tataWear'), kind === 'curb');
      if (kind === 'curb') assert.match(weather, /tataWear=weight\*tata/);
    }
  }
  engine.dispose();
});

test('one per-fragment mortar mask excludes tile relief, joints, AO and roughness in both dialects', () => {
  const engine = new NullEngine();
  const mat = new PBRMaterial('sidewalk', new Scene(engine));
  const finish = new DryGround(mat);
  const materials = new Map([['sidewalk', mat]]);
  finish.sites = walkSites;
  finish.damage = {};
  const samplers = [];
  finish.getSamplers(samplers);
  assert.deepEqual(samplers, ['walkWear']);
  for (const wet of [false, true, false]) {
    dampPaving(materials, wet, true);
    let dry;
    finish.bindForSubMesh({
      setTexture(name, map) {
        assert.equal(name, 'walkWear');
        assert.equal(map, finish.damage);
      },
      updateFloat(name, value) {
        if (name === 'dryFinish') dry = value;
      },
    });
    assert.equal(dry, wet ? 0 : 1);
  }
  for (const language of [ShaderLanguage.GLSL, ShaderLanguage.WGSL]) {
    const code = finish.getCustomCode('fragment', language);
    const defs = code.CUSTOM_FRAGMENT_DEFINITIONS;
    const light = code.CUSTOM_FRAGMENT_BEFORE_LIGHTS;
    const reflect = code.CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS;
    const wet = code.CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION;
    assert.match(wet, /infillMask.*walkMortar/);
    assert.match(wet, /finalRadianceScaled .*glossGain/);
    assert.match(wet, /finalSpecularScaled .*glossGain/);
    assert.match(defs, language === ShaderLanguage.WGSL ? /var<private> walkMortar/ : /float walkMortar/);
    assert.match(light, /walkMortar=0\.;/);
    assert.match(light, /cement:?.*dryFinish/);
    assert.match(light, /mix\(normalW,geometricNormalW,walkMortar\)/);
    assert.match(light, /weight\*\(1\.-walkMortar\)/);
    assert.match(reflect, /metallicRoughness\.g=.*dryFinish.*walkMortar/);
    assert.match(reflect, /ambientOcclusionColor=.*walkMortar/);
    if (language === ShaderLanguage.GLSL)
      assert.doesNotMatch(Object.values(code).join(' '), /fragmentInputs|uniforms\.|vec[234]f|var<private>/);
  }
  engine.dispose();
});

test('maintenance cuts stay inside the carriageway, leaving the Ta-Ta crossing clear', async () => {
  const { ground, props } = await streetSurvey();
  const lamps = props.lamps.filter(([x, y]) => x === -108.63 && y === 187.68);
  assert.equal(lamps.length, 1);
  const [[x, y, z]] = lamps;
  const seat = ground.sidewalkAt(x, y) - z;
  assert.ok(seat >= 0 && seat < 0.02);
  assert.ok(ground.roadAt(x, y) == null);
  for (const {
    origin,
    heading,
    span,
    cut: [u, v, l, w],
    curb,
  } of sections) {
    const c = Math.cos(heading),
      s = Math.sin(heading);
    const point = (a, b) => [origin[0] + c * a + s * b, origin[1] + s * a - c * b];
    for (const sign of [-1, 1]) {
      const a = u + sign * (l / 2 + 0.25);
      assert.ok(a > span[0] + 2.4 && a < span[1] - 2.4);
      for (const side of [-1, 1]) {
        const b = v + side * (w / 2 + 0.22);
        assert.ok(Number.isFinite(ground.roadAt(...point(a, b))));
      }
      const i = sign < 0 ? 0 : 2;
      const border = curb[i] + u * curb[i + 1];
      assert.ok(Number.isFinite(ground.roadAt(...point(u, sign * (border - 0.08)))));
      assert.ok(Number.isFinite(ground.sidewalkAt(...point(u, sign * (border + 0.08)))));
    }
  }
});
