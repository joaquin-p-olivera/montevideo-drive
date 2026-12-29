import { Mesh, PBRMaterial, VertexData } from '@babylonjs/core';
import { cushion } from './primitives.js';

// The existing rotors turn with the rim. Calipers follow the steering
// knuckle and suspension travel, independently of axle spin.
export function brakes(root, taxi) {
  const scene = root.getScene();
  const shape = cushion(0.062, 0.143, 0.045, 0.014);
  const data = new VertexData();
  data.positions = shape.attributes.position.array;
  data.normals = shape.attributes.normal.array;
  data.indices = shape.index.array;
  const base = new Mesh('Brake caliper', scene);
  data.applyToMesh(base);
  const paint = (base.material = new PBRMaterial('Caliper enamel', scene));
  paint.albedoColor.set(...(taxi ? [0.14, 0.13, 0.11] : [0.41, 0.022, 0.009]));
  paint.metallic = 0.45;
  paint.roughness = 0.34;
  base.receiveShadows = true;
  const axles = root
    .getChildren((n) => n.name === 'Axle')
    .map((node, i) => {
      const caliper = i ? base.createInstance('Caliper ' + i) : base;
      caliper.parent = root;
      return { caliper, node };
    });
  return () => {
    for (const { caliper, node } of axles) {
      const { x, y, z } = node.position;
      const a = node.rotation.y;
      const offset = -Math.sign(z * x) * (taxi ? 0.113 : 0.137);
      caliper.rotation.y = a;
      caliper.position.set(
        x + offset * Math.cos(a) + 0.058 * Math.sin(a),
        y + 0.018,
        z - offset * Math.sin(a) + 0.058 * Math.cos(a)
      );
    }
  };
}
