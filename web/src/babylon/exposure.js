import { pereyraNetwork } from '../pereyra-network.mjs';
import { mineralWash } from './mineral.js';
import { CityMaterial } from './city-material.js';
import { RawTexture, Texture, Constants } from '@babylonjs/core';
import { contactField, stampContacts } from '../contact-field.mjs';
import { stoneField } from './verdi-material.js';
import { roadField } from '../road-field.mjs';
import { kerbFinish, streetLight, pavementResponse } from './street-surface.js';
import { mineralRelief, facadePatina, masonryField, weatheredMasonry } from './street-masonry.js';
import { wallKinds } from './wall-bounce.js';
import { blockSurface, blockWear } from './block-surface.js';

// The surveyed sky field starts in the north. Contact and tire masks start
// in the south. Leave both in their native orientation and flip V once.
export function streetMask(city, ground, props, parts, fitted) {
  const contacts = contactField(city, props, fitted);
  stampContacts(contacts, ground, parts, props.stops);
  const { width: w, height: h, data } = contacts;
  const { width, height, data: wear } = roadField(city.size, pereyraNetwork(props.network));
  const bytes = new Uint8Array(width * height * 2);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor(((y + 0.5) * h) / height) * w;
    for (let x = 0; x < width; x++, i++) {
      bytes[2 * i] = data[row + Math.floor(((x + 0.5) * w) / width)];
      bytes[2 * i + 1] = wear[i];
    }
  }
  return { width, height, bytes };
}

export function exposure(scene, materials, pilot) {
  const { city, streetMask: mask } = pilot;
  function texture(bytes, w, h, format) {
    const map = new RawTexture(bytes, w, h, format, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
    map.wrapU = map.wrapV = Texture.CLAMP_ADDRESSMODE;
    map.gammaSpace = false;
    return map;
  }
  const [w, h] = city.size;
  const sky = city.horizonBytes
    ? texture(city.horizonBytes, w, h, Constants.TEXTUREFORMAT_RGBA)
    : texture(new Uint8Array(4), 1, 1, Constants.TEXTUREFORMAT_RGBA);
  const road = texture(mask.bytes, mask.width, mask.height, Constants.TEXTUREFORMAT_RG);
  // Walls never read the pavement contact mask. Reuse that sampler slot.
  const base = pilot.stonePhoto ? stoneField(mineralWash(), pilot.stonePhoto) : mineralWash();
  const granular = !!(pilot.aggregatePhoto && pilot.stonePhoto);
  const size = granular ? 1024 : 256;
  const mineral = new RawTexture(
    granular ? masonryField(base, pilot.aggregatePhoto, size) : base,
    size,
    size,
    pilot.stonePhoto ? Constants.TEXTUREFORMAT_RGBA : Constants.TEXTUREFORMAT_RG,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE
  );
  mineral.wrapU = mineral.wrapV = Texture.WRAP_ADDRESSMODE;
  mineral.gammaSpace = false;
  pilot.aggregatePhoto = null;
  pilot.streetMask = null;
  const block = pilot.riveraBlock ? blockSurface(scene, pilot) : null;
  for (const [kind, mat] of materials) {
    const wall = wallKinds.has(kind) || kind.startsWith('panel-');
    const traffic = kind === 'road' || kind === 'road_concrete';
    if (wall || traffic || ['promenade', 'beach-path', 'sidewalk', 'curb', 'ground', 'mark'].includes(kind))
      new Exposure(mat, {
        w,
        h,
        sky,
        road: wall ? mineral : road,
        granular,
        play: pilot.stablePlay && pilot.riveraDetail,
        patina: pilot.volume && pilot.film?.materials,
        stone: !!pilot.stonePhoto && ['wall', 'plaster', 'boundary', 'plinth'].includes(kind),
        wall,
        traffic,
        street: pilot.streetStudy,
        district: pilot.districtStudy && !!city.horizonBytes,
        block: traffic || kind === 'curb' || kind === 'sidewalk' ? block : null,
      });
  }
}
class Exposure extends CityMaterial {
  constructor(mat, field) {
    super(mat, 'Urban sky access', 189, {}, true, true);
    this.field = field;
  }
  getClassName() {
    return 'BuceoExposure';
  }
  getSamplers(list) {
    list.push('skyAccess', 'roadContact');
    if (this.field?.block) list.push('blockWearMap');
  }
  getActiveTextures(list) {
    list.push(this.field.sky, this.field.road);
    if (this.field.block) list.push(this.field.block);
  }
  getUniforms() {
    return { ubo: [{ name: 'exposureGrid', size: 4, type: 'vec4' }] };
  }
  bindForSubMesh(buffer) {
    const { sky, road, w, h, wall, traffic } = this.field;
    if (this.field.block) buffer.setTexture('blockWearMap', this.field.block);
    buffer.setTexture('skyAccess', sky);
    buffer.setTexture('roadContact', road);
    buffer.updateFloat4('exposureGrid', 1 / w, 1 / h, +wall, +traffic);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    // Use the existing linear material scan for roughness variation. Keep
    // the authored ORM channels on mapped panels and glass untouched.
    // Babylon discovers injection points inside the base constructor.
    const masonry = [
      'brick',
      'plaster',
      'lime',
      'plinth',
      'wall',
      'boundary',
      'columns',
      'fieldstone',
    ].includes(this._material.name);
    const wall = wallKinds.has(this._material.name) || this._material.name.startsWith('panel-');
    const road = ['road', 'road_concrete'].includes(this._material.name);
    // Reuse the packed wear field inside the reflectivity function.
    // The road pass below applies the directional tire mask separately.
    const grain = road
      ? {
          CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
        #ifdef REFLECTIVITY
        let abrasion: f32 =clamp(1.-surfaceMetallicOrReflectivityColorMap.a,0.,1.);
        let dryStone: f32 =smoothstep(.52,.76,metallicRoughness.g);
        metallicRoughness.g=clamp(metallicRoughness.g+dryStone*(.24*abrasion-.125),.045,1.);
        #endif
      `,
        }
      : masonry
        ? {
            CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
        let poreLuma: f32 =dot(surfaceAlbedo,vec3f(.2126,.7152,.0722));
        metallicRoughness.g=clamp(metallicRoughness.g+.105-.25*poreLuma,.54,.98);
      `,
          }
        : {};
    const paving = road || ['sidewalk', 'promenade'].includes(this._material.name);
    // A second rotated sample of the sidewalk kit would project a diagonal
    // grid of joints across the actual tile grooves. Keep the broad patina.
    const continuous = this._material.pluginManager?.getPlugin('Dry ground')?.damage;
    // Register this hook even during construction, before field is assigned.
    if (paving)
      grain.CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS =
        (grain.CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS ?? '') +
        (this.field?.patina
          ? `
        let bedDry: f32 =smoothstep(.30,.68,metallicRoughness.g);
        let aggregateLight: f32 =smoothstep(.018,.22,surfaceAlbedo.g);
        metallicRoughness.g=clamp(metallicRoughness.g+bedDry*.18*(aggregateLight-.4),0.,1.);
      `
          : '');
    return {
      ...grain,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:
        masonry && this.field?.granular && this.field.patina
          ? mineralRelief
          : paving && this.field?.patina
            ? pavementResponse(road, !continuous && this.field.play && this._material.name)
            : '',
      CUSTOM_FRAGMENT_DEFINITIONS: `
 ${this.field?.block ? 'var blockWearMapSampler: sampler; var blockWearMap: texture_2d<f32>;' : ''}
 var skyAccessSampler: sampler;
 var skyAccess: texture_2d<f32>;
 var roadContactSampler: sampler;
 var roadContact: texture_2d<f32>;`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
{
 let urbanGrid: vec4f =uniforms.exposureGrid;
 let localMetres: vec2f =fragmentInputs.vPositionW.xz-vec2f(116.,188.);
 let urbanUV: vec2f =vec2f(.5)+localMetres*urbanGrid.xy;
 let obstruction: vec4f =textureSampleLevel(skyAccess,skyAccessSampler,urbanUV+.82*urbanGrid.z*normalW.xz*urbanGrid.xy,0.);
 let elevation: f32 =max(0.,fragmentInputs.vPositionW.y+15.-63.75*obstruction.a);
 let lower: f32 =mix(obstruction.r,obstruction.g,smoothstep(0.,8.,elevation));
 let cover: f32 =mix(lower,obstruction.b,smoothstep(8.,24.,elevation))*(1.-smoothstep(24.,54.,elevation));
 let footprint: vec2f =${wall ? 'vec2f(0.)' : 'textureSampleLevel(roadContact,roadContactSampler,vec2f(urbanUV.x,1.-urbanUV.y),0.).rg'};
 let localFade: f32 =1.-smoothstep(38.,95.,length(scene.vEyePosition.xyz-fragmentInputs.vPositionW));
 let contact: f32 =footprint.r*(.38+.62*localFade)*(1.-urbanGrid.z);
 let tracks: f32 =footprint.g*(.37+.63*localFade)*urbanGrid.w;
 let grit: f32 =sin(localMetres.x*1.2+sin(localMetres.y*.35))*sin(localMetres.y*1.7);
 // Sparse cutbacks and oily deposits. Vary size and orientation by
 // block, with a broken bitumen seam. These are visual wear, not GIS.
 var deposit: f32 =0.;
 ${
   road
     ? `if(localFade>0.){
  let patchCell: vec2f =floor(localMetres/7.);
  let seed: vec3f =fract(vec3f(dot(patchCell,vec2f(.318,.571)),dot(patchCell,vec2f(.432,.187)),dot(patchCell,vec2f(.212,.913))));
  let salt: vec3f =fract((seed+dot(seed,seed.yzx+vec3f(17.)))*seed.zxy);
  let offset: vec2f =localMetres-7.*(patchCell+.32+.36*salt.xy);
  let axis: vec2f =select(vec2f(.825,-.565),vec2f(.565,.825),salt.x>.47);
  let along: f32 =dot(offset,axis);
  let across: f32 =dot(offset,vec2f(-axis.y,axis.x));
  let seam: f32 =max(abs(along)-.52-.92*salt.y,abs(across)-.34-.45*salt.x)+.027*grit+.018*sin(17.*along+13.*across);
  let bitumen: f32 =1.-smoothstep(.009,.068,abs(seam));
  let fillAge: f32 =.20+.28*salt.x+.08*grit;
  let repair: f32 =(1.-smoothstep(-.035,.035,seam))*fillAge+.30*bitumen;
  let stain: f32 =.19*(1.-smoothstep(.02,.69,dot(offset,offset)+.12*grit));
  deposit=localFade*select(stain,repair,salt.z>.65);
 }`
     : ''
 }
 var grime: f32 =1.-deposit-contact*(.43+.08*grit)-tracks*(.32+.075*grit);
 // Ground-relative capillary darkening and runoff in metres. Discard
 // horizontal caps and distant detail to keep the pattern stable in motion.
 ${
   masonry
     ? `
 let faceWeight: f32 =localFade*(1.-smoothstep(.4,.86,abs(normalW.y)));
 // Choose the dominant plane from the geometric normal. Avoid UV jumps
 // from the normal map on diagonal facades. Elevation follows the DTM.
 let lateral: f32 =select(localMetres.y,localMetres.x,abs(geometricNormalW.z)>abs(geometricNormalW.x));
 let wash: vec2f =textureSample(roadContact,roadContactSampler,vec2f(lateral*.115,fragmentInputs.vPositionW.y*.104)).rg;
 ${
   this.field?.stone
     ? `
 // Street-level aggregate and a weathered coping. Blend in world space
 // across adjacent faces, leaving upper storeys and all openings intact.
 let gritUV: vec2f = vec2f(lateral*.26,fragmentInputs.vPositionW.y*1.4);
 let chips: f32 =textureSample(roadContact,roadContactSampler,gritUV).b;
 let skirting: f32 =1.-smoothstep(.57,.66,elevation);
 let seam: f32 =1.-smoothstep(.012,.05,abs(elevation-.618));
 let grain: f32 =clamp((chips-.43)*1.35,-.25,.32);
 grime*=1.+faceWeight*(grain*(.44+.56*skirting)-.39*skirting-.32*seam);
 `
     : ''
 }
 ${this.field?.granular ? weatheredMasonry : ''}
 ${this.field?.granular && this.field?.patina ? facadePatina : ''}
 let damp: f32 =1.-smoothstep(.025,.22+wash.r*1.1,elevation);
 let dust: f32 =1.-smoothstep(.15,2.7,elevation);
 let drip: f32 =smoothstep(.51,.86,wash.g)*smoothstep(.35,.68,wash.r);
 let ageing: f32 =.34*damp+.12*dust+.22*drip+.41*(wash.r-.5);
 // Broad party walls still need sky shielding beyond the
 // close-up grime fade. Keep openings and glass independent.
 let shield: f32 =smoothstep(.06,.72,cover)*(1.-smoothstep(.36,.88,abs(geometricNormalW.y)));
 grime*=(1.-faceWeight*ageing)*(1.-.28*shield);
 #ifdef REFLECTION
 finalIrradiance*=vec3f(1.)+vec3f(.088,.042,.009)*shield;
 #endif
 finalDiffuse*=mix(vec3f(1.),vec3f(.97,.90,.78),faceWeight*dust*wash.r);
 `
     : ''
 }
 ${
   this._material.name === 'curb'
     ? `
 #ifdef ALBEDO
 // Metre-aligned joints, an exposed upper edge and sediment at the gutter.
 let kerb: vec2f =fragmentInputs.vAlbedoUV*vec2f(1.8,12.);
 let jointDist: f32 =abs(fract(kerb.x+.5)-.5);
 let aa: f32 =min(.08,max(.002,fwidth(kerb.x)));
 let groove: f32 =1.-smoothstep(.004,.009+aa,jointDist);
 let lip: f32 =smoothstep(.78,1.,kerb.y);
 let soil: f32 =1.-smoothstep(.02,.63+.13*grit,kerb.y);
 grime*=1.+localFade*(.15*lip-.38*soil-.55*groove*.009/(.009+aa));
 #endif
 `
     : ''
 }
 let footing: f32 =urbanGrid.z*(1.-smoothstep(.03,.34,elevation))*localFade;
 grime*=1.-.26*footing;
 ${
   road
     ? `
 #ifdef REFLECTIVITY
 let asphaltFilm: f32 =surfaceMetallicOrReflectivityColorMap.a;
 grime*=asphaltFilm;
 ${this.field?.patina ? 'grime*=1.-.46*deposit;' : ''}
 finalDiffuse*=mix(vec3f(.952,.979,1.012),vec3f(.83,.90,.98),deposit);
 #endif
 `
     : ''
 }
 ${this.field?.block ? blockWear : ''}
 ${this.field?.street && this._material.name === 'curb' ? kerbFinish : ''}
 ${
   this.field?.block && this._material.name === 'curb'
     ? `
 // Short worn paint return in front of Ta-Ta, visible in the street survey.
 let paintRun: f32 = (1.-smoothstep(1.1,1.6,abs(blockMetres.x-102.8))) * (1.-smoothstep(5.2,5.5,abs(blockMetres.y+17.)));
 let paintLoss: f32 = smoothstep(.12,.53,grit);
 let curbRed: vec3f = mix(vec3f(1.),vec3f(.86,.19,.15),paintRun*(.62+.38*paintLoss)${this._material.pluginManager?.getPlugin('Dry ground') ? '*(1.-tataWear)' : ''});
 finalDiffuse *= curbRed;
 #ifdef REFLECTION
 finalIrradiance *= curbRed;
 #endif
 `
     : ''
 }
 ${
   this.field?.district
     ? `
 // Resolve the baked one-metre horizon in the direction the surface
 // actually faces. The difference between the low and upper layers
 // isolates nearby screens from tall obstacles across the street.
 let escape: vec2f =geometricNormalW.xz*urbanGrid.xy*urbanGrid.z;
 let opening: vec3f =textureSampleLevel(skyAccess,skyAccessSampler,urbanUV+escape*3.4,0.).rgb;
 let enclosure: f32 =smoothstep(.07,.74,mix(cover,opening.r,.26))*(1.-smoothstep(6.,26.,elevation));
 let ledge: f32 =max(0.,obstruction.r-opening.g)*(1.-smoothstep(.2,4.,elevation));
 let diffuseAccess: f32 =1.-.20*enclosure-.21*ledge-.12*contact;
 finalDiffuse*=diffuseAccess;
 #ifdef REFLECTION
 // Warm first-bounce tint in the indirect term only.
 finalIrradiance*=vec3f(diffuseAccess)+vec3f(.135,.077,.027)*enclosure;
 #endif
 `
     : ''
 }
 ${
   this.field?.street && this.field?.district
     ? `
 ${streetLight}
 // The near horizon limits the solid angle of indirect light. Sample
 // both sides of the outward normal to give returns and sheltered
 // entrances a softer, less uniform falloff than a single sky lookup.
 ${
   wall
     ? `
 let recessAxis: vec2f=vec2f(-geometricNormalW.z,geometricNormalW.x)*urbanGrid.xy;
 let recessA: vec2f=textureSampleLevel(skyAccess,skyAccessSampler,urbanUV+escape*1.6+recessAxis*1.85,0.).rg;
 let recessB: vec2f=textureSampleLevel(skyAccess,skyAccessSampler,urbanUV+escape*1.6-recessAxis*1.85,0.).rg;
 let pocket: f32=smoothstep(.13,.86,mix(recessA.r+recessB.r,recessA.g+recessB.g,smoothstep(.3,6.,elevation))*.5)
    *(1.-smoothstep(6.,21.,elevation))*localFade;
 finalDiffuse*=1.-pocket*.19;
 #ifdef REFLECTION
 finalIrradiance*=mix(vec3f(1.),vec3f(.77,.72,.68),pocket);
 #endif
 `
     : ''
 }
 `
     : ''
 }
 finalDiffuse*=grime;
 #ifdef REFLECTION
 finalIrradiance*=grime*(1.-.75*cover)*(1.-.16*contact);
 ${
   road
     ? `
 // A thin film retains aggregate. Only smooth standing water can
 // return a coherent image. Keep the dry road diffuse.
 let pool: f32 =1.-smoothstep(.15,.63,roughness);
 finalRadianceScaled*=mix(.64,1.28,pool);
 finalDiffuse*=1.-.24*pool;
 `
     : ''
 }
 finalRadianceScaled*=(1.-.24*cover)*(1.-.39*contact+.26*tracks);
 #endif
}
 `,
    };
  }
}
