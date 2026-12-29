import { CityMaterial } from './city-material.js';

// The actual solar vector is independent of the shadow camera's minimum
// elevation. Cloud coverage is sampled in dome UVs, so the sun stays fixed
// as the wind advances the texture, including in planar reflections.
export class AtmosphericSky extends CityMaterial {
  constructor(mat, coastal = false, volume = false, showcase = false) {
    super(mat, 'Buceo atmospheric sky', 172, {}, true, true);
    this.coastal = coastal;
    this.volume = volume;
    this.showcase = showcase;
  }
  getClassName() {
    return 'BuceoAtmosphere';
  }
  getUniforms() {
    return {
      ubo: [
        { name: 'solarAxis', size: 4, type: 'vec4' },
        { name: 'coastHorizon', size: 4, type: 'vec4' },
        { name: 'skyState', size: 4, type: 'vec4' },
      ],
    };
  }
  bindForSubMesh(buffer) {
    const { axis, day, dusk, elevation } = this.sun;
    if (this.horizon) buffer.updateFloat4('coastHorizon', ...this.horizon, 1);
    else buffer.updateFloat4('coastHorizon', 0, 0, 0, 0);
    buffer.updateFloat4('solarAxis', ...axis, elevation);
    buffer.updateFloat4('skyState', day, dusk, +this.storm, this.sun.oblique);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      {
        let ray: vec3f =normalize(fragmentInputs.vPositionW-scene.vEyePosition.xyz);
        let axis: vec4f =uniforms.solarAxis;
        let state: vec4f =uniforms.skyState;
        let day: f32 =state.x;
        let sunset: f32 =state.y;
        let overcast: f32 =state.z;
        let altitude: f32 =max(0.,ray.y);
        let cosine: f32 =clamp(dot(axis.xyz,ray),-1.,1.);
        let delta: f32 =length(ray-axis.xyz);
        let air: f32 =1./(.105+altitude);
        let transmission: vec3f =exp(-air*vec3f(.072,.119,.187));
        let twilight: vec3f =vec3f(.95,.285,.066)*sunset*pow(max(.0,.52+.48*cosine),3.)*exp(-altitude*4.);
        let horizon: vec3f =mix(vec3f(.57,.67,.77)+state.w*vec3f(.14,.06,-.04),vec3f(.39,.445,.49),overcast);
        let blue: vec3f =mix(vec3f(.027,.102,.219),vec3f(.135,.189,.24),overcast);
        let nightSky: vec3f =mix(vec3f(.026,.041,.082),vec3f(.0025,.006,.022),smoothstep(0.,.39,altitude));
        let rayleigh: vec3f =blue*transmission*(.91+.18*cosine*cosine)+horizon*(vec3f(1.)-transmission);
        let atmosphere: vec3f =mix(nightSky,rayleigh,day)+twilight;
        let sunlit: f32 =smoothstep(-.026,.066,axis.y)*(1.-.89*overcast);
        let haze: f32 =(.40*exp(-delta*5.)+1.2*exp(-delta*26.))*sunlit;
        let disc: f32 =(1.-smoothstep(.0033,.0065,delta))*sunlit*11.;
        let sunlight: vec3f =mix(vec3f(1.,.89,.71),vec3f(1.,.40,.096),sunset);
        let field: vec3f =albedoTexture.rgb;
        let opacity: f32 =smoothstep(.245,.94,field.r+.41*overcast)*smoothstep(.003,.12,altitude);
        // A longer optical path blends the low cloud base into the horizon.
        let aerial: f32 =exp(-altitude*6.7);
        let selfShade: f32 =.90-.31*field.g-.23*overcast;
        let shadowBlue: vec3f =mix(vec3f(1.),vec3f(.81,.89,1.),field.g);
        let rim: f32 =field.b*(.08+.62*max(0.,cosine)*max(0.,cosine))*sunlit;
        let vapour: vec3f =mix(nightSky*1.29,vec3f(.98,.98,1.)*shadowBlue*selfShade,day)+sunlight*(rim+.42*sunset);
        let clear: vec3f =atmosphere+sunlight*(disc+haze);
        ${
          this.coastal
            ? `
        // Forward scattering is strongest near a low sun. Retain a cooler
        // upper sky and the density variation of the photographic cloud map.
        let high: f32 =smoothstep(.025,.56,altitude);
        let forward: f32 =pow(max(0.,cosine),6.)*sunlit;
        let mist: vec3f =vec3f(1.,.65,.35)*forward*(.13+.36*state.w)*exp(-2.*altitude);
        let dome: vec3f =clear*(vec3f(1.)-high*day*vec3f(.39,.23,.08))+mist;
        let silver: vec3f =sunlight*forward*(.08+.56*field.b);
        let cloud: vec3f =vapour*(1.-.24*field.g*day)+silver;
        ${
          this.volume
            ? `
        let coastBand: f32 =aerial*day*(1.-overcast);
        let scatterTint: vec3f =mix(vec3f(.52,.65,.78),sunlight,.23+.39*forward);
        let seaAir: vec3f =mix(dome,scatterTint,.43*coastBand);
        let cloudCover: f32 =smoothstep(.006,.82,opacity+.12*field.r*smoothstep(.02,.19,altitude));
        let underCloud: vec3f =cloud*mix(vec3f(1.),vec3f(.68,.78,.89),field.g*day);
        surfaceAlbedo=mix(seaAir,underCloud,cloudCover*(.96-.58*aerial));
        ${
          this.showcase
            ? `
        // Long paths through humid air scatter warm light near the horizon.
        // Keep overhead cloud shadows cool as the direct beam turns orange.
        let opticalPath: f32 = exp(-4.2*altitude)*sunlit;
        let lowSun: f32 = 1.-smoothstep(.06,.57,axis.y);
        let airGlow: vec3f = mix(vec3f(.28,.38,.57),vec3f(1.,.48,.21),lowSun);
        let sunSide: f32 = .19+.81*max(0.,cosine);
        let edgeLight: f32 = field.b*pow(max(0.,cosine),4.)*sunlit;
        let shadeCloud: f32 = day*cloudCover*field.g*(1.-overcast);
        surfaceAlbedo*=vec3f(1.)-shadeCloud*vec3f(.24,.18,.11);
        surfaceAlbedo+=airGlow*opticalPath*sunSide*(.18+.82*lowSun)+sunlight*.46*edgeLight;
        // Match distant masonry and the sky on the horizon, leaving the
        // solar disc and cloud lighting above the humid layer.
        let coast: vec4f = uniforms.coastHorizon;
        // Separate the warm horizon from the cool upper vault. The
        // photographic channels control both cloud shadow and sunlit edges.
        let belt: f32 = exp(-54.*(altitude-.094)*(altitude-.094));
        let clearDay: f32 = coast.a*day*(1.-overcast);
        let vault: vec3f = mix(vec3f(.082,.31,.81),vec3f(.046,.108,.34),high);
        let evening: vec3f = mix(vec3f(.155,.255,.54),vec3f(1.07,.43,.31),belt);
        let highAir: vec3f = mix(vault,evening,state.w)+sunlight*(disc+haze+forward*.36);
        let cotton: vec3f = mix(vec3f(1.86,1.98,2.25),vec3f(.31,.47,.76),field.g);
        let ember: vec3f = mix(vec3f(.24,.22,.39),vec3f(1.45,.55,.265),clamp(.23+.91*field.b+.46*belt-.51*field.g,0.,1.));
        let cloudLight: vec3f = mix(cotton,ember,state.w)+silver;
        let broken: f32 = smoothstep(.12,.87,cloudCover);
        surfaceAlbedo=mix(surfaceAlbedo,mix(highAir,cloudLight,broken),clearDay*.91);
        let layer: f32 = coast.a*(1.-smoothstep(.0,.19,altitude));
        surfaceAlbedo=mix(surfaceAlbedo,coast.rgb+sunlight*(disc+haze*.55),layer);
        `
            : ''
        }
        `
            : 'surfaceAlbedo=mix(dome,cloud,smoothstep(.03,.98,opacity)*(.96-.58*aerial));'
        }
        `
            : 'surfaceAlbedo=mix(clear,vapour,opacity*(.96-.58*aerial));'
        }
      }`,
    };
  }
}
