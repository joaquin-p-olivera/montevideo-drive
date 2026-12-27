import test from 'node:test';
import assert from 'node:assert/strict';
import { fxaaPixelShader } from '@babylonjs/core/Shaders/fxaa.fragment.js';
import { fxaaPixelShaderWGSL } from '@babylonjs/core/ShadersWGSL/fxaa.fragment.js';
import { traceEdges } from '../../src/babylon/edge-guard.js';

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
