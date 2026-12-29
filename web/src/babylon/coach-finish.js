import { droplets, windshield, roadFilm } from './road-film.js';
import { Material } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';

// Metric coordinates stay attached to hinged doors and spinning wheels.
// No additional textures or draws. Filter the smallest ribs at a distance.
const details = {
  paint: `
    let sill: f32 = 1.-smoothstep(.17,.68,coachP.y);
    let shoulder: f32 = smoothstep(.45,.92,coachP.y);
    let arch: f32 = 1.-smoothstep(.35,.55,length(vec2f(abs(coachP.x)-1.32,coachP.y-.32)));
    let grit: f32 = jitterRain.x;
    let sparkle: f32 = (fract(grit*79.3+jitterRain.y*131.9)-.5)*filmFilter;
    let grime: f32 = .12*sill*(.7+.37*(grit-.5)*filmFilter);
    let occlusion: f32 = (1.-.37*sill)*(1.-.29*arch);
    surfaceAlbedo = surfaceAlbedo*occlusion*(.82+.18*shoulder+.073*sparkle-.18*uniforms.carFilm.y-grime)+vec3f(.12,.087,.055)*grime;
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
    let acrossTyre: f32 = abs(coachP.z);
    let groove: f32 = smoothstep(.67,.94,cos(185.*coachP.z));
    let blockTyre: f32 = smoothstep(.45,.91,cos(56.*atan2(coachP.y,coachP.x+.00001)+49.*acrossTyre));
    let treadTyre: f32 = smoothstep(.288,.312,radius)*(1.-smoothstep(.001,.008,length(fwidth(coachP))));
    let sidewall: f32 = .94+.09*bead+.052*ribs+.48*ridge;
    surfaceAlbedo = mix(surfaceAlbedo*1.16,surfaceAlbedo*(sidewall-.49*treadTyre*max(groove,blockTyre))*(1.-.35*uniforms.carFilm.y)+vec3f(.006,.006,.007),rubber);
  `,
  lens: `
    let prism: f32 = cos(410.*coachP.z)*(1.-smoothstep(.001,.009,fwidth(coachP.z)));
    let flute: f32 = cos(254.*coachP.y)*(1.-smoothstep(.001,.013,fwidth(coachP.y)));
    surfaceAlbedo *= .83 + .18*prism+.17*flute;
  `,
};

class CoachFinish extends CityMaterial {
  constructor(mat, kind, bounds) {
    super(mat, 'Coach finish', 180, {}, true, true);
    this.kind = kind;
    this.bounds = bounds;
  }
  getClassName() {
    return 'CoachFinish';
  }
  getUniforms() {
    return { ubo: [{ name: 'carFilm', size: 4, type: 'vec4' }] };
  }
  bindForSubMesh(buffer, scene) {
    const { time, water, rain } = roadFilm(scene);
    buffer.updateFloat4('carFilm', time, water, rain, scene.environmentIntensity);
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_UPDATE_WORLDPOS:
          this.kind === 'wheel'
            ? `
          let lowerSidewall: f32 = smoothstep(.244,.313,finalWorld[3].y-worldPos.y);
          let sideSpread: f32 = .006*lowerSidewall*sign(vertexInputs.position.z);
          worldPos=worldPos+vec4f(finalWorld[2].xyz*sideSpread+vec3f(0.,.005*lowerSidewall,0.),0.);
          vertexOutputs.vPositionW=worldPos.xyz;
        `
            : '',
        CUSTOM_VERTEX_DEFINITIONS: 'varying coachLocal: vec3f;',
        CUSTOM_VERTEX_MAIN_END: 'vertexOutputs.coachLocal=vertexInputs.position;',
      };
    const glass = this.kind === 'glass';
    const coat = glass || this.kind === 'paint';
    const pane = glass ? windshield(...this.bounds) : '';
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying coachLocal: vec3f;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:
        'let coachP: vec3f = fragmentInputs.coachLocal;\n' +
        (coat ? droplets : '') +
        (details[this.kind] ?? '') +
        (glass ? pane : ''),
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: coat
        ? `
        #ifdef REFLECTION
        let clearView: f32 = abs(dot(viewDirectionW,normalW));
        let wetCoat: f32 = ${glass ? 'moisture' : 'uniforms.carFilm.y'};
        let coatSky: f32 = smoothstep(-.1,.42,reflect(-viewDirectionW,normalW).y);
        let fleck: f32 = beadMask*wetCoat;
        let tintRain: vec3f = vec3f(.38,.53,.73)*uniforms.carFilm.w;
        finalRadianceScaled=finalRadianceScaled*(1.+.32*wetCoat-.75*fleck)+
          tintRain*((.022+.15*wetCoat+.14*pow(1.-min(1.,clearView),4.))*coatSky+fleck*(.23+1.9*glintRain));
        ${
          glass
            ? `
          finalDiffuse*=1.-wiper;
          finalRadianceScaled=mix(finalRadianceScaled,vec3f(.005,.006,.008),wiper);
        `
            : ''
        }
        #endif
      `
        : '',
    };
  }
}

export function coachFinish(mat, kind, bounds = [0.956, 1.324]) {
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
  new CoachFinish(mat, kind, bounds);
}
