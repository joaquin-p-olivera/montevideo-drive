import { masonryWeather } from './masonry.js';
import * as THREE from 'three';

// Share the facade samplers with the main city. Colour and data maps must
// never share a colour space, even if they reference the same source image.
const tiles = new Map();
export function loadTiled(name, srgb = true) {
  const key = name + ':' + srgb;
  if (!tiles.has(key)) {
    const t = new THREE.TextureLoader().load(`./textures/${name}_1k.jpg`, undefined, undefined,
      () => console.warn('[world] texture missing', name));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    tiles.set(key,t);
  }
  return tiles.get(key);
}

export const railingGlass = 0xb9c3cf;
export const GRILLE = Symbol("vertical grille"), RAIL = Symbol("horizontal rail");
export const PLASTER = 1, BRICK = 2, TIMBER = 3, METAL = 4, STONE = 5, SHUTTER = 6, SLIP_TILE = 7;

// Keep a single draw for all opaque details. Surface data per instance is
// (finish, horizontal origin in metres, bottom height above local datum).
export function exteriorMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    map: loadTiled('clay_plaster_diff'), normalMap: loadTiled('clay_plaster_nor',false),
    roughness: .88,
  });
  const brick = loadTiled('brick_wall_02_diff');
  const relief = loadTiled('brick_wall_02_nor',false);
  mat.onBeforeCompile = shader => {
    masonryWeather(shader);
    shader.uniforms.brickColor = {value: brick};
    shader.uniforms.brickNormal = {value: relief};
    shader.vertexShader = 'attribute vec3 finishData; varying vec3 vFinish; varying vec2 vPanel;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vec3 sizeM = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vec2 span = abs(normal.x)>.5 ? sizeM.zy : (abs(normal.y)>.5 ? sizeM.xz : sizeM.xy);
        vec2 metres = uv*span + finishData.yz;
        vMapUv = metres*.5;
        vNormalMapUv = vMapUv;
        vFinish = vec3(finishData.x,metres.y,uv.y);
        // Keep the long axis of the boards parallel to the grain.
        vPanel = span.x>span.y ? vec2(uv.y,1.) : vec2(uv.x,0.);

      `);
    shader.fragmentShader = `
      varying vec3 vFinish; varying vec2 vPanel;
      uniform sampler2D brickColor, brickNormal;
    ` + shader.fragmentShader.replace('#include <color_fragment>', '').replace('#include <map_fragment>', `
      #include <color_fragment>
      float finish = floor(vFinish.x+.5);
      vec3 bumpSample = vec3(0.,0.,1.);
      float satin = .45;
      if (finish == 1. || finish == 2.) {
        bool masonry = finish == 2.;
        vec3 sampleRGB = masonry ? texture2D(brickColor,vMapUv).rgb : texture2D(map,vMapUv).rgb;
        float luma = dot(sampleRGB,vec3(.213,.715,.072));
        float tone = masonry ? clamp(luma/.35,.22,1.65) : clamp(.13+6.9*luma,.43,1.3);
        diffuseColor.rgb *= tone;
        if (masonry) {
          // Seven staggered bricks per course and twenty courses per tile.
          // Keep mortar legible when mipmapping averages the photo texture.
          vec2 grid = vMapUv*vec2(7.,20.);
          vec2 pixel = max(fwidth(grid),vec2(.001));
          grid.x += .5*mod(floor(grid.y),2.);
          vec2 d = abs(fract(grid+.5)-.5);
          vec2 joint = (1.-smoothstep(vec2(0.),pixel*.65+vec2(.043,.098),d))
                     * min(vec2(1.),vec2(.11,.29)/pixel);
          float mortar = max(joint.x,joint.y);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.48,.38,.30),mortar*.68);
        }
        // Lower walls accumulate dirt and receive less skylight.
        float runoff = texture2D(map,vMapUv*vec2(2.7,.18)).r;
        float baseWeather = 1.-smoothstep(-.15,.48+2.4*runoff,vFinish.y);
        diffuseColor.rgb *= mix(vec3(1.),vec3(.61,.56,.49),baseWeather);
        // Mineral deposits and vertical runoff at the foot. A second,
        // broader scale avoids repeating the same 2 m plaster tile.
        float damp = texture2D(map,vMapUv*vec2(.43,.28)+vec2(.31,.64)).r;
        float stain = smoothstep(.024,.142,damp+.28*runoff);
        float tide = 1.-smoothstep(.07,.21+.55*stain,vFinish.y);
        diffuseColor.rgb *= clamp(.87+.86*runoff+.51*damp,.84,1.19);
        diffuseColor.rgb *= 1.-.14*stain*(.35+.65*baseWeather);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.113,.095,.067),tide*.23*stain);
        bumpSample = (masonry ? texture2D(brickNormal,vMapUv) : texture2D(normalMap,vMapUv)).xyz*2.-1.;
        bumpSample.xy *= masonry ? .95 : .55;
      } else if (finish == 3.) {
        vec2 p = mix(vMapUv.yx,vMapUv,vPanel.y)*2.;
        float warp = texture2D(map,p*vec2(.22,1.3)).r;
        float fibres = texture2D(map,p*vec2(.48,6.5)).r;
        float ring = p.y*72. + 2.2*warp + .44*sin(p.x*4. + p.y*5.);
        float detail = 1.-smoothstep(.23,.58,fwidth(ring));
        float grain = cos(6.2831853*ring)*detail;
        float edge = min(vPanel.x,1.-vPanel.x);
        float bevel = 1.-smoothstep(0.,.052,edge);
        float value = clamp(.52+warp+2.42*fibres+.12*grain,.57,1.36);
        diffuseColor.rgb *= value*(1.-.39*bevel)*vec3(1.09,1.,.91);
        float slope = .066*grain+.18*bevel*sign(vPanel.x-.5);
        bumpSample.xy = slope*vec2(1.-vPanel.y,vPanel.y);
        satin = .66-.16*value+.09*bevel;
      } else if (finish == 4.) {
        float grain = texture2D(map,vMapUv*vec2(.7,4.)).r;
        float edge = min(vPanel.x,1.-vPanel.x);
        // A bevel narrower than a pixel cannot resolve a stable normal.
        // Filter it out and broaden the reflection on distant thin bars.
        float resolved = 1.-smoothstep(.08,.32,fwidth(vPanel.x));
        float bevel = (1.-smoothstep(0.,.16,edge))*resolved;
        diffuseColor.rgb *= .83+1.25*grain+.18*bevel;
        bumpSample.xy = .29*bevel*sign(vPanel.x-.5)*vec2(1.-vPanel.y,vPanel.y);
        satin = mix(.74,clamp(.43-.14*bevel+.3*grain,.26,.55),resolved);
      } else if (finish == 6.) {
        // Rolled slats in metric space. Fade the joints before they alias.
        float course = vFinish.y * 15.;
        float pixel = max(fwidth(course),.001);
        float detail = 1.-smoothstep(.28,.92,pixel);
        float edge = abs(fract(course+.5)-.5);
        float seam = 1.-smoothstep(0.,.11+pixel*.5,edge);
        diffuseColor.rgb *= .94 + detail*(.06-.48*seam);
        float streak = texture2D(map,vMapUv*vec2(1.46,.24)).r;
        float foot = 1.-smoothstep(.0,.2+.9*streak,vFinish.z);
        float recess = smoothstep(.84,1.,vFinish.z);
        diffuseColor.rgb *= (.92+.58*streak)*(1.-.33*recess);
        diffuseColor.rgb *= mix(vec3(1.),vec3(.73,.68,.6),foot);
        bumpSample.y = detail*.22*sin(6.2831853*course);
        satin = clamp(.54+.23*foot+.14*seam*detail-.53*streak,.42,.83);
      } else if (finish == 7.) {
        // Vertical rectangular pieces on Solano. Fade both mortar and
        // tile-to-tile variation before individual cells become subpixel.
        vec2 grid = vMapUv * vec2(16.,6.);
        vec2 cell = floor(grid);
        float seed = fract(52.982 * fract(dot(cell,vec2(.06711056,.00583715))));
        vec2 pixel = max(fwidth(grid),vec2(.0001));
        vec2 edge = abs(fract(grid+.5)-.5);
        vec2 seam = (1.-smoothstep(vec2(.0),pixel*.64+vec2(.048,.019),edge))
                    * min(vec2(1.),vec2(.13,.06)/pixel);
        float detail = 1.-smoothstep(.38,1.28,max(pixel.x,pixel.y));
        float tone = .84+.28*seed+.66*step(.954,seed);
        diffuseColor.rgb *= mix(1.,tone,detail)*(1.-.5*max(seam.x,seam.y));
        bumpSample.xy = .15*seam*sign(fract(grid)-.5);
      } else if (finish == 5.) {
        // Irregular fieldstone plinth. Distance to the next cell controls
        // the recessed joint. Fade small stones into the base tint at range.
        vec2 p = vMapUv * vec2(8.,11.);
        float pixel = max(.001,length(fwidth(p)));
        float first = 9., second = 9., tone = 1.;
        vec2 slope = vec2(0.);
        for (int j=-1; j<=1; j++) for (int i=-1; i<=1; i++) {
          vec2 offset = vec2(float(i),float(j));
          vec2 cell = floor(p)+offset;
          vec3 seed = fract(cell.xyx*vec3(.1031,.1030,.0973));
          seed += dot(seed,seed.yzx+33.33);
          vec3 rnd = fract((seed.xxy+seed.yzz)*seed.zyx);
          vec2 delta = fract(p)-offset-.15-.7*rnd.xy;
          float d = dot(delta,delta);
          if (d < first) {
            second = first;
            first = d;
            tone = .5+rnd.z;
            slope = delta;
          } else second = min(d,second);
        }
        float stone = smoothstep(.01,.09+pixel*.4,second-first);
        float strength = 1.-smoothstep(.3,1.,pixel);
        diffuseColor.rgb *= mix(1.,mix(.28,tone,stone),strength);
        bumpSample.xy = slope*(.28+.9*(1.-stone))*strength;
      }
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      if (finish == 1. || finish == 2.)
        roughnessFactor=clamp(.89-.19*length(bumpSample.xy)-.16*(1.-smoothstep(0.,.75,vFinish.y)),.52,.96);
      if (finish == 1. || finish == 2. || finish == 5.) {
        vec3 point=cameraPosition-vViewPosition*mat3(viewMatrix);
        roughnessFactor-=.22*dampFinish(diffuseColor.rgb,point,vFinish.y,finish==2.?1.:.77);
      }
      if (finish == 3. || finish == 4. || finish == 6.) roughnessFactor = satin;
    `).replace('#include <metalnessmap_fragment>', `
      #include <metalnessmap_fragment>
      if (finish == 4.) metalnessFactor = .45;
      if (finish == 6.) metalnessFactor = .24;
    `).replace('#include <normal_fragment_maps>', `
      normal = normalize(tbn * bumpSample);
    `);
  };
  return mat;
}
