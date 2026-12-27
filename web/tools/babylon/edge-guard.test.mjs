import test from 'node:test';
import assert from 'node:assert/strict';
import { sharpenPixelShader } from '@babylonjs/core/Shaders/sharpen.fragment.js';
import { sharpenPixelShaderWGSL } from '@babylonjs/core/ShadersWGSL/sharpen.fragment.js';
import { guardHighlights } from '../../src/babylon/edge-guard.js';

test('bright peaks use the existing neighbours on WebGL and WebGPU', () => {
  for (const { shader } of [sharpenPixelShader, sharpenPixelShaderWGSL]) {
    const result = guardHighlights('sharpen', 'fragment', shader);
    assert.match(result, /smoothstep\(0.08,0.38/);
    assert.equal(result.match(/textureSample\(|texture2D\(/g).length, 5);
    assert.equal(guardHighlights('sharpen', 'vertex', shader), shader);
    assert.equal(guardHighlights('fxaa', 'fragment', shader), shader);
  }
});

test('thin ridges check both opposing pairs and preserve unsupported shaders', () => {
  for (const { shader } of [sharpenPixelShader, sharpenPixelShaderWGSL]) {
    const code = guardHighlights('sharpen', 'fragment', shader);
    assert.match(code, /max\(dot\(upTap.rgb,weights\),dot\(downTap.rgb,weights\)\)/);
    assert.match(code, /max\(dot\(leftTap.rgb,weights\),dot\(rightTap.rgb,weights\)\)/);
    assert.match(code, /smoothstep\(0.04,0.16,ridge\)/);
    const unknown = shader.replace('color*4.0', 'color*8.0');
    assert.equal(guardHighlights('sharpen', 'fragment', unknown), unknown);
  }
});
