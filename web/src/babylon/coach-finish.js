import { Material } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';

// Metric coordinates stay attached to hinged doors and spinning wheels.
// No additional textures or draws. Filter the smallest ribs at a distance.
const details = {
  paint: `
    let sill: f32 = 1.-smoothstep(.17,.68,coachP.y);
    let shoulder: f32 = smoothstep(.45,.92,coachP.y);
    let arch: f32 = 1.-smoothstep(.35,.55,length(vec2f(abs(coachP.x)-1.32,coachP.y-.32)));
    let occlusion: f32 = (1.-.37*sill)*(1.-.29*arch);
    surfaceAlbedo = surfaceAlbedo*occlusion*(.89+.11*shoulder)+vec3f(.014,.012,.009)*sill;
  `,
  glass: `
    let band: f32 = smoothstep(1.16,1.39,coachP.y);
    let wire: f32 = abs(fract(coachP.y*32.)-.5);
    let pixel: f32 = max(.005,fwidth(coachP.y)*32.);
    let heater: f32 = (1.-smoothstep(.025,.025+pixel,wire))*.025/(.025+pixel);
    let rearPane: f32 = (1.-smoothstep(-1.05,-.86,coachP.x))*(1.-smoothstep(.5,.59,abs(coachP.z)));
    surfaceAlbedo = mix(surfaceAlbedo*(1.-.64*band),vec3f(.24,.125,.06),rearPane*heater);
  `,
  wheel: `
    let radius: f32 = length(coachP.xy);
    let rubber: f32 = smoothstep(.23,.248,radius);
    let bead: f32 = cos(940.*radius)*(1.-smoothstep(.0008,.004,fwidth(radius)));
    let ribs: f32 = cos(98.*atan2(coachP.y,coachP.x+.000001))*(1.-smoothstep(.002,.01,length(fwidth(coachP.xy))));
    let ridge: f32 = 1.-smoothstep(.001,.005,abs(radius-.287));
    let sidewall: f32 = .94+.09*bead+.052*ribs+.48*ridge;
    surfaceAlbedo = mix(surfaceAlbedo*1.16,surfaceAlbedo*sidewall+vec3f(.005,.005,.006),rubber);
  `,
  lens: `
    let prism: f32 = cos(410.*coachP.z)*(1.-smoothstep(.001,.009,fwidth(coachP.z)));
    surfaceAlbedo *= .9 + .1*prism;
  `,
};

class CoachFinish extends CityMaterial {
  constructor(mat, kind) {
    super(mat, 'Coach finish', 180, {}, true, true);
    this.kind = kind;
  }
  getClassName() {
    return 'CoachFinish';
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying coachLocal: vec3f;',
        CUSTOM_VERTEX_MAIN_END: 'vertexOutputs.coachLocal=vertexInputs.position;',
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying coachLocal: vec3f;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: 'let coachP: vec3f = fragmentInputs.coachLocal;\n' + details[this.kind],
    };
  }
}

export function coachFinish(mat, kind) {
  if (!Object.hasOwn(details, kind)) return;
  if (kind === 'glass') {
    // Both baked GLBs have counter-clockwise outward panes. Culling the outer
    // face shows the opposite window through the seats instead of the windscreen.
    mat.sideOrientation = Material.CounterClockWiseSideOrientation;
    mat.backFaceCulling = true;
    mat.twoSidedLighting = false;
    mat.needDepthPrePass = true;
    mat.alpha = 0.7;
    mat.metallic = 0.34;
    mat.roughness = 0.105;
    mat.albedoColor.set(0.022, 0.045, 0.065);
    mat.environmentIntensity = 1.32;
  }
  if (kind === 'paint' || kind === 'glass' || kind === 'lens') {
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 0.97;
    mat.clearCoat.roughness = kind === 'lens' ? 0.145 : 0.088;
    mat.clearCoat.indexOfRefraction = 1.52;
  }
  new CoachFinish(mat, kind);
}
