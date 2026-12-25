import { MaterialPluginBase, ShaderLanguage } from '@babylonjs/core';

// Only the dialect used in our material injection points is shared. Keep
// declarations explicitly typed. Babylon supplies the containing PBR shader,
// uniform block and texture bindings for the selected rendering backend.
export function glslChunk(chunk) {
  return (
    chunk
      .replace(/var \w+: sampler;/g, '')
      .replace(/var (\w+): texture_2d<f32>;/g, 'uniform sampler2D $1;')
      .replace(/(attribute|varying) (\w+): (\w+);/g, '$1 $3 $2;')
      .replace(/(?:let|var) (\w+):\s*(\w+)\s*=/g, '$2 $1=')
      .replace(/\batan2\(/g, 'atan(')
      .replace(/\bvec([234])f\b/g, 'vec$1')
      .replace(/\bf32\b/g, 'float')
      .replace(/\bi32\b/g, 'int')
      .replace(/textureSampleLevel\((\w+),\w+,/g, 'textureLod($1,')
      .replace(/textureSample\((\w+),\w+,/g, 'texture2D($1,')
      .replaceAll('fragmentInputs.frontFacing', 'gl_FrontFacing')
      .replace(/\b(?:uniforms|scene|fragmentInputs|vertexInputs|vertexOutputs)\./g, '')
      .replace(/\bselect\(/g, 'citySelect(')
      .replace(/\bpacked\b/g, 'packedCell')
      .replaceAll('serial%8.', 'mod(serial,8.)')
      .replace(
        /(any|all)\((\w+) (>=|<) (vec2\([01]\.\))\)/g,
        (_, fn, v, op, limit) =>
          fn + '(' + (op === '<' ? 'lessThan' : 'greaterThanEqual') + '(' + v + ',' + limit + '))'
      )
      // The WebGL framebuffer origin is bottom left.
      .replace('vec2(.5,-.5)*clip.xy', 'vec2(.5,.5)*clip.xy')
  );
}

export class CityMaterial extends MaterialPluginBase {
  isCompatible(language) {
    return language === ShaderLanguage.WGSL || language === ShaderLanguage.GLSL;
  }
  getCustomCode(stage, language) {
    const code = this.chunks(stage);
    if (!code || language !== ShaderLanguage.GLSL) return code;
    const result = {};
    for (const [point, source] of Object.entries(code)) {
      const text = glslChunk(source);
      result[point] = text.includes('citySelect(')
        ? '\n#define citySelect(a,b,test) ((test)?(b):(a))\n' + text + '\n#undef citySelect\n'
        : text;
    }
    return result;
  }
}
