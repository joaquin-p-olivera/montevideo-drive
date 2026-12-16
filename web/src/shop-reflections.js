import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Approximate solid angle in steradians. Preserve close shop windows,
// including narrow ones. Distant edge-on windows retain sky illumination
// but can fade out the separate planar pass before the distance cutoff.
export function planarStrength(distance,solidAngle) {
  const {smoothstep}=THREE.MathUtils;
  const small=1-smoothstep(solidAngle,.028,.048);
  return (1-smoothstep(distance,20,36))*(1-small*smoothstep(distance,14,21));
}

// The survey batches all windows into one mesh. Share one low-resolution
// planar reflection across nearby panes on the same building line.
export function shopReflections(scene, camera, glazing, surroundings) {
  if (!glazing) return null;
  const layer = 2;
  for (const object of surroundings) {
    if (object !== glazing) object.layers.enable(layer);
  }
  const mirror = new Reflector(new THREE.PlaneGeometry(), {
    textureWidth: 768, textureHeight: 480, multisample: 0,
  });
  mirror.getReflectionCamera(camera).layers.set(layer);
  const { position, normal, roomSize } = glazing.geometry.attributes;
  const panes = [];
  for (let i = 0; i < position.count; i += 4) {
    const center = new THREE.Vector3().fromBufferAttribute(position, i)
      .lerp(new THREE.Vector3().fromBufferAttribute(position, i + 3), .5);
    const radius = Math.hypot(roomSize.getX(i), roomSize.getY(i)) * .5;
    panes.push({ area:roomSize.getX(i)*roomSize.getY(i), sphere: new THREE.Sphere(center, radius),
      axis: new THREE.Vector3().fromBufferAttribute(normal, i) });
  }

  const plane = new THREE.Vector4();
  const projection = new THREE.Matrix4();
  const strength = { value: 0 };
  const material = glazing.material;
  // The block probe fills only the parts outside the active mirror.
  material.userData.planarShop=true;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      reflectionMap: mirror.material.uniforms.tDiffuse,
      reflectionProjection: { value: projection },
      reflectionPlane: { value: plane },
      reflectionStrength: strength,
    });
    shader.vertexShader = 'varying vec3 paneAxis; varying vec3 paneWorld;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n paneAxis = mat3(modelMatrix) * normal; paneWorld = (modelMatrix * vec4(position,1.)).xyz;');
    shader.fragmentShader = /* glsl */ `
      varying vec3 paneWorld;
      varying vec3 paneAxis;
      uniform sampler2D reflectionMap;
      uniform mat4 reflectionProjection;
      uniform vec4 reflectionPlane;
      uniform float reflectionStrength;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      float planarCoverage=0.;
      vec4 coord = reflectionProjection * vec4(paneWorld, 1.);
      float gap = abs(dot(reflectionPlane, vec4(paneWorld, 1.)));
      if (dot(paneAxis, reflectionPlane.xyz) > .995 && reflectionStrength > 0. && gap < .42 && coord.w > 0.) {
        vec2 uv = coord.xy / coord.w;
        vec2 edgeFade = smoothstep(vec2(0.),vec2(.025),min(uv,1.-uv));
        // The lower seal and jambs reflect less than clean glass.
        vec2 seal=min(vPane,1.-vPane)*vSize;
        float centre=smoothstep(0.,.10,min(seal.x,seal.y));
        float incidence=clamp(normalize(vRay).z,0.,1.);
        float fresnel = (.145 + .61 * pow(1.-incidence,5.))*(.64+.36*centre);
        fresnel*=1.-.46*shopNight;
        planarCoverage=reflectionStrength*edgeFade.x*edgeFade.y*(1.-smoothstep(.1,.42,gap));
        float k=planarCoverage*fresnel;
        outgoingLight = mix(outgoingLight, texture2D(reflectionMap,uv).rgb, k);
      }
      #include <opaque_fragment>
    `);
  };

  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  const front = new THREE.Vector3(0,0,1);
  let previousPane;
  return renderer => {
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    let selected, visibility=0, best=0;
    for (const pane of panes) {
      eye.subVectors(camera.position, pane.sphere.center);
      if (eye.dot(pane.axis) <= .2 || !frustum.intersectsSphere(pane.sphere)) continue;
      const d = eye.length();
      if (d>=36) continue;
      // Estimate projected area. Retain a nearly tied storefront so two
      // neighbouring panes cannot keep stealing the mirror from each other.
      const weight=pane.area*eye.dot(pane.axis)/(d*d*d);
      const fade=planarStrength(d,weight);
      const score=weight*(pane===previousPane?1.18:1)*fade;
      if (score>best) { selected=pane; visibility=fade; best=score; }
    }
    previousPane=selected;
    strength.value=visibility;
    if (!selected) return;
    mirror.position.copy(selected.sphere.center);
    mirror.quaternion.setFromUnitVectors(front, selected.axis);
    mirror.updateMatrixWorld();
    plane.set(...selected.axis.toArray(), -selected.axis.dot(mirror.position));
    mirror.onBeforeRender(renderer, scene, camera);
    // Three's texture matrix expects mirror-local positions.
    projection.copy(mirror.material.uniforms.textureMatrix.value)
      .multiply(matrix.copy(mirror.matrixWorld).invert());
  };
}
