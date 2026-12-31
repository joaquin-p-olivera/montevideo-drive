import { lobbies } from '../rivera-lab/diamantis.js';
import { RawTexture, Texture } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';

// Survey space is east/north. The renderer uses east/south with the origin
// at (116, 188). Keep both probe centres over the carriageway.
const sites = [
  [10, -5],
  [33, -20],
];
const width = 256;
const rows = 64;

// Two cylindrical, low-frequency probes. March the surveyed height field
// once at load time. Transparent texels leave the current HDR sky intact.
// The existing near-field shader still handles moving vehicles.
export function probeAtlas({ w, h, cell, nx, ny }, data, centres = sites) {
  const bytes = new Uint8Array(width * rows * 4 * centres.length);
  for (const [index, [x, z]] of centres.entries()) {
    const cx = (x - 116 + w / 2) / cell;
    const cy = (z - 188 + h / 2) / cell;
    const floor = data[4 * (Math.floor(cy) * nx + Math.floor(cx)) + 1] + 2.1;
    for (let i = 0; i < width; i++) {
      const angle = 2 * Math.PI * ((i + 0.5) / width - 0.5);
      const dx = Math.cos(angle) / cell,
        dz = Math.sin(angle) / cell;
      for (let j = 0; j < rows; j++) {
        const slope = (2 * (j + 0.5)) / rows - 1;
        const out = 4 * ((index * rows + j) * width + i);
        for (let t = 2; t <= 86; t += Math.min(cell, 1.45)) {
          const a = Math.floor(cx + dx * t),
            b = Math.floor(cy + dz * t);
          if (a < 0 || a >= nx || b < 0 || b >= ny) break;
          const k = 4 * (b * nx + a);
          const y = floor + slope * t;
          const above = y - data[k + 1];
          if (above <= 0) bytes.set([33, 32, 30, 255], out);
          else if (y < data[k]) {
            const hi = data[k + 3],
              lo = data[k + 2];
            const band = above % 3.1;
            const gain = band < 0.55 || band > 2.64 ? 0.85 : 0.36;
            if (hi >= 128) {
              bytes[out] = 16 + Math.round((lo >> 4) ** 2 * gain);
              bytes[out + 1] = 20 + Math.round((lo & 15) ** 2 * gain);
              bytes[out + 2] = 26 + Math.round((hi & 15) ** 2 * gain);
            } else {
              bytes[out] = Math.round(179 * gain);
              bytes[out + 1] = Math.round(186 * gain);
              bytes[out + 2] = Math.round(192 * gain);
            }
            bytes[out + 3] = 255;
          } else if (data[k + 3] < 128 && y < data[k + 3] && y > data[k + 2]) {
            bytes.set([18, 38, 15, 255], out);
          } else continue;
          break;
        }
      }
    }
  }
  return bytes;
}

const receivers = new Set([
  'window',
  'store',
  'Solano glazing',
  'Rivera rail',
  'Rivera glass',
  'Rivera towerGlass',
  'residential-pane',
  'shop-glass',
  'GT paint',
  'GT glass',
  'GT roof',
  'npc-glass',
  'car-glass',
  'car-paint',
  'npc-paint',
]);
export function installProbes(scene, ground, columns, deep = false) {
  const map = RawTexture.CreateRGBATexture(
    probeAtlas(ground, columns),
    width,
    rows * sites.length,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE
  );
  map.name = 'Rivera street probes';
  map.wrapU = Texture.WRAP_ADDRESSMODE;
  map.wrapV = Texture.CLAMP_ADDRESSMODE;
  map.gammaSpace = false;
  for (const mat of scene.materials)
    if (receivers.has(mat.name) && (mat.name !== 'store' || deep)) new LocalReflection(mat, map, deep);
}

class LocalReflection extends CityMaterial {
  constructor(mat, map, deep) {
    super(mat, 'Local street radiance', 196, {}, true, true);
    this.map = map;
    this.deep = deep;
  }
  getClassName() {
    return 'RiveraProbes';
  }
  getSamplers(list) {
    list.push('riveraProbe');
  }
  getActiveTextures(list) {
    list.push(this.map);
  }
  getUniforms() {
    return { ubo: [{ name: 'probeLight', size: 1, type: 'float' }] };
  }
  bindForSubMesh(buffer, scene) {
    buffer.setTexture('riveraProbe', this.map);
    buffer.updateFloat('probeLight', scene.environmentIntensity);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    const paint = /paint|roof/i.test(this._material.name);
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'var riveraProbeSampler: sampler; var riveraProbe: texture_2d<f32>;',
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef REFLECTION
{
  let offsetXZ: vec2f = fragmentInputs.vPositionW.xz-vec2f(10.,-5.);
  let along: f32 = clamp(dot(offsetXZ,vec2f(23.,-15.))/754.,0.,1.);
  let rangeXZ: f32 = length(offsetXZ-vec2f(23.,-15.)*along);
  let strength: f32 = (1.-smoothstep(22.,47.,rangeXZ))*(1.-smoothstep(8.,26.,fragmentInputs.vPositionW.y));
  if(strength>0.){
    let reflectedRay: vec3f = reflect(-viewDirectionW,normalW);
    let latitude: f32 = clamp(.25+.25*reflectedRay.y/max(.01,length(reflectedRay.xz)),.005,.495);
    let texel: vec2f = vec2f(.5+atan2(reflectedRay.z,reflectedRay.x+.000001)*.15915494,latitude);
    let firstProbe: vec4f = textureSampleLevel(riveraProbe,riveraProbeSampler,texel,0.);
    let nextProbe: vec4f = textureSampleLevel(riveraProbe,riveraProbeSampler,texel+vec2f(0.,.5),0.);
    let reflectedField: vec4f = mix(firstProbe,nextProbe,along);
    let grazing: f32 = 1.-clamp(abs(dot(normalW,viewDirectionW)),0.,1.);
    let probeGain: f32 = uniforms.probeLight*(.24+.58*pow(grazing,4.));
    let influence: f32 = strength*${paint ? '.26' : '.50'};
    finalRadianceScaled = finalRadianceScaled*(1.-influence*reflectedField.a)+influence*reflectedField.rgb*probeGain;
  }
}
${this._material.name === 'window' ? (this.deep ? furnishedLobby : lobby) : this._material.name === 'store' ? arcade : ''}
#endif`,
    };
  }
}
// Resolve the local opening in survey space once per material. A ray
// intersects at most one lobby, even at the two changes of setback.
function lobbyLayer(deep, retail = false) {
  const endpoints = lobbies.map((q) => 'vec4f(' + q.map((v) => v.toFixed(3)).join(',') + ')');
  // On the Solano side the street is toward decreasing t. The pane is
  // 0.088 m in front of the baseline and transmitted rays travel inward.
  const opening = retail
    ? `let chord: vec2f = station - vec2f(125.,11.1);
       let tangentST: vec2f = vec2f(1.,0.);
       let outside: vec2f = vec2f(0.,-1.);
       let span: f32 = 31.;`
    : `let boundsST: vec4f = select(${endpoints[0]},select(${endpoints[1]},${endpoints[2]},station.y>80.),station.y>42.);
       let chord: vec2f = station - boundsST.xy;
       let span: f32 = length(boundsST.zw-boundsST.xy);
       let tangentST: vec2f = (boundsST.zw-boundsST.xy)/span;
       let outside: vec2f = vec2f(-tangentST.y,tangentST.x);`;
  // The cool Rivera curtain wall filters the light behind it. Leave street
  // reflections and the clear shop windows under the Solano canopy alone.
  const filter = retail
    ? ''
    : `
    room*=mix(vec3f(.78,.83,.86),vec3f(.19,.39,.49),skyShare);`;
  return `
{
  let coord: vec2f = (fragmentInputs.vPositionW.xz-vec2f(82.27766,71.87003))*vec2f(1.,-1.);
  let station: vec2f = vec2f(dot(coord,vec2f(-.59271852,.80540968)),dot(coord,vec2f(.80540968,.59271852)));
  ${opening}
  let u: f32 = dot(chord,tangentST);
  let depth: f32 = dot(chord,outside);
  let h: f32 = fragmentInputs.vPositionW.y+.2;
  if(abs(depth-${retail ? '.088' : '.77'})<.055 && u>=0. && u<span && h>=0. && h<=4.91){
    let transmission: vec3f = -viewDirectionW;
    let rayST: vec2f = vec2f(dot(transmission.xz,vec2f(-.59271852,-.80540968)),dot(transmission.xz,vec2f(.80540968,-.59271852)));
    let du: f32 = dot(rayST,tangentST);
    let dz: f32 = max(.08,dot(rayST,-outside));
    let dx: f32 = abs(select(u,span-u,du>0.))/max(.001,abs(du));
    let dy: f32 = abs(select(h,4.9-h,transmission.y>0.))/max(.001,abs(transmission.y));
    let hit: f32 = min(5.2/dz,min(dx,dy));
    let wall: vec2f = vec2f(u,h)+hit*vec2f(du,transmission.y);
    let bay: f32 = abs(fract(wall.x/3.13)-.5);
    let reveal: f32 = (1.-smoothstep(.32,.39,bay))*(1.-smoothstep(2.65,2.75,wall.y));
    let base: vec3f = mix(vec3f(.133,.109,.081),vec3f(.026,.042,.054),reveal);
    var room: vec3f = base*(.45+.55*smoothstep(.05,2.4,wall.y));
    if(dx<=hit){room=vec3f(.105,.084,.062);}
    if(dy<=hit){
      let downlight: f32 = (1.-smoothstep(.24,.31,bay))*(1.-smoothstep(.08,.17,abs(hit*dz-1.85)));
      let ceiling: vec3f = vec3f(.074,.069,.055)+vec3f(.74,.60,.41)*downlight;
      room=select(vec3f(.14,.128,.11)*exp(-.26*hit*dz),ceiling,transmission.y>0.);
    }
    ${retail ? '' : 'let skyShare: f32 = smoothstep(.18,.60,uniforms.probeLight);'}
    ${deep ? colonnade(retail) : ''}
    ${filter}
    let through: f32 = .91*(1.-pow(1.-clamp(dz,.08,1.),4.));
    finalDiffuse=mix(finalDiffuse,room*(.65+.68*uniforms.probeLight),through);
    finalIrradiance*=1.-through;
    finalRadianceScaled*=1.34;
  }
}`;
}

export const lobby = lobbyLayer(false);
// Intersect an intermediate colonnade before the far wall. Keep the light
// wells on the rear plane so the columns can pass in front as the car moves.
function colonnade(retail) {
  // The two interior piers on Rivera sit about a quarter span in from
  // each end (482303326220669). Keep their parallax behind the mullions.
  const axis = retail ? 'abs(fract((faceX+2.35)/4.7)-.5)*4.7' : 'abs(fract(2.*faceX/span)-.5)*span*.5';
  // Daylight spreads across the rear wall of Diamantis. Keep the individual
  // pools of warm light at night and under the covered Solano arcade.
  const wash = retail
    ? 'vec3f(.94,.59,.33)*glow'
    : `mix(vec3f(.94,.59,.33)*glow,vec3f(.94,.46,.36)*(.24*glow+.09),skyShare)`;
  return `
    let recess: f32 = 1.-smoothstep(.035,.065,abs(bay-.355));
    let glow: f32 = exp(-7.*bay*bay-1.7*abs(3.16-wall.y));
    if(hit*dz>5.19){
      // A warm wall wash and low stone plinth behind the cooler outer pane.
      room+=${wash};
      let trimLine: f32 = 1.-smoothstep(.03,.075,abs(wall.y-.89));
      let openingMark: f32 = 1.-smoothstep(.10,.13,abs(bay-.29));
      room += trimLine*vec3f(.22,.17,.12)+openingMark*reveal*vec3f(.048,.064,.072);
      room*=1.-.64*recess;
      if(wall.y<.17){room*=.34;}
    }
    let inner: f32 = 1.68/dz;
    if(inner<hit){
      let faceX: f32 = u+du*inner;
      let faceY: f32 = h+transmission.y*inner;
      let axis: f32 = ${axis};
      if(axis<${retail ? '.31' : '.49'}){
        let flank: f32 = smoothstep(${retail ? '.19,.3' : '.34,.48'},axis);
        room=mix(vec3f(.322,.257,.186),vec3f(.086,.069,.057),flank)*(.35+.65*smoothstep(.04,1.2,faceY));
      }
      if(faceY>3.64){
        let strip: f32=1.-smoothstep(.025,.067,abs(faceY-3.79));
        room=vec3f(.12,.093,.071)+strip*vec3f(1.35,1.02,.66);
      }
    }
`;
}
export const furnishedLobby = lobbyLayer(true);
export const arcade = lobbyLayer(true, true);
