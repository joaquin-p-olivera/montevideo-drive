import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Virtual rooms stay behind the glazing even when the LiDAR wall is solid.
// Dimensions and light tint are per opening. No photographic pixels are used.
export function shopGlass(openings, night) {
  const planes = openings.map(({ width, height, angle, position, tint, display }) => {
    const plane = new THREE.PlaneGeometry(width, height);
    plane.rotateY(angle);
    plane.translate(...position);
    const color = new THREE.Color(tint);
    const repeat = (values) => new THREE.Float32BufferAttribute(Array(4).fill(values).flat(), values.length);
    plane.setAttribute('roomSize', repeat([width, height]));
    plane.setAttribute('lamp', repeat([...color.toArray(), display ? 1 : 0]));
    return plane;
  });
  const material = new THREE.MeshStandardMaterial({
    color: 0x24313a,
    roughness: 0.25,
    metalness: 0.24,
    envMapIntensity: 0.75,
  });
  const varyings = `
    varying vec2 vSize;
    varying vec2 vPane;
    varying vec3 vRay;
    varying vec4 vLamp;
  `;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.shopNight = night;
    shader.vertexShader =
      varyings +
      `
      attribute vec2 roomSize;
      attribute vec4 lamp;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vSize = roomSize;
      vPane = uv;
      vLamp = lamp;
      vec3 eye = cameraPosition - (modelMatrix * vec4(position,1.)).xyz;
      vec3 axis = mat3(modelMatrix) * normal;
      vRay = vec3(dot(eye, cross(vec3(0.,1.,0.),axis)), eye.y, dot(axis,eye));
    `
      );
    shader.fragmentShader =
      varyings +
      `
      uniform float shopNight;
      float strip(float x, float width) {
        float aa = max(.002, fwidth(x));
        return 1. - smoothstep(width-aa,width+aa,abs(x));
      }
    ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
      #include <emissivemap_fragment>
      // Intersect the view ray with the side, ceiling, floor or rear wall.
      vec2 slope = -vRay.xy / max(vRay.z,.05);
      vec2 hit = abs(step(vec2(0.),slope)-vPane)*vSize / max(abs(slope),vec2(.00001));
      float depth = min(3.4,min(hit.x,hit.y));
      vec2 p = vPane*vSize + slope*depth;
      float ceiling = step(vSize.y-.001,p.y);
      float floorHit = 1.-step(.001,p.y);
      float back = step(3.399,depth);
      float edge = min(min(p.x,vSize.x-p.x),min(p.y,vSize.y-p.y));
      float light = .11 + .22*p.y/vSize.y + .16*back*smoothstep(0.,.45,edge);
      light *= .58+.42*smoothstep(0.,.5,depth);
      light += ceiling * (strip(depth-.7,.045)+strip(depth-2.6,.045))*3.;
      light += floorHit*.08;
      // Pools of light on the back wall, with a darker skirting line.
      vec2 wall = p/vSize;
      float pool = sin(3.14159*wall.x*ceil(vSize.x*.65));
      light *= 1. - .66*back*(1.-pool*pool*wall.y);
      light += back*.45*pow(abs(pool),6.)*smoothstep(.46,1.,wall.y);
      light *= 1.-.7*back*strip(p.y-.1,.08);
      // A second, nearer layer gives the displays independent parallax.
      vec2 front = vPane*vSize + slope*.48;
      float shelf = strip(front.y-.64,.026)+strip(front.y-1.05,.026);
      float rim = strip(front.y-1.21,.018);
      float visible = vLamp.a * smoothstep(.48,.52,depth);
      light = mix(light,.08+.13*front.y+.7*shelf,visible*(1.-smoothstep(1.17,1.22,front.y)));
      // Short overlapping silhouettes break up the lit display shelves.
      // This is a lighting approximation; no inventory is inferred.
      float cell = floor(front.x*5.);
      float variation = fract(sin(cell*37.2)*164.3);
      float profile = .09+.13*variation;
      float row = mod(front.y-.64,.41);
      float mask = smoothstep(.03,.06,row)*(1.-smoothstep(profile,profile+.03,row));
      mask *= 1.-smoothstep(.34,.49,abs(fract(front.x*5.)-.5));
      light *= 1.-.88*visible*mask*step(.64,front.y)*step(front.y,1.2);
      light += visible*(rim+.12*strip(front.y-.88,.19));
      light *= 1.-visible*.74*strip(front.x-.5*vSize.x,.022);
      float facing = smoothstep(.08,.8,normalize(vRay).z);
      float shade = smoothstep(0.,.13,1.-vPane.y);
      totalEmissiveRadiance += vLamp.rgb * light * facing * (.4+.6*shade)
                             * mix(.38,1.15,shopNight);
    `
      );
  };
  const mesh = new THREE.Mesh(mergeGeometries(planes), material);
  mesh.name = 'Solano shop glazing';
  mesh.userData.shopOpenings = openings;
  return mesh;
}
