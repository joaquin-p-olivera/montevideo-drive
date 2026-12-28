import { Vector3 } from '@babylonjs/core';
import { CityMaterial } from './city-material.js';

// C-Elysée lamp centres in the sprung body's local frame. The amber rear
// chamber sits in the same housing as the red position and brake lamps.
const corners = [
  ['taxiFL', 1.69, 0.75, -0.77],
  ['taxiFR', 1.69, 0.75, 0.77],
  ['taxiRL', -2.105, 0.81, -0.605],
  ['taxiRR', -2.105, 0.81, 0.605],
];
const receivers = [
  'road',
  'road_concrete',
  'mark',
  'curb',
  'sidewalk',
  'ground',
  'retail-paving',
  'wall',
  'plinth',
  'columns',
  'metal',
  'metal-rail',
];

export function taxiLight(shell, materials) {
  const state = {
    points: corners.map(([, x, y, z]) => ({ local: new Vector3(x, y, z), world: Vector3.Zero(), amber: 0 })),
    forward: Vector3.Zero(),
    red: 0,
  };
  for (const kind of receivers) {
    const mat = materials.get(kind);
    if (mat) new TaxiLight(mat, state);
  }
  return (player, power, night) => {
    const matrix = shell.computeWorldMatrix(true);
    Vector3.TransformNormalToRef(Vector3.RightReadOnly, matrix, state.forward);
    const flash = player.flashing;
    state.red = (player.braking ? 1.25 : power * 0.16) * (0.38 + 0.24 * night);
    for (const point of state.points) {
      Vector3.TransformCoordinatesToRef(point.local, matrix, point.world);
      const active = flash === 2 || flash === -Math.sign(point.local.z);
      point.amber = active ? (player.filament ?? 1) * (0.45 + 0.24 * night) : 0;
    }
    return state;
  };
}

// Add local irradiance before tone mapping. This avoids allocating four
// extra shadow maps or exceeding the scene's four-light material limit.
class TaxiLight extends CityMaterial {
  constructor(material, state) {
    super(material, 'Taxi lamps', 198, {}, true, true);
    this.state = state;
  }
  getClassName() {
    return 'TaxiLight';
  }
  getUniforms() {
    return {
      ubo: ['taxiAxis', ...corners.map(([name]) => name)].map((name) => ({ name, size: 4, type: 'vec4' })),
    };
  }
  bindForSubMesh(buffer) {
    const { forward, red, points } = this.state;
    buffer.updateFloat4('taxiAxis', forward.x, forward.y, forward.z, red);
    for (let i = 0; i < points.length; i++) {
      const { world, amber } = points[i];
      buffer.updateFloat4(corners[i][0], world.x, world.y, world.z, amber);
    }
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
    {
      let taxiOffset: vec3f = fragmentInputs.vPositionW - (uniforms.taxiFL.xyz+uniforms.taxiRR.xyz)*.5;
      if(dot(taxiOffset,taxiOffset)<36. && uniforms.taxiAxis.w+uniforms.taxiFL.w+uniforms.taxiFR.w>0.){
        let taxiWet: f32 = 1.-smoothstep(.16,.65,roughness);
        ${corners
          .map(
            ([name, x, , z]) => `{
          let bulb: vec4f = uniforms.${name};
          let ray: vec3f = bulb.xyz-fragmentInputs.vPositionW;
          let d2: f32 = dot(ray,ray);
          if(d2<12.25){
            let Ltaxi: vec3f = ray/sqrt(max(.001,d2));
            let along: f32 = dot(Ltaxi,uniforms.taxiAxis.xyz)*${x > 0 ? '-1.' : '1.'};
            let across: f32 = dot(Ltaxi.xz,vec2f(-uniforms.taxiAxis.z,uniforms.taxiAxis.x))*${z > 0 ? '-1.' : '1.'};
            let sideBeam: f32 = smoothstep(-.12,.70,along*.83+across*.56)*smoothstep(-.44,.06,along);
            let energy: vec3f = vec3f(3.2,1.02,.045)*bulb.w*sideBeam${x < 0 ? '+vec3f(1.65,.035,.008)*uniforms.taxiAxis.w*smoothstep(.02,.77,along)' : ''};
            let incidence: f32 = max(0.,dot(normalW,Ltaxi));
            let halfRay: vec3f = Ltaxi+viewDirectionW;
            let peak: f32 = clamp(dot(normalW,halfRay)/sqrt(max(.001,dot(halfRay,halfRay))),0.,1.);
            let spread: f32 = 1.+(1.-peak)*mix(16.,66.,taxiWet);
            let decay: f32 = (1.-smoothstep(3.,12.25,d2))/(.32+d2);
            finalDiffuse+=energy*decay*incidence*surfaceAlbedo;
            #ifdef REFLECTION
            finalRadianceScaled+=energy*decay*incidence*(.09+.54*taxiWet)/(spread*spread);
            #endif
          }
        }`
          )
          .join('\n')}
      }
    }
    `,
    };
  }
}
