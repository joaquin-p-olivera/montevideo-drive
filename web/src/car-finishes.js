import * as THREE from 'three';

// Synthetic Montevideo series for the simulator. No observed plates are copied.
const count = 128;
export function preparePlates(material) {
  if (material.map) return;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  for (let i = 0; i < count; i++) {
    const x = (i % 8) * 256,
      y = Math.floor(i / 8) * 64;
    ctx.fillStyle = '#f7f8f4';
    ctx.fillRect(x, y, 256, 64);
    ctx.fillStyle = '#17478a';
    ctx.fillRect(x, y, 256, 14);
    ctx.fillStyle = 'white';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('URUGUAY', x + 128, y + 12);
    ctx.fillRect(x + 223, y + 2, 22, 11);
    ctx.fillStyle = '#418ac5';
    for (let j = 0; j < 4; j++) ctx.fillRect(x + 231, y + 3 + j * 2, 14, 1);
    ctx.fillStyle = '#12151a';
    ctx.font = 'bold 52px sans-serif';
    const serial = String(1000 + ((i * 4133 + 731) % 9000));
    ctx.fillText('SMD ' + serial, x + 128, y + 57, 226);
  }
  material.map = new THREE.CanvasTexture(canvas);
  material.map.colorSpace = THREE.SRGBColorSpace;
  material.map.anisotropy = 4;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      '#ifdef USE_INSTANCING\nattribute float plateIndex;\n#endif\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
      #include <uv_vertex>
      float tile = 0.;
      #ifdef USE_INSTANCING
        tile = mod(plateIndex,128.);
      #endif
      vMapUv = (vec2(mod(tile,8.),15.-floor(tile/8.)) + mix(vec2(.018),vec2(.982),uv)) / vec2(8.,16.);
    `
      );
  };
}

export function contactShade() {
  const material = new THREE.MeshBasicMaterial({
    color: 0x070708,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec2 tyreCenter; varying vec2 contactUV; varying vec4 wheelPatch;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n contactUV = uv; wheelPatch = vec4(position.xz,tyreCenter);'
      );
    shader.fragmentShader =
      'varying vec2 contactUV; varying vec4 wheelPatch;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec2 d = abs(contactUV*2.-1.);
      // The soft floor shadow and the four tyre footprints live on one
      // quad. Use metres for the tight lobe so longer cars do not stretch it.
      vec2 metres = abs(wheelPatch.xy)-wheelPatch.zw;
      float wheelScale = clamp(.77+.23*wheelPatch.z,1.,1.47);
      vec2 offset = metres/(vec2(.37,.27)*wheelScale);
      float tyre = 1.-smoothstep(.1,1.,dot(offset,offset));
      vec2 footprint = metres / (vec2(.141,.119)*wheelScale + .45*fwidth(metres));
      float core = 1.-smoothstep(.20,1.,dot(footprint,footprint));
      vec2 corner = max(d-vec2(.54,.32),0.) / vec2(.46,.68);
      float belly = 1.-smoothstep(.025,1.,dot(corner,corner));
      float sill = (1.-smoothstep(.60,.94,d.y))*(1.-smoothstep(.70,1.,d.x));
      float underbody = .53*belly + .23*sill;
      float occlusion = mix(underbody,.88,tyre);
      diffuseColor.a *= mix(occlusion,.985,core);
      #include <opaque_fragment>
    `
      );
  };
  return material;
}

// Sample the exported roof heights along the reflected ray. This approximates
// the local skyline in automotive glass without rendering one cube per car.
export function reflectSkyline(material, ground, night) {
  if (!ground.roofTop) return;
  const roofs = new THREE.DataTexture(ground.roofTop, ground.nx, ground.ny, THREE.RedFormat);
  roofs.needsUpdate = true;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      streetRoofs: { value: roofs },
      streetSize: { value: new THREE.Vector2(ground.w, ground.h) },
      glassNight: night,
    });
    shader.fragmentShader =
      `
      uniform sampler2D streetRoofs;
      uniform vec2 streetSize;
      uniform float glassNight;
    ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      // Convert view-space position and normal to map axes (+X east, +Z south).
      vec3 eyeRay = vViewPosition * mat3(viewMatrix);
      vec3 ray = reflect(-normalize(eyeRay),normal * mat3(viewMatrix));
      vec3 origin = cameraPosition - eyeRay;
      float facade = 0.;
      if (length(eyeRay) < 60.) {
        for (int i=0; i<14; i++) {
          float d = 2. + float(i) * 2.3;
          vec3 q = origin + ray*d;
          vec2 uvRoof = q.xz/streetSize + .5;
          if (any(lessThan(uvRoof,vec2(0.))) || any(greaterThan(uvRoof,vec2(1.)))) break;
          float top = texture2D(streetRoofs,uvRoof).r*255.;
          if (top > 0. && top > q.y) {
            facade = smoothstep(0.,1.5,top-q.y) * (1.-smoothstep(22.,34.,d));
            break;
          }
        }
      }
      float sky = smoothstep(-.08,.18,ray.y);
      float nearGlass = 1.-smoothstep(34.,60.,length(eyeRay));
      vec3 tint = mix(vec3(.07,.067,.06), vec3(.21,.32,.46), sky);
      tint = mix(tint,vec3(.025,.029,.036),facade);
      outgoingLight = mix(outgoingLight,tint,nearGlass*.47*(1.-glassNight));
      #include <opaque_fragment>
    `
      );
  };
}
