/* global URL, console */
import { Vector3 } from '../../web/node_modules/@babylonjs/core/Maths/math.vector.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAR_TYPES } from '../../web/src/carmodels.js';
import { vehicleBody } from '../../web/src/vehicle-contact.mjs';
import { hubPose, radius as bend } from './motion.mjs';

const car = CAR_TYPES.sedan;
const sedan = vehicleBody(0, 0, 0);
const legacy = vehicleBody(0, 0, 0, 'taxi');
const track = (car.W / 2) * (1 - 0.105 * (car.wb / car.L) ** 10) - 0.132;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);
const glazing = new Map();
for (const type of ['civil', 'taxi'])
  for (let lod = 0; lod < 3; lod++) {
    const file = type + '-' + lod + '.glb';
    const bytes = readFileSync(new URL(file, import.meta.url));
    const end = 20 + bytes.readUInt32LE(12);
    const doc = JSON.parse(bytes.subarray(20, end).toString());
    let half = 0,
      width = 0,
      turnWidth = 0,
      tightWidth = 0,
      lockWidth = 0,
      height = 0,
      triangles = 0;
    assert(doc.asset.copyright.includes('365c36efd01f4ab094a61484de40b4a7'));
    assert(doc.asset.copyright.includes('creativecommons.org/licenses/by/4.0/'));
    const hubs = doc.nodes
      .filter((node) => /^(Front|Rear)/.test(node.name))
      .map((node) => ({
        center: Vector3.FromArray(node.translation),
        radius: 0,
        clearance: Infinity,
      }));
    const names = new Set(doc.nodes.map((n) => n.name));
    for (const name of [
      'FrontLeft',
      'FrontRight',
      'RearLeft',
      'RearRight',
      'Paint',
      'Lights',
      'Glass',
      'Cabin',
    ])
      assert(names.has(name));
    const fleet = type !== 'civil';
    assert.equal(names.has('Dispatch'), fleet);
    assert.equal(doc.images.length, 1);
    for (const node of doc.nodes) {
      const [x, y, z] = node.translation;
      const mesh = doc.meshes[node.mesh].primitives[0];
      triangles += doc.accessors[mesh.indices].count / 3;
      const points = doc.accessors[mesh.attributes.POSITION];
      const view = doc.bufferViews[points.bufferView];
      if (node.name === 'Glass') {
        // Keep both glass edges within 2 cm of the near mesh across LOD changes.
        if (lod === 0) glazing.set(type, [x + points.min[0], x + points.max[0]]);
        const [rear, front] = glazing.get(type);
        assert(Math.abs(x + points.min[0] - rear) < 0.02, file + ' rear window');
        assert(Math.abs(x + points.max[0] - front) < 0.02, file + ' windshield');
      }
      if (node.name === 'Lights' || node.name === 'Tail') {
        // Both lamps must extend around the corners on all three meshes.
        assert(points.max[2] > track && points.min[2] < -track);
        close(points.max[2], -points.min[2]);
        assert(node.name === 'Lights' ? points.min[0] > car.wb / 2 : points.max[0] < -car.wb / 2);
      }
      const lamp = ['Lights', 'Tail', 'Dispatch'].includes(node.name);
      if (lamp || (fleet && lod < 2 && /^(Front|Rear)/.test(node.name))) {
        const material = doc.materials[mesh.material];
        assert.equal(material.pbrMetallicRoughness.baseColorTexture.index, 0);
        const uv = doc.accessors[mesh.attributes.TEXCOORD_0];
        assert.equal(uv.count, points.count);
        const values = doc.bufferViews[uv.bufferView];
        const start = end + 8 + values.byteOffset;
        for (let i = 0; i < uv.count * 2; i++) {
          const value = bytes.readFloatLE(start + 4 * i);
          assert(value >= 0 && value <= 1, file + ' ' + node.name + ' UV outside atlas');
        }
      }
      if (lamp) {
        const material = doc.materials[mesh.material];
        assert.equal(material.emissiveTexture.index, material.pbrMetallicRoughness.baseColorTexture.index);
      }
      if (node.name === 'Dispatch') {
        // Near and middle have both the roof lamp and the dashboard indicator.
        assert.equal(points.min[1] < 1.1, lod < 2);
        assert(points.max[1] > car.H);
      }
      const wheel = /^(Front|Rear)/.test(node.name);
      // Bound every phase of wheel rotation by the hub-centred sphere.
      // Measure to triangle interiors, including the backs of the wheel wells.
      const verts = [];
      let radius = 0;
      if (wheel) {
        close(x, node.name.startsWith('Front') ? car.wb / 2 : -car.wb / 2);
        close(z, node.name.endsWith('Left') ? -track : track);
        close(y, car.r);
        // Compare the hub velocity in chassis space against tread velocity at ground.
        for (const speed of [-3, 3]) {
          const { steer, roll } = hubPose(x, z, speed);
          const yaw = speed / bend;
          close(speed - yaw * z, car.r * roll * Math.cos(steer));
          close(yaw * (x + car.wb / 2), car.r * roll * Math.sin(steer));
        }
      }
      for (let i = 0; i < points.count; i++) {
        const offset = end + 8 + view.byteOffset + 12 * i;
        const a = bytes.readFloatLE(offset),
          b = bytes.readFloatLE(offset + 4),
          c = bytes.readFloatLE(offset + 8);
        verts.push(new Vector3(a + x, b + y, c + z));
        half = Math.max(half, Math.abs(x + a));
        width = Math.max(width, Math.abs(z + c));
        height = Math.max(height, y + b);
        assert(y + b >= -1e-6);
        if (wheel) {
          const r = Math.hypot(a, b);
          radius = Math.max(radius, r);
          if (x > 0) {
            // All steering and roll angles preserve the 3D hub distance.
            // The inscribed polygon bound uses the coarsest arch chord
            // of the concentric wheel liner in elysee.py.
            const segments = [16, 10, 6][lod];
            const clearance = 0.361 * Math.cos(Math.PI / (2 * segments));
            assert(Math.hypot(r, c) < clearance);
            for (const lock of [-0.43, 0.43]) {
              lockWidth = Math.max(
                lockWidth,
                Math.abs(z + c * Math.cos(lock)) + r * Math.abs(Math.sin(lock))
              );
            }
          }
          const { steer } = hubPose(x, z, 1);
          const tight = hubPose(x, z, 1, 7).steer;
          tightWidth = Math.max(tightWidth, Math.abs(z + c * Math.cos(tight)) + r * Math.sin(tight));
          turnWidth = Math.max(turnWidth, Math.abs(z + c * Math.cos(steer)) + r * Math.sin(steer));
        }
      }
      if (wheel) {
        close(radius, car.r);
        const hub = hubs.find((h) => h.center.equalsToFloats(x, y, z));
        for (const point of verts) hub.radius = Math.max(hub.radius, Vector3.Distance(hub.center, point));
      } else {
        const indices = doc.accessors[mesh.indices];
        assert.equal(indices.componentType, 5123);
        const start = end + 8 + doc.bufferViews[indices.bufferView].byteOffset;
        const vertex = (i) => verts[bytes.readUInt16LE(start + 2 * i)];
        const closest = new Vector3();
        for (let i = 0; i < indices.count; i += 3) {
          const a = vertex(i),
            b = vertex(i + 1),
            c = vertex(i + 2);
          for (const hub of hubs) {
            const dist = Vector3.ProjectOnTriangleToRef(hub.center, a, b, c, closest);
            hub.clearance = Math.min(hub.clearance, dist);
          }
        }
      }
    }
    const gap = Math.min(...hubs.map((h) => h.clearance - h.radius));
    assert(gap > 0, file + ' wheel clearance ' + gap);
    // Static portal envelope agreed with TA (M-208).
    assert(height <= 1.64);
    assert(half <= sedan.half && width <= sedan.width && turnWidth <= sedan.width);
    assert(triangles <= [25000, 8000, 2000][lod]);
    console.log(file, {
      triangles,
      gap,
      half,
      width,
      height,
      turnWidth,
      tightWidth,
      lockWidth,
      legacyOverhang: half - legacy.half,
    });
  }
