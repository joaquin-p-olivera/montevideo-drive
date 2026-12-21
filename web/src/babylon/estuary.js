import {MaterialPluginBase,ShaderLanguage} from '@babylonjs/core';

// Keep Babylon PBR lighting, aerial perspective and the reflection probe.
// Coordinates in every batch are in the same local metres. No per-cell
// time or UV restart when the stream loads adjacent cells.
export class Estuary extends MaterialPluginBase {
  constructor(mat){
    super(mat,'Buceo surf',180,{},true,true);
    this.time=0;
    this.energy=1;
    mat.metallic=.085;
    mat.roughness=.215;
  }
  isCompatible(language){return language===ShaderLanguage.WGSL;}
  getUniforms(){return {ubo:[{name:'surfTime',size:2,type:'vec2'}]};}
  bindForSubMesh(buffer){
    buffer.updateFloat2('surfTime',this.time,this.energy);
  }
  update(clock,rain){
    this.time=clock;
    this.energy=rain?1.38:1;
    const bump=this._material.bumpTexture;
    if(bump){
      bump.uOffset=clock*.013;
      bump.vOffset=-clock*.021;
    }
  }
  getCustomCode(stage){
    if(stage==='vertex')return {
      CUSTOM_VERTEX_UPDATE_POSITION:`
        let estuaryP=positionUpdated.xz;
        let swell=dot(estuaryP,vec2f(.164,.281))+uniforms.surfTime.x*2.85;
        let windRoll=dot(estuaryP,vec2f(-.12,.37))+uniforms.surfTime.x*3.6;
        let h=uniforms.surfTime.y;
        positionUpdated.y+=h*(.105*sin(swell)+.054*sin(windRoll));
        let tilt=(.105*cos(swell)*vec2f(.164,.281)+.054*cos(windRoll)*vec2f(-.12,.37))*h;
        normalUpdated=normalize(vec3f(-tilt.x,1.,-tilt.y));
      `
    };
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
        let estuaryP=fragmentInputs.vPositionW.xz;
        let seconds=uniforms.surfTime.x;
        // Interpolated distance to dry cells in the 2 m DTM. This is a
        // shoreline mask, not a bathymetric survey.
        let metres=clamp((1.79-fragmentInputs.vColor.r)*(48./.79),0.,48.);
        let shallows=1.-smoothstep(1.,26.,metres);
        let ripple=sin(.85*metres+3.9*seconds+.68*sin(dot(estuaryP,vec2f(.26,.11)))+2.8*normalW.x);
        let eddy=sin(dot(estuaryP,vec2f(1.3,-.62))+seconds)+.52*sin(dot(estuaryP,vec2f(.58,3.65))-seconds);
        let wash=1.-smoothstep(.6,3.,metres+.84*ripple+.3*eddy);
        let crest=smoothstep(.70,.97,ripple)*shallows;
        let foam=clamp((wash+.65*crest)*(.18+.82*smoothstep(-.21,.23,normalW.x+normalW.z+.22*eddy)),0.,1.);
        let sediment=.5+.24*sin(dot(estuaryP,vec2f(.05,.081))+seconds*.47)+.22*cos(eddy);
        let colour=mix(vec3f(.058,.131,.143),vec3f(.27,.226,.139),shallows*(.39+.61*sediment));
        surfaceAlbedo=mix(colour,vec3f(.88,.92,.87),foam);
      `
    };
  }
}
