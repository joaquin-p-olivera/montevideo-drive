import { scars, flatten, lampPower } from './crash-finish.js';
import { coachDetail, chamber } from './coach-detail.js';
import { droplets, windshield, roadFilm } from './road-film.js';
import { Material } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';

// Metric coordinates stay attached to hinged doors and spinning wheels.
// No additional textures or draws. Filter the smallest ribs at a distance.
const details = {
  cabin: `
    let hoodGlow: vec3f = (coachP-vec3f(.43,.81,-.35))*vec3f(3.2,6.,5.);
    let dashGlow: f32 = exp(-dot(hoodGlow,hoodGlow))*(1.-smoothstep(.10,.36,uniforms.carFilm.w));
  `,
  paint: `
    let sill: f32 = 1.-smoothstep(.17,.68,coachP.y);
    let shoulder: f32 = smoothstep(.45,.92,coachP.y);
    let arch: f32 = 1.-smoothstep(.35,.55,length(vec2f(abs(coachP.x)-1.32,coachP.y-.32)));
    // Fine dry dirt trails the arches and washes darker in rain.
    let trailD: f32 = abs(abs(coachP.x+.44)-1.32);
    let fanD: f32 = (1.-smoothstep(.08,.54,trailD))*(1.-smoothstep(.26,.68,coachP.y));
    let flecksD: f32 = smoothstep(.55,.96,jitterRain.y)*filmFilter;
    let grit: f32 = jitterRain.x;
    let sparkle: f32 = (fract(grit*79.3+jitterRain.y*131.9)-.5)*filmFilter;
    let qualityCar: f32 = step(.5,uniforms.carRoad.w);
    let speck: f32 = smoothstep(.76,.95,grit)*filmFilter;
    let grime: f32 = (.10+.09*qualityCar)*sill*(.67+.37*(grit-.5)*filmFilter)+qualityCar*.22*arch*speck;
    let chip: f32 = smoothstep(.974,.995,jitterRain.y)*filmFilter*(1.-smoothstep(.04,.12,abs(dropOffset.y-.12*dropOffset.x)));
    let seam: f32 = (1.-smoothstep(.0015,.006,abs(abs(coachP.x+.17)-.913)))*smoothstep(.74,.82,abs(coachP.z))*(1.-smoothstep(.85,.97,coachP.y));
    surfaceAlbedo*=1.-qualityCar*seam*.32;
    surfaceAlbedo+=vec3f(.13,.11,.085)*chip*qualityCar;
    let mudD: f32 = qualityCar*fanD*(.13+.51*flecksD)*smoothstep(.56,.76,abs(coachP.z));
    surfaceAlbedo=mix(surfaceAlbedo,vec3f(.18,.134,.093)*(1.-.53*uniforms.carFilm.y),mudD);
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
    let rotating: f32 = smoothstep(4.,23.,uniforms.carRoad.x);
    let rubberEdge: f32 = smoothstep(.25,.286,radius)*(1.-smoothstep(.29,.32,radius));
    let sidewall: f32 = .74+.19*bead+.13*ribs*(1.-rotating)+.72*ridge+.37*rubberEdge;
    let scuff: f32 = (1.-smoothstep(.001,.007,abs(radius-.266)))*(.6+.4*ribs);
    surfaceAlbedo=mix(surfaceAlbedo,vec3f(.19,.185,.18),.39*rotating*smoothstep(.045,.09,radius)*(1.-rubber));
    surfaceAlbedo = mix(surfaceAlbedo*1.16,surfaceAlbedo*(sidewall-.49*treadTyre*max(groove,blockTyre))*(1.-.35*uniforms.carFilm.y)+vec3f(.007,.007,.008)+vec3f(.024,.02,.015)*scuff,rubber);
  `,
  lens: `
    let prism: f32 = cos(410.*coachP.z)*(1.-smoothstep(.001,.009,fwidth(coachP.z)));
    let flute: f32 = cos(254.*coachP.y)*(1.-smoothstep(.001,.013,fwidth(coachP.y)));
    let lensFacing: f32 = abs(dot(viewDirectionW,normalW));
    let facets: f32 = .84 + .16*prism+.13*flute;
    surfaceAlbedo *= facets;
    var reflector: f32 = .72+.41*lensFacing+.12*prism+.085*flute;
  `,
};

class CoachFinish extends CityMaterial {
  constructor(mat, kind, bounds) {
    super(mat, 'Coach finish', 180, {}, true, true);
    this.kind = kind;
    this.bounds = bounds;
    this.detail = coachDetail(mat.name);
    this.chamber = chamber(mat.name) + (kind === 'lens' ? lampPower : '');
  }
  getClassName() {
    return 'CoachFinish';
  }
  getUniforms() {
    return {
      ubo: [
        { name: 'carRoad', size: 4, type: 'vec4' },
        { name: 'damageCorners', size: 4, type: 'vec4' },
        { name: 'doorStrength', size: 4, type: 'vec4' },
        { name: 'damageFrame', size: 4, type: 'vec4' },
        { name: 'carFilm', size: 4, type: 'vec4' },
      ],
    };
  }
  bindForSubMesh(buffer, scene) {
    const { time, water, rain, damage, centerX = 0, centerZ = 0, heading = 0 } = roadFilm(scene);
    const wheel = this.kind === 'wheel';
    const zones = wheel ? damage?.flats : damage?.zones;
    buffer.updateFloat4('damageCorners', zones?.[0] ?? 0, zones?.[1] ?? 0, zones?.[2] ?? 0, zones?.[3] ?? 0);
    if (wheel) buffer.updateFloat4('damageFrame', centerX, centerZ, Math.cos(heading), -Math.sin(heading));
    else if (this.kind === 'paint' || this.kind === 'glass') {
      const marks = damage?.marks,
        strength = damage?.strength;
      buffer.updateFloat4('damageFrame', marks?.[0] ?? 0, marks?.[1] ?? 0, marks?.[2] ?? 0, marks?.[3] ?? 0);
      buffer.updateFloat4(
        'doorStrength',
        strength?.[0] ?? 0,
        strength?.[1] ?? 0,
        strength?.[2] ?? 0,
        strength?.[3] ?? 0
      );
    }
    const { speed = 0, front = 0.5, side = 0, detail = 1 } = roadFilm(scene);
    buffer.updateFloat4('carRoad', speed, front, side, detail);
    buffer.updateFloat4('carFilm', time, water, rain, scene.environmentIntensity);
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_UPDATE_WORLDPOS:
          this.kind === 'wheel'
            ? `
          let lowerSidewall: f32 = smoothstep(.244,.313,finalWorld[3].y-worldPos.y);
          let flexLoad: f32 = clamp(.5+abs(uniforms.carRoad.y-.5)*1.6+abs(uniforms.carRoad.z),.35,1.);
          let bulge: f32 = lowerSidewall*(1.-smoothstep(.297,.324,finalWorld[3].y-worldPos.y));
          let sideSpread: f32 = (.007+.017*flexLoad)*bulge*sign(vertexInputs.position.z);
          worldPos=worldPos+vec4f(finalWorld[2].xyz*sideSpread+vec3f(0.,.002*lowerSidewall,0.),0.);
          ${flatten}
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
        (this.detail ?? '') +
        (glass ? pane : ''),
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:
        this.kind === 'cabin'
          ? 'finalColor=vec4f(finalColor.rgb+vec3f(.05,.15,.165)*dashGlow,finalColor.a);'
          : (scars[this.kind] ?? '') +
            (glass ? 'finalColor=mix(finalColor,vec4f(.036,.043,.049,1.),wiper);' : ''),
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: coat
        ? `
        #ifdef REFLECTION
        let clearView: f32 = abs(dot(viewDirectionW,normalW));
        let wetCoat: f32 = ${glass ? 'moisture' : 'uniforms.carFilm.y'};
        let coatSky: f32 = smoothstep(-.1,.42,reflect(-viewDirectionW,normalW).y);
        let fleck: f32 = beadMask*wetCoat;
        let clearStreak: f32 = smoothstep(.6,.96,jitterRain.x)*(1.-smoothstep(.008,.032,abs(dropOffset.x)))*filmFilter;
        let runnel: f32 = clearStreak*wetCoat*(1.-abs(normalW.y))*(.6+.4*sin(uniforms.carFilm.x*3.+coachP.y*33.));
        finalRadianceScaled*=1.-.23*runnel;
        let tintRain: vec3f = vec3f(.38,.53,.73)*uniforms.carFilm.w;
        finalRadianceScaled=finalRadianceScaled*(1.+.32*wetCoat-.75*fleck)+
          tintRain*((.022+.15*wetCoat+.14*pow(1.-min(1.,clearView),4.))*coatSky+fleck*(.23+1.9*glintRain));
        #endif
      `
        : (this.chamber ?? ''),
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
