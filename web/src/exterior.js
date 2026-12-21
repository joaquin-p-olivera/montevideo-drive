import { masonryWeather } from './masonry.js';
import * as THREE from 'three';

// Share the facade samplers with the main city. Colour and data maps must
// never share a colour space, even if they reference the same source image.
const tiles = new Map();
export function loadTiled(name, srgb = true) {
  const key = name + ':' + srgb;
  if (!tiles.has(key)) {
    const t = new THREE.TextureLoader().load(`./textures/${name}_1k.jpg`, undefined, undefined, () =>
      console.warn('[world] texture missing', name)
    );
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    tiles.set(key, t);
  }
  return tiles.get(key);
}

export const railingGlass = 0xb9c3cf;
export const GRILLE = Symbol('vertical grille'),
  RAIL = Symbol('horizontal rail');
export const PLASTER = 1,
  BRICK = 2,
  TIMBER = 3,
  METAL = 4,
  STONE = 5,
  SHUTTER = 6,
  SLIP_TILE = 7,
  CORRUGATED = 8;

// Keep a single draw for all opaque details. Surface data per instance is
// (finish, horizontal origin in metres, bottom height above local datum).
export function exteriorMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    map: loadTiled('clay_plaster_diff'),
    normalMap: loadTiled('clay_plaster_nor', false),
    roughness: 0.88,
  });
  const brick = loadTiled('brick_wall_02_diff');
  const relief = loadTiled('brick_wall_02_nor', false);
  mat.onBeforeCompile = (shader) => {
    masonryWeather(shader);
    shader.uniforms.brickColor = { value: brick };
    shader.uniforms.brickNormal = { value: relief };
    shader.vertexShader =
      `
      #ifdef STREET_SHELTER
        attribute vec4 shelter;
        varying vec4 vShelter;
      #endif
    ` +
      'attribute vec3 finishData; varying vec3 vFinish; varying vec2 vPanel;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
        #include <uv_vertex>
        vec3 sizeM = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        // Undo the vertical shear in the UVs. Plumb walls keep level
        // mortar courses and a common moisture datum below a sloping roof.
        float rise=instanceMatrix[0].y;
        bool chord=abs(instanceMatrix[1].x)+abs(instanceMatrix[1].z)<.00001;
        if(chord) sizeM.x=length(instanceMatrix[0].xz);
        vec2 span = abs(normal.x)>.5 ? sizeM.zy : (abs(normal.y)>.5 ? sizeM.xz : sizeM.xy);
        vec2 metres = uv*span + finishData.yz;
        if(chord && abs(normal.y)<.5) metres.y+=rise*position.x;
        #ifdef STREET_SHELTER
          vShelter=vec4(metres.x-shelter.x,shelter.y,shelter.z-metres.y,shelter.w*abs(normal.z));
        #endif
        vMapUv = metres*.5;
        vNormalMapUv = vMapUv;
        vFinish = vec3(finishData.x,metres.y,uv.y);
        // Keep the long axis of the boards parallel to the grain.
        vPanel = span.x>span.y ? vec2(uv.y,1.) : vec2(uv.x,0.);

      `
      );
    shader.fragmentShader =
      `
      #ifdef STREET_SHELTER
        varying vec4 vShelter;
      #endif
      varying vec3 vFinish; varying vec2 vPanel;
      uniform sampler2D brickColor, brickNormal;
    ` +
      shader.fragmentShader
        .replace('#include <color_fragment>', '')
        .replace(
          '#include <map_fragment>',
          `
      #include <color_fragment>
      float finish = floor(vFinish.x+.5);
      vec3 bumpSample = vec3(0.,0.,1.);
      float mineralRough=0.;
      #ifdef MINERAL_SCAN
        vec2 granular=mineralGrain(2.*vMapUv,length(vViewPosition));
      #endif
      float satin = .45;
      float shelterAO=1.;
      if (finish == 1. || finish == 2.) {
        bool masonry = finish == 2.;
        vec3 sampleRGB = masonry ? texture2D(brickColor,vMapUv).rgb : texture2D(map,vMapUv).rgb;
        float luma = dot(sampleRGB,vec3(.213,.715,.072));
        if(masonry) {
          diffuseColor.rgb=firedBrick(diffuseColor.rgb,sampleRGB);
        } else {
          // Broad trowel marks run across panels. Avoid painting a second
          // regular bond on the brick scan, which already has mortar.
          float trowel=texture2D(map,vMapUv*vec2(.67,.85)+vec2(.28,.19)).r;
          float plaster=clamp(.13+5.6*luma+1.28*trowel,.47,1.42);
          float worn=smoothstep(.045,.14,trowel)*(1.-smoothstep(.02,.11,luma));
          diffuseColor.rgb*=plaster*mix(vec3(1.),vec3(.83,.78,.71),worn);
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
        #ifdef STREET_SHELTER
          // Outer corners shed water, while porous paint beneath the
          // projection is sheltered. Reuse both metric weathering samples.
          float fromEnd=abs(vShelter.x)-vShelter.y;
          float below=vShelter.z;
          float depth=vShelter.w;
          float edgeSoft=.055+.22*max(below,0.);
          float under=step(.01,depth)*smoothstep(-.06,.02,below);
          float shade=under*(1.-smoothstep(-edgeSoft,edgeSoft,fromEnd))
                     *(1.-smoothstep(.0,1.36*depth+.16,below));
          shelterAO=1.-.48*shade;
          float trail=under*(1.-smoothstep(.02,.14+.22*runoff,abs(fromEnd)))
                     *(1.-smoothstep(.08,.54+2.6*stain,below));
          float wash=trail*stain*(.23+.18*wallWet);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.47,.37,.28),wash);
        #endif
        bumpSample = (masonry ? texture2D(brickNormal,vMapUv) : texture2D(normalMap,vMapUv)).xyz*2.-1.;
        bumpSample.xy *= masonry ? .96 : .74;
      } else if (finish == 3.) {
        vec2 p = mix(vMapUv.yx,vMapUv,vPanel.y)*2.;
        float warp = texture2D(map,p*vec2(.22,1.3)).r;
        float fibres = texture2D(map,p*vec2(.48,6.5)).r;
        float ring = p.y*72. + 2.2*warp + .44*sin(p.x*4. + p.y*5.);
        float detail = 1.-smoothstep(.23,.58,fwidth(ring));
        float grain = cos(6.2831853*ring)*detail;
        float edge = min(vPanel.x,1.-vPanel.x);
        float bevel = 1.-smoothstep(0.,.052,edge);
        float board=p.y*6.;
        float pitch=max(fwidth(board),.001);
        float seam=(1.-smoothstep(0.,.015+pitch*.6,abs(fract(board+.5)-.5)))*min(1.,.035/pitch);
        float sapwood=.93+.15*wallHash(vec2(floor(board),.6));
        float value = mix(1.,sapwood*(1.-.65*seam),detail)*clamp(.52+warp+2.42*fibres+.12*grain,.57,1.36);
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
        float oxide=resolved*bevel*smoothstep(.09,.21,grain);
        diffuseColor.rgb *= (.83+1.25*grain+.18*bevel)*mix(vec3(1.),vec3(.85,.71,.56),oxide);
        bumpSample.xy = .29*bevel*sign(vPanel.x-.5)*vec2(1.-vPanel.y,vPanel.y);
        satin = mix(.74,clamp(.43-.14*bevel+.3*grain+.19*oxide,.26,.68),resolved);
      } else if (finish == 8.) {
        // Vertical folds in powder-coated sheet. Fade above Nyquist.
        float rib = vMapUv.x*12.;
        float detail = 1.-smoothstep(.18,.5,fwidth(rib));
        float wave = 6.2831853*rib;
        bumpSample.xy = vec2(detail*.52*sin(wave),0.);
        diffuseColor.rgb *= (.87+.16*detail*cos(wave))*(.68+.32*smoothstep(.05,.37,vFinish.z));
        satin=.54;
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
      #ifdef MINERAL_SCAN
        if(finish==1. || finish==5.) {
          mineralRough=mineralCoat(diffuseColor.rgb,granular,finish==5.?1.:.13,vFinish.y);
        } else if(finish==4. || finish==6. || finish==8.) {
          // Broken powder coating is rougher near the ground.
          float fleck=smoothstep(.17,.52,-granular.x)*(1.-smoothstep(.04,.7,vFinish.y));
          diffuseColor.rgb*=1.+.16*granular.y-.29*fleck;
          satin+=.19*fleck;
        }
      #endif
    `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
      #include <roughnessmap_fragment>
      if (finish == 1. || finish == 2.)
        roughnessFactor=clamp(.89-.19*length(bumpSample.xy)-.16*(1.-smoothstep(0.,.75,vFinish.y)),.52,.96);
      if (finish == 1. || finish == 2. || finish == 5.) {
        vec3 point=cameraPosition-vViewPosition*mat3(viewMatrix);
        roughnessFactor+=mineralRough-.22*dampFinish(diffuseColor.rgb,point,vFinish.y,finish==2.?1.:.77);
      }
      if (finish == 3. || finish == 4. || finish == 6. || finish == 8.) roughnessFactor = satin;
    `
        )
        .replace(
          '#include <lights_fragment_end>',
          `
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse*=shelterAO;
    `
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
      #include <metalnessmap_fragment>
      if (finish == 4.) metalnessFactor = .45;
      if (finish == 6. || finish == 8.) metalnessFactor = .24;
    `
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      normal = normalize(tbn * bumpSample);
    `
        );
  };
  return mat;
}
