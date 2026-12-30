import { CityMaterial } from './city-material.js';

export const wallKinds = new Set([
  'wall',
  'brick',
  'plaster',
  'lime',
  'plinth',
  'columns',
  'tower',
  'boundary',
  'roller',
  'garage',
  'fieldstone',
  'ribs',
  'slips',
  'boards',
]);

// The street texture uses RGB only for light. Store terrain height in
// quarter metres in a separate copy so the original canopy mask survives.
export function wallField(out, source, height) {
  out.set(source);
  for (let i = 0; i < height.length; i++)
    out[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(height[i] * 4)));
  return out;
}

export class WallBounce extends CityMaterial {
  constructor(mat, state) {
    super(mat, 'Pavement bounce', 186, {}, true, true);
    this.state = state;
  }
  getClassName() {
    return 'BuceoWallBounce';
  }
  getSamplers(list) {
    list.push('wallField');
  }
  getActiveTextures(list) {
    list.push(this.state.texture);
  }
  getUniforms() {
    return { ubo: [{ name: 'wallGrid', size: 4, type: 'vec4' }] };
  }
  bindForSubMesh(buffer) {
    const { ground, texture, gain } = this.state;
    buffer.setTexture('wallField', texture);
    buffer.updateFloat4('wallGrid', 1 / ground.w, 1 / ground.h, gain, this.state.lamps ?? 0);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        var wallFieldSampler: sampler;
        var wallField: texture_2d<f32>;
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        let grid: vec4f = uniforms.wallGrid;
        let baseUV: vec2f = vec2f(.5) + (fragmentInputs.vPositionW.xz - vec2f(116.,188.))*grid.xy;
        let groundY: f32 = textureSampleLevel(wallField,wallFieldSampler,baseUV,0.).a*63.75;
        let wallH: f32 = max(0.,fragmentInputs.vPositionW.y+15.-groundY);
        let streetDir: vec3f = select(-normalW,normalW,dot(normalW,viewDirectionW)>0.);
        var reflected: vec3f = textureSampleLevel(wallField,wallFieldSampler,baseUV + 2.3*streetDir.xz*grid.xy,0.).rgb;
        ${
          this.state?.block
            ? `
        // Widen the reflected footprint with height. A three-point lobe
        // keeps the shop lights local at grade and softens them upstairs.
        let sideStep: vec2f = vec2f(-streetDir.z,streetDir.x)*(1.45+min(wallH,8.)*.48);
        let farStep: vec2f = 4.3*streetDir.xz;
        let sideA: vec3f = textureSampleLevel(wallField,wallFieldSampler,baseUV+(farStep-sideStep)*grid.xy,0.).rgb;
        let sideB: vec3f = textureSampleLevel(wallField,wallFieldSampler,baseUV+(farStep+sideStep)*grid.xy,0.).rgb;
        reflected = .63*reflected+.32*(sideA+sideB);
        `
            : ''
        }
        // Conserve skylight on exposed faces and darken the wall/pavement joint.
        let contact: f32 = .42+.38*smoothstep(0.,.24,wallH)+.20*smoothstep(.12,1.45,wallH);
        let falloff: f32 = (1.-smoothstep(.1+2.7*grid.w,8.+5.*grid.w,wallH))*(1.-abs(normalW.y));
        finalDiffuse = (finalDiffuse + reflected*grid.z*surfaceAlbedo*falloff*vec3f(1.09,1.,.89))*contact;
        #ifdef REFLECTION
          finalIrradiance *= contact;
        #endif
      `,
    };
  }
}

// A cast atlas may arrive after the first drive frame. Share one binding per
// material, including across all the skinned pedestrians using that atlas.
const streetFields = new WeakMap();

export function attachStreetField(scene, field) {
  streetFields.set(scene, field);
  const receivers = new Set([
    'GT paint',
    'GT roof',
    'GT body',
    'C-Elysée Paint',
    'car-paint',
    'npc-paint',
    'npc-person',
    'body',
    'hair',
  ]);
  for (const material of scene.materials) {
    if (receivers.has(material.name)) lightTraveler(scene, material);
  }
}

export function lightTraveler(scene, material) {
  const field = streetFields.get(scene);
  if (field && !material.unlit) new TravelerBounce(material, field);
}

class TravelerBounce extends WallBounce {
  getClassName() {
    return 'BuceoTravelerBounce';
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: super.chunks(stage).CUSTOM_FRAGMENT_DEFINITIONS,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
      {
        // Sample at the actual receiver, even when the player leaves the GT.
        // The underside of a sleeve or sill sees more pavement than a roof.
        let grid: vec4f = uniforms.wallGrid;
        let streetUV: vec2f = vec2f(.5)+(fragmentInputs.vPositionW.xz-vec2f(116.,188.))*grid.xy;
        let field: vec4f = textureSampleLevel(wallField,wallFieldSampler,streetUV,0.);
        let heightAGL: f32 = max(0.,fragmentInputs.vPositionW.y+15.-field.a*63.75);
        let pavementView: f32 = (.56-.44*normalW.y)*(1.-smoothstep(.6,3.5,heightAGL));
        let contact: f32 = .68+.32*smoothstep(.015,.25,heightAGL);
        // Sample the facing side of the pool. The lamp-facing edge of a
        // pedestrian stays readable when the adjacent sidewalk is brighter.
        let acrossUV: vec2f = streetUV + 2.8*normalW.xz*grid.xy;
        let skirt: vec3f = textureSampleLevel(wallField,wallFieldSampler,acrossUV,0.).rgb;
        let lateral: f32 = grid.w*(1.-abs(normalW.y))*smoothstep(.02,.82,heightAGL);
        finalDiffuse += surfaceAlbedo*grid.z*(field.rgb*pavementView*.71+skirt*.92*lateral);
        #ifdef REFLECTION
          finalIrradiance *= contact;
        #endif
      }`,
    };
  }
}
