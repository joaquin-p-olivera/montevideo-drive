import test from 'node:test';
import assert from 'node:assert/strict';
import { fxaaPixelShader } from '@babylonjs/core/Shaders/fxaa.fragment.js';
import { fxaaPixelShaderWGSL } from '@babylonjs/core/ShadersWGSL/fxaa.fragment.js';
import { traceEdges, temporalEdges } from '../../src/babylon/edge-guard.js';

test('FXAA detects shaded edges without adding samples to the span search', () => {
  for (const { shader } of [fxaaPixelShader, fxaaPixelShaderWGSL]) {
    const result = traceEdges('fxaa', 'fragment', shader);
    assert.match(result, /fxaaQualityEdgeThresholdMin(?:: f32)?=0\.022;/);
    assert.match(result, /fxaaQualityEdgeThreshold(?:: f32)?=0\.105;/);
    assert.equal(result.replace('0.105;', '0.166;').replace('0.022;', '0.0833;'), shader);
    assert.equal(traceEdges('fxaa', 'vertex', shader), shader);
    assert.equal(traceEdges('sharpen', 'fragment', shader), shader);
  }
});

test('Play keeps the thin strokes without sharpening by default and respects preferences', async () => {
  const { gameSession } = await import('../../src/babylon/session.js');
  const memory = new Map();
  const storage = () => ({
    getItem: (key) => memory.get(key),
    setItem: (key, value) => memory.set(key, value),
  });
  const launch = (query) => gameSession(new URLSearchParams(query), storage);
  const play = launch('');
  assert.equal(play.settings.sharp, false);
  assert.equal(play.settings.aa, true);
  assert.equal(launch('rivera=showcase').settings.sharp, true);
  assert.equal(launch('stability=0').settings.sharp, true);
  play.settings.sharp = true;
  play.session.remember();
  assert.equal(launch('').settings.sharp, true);
});

test('Play uses temporal AA only on compatible profiles and keeps spatial comparisons available', async () => {
  const { temporalPlay } = await import('../../src/babylon/session.js');
  const mode = (query, flags = {}) =>
    temporalPlay(new URLSearchParams(query), { stablePlay: true, aa: true, ...flags });
  assert.equal(mode(''), true);
  assert.equal(mode('temporal=0'), false);
  assert.equal(mode('pair=temporal'), false);
  assert.equal(mode('pair=temporal&temporal=1'), true);
  assert.equal(mode('', { msaa: true }), false);
  assert.equal(mode('', { aa: false }), false);
  assert.equal(mode('temporal=1', { webgl: true }), false);
  assert.equal(mode('', { stablePlay: false, showcase: true }), false);
  assert.equal(mode('temporal=1', { stablePlay: false, showcase: true }), true);
});

test('temporal FXAA bounds detail to existing luminance and adds no texture reads', () => {
  const { shader } = fxaaPixelShaderWGSL;
  const result = temporalEdges('fxaa', 'fragment', shader);
  assert.match(result, /fxaaQualitySubpix: f32=0.36;/);
  assert.match(result, /clamp\(mix\(value\+correction,filtered,ridge\),rangeMin,rangeMax\)/);
  assert.match(result, /select\(lumaWE,lumaNS,horzSpan\)/);
  assert.match(result, /max\(0.42\*pixelOffsetGood,subpixH\)/);
  assert.equal(result.match(/textureSampleLevel/g).length, shader.match(/textureSampleLevel/g).length);
  assert.equal(temporalEdges('other', 'fragment', shader), shader);
  assert.equal(
    temporalEdges('fxaa', 'fragment', fxaaPixelShader.shader),
    traceEdges('fxaa', 'fragment', fxaaPixelShader.shader)
  );
});
