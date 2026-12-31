import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../../../art/characters/', import.meta.url));
// Front and back copies of a strand must follow one continuous scalp
// normal field. Below the ears transition to a vertical cylinder for long hair.
function groom(doc, bin) {
  const hair = doc.meshes[0].primitives[1];
  if (!hair) return;
  const vector = (id) => {
    const a = doc.accessors[id];
    const v = doc.bufferViews[a.bufferView];
    if (a.type !== 'VEC3' || a.componentType !== 5126 || (v.byteStride && v.byteStride !== 12))
      throw Error('Expected packed hair vectors');
    return new Float32Array(bin.buffer, bin.byteOffset + v.byteOffset + (a.byteOffset ?? 0), 3 * a.count);
  };
  const pos = vector(hair.attributes.POSITION);
  const normals = vector(hair.attributes.NORMAL);
  const crown = doc.accessors[hair.attributes.POSITION].max[1];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] * 1.15,
      y = Math.max(-0.018, pos[i + 1] - crown + 0.132) * 0.82,
      z = pos[i + 2] - 0.006;
    const length = Math.hypot(x, y, z) || 1;
    normals[i] = x / length;
    normals[i + 1] = y / length;
    normals[i + 2] = z / length;
  }
}

// The pack follows Spine2 just like the medium outfit. Coordinates
// are in the GLB bind frame, with the pocket included in the rear contour.
function farPack(doc, bin, body, count, actor) {
  const lucia = actor.key === 'f08';
  const far = body.extras.lod[1];
  const spine = doc.skins[0].joints.findIndex((i) => doc.nodes[i].name === 'Bip01 Spine2');
  if (spine < 0 || count !== (lucia ? 4656 : 4261)) throw Error('Review the pack against the new rig');
  const additions = new Map();
  const { POSITION, NORMAL, TEXCOORD_0, JOINTS_0, WEIGHTS_0 } = body.attributes;
  const positions = [],
    normals = [],
    uv = [],
    joints = [],
    weights = [];
  for (const rear of [0, 1])
    for (const y of [-1, 1])
      for (const x of [-1, 1]) {
        if (lucia) {
          // F08 has a shorter torso and a tilted spine in the bind pose.
          const depth = rear ? -0.328 + y * 0.023 : -0.089 - 0.024 * y;
          const height = 1.179 + y * (rear ? 0.19 : 0.199);
          const side = x * (rear ? 0.147 : 0.133);
          positions.push(
            0.07721 - 0.02444 * depth - 0.0556 * height + 1.01253 * side,
            0.01221 + 0.09428 * depth + 1.00831 * height + 0.05765 * side,
            0.11197 + 1.00966 * depth - 0.0955 * height + 0.01913 * side
          );
        } else
          positions.push(
            0.007 + x * (rear ? 0.147 : 0.163) - 0.005 * y,
            1.26 + y * (rear ? 0.19 : 0.218),
            rear ? -0.328 + y * 0.023 : -0.086
          );
        normals.push(x * 0.48, y * 0.36, rear ? -0.8 : 0.8);
        // Cloth in the actor’s own atlas tile. Vertex colors supply the blue tint.
        uv.push(
          (lucia ? 0.18373 : 0.56984) + 0.00045 * x + 0.00017 * rear,
          (lucia ? 0.67869 : 0.43674) + 0.00045 * y + 0.00009 * rear
        );
        joints.push(spine, 0, 0, 0);
        weights.push(1, 0, 0, 0);
      }
  const faces = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
    [2, 3, 7, 6],
    [0, 4, 5, 1],
  ].flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
  function append(id, bytes, elements, type = 5126) {
    const a = doc.accessors[id];
    const view = doc.bufferViews[a.bufferView];
    if (
      view.byteStride ||
      a.byteOffset ||
      view.byteLength !== (bytes.byteLength / elements) * a.count ||
      a.componentType !== type
    )
      throw Error('Expected packed backpack streams');
    additions.set(view, Buffer.from(bytes.buffer));
    a.count += elements;
  }
  append(POSITION, Float32Array.from(positions), 8);
  append(NORMAL, Float32Array.from(normals), 8);
  append(TEXCOORD_0, Float32Array.from(uv), 8);
  append(JOINTS_0, Uint8Array.from(joints), 8, 5121);
  append(WEIGHTS_0, Float32Array.from(weights), 8);
  append(
    far,
    Uint16Array.from(faces, (i) => count + i),
    faces.length,
    5123
  );
  // Player and pedestrians share F08. Only the latter always wears the pack.
  if (lucia) body.extras.packIndexCount = faces.length;
  // F08's skinned bind minimum differs from the raw accessor by four float32 ULPs.
  body.extras.bodyMinZ = lucia ? -0.1846221387386322 : doc.accessors[POSITION].min[2];
  doc.accessors[POSITION].min[2] = Math.fround(Math.min(...positions.filter((_, i) => i % 3 === 2)));
  // Insert into the original contiguous streams without duplicating the body.
  // Each addition is a multiple of four bytes, preserving GLB alignment.
  const chunks = [];
  let start = 0,
    shift = 0;
  for (const view of [...doc.bufferViews].sort((a, b) => a.byteOffset - b.byteOffset)) {
    const end = view.byteOffset + view.byteLength;
    view.byteOffset += shift;
    const extra = additions.get(view);
    if (!extra) continue;
    chunks.push(bin.subarray(start, end), extra);
    start = end;
    shift += extra.length;
    view.byteLength += extra.length;
  }
  actor.triangles[2] += faces.length / 3;
  return Buffer.concat([...chunks, bin.subarray(start)]);
}

// Keep the source Rocketbox files intact. Append a standard normalized byte
// attribute to the body so all three index sets use the same occlusion bake.
function shade(source, ao, actor) {
  const data = gunzipSync(source);
  const offset = 20 + data.readUInt32LE(12);
  const doc = JSON.parse(data.toString('utf8', 20, offset));
  const body = doc.meshes[0].primitives[0];
  const count = doc.accessors[body.attributes.POSITION].count;
  if (ao.length !== count) throw Error('Rebake the character occlusion for this topology');
  let bin = data.subarray(offset + 8);
  groom(doc, bin);
  if (actor.key === 'm01' || actor.key === 'f08') bin = farPack(doc, bin, body, count, actor);
  const vertices = doc.accessors[body.attributes.POSITION].count;
  const colors = Buffer.alloc(vertices * 4, 255);
  for (let i = count; i < vertices; i++) colors.set([100, 165, 255, 255], i * 4);
  for (const [i, v] of ao.entries()) colors.fill(v, i * 4, i * 4 + 3);
  const bufferView =
    doc.bufferViews.push({
      buffer: 0,
      byteOffset: bin.length,
      byteLength: colors.length,
      byteStride: 4,
      target: 34962,
    }) - 1;
  body.attributes.COLOR_0 =
    doc.accessors.push({ bufferView, componentType: 5121, normalized: true, count: vertices, type: 'VEC3' }) -
    1;
  const length = (doc.buffers[0].byteLength = bin.length + colors.length);
  const json = Buffer.from(JSON.stringify(doc));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const header = data.subarray(0, 20);
  header.writeUInt32LE(28 + padded.length + length, 8);
  header.writeUInt32LE(padded.length, 12);
  const chunk = data.subarray(offset, offset + 8);
  chunk.writeUInt32LE(length, 0);
  return gzipSync(Buffer.concat([header, padded, chunk, bin, colors]), { level: 9 });
}

export async function publishCast(output, shadows = true) {
  const manifest = join(root, 'diversity/cast.json');
  const pages = JSON.parse(await readFile(manifest, 'utf8'));
  const bake = shadows
    ? JSON.parse(gunzipSync(await readFile(join(root, 'diversity/occlusion.json.gz'))))
    : null;
  await mkdir(output, { recursive: true });
  for (const [i, page] of pages.entries()) {
    const folder = join(output, String(i));
    page.groomed = shadows;
    const source = join(root, i ? 'diversity' : 'crowd', 'assets');
    await mkdir(folder, { recursive: true });
    for (const [channel, file] of page.images.entries()) {
      const input =
        channel < 2
          ? join(source, file)
          : join(root, 'diversity/portraits', (channel === 2 ? 'rough-' : 'hair-') + i + '.webp');
      await copyFile(input, join(folder, file));
    }
    for (const actor of page.actors) {
      const input = await readFile(join(source, actor.file));
      const result = bake ? shade(input, Buffer.from(bake[actor.key], 'base64'), actor) : input;
      actor.bytes = result.length;
      await writeFile(join(folder, actor.file), result);
    }
  }
  await copyFile(join(root, 'crowd/ROCKETBOX-LICENSE.md'), join(output, 'LICENSE.md'));
  await writeFile(join(output, 'cast.json'), JSON.stringify(pages));
}
