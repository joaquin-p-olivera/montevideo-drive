import * as THREE from 'three';

// Displace the same vertices in the colour and sun depth passes. Evaluate
// phase in world metres so the near/far transition doesn't restart a gust.
import { canopyTime } from './canopy-time.mjs';
export { canopyTime };
// Use the player eye even in depth passes, which have a light camera.
export const canopyEye = { value: new THREE.Vector3() };
export function animateCrown(mesh) {
  const m = mesh.material;
  const palm = mesh.name === 'palm-crowns';
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: m.map,
    alphaTest: m.alphaTest,
    side: THREE.DoubleSide,
  });
  mesh.customDepthMaterial = depth;
  function sway(shader) {
    shader.uniforms.canopyTime = canopyTime;
    shader.uniforms.canopyEye = canopyEye;
    if (!palm) {
      // Share branch density with the shadow caster, avoiding a second
      // texture lookup or alpha noise that changes as the camera moves.
      const varyings = 'varying float sprayDensity;\n#ifdef SOFT_FORKS\n varying vec2 leafLight;\n#endif\n';
      shader.vertexShader = varyings + shader.vertexShader;
      shader.fragmentShader =
        varyings +
        shader.fragmentShader.replace(
          '#include <alphatest_fragment>',
          `
          diffuseColor.a*=sprayDensity;
          #include <alphatest_fragment>
          #ifdef SOFT_FORKS
            // Keep the crown colour and shadow silhouettes in agreement.
            // Stems are denser and cooler, young tips catch warmer light.
            float lamina=1.-smoothstep(.35,.96,diffuseColor.a);
            diffuseColor.rgb*=mix(vec3(.64,.74,.77),vec3(1.39,1.21,.92),leafLight.x);
            diffuseColor.rgb*=1.+.22*leafLight.y+.16*lamina;
          #endif
        `
        );
    }
    shader.vertexShader =
      (palm ? '' : 'attribute vec4 spray; uniform vec3 canopyEye;\n') +
      'uniform float canopyTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec3 leafWorld=(instanceMatrix*vec4(position,1.)).xyz;
      // Survey coordinates provide a stable asymmetric shape per tree,
      // shared by depth and colour, including on LOD changes.
      float lean = sin(dot(instanceMatrix[3].xz,vec2(.51,.84)));
      ${
        palm
          ? ''
          : `
        // Move a whole cluster with its supporting limb. Shrink some
        // sprays around their own centre, opening gaps at different forks
        // on each tree without stretching the cutout across the opening.
        float arm=sin(2.4*spray.w+lean*4.);
        float outerFork=smoothstep(.38,.9,length(spray.xyz));
        sprayDensity=1.04+outerFork*(.12*arm-.19);
        transformed=spray.xyz+(position-spray.xyz)*(.94+.095*arm);
        #ifdef SOFT_FORKS
          // Only the near mesh has vertices after the 40 folded primary
          // sprays (6 each). Retract the extra leaves towards the branch
          // rather than losing 96 sprays at the 85 metre swap.
          float rangeToTree=length(instanceMatrix[3].xyz-canopyEye);
          // Fan whole sprays from their common fork. The low skirt has a
          // drooping tip, the leaders lift above it. A fixed tree seed
          // keeps the silhouette in place across views and sun shadows.
          float bud=sin(dot(spray.xyz,vec3(14.,7.,23.))+lean*6.);
          float reach=length(spray.xz);
          float edgeLeaf=smoothstep(.31,.94,reach);
          float lift=smoothstep(-.58,.78,spray.y);
          vec3 tip=transformed-spray.xyz;
          transformed.xz+=spray.xz*(.13-.09*lift+.10*bud)+tip.xz*.12;
          transformed.y+=.15*lift+.11*bud-.20*edgeLeaf*(1.-lift)
                         -.32*dot(spray.xz,tip.xz);
          sprayDensity*=1.07+.055*bud;
          leafLight=vec2(clamp(.08+.45*lift+.33*edgeLeaf+.17*bud,0.,1.),bud);
          // Lift the centre of a folded leaf cluster and curl its two
          // edges. Use its actual UV so both depth and colour agree.
          transformed.y+=.061*(1.-4.*(uv.x-.5)*(uv.x-.5))*(uv.y-.48);
          if(gl_VertexID>=240) {
            float start=gl_VertexID>=464 ? 27. : 53.;
            float shrink=smoothstep(start,83.,rangeToTree);
            transformed=mix(transformed,spray.xyz,shrink);
            sprayDensity*=1.-shrink*shrink;
          }
        #endif
        transformed.xz*=.94+.13*arm;
        transformed.xz+=vec2(lean,.52*lean)*(.09*position.y);
        transformed.y+=.16*arm*(1.-abs(position.y))-.095*dot(spray.xz,spray.xz);
        transformed.y=clamp(transformed.y,-1.,1.);
        transformed.xz/=max(1.,length(transformed.xz));
      `
      }
      float gust=sin(dot(leafWorld.xz,vec2(.37,.24))+canopyTime*1.47);
      float flutter=sin(dot(leafWorld,vec3(2.2,.85,.56))+canopyTime*3.6);
      float flex=smoothstep(-.95,.88,position.y);
      vec3 wind=vec3(.034*gust+.011*flutter,.006*flutter,.019*gust)*(.24+.76*flex);
      // Limit high-frequency motion to exposed sprays. Interior leaves
      // still follow the slower movement of the branch.
      float exposed=smoothstep(.34,.97,length(position));
      wind*=.61+.39*exposed;
      wind.y+=.014*flutter*flex*exposed;
      mat3 basis=mat3(instanceMatrix);
      ${
        palm
          ? `
        // UV.y follows the rachis. Anchor the petiole and let the
        // blade twist about its spine as the gust crosses the avenue.
        float tip=uv.y*uv.y;
        transformed.y+=tip*.12*sin(lean*5.+position.x*1.9+position.z*3.1);
        wind=tip*vec3(.117*gust+.026*flutter,
            .046*gust+.043*(uv.x-.5)*flutter,.073*gust);
      `
          : ''
      }
      transformed+=transpose(basis)*wind/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
    `
      );
  }
  // Shader source contains a palm-specific displacement in both passes.
  depth.customProgramCacheKey = () => 'foliage-depth-' + palm;
  m.customProgramCacheKey = () => 'foliage-colour-' + palm;
  depth.onBeforeCompile = sway;
  m.onBeforeCompile = (shader) => {
    sway(shader);
    // Tap the existing directional light after cascade blending and shadow
    // comparison. The unshadowed sun colour made leaves glow inside shade.
    const loop = THREE.ShaderChunk.lights_fragment_begin;
    const start = loop.indexOf('getDirectionalLightInfo(');
    const direct = loop.indexOf('RE_Direct( directLight,', start);
    if (start < 0 || direct < 0) throw Error('Missing directional light for foliage');
    const transmission = /* glsl */ `
      {
        float forwardScatter=pow(max(dot(-geometryViewDir,directLight.direction),0.),4.);
        float backlit=max(-dot(geometryNormal,directLight.direction),0.);
        float wrap=1.-abs(dot(geometryNormal,directLight.direction));
        float veins=smoothstep(.34,.96,diffuseColor.a);
        // Light passing through the thin edges stays yellow-green.
        reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.08,1.,.49)*directLight.color*
          (.052*wrap+.16*backlit+.34*forwardScatter*(.26+.74*backlit))*(1.34-.34*veins);
      }
    `;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_begin>',
      loop.slice(0, direct) + transmission + loop.slice(direct)
    );
  };
}
