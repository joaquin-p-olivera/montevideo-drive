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
];

// Optical centres on the two GT meshes. The coach overrides these in world space.
export function taxiLight(shell, materials, gt = false, concept = false) {
  const front = concept ? [1.97, 0.54, 0.5] : [2.115, 0.59, 0.67];
  const rear = concept ? [-1.826, 0.73, 0.55] : [-2.19, 0.78, 0.635];
  const state = {
    points: corners.map(([, x, y, z]) => {
      const [u, h, w] = x > 0 ? front : rear;
      const local = gt ? new Vector3(u, h, w * Math.sign(z)) : new Vector3(x, y, z);
      return { local, world: Vector3.Zero(), amber: 0 };
    }),
    forward: Vector3.Zero(),
    red: 0,
    beam: 0,
    high: 0,
  };
  for (const mat of shell?.getScene().materials ?? []) {
    if (/^npc-(paint|glass|trim)$/.test(mat.name)) new TaxiLight(mat, state);
  }
  for (const kind of receivers) {
    const mat = materials.get(kind);
    if (mat) new TaxiLight(mat, state);
  }
  return (player, power, night, bus) => {
    state.lamps = bus ? undefined : player.damage?.lamps;
    state.wheels = !!shell && !bus && player.contacts !== 0;
    state.beam = bus ? power * (0.52 + 0.48 * night) : 0;
    state.high = bus && player.lights === 'alta' ? 1 : 0;
    if (bus) {
      const { heading, pitch, flashing, filament, braking } = player;
      const c = Math.cos(heading),
        s = Math.sin(heading);
      state.forward.set(c, pitch, -s).normalize();
      state.red = (braking ? 1.55 : power * 0.23) * (0.55 + 0.35 * night);
      for (const point of state.points) {
        const front = point.local.x > 0,
          side = Math.sign(point.local.z);
        const x = front ? 5.84 : -5.91,
          z = (player.electric ? (front ? 1.034 : 0.88) : 1.11) * side;
        point.world.set(
          bus.x + 116 + c * x + s * z,
          bus.y - 15 + pitch * x + (player.electric ? (front ? 0.69 : 1.165) : front ? 1.14 : 1.46),
          bus.z + 188 - s * x + c * z
        );
        point.amber = flashing === 2 || flashing === -side ? filament * (1.35 + 0.8 * night) : 0;
      }
      return state;
    }
    if (!shell) {
      state.red = 0;
      for (const point of state.points) point.amber = 0;
      return state;
    }
    state.beam = power * (0.19 + 0.34 * night);
    state.high = Number(player.lights === 'alta');
    const matrix = shell.computeWorldMatrix(true);
    Vector3.TransformNormalToRef(Vector3.RightReadOnly, matrix, state.forward);
    const flash = player.flashing;
    state.red = (player.braking ? 1.25 : power * 0.16) * (0.38 + 0.24 * night);
    for (const [i, point] of state.points.entries()) {
      Vector3.TransformCoordinatesToRef(point.local, matrix, point.world);
      const active = flash === 2 || flash === -Math.sign(point.local.z);
      point.amber = active && state.lamps?.[i] !== 0 ? (player.filament ?? 1) * (0.45 + 0.24 * night) : 0;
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
      ubo: ['coachBeam', 'taxiAxis', 'liveBulbs', ...corners.map(([name]) => name)].map((name) => ({
        name,
        size: 4,
        type: 'vec4',
      })),
    };
  }
  bindForSubMesh(buffer) {
    const { forward, red, points } = this.state;
    buffer.updateFloat4('coachBeam', this.state.beam, this.state.high, Number(this.state.wheels), 0);
    const live = this.state.lamps;
    buffer.updateFloat4('liveBulbs', live?.[0] ?? 1, live?.[1] ?? 1, live?.[2] ?? 1, live?.[3] ?? 1);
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
      // Wide, dipped fan plus a narrower long-range core. Project onto
      // material fragments in the current chassis frame, including slopes.
      if(uniforms.coachBeam.x>0.){
        let axisBus: vec3f = uniforms.taxiAxis.xyz;
        let pathBus: vec3f = fragmentInputs.vPositionW-(uniforms.taxiFL.xyz+uniforms.taxiFR.xyz)*.5+vec3f(0.,.16,0.);
        let depthBus: f32 = dot(pathBus,axisBus);
        if(depthBus>0. && depthBus<65.){
          let sideBus: f32 = dot(pathBus.xz,vec2f(-axisBus.z,axisBus.x));
          let verticalBus: f32 = pathBus.y-axisBus.y*depthBus;
          let coneBus: f32 = abs(abs(sideBus)-.83);
          let beamCore: f32 = 1.-smoothstep(.24,1.25,coneBus/(.34+depthBus*.081));
          let lowBus: f32 = (1.-smoothstep(.7,1.35,coneBus/(.58+depthBus*.235)))*(1.-smoothstep(-.44,.22,verticalBus+.036*depthBus))*(1.-smoothstep(11.,30.,depthBus));
          let highBus: f32 = (1.-smoothstep(.27,1.,coneBus/(.74+depthBus*.14)))*(1.-smoothstep(.25,1.55,verticalBus+.012*depthBus))*(1.-smoothstep(28.,64.,depthBus));
          let sourceBus: vec3f = -pathBus/max(length(pathBus),.001);
          let incidenceBus: f32 = clamp(dot(normalW,sourceBus)*min(18.,1.+depthBus),0.,1.);
          let liveBeam: f32 = mix(uniforms.liveBulbs.x,uniforms.liveBulbs.y,smoothstep(-.4,.4,sideBus));
          let fluxBus: f32 = liveBeam*(lowBus*(1.06+.61*beamCore)+uniforms.coachBeam.y*highBus*(1.28+.58*beamCore))*incidenceBus*uniforms.coachBeam.x*smoothstep(.35,3.5,depthBus)*smoothstep(-3.2,-1.55,verticalBus);
          finalDiffuse+=vec3f(1.,.88,.65)*surfaceAlbedo*fluxBus;
          #ifdef REFLECTION
          let lobeBeam: f32 = max(0.,dot(reflect(-sourceBus,normalW),viewDirectionW));
          let slickBeam: f32 = 1.-smoothstep(.18,.64,roughness);
          finalRadianceScaled+=vec3f(1.,.89,.72)*fluxBus*slickBeam*.42*pow(lobeBeam,13.);
          #endif
        }
      }
      let taxiOffset: vec3f = fragmentInputs.vPositionW - (uniforms.taxiFL.xyz+uniforms.taxiRR.xyz)*.5;
      if(dot(taxiOffset,taxiOffset)<10. && abs(normalW.y)>.78 && uniforms.coachBeam.z>.5){
        let foreCar: f32 = dot(taxiOffset,uniforms.taxiAxis.xyz);
        let acrossCar: f32 = dot(taxiOffset.xz,vec2f(-uniforms.taxiAxis.z,uniforms.taxiAxis.x));
        let wheelAO: vec2f = (abs(vec2f(foreCar,acrossCar))-vec2f(1.31,.76))*vec2f(2.7,5.4);
        let tyreAO: f32 = 1.-smoothstep(.08,1.9,length(wheelAO));
        let floorAO: f32 = 1.-smoothstep(.79,1.38,length(vec2f(foreCar*.45,acrossCar*.93)));
        finalDiffuse*=1.-.56*tyreAO-.29*floorAO;
      }
      if(dot(taxiOffset,taxiOffset)<100. && uniforms.taxiAxis.w+uniforms.taxiFL.w+uniforms.taxiFR.w>0.){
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
            let energy: vec3f = vec3f(3.2,1.02,.045)*bulb.w*sideBeam${x < 0 ? `+vec3f(1.65,.035,.008)*uniforms.taxiAxis.w*uniforms.liveBulbs.${z < 0 ? 'z' : 'w'}*smoothstep(.02,.77,along)` : ''};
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
