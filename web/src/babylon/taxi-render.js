import { Mesh, MeshBuilder, RawTexture, Texture, StandardMaterial, VertexData } from '@babylonjs/core';
import { syncAvatar } from './explore.js';

// GE animates one rider and places the pickup/dropoff stops on surveyed
// roads. Share that data; neither its CPU scene nor a second camera renders.
export function renderTaxi(scene, stage) {
  const avatar = stage.getObjectByName('taxi-passenger');
  const sync = syncAvatar(scene, avatar);
  const marker = stage.getObjectByName('taxi-stop');
  const pins = marker.children
    .filter((c) => c.isSprite)
    .map((source) => {
      const mesh = MeshBuilder.CreatePlane(source.name, { size: 1 }, scene);
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const { data, width, height } = source.material.map.image;
      const texture = RawTexture.CreateRGBATexture(
        data,
        width,
        height,
        scene,
        false,
        true,
        Texture.BILINEAR_SAMPLINGMODE
      );
      const mat = new StandardMaterial(source.name, scene);
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.emissiveTexture = texture;
      mat.diffuseTexture = texture;
      texture.hasAlpha = mat.useAlphaFromDiffuseTexture = true;
      mat.alphaCutOff = 0.45;
      mesh.material = mat;
      return { source, mesh };
    });
  const corners = marker.children.find((c) => c.isMesh);
  const outline = new Mesh('taxi stop', scene);
  const mat = (outline.material = new StandardMaterial('taxi stop', scene));
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.zOffset = -2;
  mat.alpha = 0.92;
  const points = corners.geometry.attributes.position;
  const path = new VertexData();
  path.positions = points.array.slice();
  path.indices = Uint16Array.from({ length: points.count }, (_, i) => i);
  path.applyToMesh(outline, true);
  outline.position.set(116, -15, 188);
  let version = -1;
  function update(hidden = false) {
    const show = avatar.visible;
    avatar.visible = show && !hidden;
    sync();
    avatar.visible = show;
    const enabled = marker.visible && !hidden;
    outline.setEnabled(enabled);
    if (enabled && points.version !== version) {
      const c = corners.material.color;
      mat.emissiveColor.set(c.r, c.g, c.b);
      outline.updateVerticesData('position', points.array, true);
      version = points.version;
    }
    for (const { mesh, source } of pins) {
      const visible = enabled && source.visible;
      mesh.setEnabled(visible);
      if (!visible) continue;
      const p = source.position,
        eye = scene.activeCamera.position;
      mesh.position.set(p.x + 116, p.y - 15, p.z + 188);
      const size = Math.max(
        0.45,
        Math.hypot(mesh.position.x - eye.x, mesh.position.y - eye.y, mesh.position.z - eye.z) * source.scale.x
      );
      mesh.scaling.setAll(size);
      mesh.position.y += size * 0.5;
    }
  }
  return update;
}
