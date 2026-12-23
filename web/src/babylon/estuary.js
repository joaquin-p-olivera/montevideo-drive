import { CityMaterial } from './city-material.js';

// Keep Babylon PBR lighting, aerial perspective and the reflection probe.
// Coordinates in every batch are in the same local metres. No per-cell
// time or UV restart when the stream loads adjacent cells.
export class Estuary extends CityMaterial {
  constructor(mat) {
    super(mat, 'Buceo surf', 180, {}, true, true);
    this.time = 0;
    this.energy = 1;
    mat.metallic = 0.085;
    mat.roughness = 0.175;
  }
  getClassName() {
    return 'BuceoEstuary';
  }
  getUniforms() {
    return { ubo: [{ name: 'surfTime', size: 2, type: 'vec2' }] };
  }
  bindForSubMesh(buffer) {
    buffer.updateFloat2('surfTime', this.time, this.energy);
  }
  update(clock, rain) {
    this.time = clock;
    this.energy = rain ? 1.38 : 1;
    const bump = this._material.bumpTexture;
    if (bump) {
      bump.uOffset = clock * 0.013;
      bump.vOffset = -clock * 0.021;
    }
  }
  chunks(stage) {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_UPDATE_POSITION: `
        let estuaryP: vec2f =positionUpdated.xz;
        let swell: f32 =dot(estuaryP,vec2f(.164,.281))+uniforms.surfTime.x*2.85;
        let windRoll: f32 =dot(estuaryP,vec2f(-.12,.37))+uniforms.surfTime.x*3.6;
        let h: f32 =uniforms.surfTime.y;
        positionUpdated.y+=h*(.105*sin(swell)+.054*sin(windRoll));
        let tilt: vec2f =(.105*cos(swell)*vec2f(.164,.281)+.054*cos(windRoll)*vec2f(-.12,.37))*h;
        normalUpdated=normalize(vec3f(-tilt.x,1.,-tilt.y));
      `,
      };
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        let estuaryP: vec2f =fragmentInputs.vPositionW.xz;
        let seconds: f32 =uniforms.surfTime.x;
        // Interpolated distance to dry cells in the 2 m DTM. This is a
        // shoreline mask, not a bathymetric survey.
        let metres: f32 =clamp((1.79-fragmentInputs.vColor.r)*(48./.79),0.,48.);
        let shallows: f32 =1.-smoothstep(1.,26.,metres);
        // Slow, oblique wave sets advance toward the sampled dry edge.
        // Suppress subpixel ripples in the distance, retaining the swell.
        let visibility: f32 =1.-smoothstep(.08,.61,fwidth(metres));
        let crossSea: f32 =dot(estuaryP,vec2f(-.187,.087))+.63*seconds;
        let waveSet: f32 =dot(estuaryP,vec2f(.14,.34))+1.7*seconds;
        let lift: f32 =sin(waveSet+.52*cos(crossSea));
        normalW=normalize(normalW+vec3f(.045*cos(crossSea),0.,.073*lift)*uniforms.surfTime.y);
        let ripple: f32 =sin(.91*metres+2.47*seconds+.88*sin(crossSea)+.39*lift+2.45*normalW.x);
        let eddy: f32 =sin(dot(estuaryP,vec2f(1.3,-.62))+seconds)+.52*sin(dot(estuaryP,vec2f(.58,3.65))-seconds);
        let wash: f32 =1.-smoothstep(.6,3.,metres+.84*ripple+.3*eddy);
        let crest: f32 =smoothstep(.54,.94,ripple)*shallows*visibility;
        let froth: f32 =smoothstep(.48,.93,ripple+.24*eddy)*shallows*.26;
        let foam: f32 =clamp((wash+.87*crest+froth)*(.23+.77*smoothstep(-.21,.23,normalW.x+normalW.z+.22*eddy)),0.,1.);
        let sediment: f32 =.5+.24*sin(dot(estuaryP,vec2f(.05,.081))+seconds*.47)+.22*cos(eddy);
        let colour: vec3f =mix(vec3f(.021,.076,.099),vec3f(.17,.155,.093),shallows*(.39+.61*sediment));
        let breakLine: f32 =smoothstep(.77,.99,lift+.14*eddy)*visibility*shallows*uniforms.surfTime.y;
        let spume: f32 =clamp(foam+.23*breakLine,0.,1.);
        let sandThrough: f32 =(1.-smoothstep(0.,6.,metres))*(.38+.09*eddy);
        surfaceAlbedo=mix(mix(colour,vec3f(.28,.226,.142),sandThrough),vec3f(.88,.92,.87),spume);
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #ifdef REFLECTION
        let grazing: f32 =pow(1.-abs(dot(normalW,viewDirectionW)),4.);
        finalRadianceScaled*=(.64+.72*grazing)*(1.-.73*spume);
        #endif
      `,
    };
  }
}
