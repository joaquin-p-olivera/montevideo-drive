import * as THREE from 'three';

// High uses the same conservative shoreline envelope without allocating the
// Ultra shore texture. The first row with a wet sample is the furthest north.
function northernEdge({ height, nx, ny, cell }) {
  let k = 0;
  while (k < height.length && height[k] >= -0.05) k++;
  return (ny / 2 - Math.floor(k / nx)) * cell + 48;
}

// Local grid coordinates use north-positive y, Three uses south-positive z.
// The DTM ends at a constant offshore depth. Estimate distance to dry cells,
// not bathymetry. Relax in both directions to follow bends in the beach.
export function shoreField({ height, nx, ny, cell }) {
  const d = new Float32Array(height.length);
  let last = 0;
  for (let k = 0; k < d.length; k++) {
    if (height[k] >= -0.05) continue;
    d[k] = 48;
  }
  for (const step of [1, -1]) {
    for (let k = step > 0 ? 0 : d.length - 1; k >= 0 && k < d.length; k += step) {
      if (!d[k]) continue;
      const x = k % nx,
        row = k - step * nx;
      if (x - step >= 0 && x - step < nx) d[k] = Math.min(d[k], d[k - step] + cell);
      if (row < 0 || row >= d.length) continue;
      d[k] = Math.min(d[k], d[row] + cell);
      for (const dx of [-1, 1])
        if (x + dx >= 0 && x + dx < nx) d[k] = Math.min(d[k], d[row + dx] + cell * Math.SQRT2);
    }
  }
  const pixels = new Uint8Array(d.length);
  for (let k = 0; k < d.length; k++) {
    pixels[k] = Math.round((d[k] * 255) / 48);
    if (d[k] > 0 && d[k] <= cell) last = Math.max(last, Math.floor(k / nx));
  }
  const map = new THREE.DataTexture(pixels, nx, ny, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { map, north: northernEdge({ height, nx, ny, cell }), south: (ny / 2 - last) * cell - 68 };
}

// Keep the horizon, concentrating vertices where displaced breakers matter.
// The outer row and columns have zero displacement and extend to the horizon.
export function seaGrid(w, north, south) {
  const cols = Math.ceil(w / 4) + 2,
    rows = Math.ceil((north - south) / 4) + 1;
  const geo = new THREE.PlaneGeometry(w, north - south, cols, rows);
  const p = geo.attributes.position;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const x = i === 0 ? -3000 : i === cols ? 3000 : w * ((i - 1) / (cols - 2) - 0.5);
      const y = j === rows ? -3000 : north + ((south - north) * j) / (rows - 1);
      p.setXY(j * (cols + 1) + i, x, y);
    }
  return geo;
}

export function coastalWater(water, ground, field) {
  const mat = water.material;
  mat.transparent = true;
  mat.uniforms.coastLight = { value: 1 };
  mat.uniforms.estuary = { value: 0 };
  mat.uniforms.shoreMap = { value: field.map };
  mat.uniforms.shoreSize = { value: new THREE.Vector2(ground.w, ground.h) };
  const shore = `
    uniform sampler2D shoreMap;
    uniform float coastLight, estuary;
    uniform vec2 shoreSize;
    float offshore(vec2 p){
      vec2 margin=.5*shoreSize-abs(p);
      float insideCoast=smoothstep(0.,26.,min(margin.x,margin.y));
      return mix(48.,texture2D(shoreMap,.5+p/shoreSize).r*48.,insideCoast);
    }
  `;
  mat.vertexShader =
    shore +
    mat.vertexShader
      .replace(
        'mirrorCoord = textureMatrix * mirrorCoord;',
        `
    float offshoreM=offshore(worldPosition.xz);
    float roll=sin(dot(worldPosition.xz,vec2(.164,.281))+time*2.85);
    float crossRoll=sin(dot(worldPosition.xz,vec2(-.12,.37))+time*3.6);
    float swell=(roll*.105+crossRoll*.054)*(1.-smoothstep(24.,46.,offshoreM));
    worldPosition.y+=swell;
    mirrorCoord = textureMatrix * mirrorCoord;`
      )
      .replace('modelViewMatrix * vec4( position, 1.0 )', 'viewMatrix * worldPosition');
  mat.fragmentShader =
    shore +
    mat.fragmentShader
      .replace(
        'vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );',
        `
      vec2 p=worldPosition.xz;
      float offshoreM=offshore(p);
      float wave=dot(p,vec2(.164,.281))+time*2.85;
      float second=dot(p,vec2(-.12,.37))+time*3.6;
      vec2 tilt=.105*vec2(.164,.281)*cos(wave)+.054*vec2(-.12,.37)*cos(second);
      vec2 chop=texture2D(normalSampler,p*.124+time*vec2(.021,.013)).rg-.5;
      vec3 surfaceNormal=normalize(vec3(noise.x*.78+chop.x*.69-tilt.x,1.,noise.y*.78+chop.y*.69-tilt.y));
    `
      )
      .replace(
        'vec3 outgoingLight = albedo;',
        `
      // Rio de la Plata suspended sediment. Grazing views retain reflected
      // buildings, while the sky highlight rolls off toward the horizon.
      float irradiance=coastLight;
      vec3 reflected=reflectionSample/(1.+reflectionSample*1.48);
      float shallows=1.-smoothstep(1.,24.,offshoreM);
      float swellLight=.88+.11*sin(wave)+.08*cos(second)+.18*chop.x;
      vec3 body=mix(vec3(.036,.113,.135),vec3(.17,.201,.132),shallows);
      // Broad suspended sediment bands follow the swell. Bias the
      // short optical path toward wet sand, retaining the reflected sky
      // at grazing angles. Offshore distance is a proxy, not bathymetry.
      float plume=smoothstep(-.7,.8,.63*sin(wave*.28)+.54*cos(second*.33)+.7*chop.y);
      float shallowsMix=shallows*(.43+.57*plume);
      vec3 sediment=mix(vec3(.077,.131,.128),vec3(.27,.226,.139),shallowsMix);
      body=mix(body,sediment,.87*estuary);
      vec3 outgoingLight=mix(body*swellLight*irradiance,reflected,.19+.43*reflectance);
      outgoingLight+=min(specularLight,vec3(2.))*reflectance*.68*irradiance;
      float rough=sin(dot(p,vec2(1.3,-.62))+time)+.52*sin(p.y*3.65+p.x*.58-time);
      float ripple=sin(.84*offshoreM+time*3.9+.74*sin(p.x*.26+p.y*.11)+1.2*noise.x+.25*rough);
      float salt=texture2D(normalSampler,p*.36+time*.025).r;
      float surf=1.-smoothstep(1.1,3.3,offshoreM+.9*ripple+chop.y);
      float breakLine=smoothstep(.69,.96,ripple)*shallows;
      float froth=smoothstep(-.21,.23,chop.x+.57*noise.y+.21*rough+salt-.5);
      // Broken trails on the landward side of each crest. Use the
      // same noise as the wavelets so the wash follows the water.
      float wake=shallows*smoothstep(.12,.78,ripple)*(1.-breakLine)
                *smoothstep(.38,.81,salt+.28*rough);
      float foam=clamp((surf+.72*breakLine)*(.11+.89*froth)+.26*wake,0.,1.);
      // Receding lace breaks along the wash, tied to the two travelling
      // phases instead of noise in screen coordinates.
      float lace=smoothstep(.62,.86,salt+.24*sin(3.2*rough)+.21*chop.x);
      float crest=1.-smoothstep(.05,.32,abs(ripple-.58+.18*rough));
      float retreat=1.-smoothstep(1.2,8.,offshoreM);
      foam=mix(foam,clamp(foam*(.86+.38*lace)+retreat*lace*(.41*crest+.2*wake),0.,1.),estuary);
      outgoingLight=mix(outgoingLight,vec3(1.13,1.21,1.17)*irradiance,foam);
      float opacity=1.-.58*(1.-smoothstep(.5,6.,offshoreM))*(1.-foam)*(1.-.64*reflectance);
    `
      )
      .replace('vec4( outgoingLight, alpha )', 'vec4( outgoingLight, alpha * opacity )');
}

// The original plane also rendered a second copy of the city behind the
// driver. Test the actual water envelope; keep the reflection projection
// together with its texture and let the waves move every frame.
export function scheduleSea(water, field, ground) {
  const north = field?.north ?? northernEdge(ground);
  const bounds = new THREE.Box3(
    new THREE.Vector3(-3001, -0.3, -north - 1),
    new THREE.Vector3(3001, 0.3, 3001)
  );
  const frustum = new THREE.Frustum(),
    clip = new THREE.Matrix4(),
    saved = new THREE.Matrix4();
  const farCorner = new THREE.Vector3();
  const reflect = water.onBeforeRender;
  const origin = new THREE.Vector3(),
    rotation = new THREE.Quaternion(),
    projection = new THREE.Matrix4();
  const turnLimit = Math.cos(THREE.MathUtils.degToRad(0.8) / 2);
  let environment,
    last = -Infinity,
    capturedInland = false;
  water.userData.updateVisibility = (camera) => {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    water.visible = frustum.setFromProjectionMatrix(clip).intersectsBox(bounds);
    // A wide, thin sea can straddle all six frustum planes separately
    // while lying entirely behind an oblique inland view. Also test the
    // northern edge of the water against the perspective pyramid.
    if (water.visible && camera.isPerspectiveCamera && camera.matrixWorld.elements[14] < bounds.min.z) {
      for (let i = 0; i < 4; i++) {
        farCorner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, 1).unproject(camera);
        if (farCorner.z >= bounds.min.z) return;
      }
      water.visible = false;
    }
    if (!water.visible) last = -Infinity;
  };
  water.onBeforeRender = function (renderer, scene, camera, ...rest) {
    if (scene.overrideMaterial) return;
    const now = this.material.uniforms.time.value;
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // Never amortize camera motion in a coastal or aerial view. Far inland,
    // limit reuse to sub-degree turns and short moves from the last capture.
    // A weather/time change creates a new environment texture in Atmosphere.
    const p = camera.position;
    const inland =
      ground && p.z < -north - 130 && ground.inside(p.x, -p.z) && p.y - ground.heightAt(p.x, -p.z) < 6;
    const age = now - last; // shader time advances at 0.6 s/s
    if (environment === scene.environment && age >= 0 && age < 0.1) {
      const shortMove =
        inland &&
        capturedInland &&
        age < 0.06 &&
        projection.equals(camera.projectionMatrix) &&
        origin.distanceToSquared(p) < 4 &&
        Math.abs(rotation.dot(camera.quaternion)) > turnLimit;
      if (shortMove || (field && clip.equals(saved))) {
        // Keep the captured texture and its projection paired, but let the
        // surface shader use the live eye for highlights and distortion.
        if (capturedInland) this.material.uniforms.eye.value.copy(p);
        return;
      }
    }
    capturedInland = inland;
    if (inland) {
      origin.copy(p);
      rotation.copy(camera.quaternion);
      projection.copy(camera.projectionMatrix);
    }
    saved.copy(clip);
    environment = scene.environment;
    last = now;
    reflect.call(this, renderer, scene, camera, ...rest);
  };
}

// The IM grid switches from measured sand to a constant offshore sentinel.
// Feather that discontinuity only on the rendering mesh, over two grid cells.
// Never write the height field used by collision, camera or street placement.
export function softenBeach(pos, { nx, ny, height, flags }) {
  for (let j = 2; j < ny - 2; j++)
    for (let i = 2; i < nx - 2; i++) {
      const k = j * nx + i;
      if (height[k] > 0.76 || flags[k] & 13) continue;
      if (
        height[k] < -1 &&
        height[k - 2] < -1 &&
        height[k + 2] < -1 &&
        height[k - 2 * nx] < -1 &&
        height[k + 2 * nx] < -1
      )
        continue;
      let sum = 0,
        land = false,
        sea = false;
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) {
          const v = height[k + y * nx + x];
          land ||= v >= 0;
          sea ||= v < -1;
          sum += (3 - Math.abs(x)) * (3 - Math.abs(y)) * THREE.MathUtils.clamp(v, -0.45, 0.65);
        }
      if (land && sea) pos[3 * k + 1] = sum / 81;
    }
}
