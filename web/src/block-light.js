import * as THREE from 'three';

// The roof raster is north-first, in absolute metres. Store the fraction of
// diffuse sky blocked at the pavement, at 8 m and at 24 m above it. Horizon
// weighting for a horizontal Lambertian receiver is sin(elevation)^2.
export function skyObstruction({ nx, ny, cell, height, roofTop }) {
  const data = new Uint8Array(nx * ny * 4);
  const directions = [];
  for (let j = 0; j < 8; j++) {
    const dx = Math.round(Math.cos((j * Math.PI) / 4)),
      dy = Math.round(Math.sin((j * Math.PI) / 4));
    directions.push([dx, dy, cell * cell * (dx * dx + dy * dy)]);
  }
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const i = y * nx + x;
      let low = 0,
        middle = 0,
        high = 0;
      for (const [dx, dy, step2] of directions) {
        let a = 0,
          b = 0,
          c = 0;
        for (let k = 1; k <= 16; k += k < 4 ? 1 : 2) {
          const u = x + dx * k,
            v = y + dy * k;
          if (u < 0 || v < 0 || u >= nx || v >= ny) break;
          const h = roofTop[v * nx + u] - height[i];
          if (h <= 0) continue;
          const d2 = k * k * step2;
          a = Math.max(a, (h * h) / d2);
          if (h > 8) b = Math.max(b, (h - 8) ** 2 / d2);
          if (h > 24) c = Math.max(c, (h - 24) ** 2 / d2);
        }
        low += a / (1 + a);
        middle += b / (1 + b);
        high += c / (1 + c);
      }
      data[4 * i] = Math.round((low * 255) / 8);
      data[4 * i + 1] = Math.round((middle * 255) / 8);
      data[4 * i + 2] = Math.round((high * 255) / 8);
      data[4 * i + 3] = THREE.MathUtils.clamp(Math.round(height[i] * 4), 0, 255);
    }
  const texture = new THREE.DataTexture(data, nx, ny);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const ambient = /* glsl */ `
  vec3 blockEye = vViewPosition * mat3(viewMatrix);
  vec3 blockPos = cameraPosition - blockEye;
  vec3 blockNormal = normal * mat3(viewMatrix);
  vec3 blockFacing = normalize(vNormal) * mat3(viewMatrix) * (gl_FrontFacing ? 1. : -1.);
  vec2 horizonUV = (blockPos.xz + blockFacing.xz*blockInset)/blockSize + .5;
  vec4 horizon = texture2D(blockSky,horizonUV);
  float altitude = max(0.,blockPos.y-horizon.a*63.75);
  float enclosure = mix(horizon.r,horizon.g,clamp(altitude/8.,0.,1.));
  enclosure = mix(enclosure,horizon.b,smoothstep(8.,24.,altitude));
  enclosure *= 1.-smoothstep(24.,54.,altitude);
  // Keep the lighting lookup stable across normal-map grains. The
  // sample slightly in front of a wall is on the street side of the grid.
  vec4 localLight=texture2D(blockLight,horizonUV);
  float foliage=localLight.a*(1.-smoothstep(2.,10.,altitude));
  float openSky=(1.-.75*enclosure)*(1.-.63*foliage);
  float vertical=1.-max(blockFacing.y,0.);
  // Smooth the secondary return over the pavement in front of a facade.
  // A horizontal soffit sees more of this patch than a vertical wall.
  float down=max(0.,-blockFacing.y);
  float facingGround=.5*(1.-blockFacing.y);
  // Horizontal pavement already has its irradiance sample. Only spread
  // the footprint for surfaces that can actually see the ground.
  vec3 streetReturn=localLight.rgb;
  vec3 crossBounce=vec3(0.);
  // Integrate a broader patch in front of vertical walls. At higher
  // floors the footprint of the diffuse lobe spreads along the street.
  if(vertical>.25 && altitude<18.) {
    vec2 tangent=vec2(-blockFacing.z,blockFacing.x);
    vec2 span=tangent*min(5.,2.+.3*altitude)/blockSize;
    vec2 patchUV=horizonUV+blockFacing.xz*3.6/blockSize;
    vec4 front=texture2D(blockLight,patchUV);
    vec4 leftPatch=texture2D(blockLight,patchUV-span);
    vec4 rightPatch=texture2D(blockLight,patchUV+span);
    // Weight the same three irradiance samples by the unoccluded
    // portion of street each can see. Keep the colour of the open side.
    vec3 weights=vec3(.46,.27,.27)*(1.-.62*vec3(front.a,leftPatch.a,rightPatch.a));
    weights/=dot(weights,vec3(1.));
    streetReturn=weights.x*front.rgb+weights.y*leftPatch.rgb+weights.z*rightPatch.rgb;
    // Approximate light from a sunny opening along a shaded street.
    // Keep each patch's wall colour and suppress it under intervening
    // foliage. The receiver attenuates the return at the wall foot.
    vec3 spill=max(vec3(0.),streetReturn-localLight.rgb);
    float leaves=.5*front.a+.25*(leftPatch.a+rightPatch.a);
    crossBounce=spill*(.18+.32*enclosure)*(1.-.73*leaves);
    // Cool reflected skylight under foliage and warm pavement return
    // under balconies. Occlusion applies to indirect light only.
    float shelter=foliage*vertical*(1.-smoothstep(2.,8.,altitude));
    openSky*=1.-.21*shelter;
    crossBounce+=vec3(.041,.052,.032)*shelter*leaves;
    // Deep eaves receive a warm return but see little overhead sky.
    openSky*=1.-down*(.31+.28*enclosure);
  }
  float groundReach=1.-smoothstep(1.5,18.,altitude);
  float toe=(1.-smoothstep(.0,1.25,altitude))*vertical;
  // Attenuate only skylight. Keep direct shadows, street lamps and
  // storefront emission independent of the indirect lighting estimate.
  reflectedLight.indirectDiffuse *= (.16+.84*openSky)*(1.-.36*toe-.15*toe*toe*toe);
  float blockContact=1.-smoothstep(.02,.32,altitude);
  float blockJoint=blockContact*vertical*(1.-.72*blockNight);
  reflectedLight.indirectDiffuse*=1.-.31*blockJoint;
  reflectedLight.indirectSpecular *= (.27+.73*openSky)*(1.-.22*blockJoint);
  vec3 blockBounce=blockSun*localLight.rgb*(.064+.36*vertical);
  // Ground return on shaded fronts. Cooler under a canopy, warmer on
  // sunny paving. The horizon suppresses this term in enclosed courtyards.
  vec3 returnTint=mix(vec3(.109,.093,.075),vec3(.047,.059,.041),foliage);
  blockBounce+=returnTint*vertical*openSky*(1.-blockNight);
  blockBounce+=blockSun*localLight.rgb*vertical*.12*(1.-openSky);
  blockBounce+=blockSun*((.39+.18*enclosure)*streetReturn+.51*returnTint*openSky)*facingGround;
  blockBounce+=returnTint*.38*down*openSky*(1.-blockNight);
  blockBounce+=blockSun*crossBounce*vertical;
  // A small cool sky component remains in deep night shadows. Avoid
  // raising the black level of the road or the contact at the curb.
  blockBounce+=vec3(.005,.007,.012)*blockNight*vertical*(1.-openSky);
  reflectedLight.indirectDiffuse += diffuseColor.rgb*blockBounce*groundReach*(1.-.54*toe);

`;

const reflection = /* glsl */ `
  #ifdef ARCHITECTURAL_GLASS
    float reflectionEnd=65.;
    float reflectionStart=23.;
  #else
    float reflectionEnd=42.;
    float reflectionStart=17.;
  #endif
  if (blockCoverage>.01 && length(blockEye)<reflectionEnd) {
    vec3 viewRay = normalize(blockEye);
    vec3 reflected = reflect(-viewRay,blockNormal);
    // Project onto a sphere around the capture point. A fixed ray length
    // over-rotates the reflection on windows far from the probe.
    vec3 offset = blockPos-blockOrigin;
    float radius = max(16.,length(offset)+3.);
    float along = dot(offset,reflected);
    float travel = sqrt(along*along+radius*radius-dot(offset,offset))-along;
    vec3 lookup = offset+travel*reflected;
    // Explicit minimum footprint in the 256 px probe. An implicit LOD
    // bias still falls back to level zero on large flat panes and flickers
    // as fine reflected mullions slide past the pixel centres.
    float footprint=smoothstep(6.,36.,length(blockEye));
    vec3 image = textureLod(blockReflection,lookup,blockBlur+.92*footprint).rgb;
    #ifdef BLEND_STREET
      if(streetBlend<1.){
        // Reproject each cube from its own centre to keep nearby
        // reflected mullions attached to their side of the street.
        vec3 oldOffset=blockPos-previousOrigin;
        float oldRadius=max(16.,length(oldOffset)+3.);
        float k=dot(oldOffset,reflected);
        float t=sqrt(k*k+oldRadius*oldRadius-dot(oldOffset,oldOffset))-k;
        vec3 oldImage=textureLod(previousStreet,oldOffset+t*reflected,blockBlur+.92*footprint).rgb;
        image=mix(oldImage,image,smoothstep(0.,1.,streetBlend));
      }
    #endif
    float glancing = pow(1.-clamp(dot(viewRay,blockNormal),0.,1.),4.);
    float visibility = (1.-smoothstep(reflectionStart,reflectionEnd,length(blockEye))) * blockCoverage;
    float amount = visibility * (.39+.46*glancing) * (1.-.48*blockNight);
    #ifdef CAR_COAT
      // Clear coat reflects more toward the grazing shoulder. Retain
      // more of the base paint over dull, dusty rocker panels.
      amount*=mix(.64,1.52,glancing)*(1.-.48*smoothstep(.29,.61,roughnessFactor));
    #endif
    // A dusty pane reflects less detail at normal incidence.
    amount*=1.-.34*roughnessFactor*(1.-glancing);
    outgoingLight = mix(outgoingLight,image,amount);
  }
`;

export function lightBlock(material, uniforms, kind) {
  material.userData.liveSky = true;
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  // Restrict the second sampler to materials with room on WebGL2.
  const blend = !!uniforms.streetBlend && ['glass', 'paint', 'window'].includes(kind);
  material.customProgramCacheKey = () => key + '|block-light:' + kind + ':' + blend;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader =
      `
      uniform sampler2D blockSky, blockLight;
      uniform vec3 blockSun;
      uniform vec2 blockSize;
      uniform float blockNight, blockInset;
    ` + shader.fragmentShader.replace('#include <aomap_fragment>', ambient + '\n#include <aomap_fragment>');
    if (kind === 'trunk') {
      // Use the real instance base on slopes rather than the raster height.
      shader.vertexShader =
        'varying float aboveRoot;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
        #include <begin_vertex>
        aboveRoot = position.y*length(instanceMatrix[1].xyz)-.2;
      `
        );
      shader.fragmentShader =
        'varying float aboveRoot;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        diffuseColor.rgb*=mix(vec3(.52,.46,.38),vec3(1.),smoothstep(.04,.95,aboveRoot));
      `
        );
      return;
    }
    if (kind === 'matte' || kind === 'leaves') return;
    const coverage = {
      shop: '(1.-planarCoverage)*.74',
      wall: 'facadeWin*mix(.69,.88,facadeShop)',
      glass: '.62',
      paint: '.42',
      window: '.89',
      panel: 'panelGlass*.89',
    }[kind];
    shader.fragmentShader =
      `
      ${kind === 'paint' ? '#define CAR_COAT' : ''}
      ${['shop', 'panel', 'window', 'wall'].includes(kind) ? '#define ARCHITECTURAL_GLASS' : ''}
      ${blend ? '#define BLEND_STREET\n uniform samplerCube previousStreet; uniform vec3 previousOrigin; uniform float streetBlend;' : ''}
      uniform samplerCube blockReflection;
      uniform vec3 blockOrigin;
    ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      float blockCoverage = ${coverage};
      float blockBlur = ${kind === 'paint' ? '1.15 + 2.*roughnessFactor' : '.48 + 2.6*roughnessFactor'};
      ${
        kind === 'glass'
          ? `
        // Absorb the bright sky behind the laminated pane. The local
        // reflection still contributes most at grazing incidence.
        outgoingLight*=vec3(.28,.25,.25);
      `
          : ''
      }
      ${reflection}
      ${
        kind === 'window' || kind === 'panel'
          ? `
        // Tinted architectural glazing attenuates the saturated sky probe,
        // retaining silhouettes across the street.
        if(blockCoverage>.0) {
          outgoingLight *= vec3(.84,.73,.75);
          outgoingLight = mix(outgoingLight,vec3(dot(outgoingLight,vec3(.2126,.7152,.0722))),.44);
        }
      `
          : ''
      }
      ${
        kind === 'glass'
          ? `
        outgoingLight=mix(outgoingLight,vec3(dot(outgoingLight,vec3(.2126,.7152,.0722))),.36);
        #ifdef USE_COLOR
          outgoingLight*=mix(vColor.rgb,vec3(1.),.24);
        #endif
      `
          : ''
      }
      #include <opaque_fragment>
    `
      );
  };
}
