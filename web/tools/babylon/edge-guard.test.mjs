import test from 'node:test';
import assert from 'node:assert/strict';
import { fxaaPixelShader } from '@babylonjs/core/Shaders/fxaa.fragment.js';
import { fxaaPixelShaderWGSL } from '@babylonjs/core/ShadersWGSL/fxaa.fragment.js';
import { traceEdges, temporalEdges, crispEdges, coverageEdges } from '../../src/babylon/edge-guard.js';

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
  assert.match(result, /clamp\(mix\(edge,filtered,ridge\),rangeMin,rangeMax\)/);
  assert.match(result, /select\(lumaWE,lumaNS,horzSpan\)/);
  assert.match(result, /max\(0.42\*pixelOffsetGood,subpixH\)/);
  assert.equal(result.match(/textureSampleLevel/g).length, shader.match(/textureSampleLevel/g).length);
  assert.equal(temporalEdges('other', 'fragment', shader), shader);
  assert.equal(
    temporalEdges('fxaa', 'fragment', fxaaPixelShader.shader),
    traceEdges('fxaa', 'fragment', fxaaPixelShader.shader)
  );
});

test('the temporal resolve distinguishes a ridge from a step and fades in at the FXAA threshold', () => {
  const { shader } = fxaaPixelShaderWGSL;
  const result = temporalEdges('fxaa', 'fragment', shader);
  assert.match(result, /select\(lumaNS,lumaWE,horzSpan\)/);
  assert.match(result, /select\(lumaNESE-lumaNWSW,lumaSWSE-lumaNWNE,horzSpan\)/);
  assert.match(result, /abs\(lumaM-mid\)-0\.5\*abs\(slope\)/);
  assert.match(result, /smoothstep\(rangeMaxClamped,1\.6\*rangeMaxClamped,range\)/);
  assert.match(result, /mix\(lumaM,edgeLuma,confidence\)/);
});

test('a change in FXAA sample layout falls back to the spatial shader without a partial patch', () => {
  const { shader } = fxaaPixelShaderWGSL;
  for (const signature of [
    'lumaN=lumaW;',
    'lumaS=lumaE;',
    'var lumaSWSE: f32=',
    'var rgbyM: vec4f=textureSampleLevel(textureSampler,textureSamplerSampler,input.vUV,0.0);',
    'var subpixRcpRange: f32=',
  ]) {
    const changed = shader.replace(signature, 'changed');
    assert.notEqual(changed, shader);
    assert.equal(temporalEdges('fxaa', 'fragment', changed), traceEdges('fxaa', 'fragment', changed));
  }
  assert.equal(temporalEdges('fxaa', 'vertex', shader), shader);
});

test('coherent stairs shift one RGB sample along the span normal', () => {
  const result = temporalEdges('fxaa', 'fragment', fxaaPixelShaderWGSL.shader);
  assert.ok(result.includes('let mass=2.*mid+lumaM;'));
  assert.ok(result.includes('lumaNESE+lumaNWSW+2.*along-2.*mass'));
  assert.ok(result.includes('mix(posM,input.vUV+axis*shift,agreement)'));
  assert.ok(result.includes('textureSamplerSampler,spanUV,0.0)'));
});

test('detail recovery stays after temporal accumulation with a bounded early exit and shader fallback', () => {
  const { shader } = fxaaPixelShaderWGSL;
  const result = crispEdges('fxaa', 'fragment', shader);
  assert.match(result, /rangeMin-lumaM,rangeMax-lumaM/);
  assert.doesNotMatch(result, /let boundedLuma=mix/);
  assert.equal(result.split('let wide=').length, shader.split('textureSamplerSampler,posM,0.0)').length);
  assert.match(result, /1\.-ridge\*confidence/);
  assert.ok(result.indexOf('let wide=') > result.indexOf('return fragmentOutputs;'));
  assert.equal(crispEdges('TAA', 'fragment', shader), shader);
  const changed = shader.replace('fragmentOutputs.color=rgbyM;', 'changed');
  assert.equal(crispEdges('fxaa', 'fragment', changed), temporalEdges('fxaa', 'fragment', changed));
});

test('multisampled motion keeps a fixed seven-read edge resolve and falls back on unsupported shaders', () => {
  const { shader } = fxaaPixelShaderWGSL;
  const result = coverageEdges('fxaa', 'fragment', shader);
  assert.equal(result.match(/textureSampleLevel\(/g).length, 7);
  assert.match(result, /tangentMean/);
  assert.match(result, /clamp\(stroke.rgb\+vec3f\(correction\),low.rgb,high.rgb\)/);
  assert.doesNotMatch(result, /pixelOffsetGood|posM|let wide=/);
  assert.equal(coverageEdges('fxaa', 'vertex', shader), shader);
  assert.equal(coverageEdges('TAA', 'fragment', shader), shader);
  for (const source of [fxaaPixelShader.shader, shader.replace('var posM: vec2f;', 'other')])
    assert.equal(coverageEdges('fxaa', 'fragment', source), crispEdges('fxaa', 'fragment', source));
});

test('display coverage keeps the seven sample budget and normalized tangent weights', () => {
  const { shader } = fxaaPixelShaderWGSL;
  const code = coverageEdges('fxaa', 'fragment', shader, true);
  assert.equal(code.match(/textureSampleLevel\(/g).length, 7);
  assert.match(code, /2\.5\*axis/);
  const [, center, along, sides] = code.match(
    /let tangentMean=([.\d]+)\*center\+([.\d]+)\*along\+([.\d]+)\*/
  );
  assert.equal(Number(center) + Number(along) + 2 * Number(sides), 1);
  assert.match(code, /clamp\(stroke.rgb\+vec3f\(correction\),low.rgb,high.rgb\)/);
});
