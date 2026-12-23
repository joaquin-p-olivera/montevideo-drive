import { Ray } from '@babylonjs/core/Culling/ray.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
export class MeshRay {
  constructor(p, d) {
    if (p) this.set(p, d);
  }
  set(p, d) {
    this.ray = new Ray(new Vector3(...p), new Vector3(...d));
    return this;
  }
  intersectObjects(list) {
    return list.flatMap((o) => this.intersectObject(o)).sort((a, b) => a.distance - b.distance);
  }
  intersectObject(object) {
    const mesh = object.geometry,
      p = mesh.attributes.position,
      a = Vector3.Zero(),
      b = Vector3.Zero(),
      c = Vector3.Zero();
    function point(v, i) {
      const j = mesh.index ? mesh.index.array[i] : i;
      v.set(p.getX(j), p.getY(j), p.getZ(j));
      Vector3.TransformCoordinatesToRef(v, object.matrixWorld.native, v);
    }
    const hits = [];
    for (let i = 0; i < (mesh.index?.count ?? p.count); i += 3) {
      point(a, i);
      point(b, i + 1);
      point(c, i + 2);
      const hit = this.ray.intersectsTriangle(a, b, c);
      if (hit && hit.distance >= 0) hits.push({ object, distance: hit.distance });
    }
    return hits;
  }
}
