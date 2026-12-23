import { CityMaterial } from './city-material.js';

// A short list of actual surveyed lamp heads. The fifth defines a continuous
// fade for the fourth, so exchanging ranks does not flash on a wet street.
export function nearestLights(heads, x, z) {
  const nearby = [];
  for (const [east, north, base] of heads) {
    const dx = east + 116 - x,
      dz = 188 - north - z;
    const distance2 = dx * dx + dz * dz;
    if (distance2 >= (nearby[4]?.distance2 ?? 54 * 54)) continue;
    const distance = Math.sqrt(distance2);
    const at = nearby.findIndex((l) => l.distance > distance);
    nearby.splice(at < 0 ? nearby.length : at, 0, {
      x: east + 116,
      y: base + 8.29 - 15,
      z: 188 - north,
      distance2,
      distance,
    });
    if (nearby.length > 5) nearby.pop();
  }
  const edge = nearby[4]?.distance ?? 54;
  return nearby.slice(0, 4).map((l) => ({ ...l, weight: Math.min(1, (edge - l.distance) / 9) }));
}

const slots = ['wetLamp0', 'wetLamp1', 'wetLamp2', 'wetLamp3'];

export class LampReflections extends CityMaterial {
  constructor(material, state) {
    super(material, 'Wet street luminaires', 195, {}, true, true);
    this.state = state;
  }
  getClassName() {
    return 'BuceoLampReflections';
  }
  getUniforms() {
    return { ubo: slots.map((name) => ({ name, size: 4, type: 'vec4' })) };
  }
  bindForSubMesh(buffer) {
    const { lights, level } = this.state;
    for (let i = 0; i < slots.length; i++) {
      const light = lights[i];
      buffer.updateFloat4(
        slots[i],
        light?.x ?? 0,
        light?.y ?? 0,
        light?.z ?? 0,
        light ? level * light.weight : 0
      );
    }
  }
  chunks(stage) {
    if (stage !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
      #ifdef REFLECTION
      if (uniforms.wetLamp0.w > .0) {
        let streetPos: vec3f = fragmentInputs.vPositionW;
        let wetFilm: f32 = 1.-smoothstep(.18,.73,roughness);
        var energy: f32 = 0.;
        // A rough film stretches the lamp into a broken vertical streak.
        // The world normal carries the aggregate. Bound the peak at grazing incidence.
        ${slots
          .map(
            (name) => `{
          let emitter: vec4f = uniforms.${name};
          let toHead: vec3f = emitter.xyz-streetPos;
          let range2: f32 = max(1.,dot(toHead,toHead));
          let halfway: vec3f = toHead/sqrt(range2)+viewDirectionW;
          let lobe: f32 = clamp(dot(normalW,halfway)/sqrt(max(.0001,dot(halfway,halfway))),0.,1.);
          let width: f32 = 1.+(1.-lobe)*mix(19.,110.,wetFilm);
          energy+=emitter.w*min(1.,94./range2)/(width*width);
        }`
          )
          .join('')}
        finalRadianceScaled+=vec3f(1.,.72,.39)*energy*(.21+1.23*wetFilm);
      }
      #endif
      `,
    };
  }
}
