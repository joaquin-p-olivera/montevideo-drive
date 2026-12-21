import { MaterialPluginBase, ShaderLanguage } from '@babylonjs/core';

// The actual solar vector is independent of the shadow camera's minimum
// elevation. Cloud coverage is sampled in dome UVs, so the sun stays fixed
// as the wind advances the texture, including in planar reflections.
export class AtmosphericSky extends MaterialPluginBase {
  constructor(mat) {
    super(mat, 'Buceo atmospheric sky', 172, {}, true, true);
  }
  getClassName() {
    return 'BuceoAtmosphere';
  }
  isCompatible(language) {
    return language === ShaderLanguage.WGSL;
  }
  getUniforms() {
    return {
      ubo: [
        { name: 'solarAxis', size: 4, type: 'vec4' },
        { name: 'skyState', size: 4, type: 'vec4' },
      ],
    };
  }
  bindForSubMesh(buffer) {
    const { axis, day, dusk, elevation } = this.sun;
    buffer.updateFloat4('solarAxis', ...axis, elevation);
    buffer.updateFloat4('skyState', day, dusk, +this.storm, 0);
  }
  getCustomCode(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
      {
        let ray=normalize(fragmentInputs.vPositionW-scene.vEyePosition.xyz);
        let axis=uniforms.solarAxis;
        let state=uniforms.skyState;
        let day=state.x;
        let sunset=state.y;
        let overcast=state.z;
        let altitude=max(0.,ray.y);
        let cosine=clamp(dot(axis.xyz,ray),-1.,1.);
        let delta=length(ray-axis.xyz);
        let air=1./(.105+altitude);
        let transmission=exp(-air*vec3f(.072,.119,.187));
        let twilight=vec3f(.95,.285,.066)*sunset*pow(max(.0,.52+.48*cosine),3.)*exp(-altitude*4.);
        let horizon=mix(vec3f(.46,.63,.81),vec3f(.39,.445,.49),overcast);
        let blue=mix(vec3f(.014,.097,.30),vec3f(.135,.189,.24),overcast);
        let nightSky=mix(vec3f(.026,.041,.082),vec3f(.0025,.006,.022),smoothstep(0.,.39,altitude));
        let rayleigh=blue*transmission*(.91+.18*cosine*cosine)+horizon*(vec3f(1.)-transmission);
        let atmosphere=mix(nightSky,rayleigh,day)+twilight;
        let sunlit=smoothstep(-.026,.066,axis.y)*(1.-.89*overcast);
        let haze=(.40*exp(-delta*5.)+1.2*exp(-delta*26.))*sunlit;
        let disc=(1.-smoothstep(.0033,.0065,delta))*sunlit*11.;
        let sunlight=mix(vec3f(1.,.89,.71),vec3f(1.,.40,.096),sunset);
        let field=albedoTexture.rgb;
        let opacity=smoothstep(.12,.86,field.r+.41*overcast)*smoothstep(.003,.12,altitude);
        let selfShade=.90-.48*field.g-.18*overcast;
        let rim=field.b*(.21+.53*max(0.,cosine))*sunlit;
        let vapour=mix(nightSky*1.29,vec3f(.87,.93,1.)*selfShade,day)+sunlight*(rim+.42*sunset);
        let clear=atmosphere+sunlight*(disc+haze);
        surfaceAlbedo=mix(clear,vapour,opacity*.955);
      }`,
    };
  }
}
