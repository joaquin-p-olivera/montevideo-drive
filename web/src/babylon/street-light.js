import { installProbes } from './rivera-probes.js';
import { CityMaterial } from './city-material.js';
import { RawTexture, Texture } from '@babylonjs/core';
import { columns, side, stamp } from './reflectors.js';

function field(scene, bytes, width, height) {
  const tex = RawTexture.CreateRGBATexture(
    bytes,
    width,
    height,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE
  );
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.gammaSpace = false;
  return tex;
}

export function streetLight(scene, pilot) {
  const { ground, crowns } = pilot;
  const bytes = new Uint8Array(side * side * 4);
  const packed = columns(ground, crowns, pilot.city.reflectance);
  if (pilot.riveraDetail && pilot.film?.glass) installProbes(scene, ground, packed, pilot.deepFronts);
  const local = {
    district: field(scene, packed, ground.nx, ground.ny),
    traffic: field(scene, bytes, side, side),
    ground,
    filter: pilot.streetStudy,
    glass: pilot.film?.glass,
    left: 0,
    top: 0,
    updates: 0,
  };
  pilot.city.reflectance = null;
  const fleet = scene.meshes.filter((m) => m.metadata?.reflectionBatch);
  const player = scene.getTransformNodeByName('Player');
  const paint = player
    .getChildMeshes()
    .find((m) => ['GT paint', 'car-paint', 'C-Elysée Paint'].includes(m.name))?.material.albedoColor;
  let next = -Infinity;
  scene.onBeforeRenderObservable.add(() => {
    const { x, z } = scene.activeCamera.position;
    const now = performance.now();
    if (now < next && Math.abs(x - local.left - 32) < 36 && Math.abs(z - local.top - 32) < 36) return;
    next = now + 100;
    local.left = Math.floor(x) - side / 4;
    local.top = Math.floor(z) - side / 4;
    bytes.fill(0);
    for (const mesh of fleet) {
      if (!mesh.isEnabled()) continue;
      const { matrix, tint } = mesh.metadata.reflectionBatch;
      for (let i = 0; i < mesh.thinInstanceCount; i++) {
        const k = i * 16,
          j = i * 4;
        stamp(
          bytes,
          local.left,
          local.top,
          matrix[k + 12],
          matrix[k + 14],
          matrix[k + 13],
          matrix[k],
          matrix[k + 2],
          tint[j],
          tint[j + 1],
          tint[j + 2]
        );
      }
    }
    const car = pilot.drive.state();
    if (paint && player.isEnabled())
      stamp(
        bytes,
        local.left,
        local.top,
        player.position.x,
        player.position.z,
        player.position.y,
        Math.cos(car.heading),
        -Math.sin(car.heading),
        paint.r,
        paint.g,
        paint.b
      );
    local.traffic.update(bytes);
    local.updates++;
  });
  for (const material of scene.materials) {
    const name = material.name;
    // Use the same surveyed street and traffic buffers as the player car.
    if (material.metadata?.busGlazing) new StreetLight(material, local, 0.84);
    if (
      local.filter &&
      ['GT glass', 'npc-glass', 'car-glass', 'shop-glass', 'window', 'residential-pane'].includes(name)
    ) {
      material.forceIrradianceInFragment = true;
      material.enableSpecularAntiAliasing = true;
      material.roughness = Math.max(material.roughness, name === 'shop-glass' ? 0.155 : 0.205);
    }
    if (
      [
        'window',
        'residential-pane',
        'warm-room',
        'cool-room',
        'shop-glass',
        'store',
        'balcony-rail',
        'More Buceo panels',
        'shelter-pane',
      ].includes(name)
    )
      new StreetLight(material, local, 1);
    if (['GT glass', 'GT roof', 'GT paint', 'C-Elysée Glass', 'C-Elysée Paint'].includes(name))
      new StreetLight(material, local, /paint$/i.test(name) ? 0.55 : 0.94, true);
    else if (['npc-glass', 'car-glass', 'car-paint'].includes(name))
      new StreetLight(material, local, name.endsWith('paint') ? 0.61 : 0.9);
  }
  return local;
}

// Trace only the low-frequency part of the environment term. Keep the
// original PBR highlights, clear coat, sky on misses and interior emission.
class StreetLight extends CityMaterial {
  constructor(mat, local, weight, coach = false) {
    super(mat, 'Street light field', 185, {}, true, true);
    this.local = local;
    this.weight = weight;
    this.coach = coach;
  }
  getClassName() {
    return 'BuceoStreetLight';
  }
  getSamplers(list) {
    list.push('streetField', 'streetFleet');
  }
  getActiveTextures(list) {
    list.push(this.local.district, this.local.traffic);
  }
  getUniforms() {
    return {
      ubo: [
        { name: 'streetGrid', size: 4, type: 'vec4' },
        { name: 'streetOrigin', size: 4, type: 'vec4' },
      ],
    };
  }
  bindForSubMesh(buffer, scene) {
    const { district, traffic, ground, left, top } = this.local;
    buffer.updateFloat4(
      'streetGrid',
      ground.w / 2 - 116,
      ground.h / 2 - 188,
      1 / (ground.cell * ground.nx),
      1 / (ground.cell * ground.ny)
    );
    buffer.updateFloat4('streetOrigin', left, top, scene.environmentIntensity, this.weight);
    buffer.setTexture('streetField', district);
    buffer.setTexture('streetFleet', traffic);
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        var streetFieldSampler: sampler;
        var streetField: texture_2d<f32>;
        var streetFleetSampler: sampler;
        var streetFleet: texture_2d<f32>;
      `,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
        #ifdef REFLECTION
        let streetP: vec3f = fragmentInputs.vPositionW;
        let streetRange: f32 = length(scene.vEyePosition.xyz - streetP);
        if (streetRange < 52.) {
          let dir: vec3f = reflect(-viewDirectionW,normalW);
          let fresnel: f32 = 1. - clamp(abs(dot(normalW,viewDirectionW)),0.,1.);

          let origin: vec4f = uniforms.streetOrigin;
          let grid: vec4f = uniforms.streetGrid;
          ${
            this.coach
              ? `
          // Keep the sky gradient above the roofline. The lower hemisphere
          // is occluded by the body and the road rather than another sky.
          let pane: f32 = smoothstep(.6,.9,origin.w);
          let skyline: f32 = smoothstep(-.08,.24,dir.y);
          let horizon: vec3f = mix(vec3f(.046,.041,.037),vec3f(.23,.365,.54),skyline);
          let fresnelGain: f32 = .065+.23*pane+.35*pow(fresnel,4.);
          finalRadianceScaled = finalRadianceScaled*(.60+.31*skyline)+horizon*origin.z*fresnelGain;
          `
              : ''
          }
          for (var stepIndex: i32 = 0; stepIndex < 14; stepIndex++) {
            let t: f32 = f32(stepIndex);
            let distanceM: f32 = 2.4 + t * (1.18 + .148 * t);
            let point: vec3f = streetP + distanceM * dir;
            let uv: vec2f = (point.xz + grid.xy) * grid.zw;
            if (any(uv < vec2f(0.)) || any(uv >= vec2f(1.))) {break;}
            let cell: vec4f = textureSampleLevel(streetField,streetFieldSampler,uv,0.) * 255.;
            let h: f32 = point.y + 15.;
            let lift: f32 = h - cell.g;
            var bounce: vec3f = vec3f(0.);
            if (h < cell.r && cell.r > cell.g && lift > 0.) {
              bounce = vec3f(.41,.395,.36);
              if (cell.a >= 127.5) {
                let packed: vec2f = round(cell.ba);
                let band: f32 = floor((packed.y-128.)/16.);
                let rg: f32 = floor(packed.x/16.);
                let tint: vec3f = vec3f(rg,packed.x-rg*16.,packed.y-128.-16.*band)/15.;
                bounce = vec3f(.04) + .87*tint*tint;
                if (band > 0.) {
                  let seam: f32 = abs(fract(lift/(2.+.25*band))-.5);
                  let glazing: f32 = (1.-smoothstep(.20,.39,seam))*(1.-smoothstep(${this.local?.glass ? '9.,28.' : '16.,40.'},distanceM));
                  bounce = mix(bounce,vec3f(.056,.097,.14),.58*glazing);
                }
              }
            } else if (cell.a < 127.5 && cell.a > 0. && h > cell.b && h < cell.a) {
              bounce = vec3f(.06,.126,.044);
            } else if (lift < .05) {
              bounce = vec3f(.106,.101,.095);
            } else if (lift < 2.3 && distanceM < 28.) {
              let carUV: vec2f = (point.xz-origin.xy)/64.;
              if (all(carUV >= vec2f(0.)) && all(carUV < vec2f(1.))) {
                let car: vec4f = textureSampleLevel(streetFleet,streetFleetSampler,carUV,0.);
                if (car.a > 0. && h < car.a*63.75) {
                  bounce = mix(car.rgb,vec3f(.049,.071,.086),smoothstep(.8,1.14,lift))+vec3f(.012);
                }
              }
            }
            if (bounce.g > 0.) {
              ${
                this.coach
                  ? `
              if(h<cell.r && lift>0. && cell.r>cell.g){
                let floorY: f32 = fract(lift/3.06);
                let bay: f32 = fract((point.x*.84+point.z*.54)/2.85);
                let windowMask: f32 = smoothstep(.1,.22,floorY)*(1.-smoothstep(.71,.85,floorY))*smoothstep(.04,.15,bay);
                bounce = mix(bounce,vec3f(.033,.055,.085),windowMask*.78);
              }
              `
                  : ''
              }
              let fade: f32 = (1.-smoothstep(24.,52.,streetRange))*(1.-smoothstep(23.,42.,distanceM));
              // Preserve sky and paint at grazing angles. Dark glazing
              // reflects more of the opposite street than painted metal.
              ${
                this.local?.glass
                  ? `
              // Low-pass the vertical window bands as their projected
              // spacing shrinks. Use Schlick's grazing term for facing panes.
              let glazingWeight: f32 =smoothstep(.65,.9,origin.w);
              let gain: f32 =mix(.15,.285,glazingWeight)+.49*pow(fresnel,5.);
              let reflectionWeight: f32 =fade*origin.w*(.97-.59*pow(fresnel,4.));
              `
                  : `
              let gain: f32 = .19 + .53*fresnel*fresnel;
              let reflectionWeight: f32 =fade*origin.w*(.92-.47*fresnel*fresnel);
              `
              }
              ${
                this.local?.filter
                  ? `
              // The packed material IDs require nearest sampling. Taper
              // hits at roof lines and treetops instead of interpolating
              // unrelated floors or the bytes of two different colours.
              let buildingRay: f32 =select(0.,1.,h<cell.r && lift>0. && cell.r>cell.g);
              let leafRay: f32 =select(0.,1.,cell.a<127.5 && h>cell.b && h<cell.a);
              let clearance: f32 =mix(mix(2.,min(h-cell.b,cell.a-h),leafRay),cell.r-h,buildingRay);
              let feather: f32 =smoothstep(0.,.64+.061*distanceM,clearance);
              // Above the local horizon, hand off to the filtered HDR
              // sky early. A coarse roof cell would cover half a windshield.
              let confidence: f32 =feather*(1.-smoothstep(.08,.56,dir.y))*${this.local?.glass ? '.92' : '.78'};
              finalRadianceScaled=mix(finalRadianceScaled,bounce*origin.z*gain,reflectionWeight*confidence);
              `
                  : 'finalRadianceScaled = mix(finalRadianceScaled,bounce*origin.z*gain,reflectionWeight);'
              }
              break;
            }
          }
        }
        #endif
      `,
    };
  }
}
