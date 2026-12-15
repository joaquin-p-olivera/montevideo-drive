import * as THREE from 'three';

// Displace the same vertices in the colour and sun depth passes. Evaluate
// phase in world metres so the near/far transition doesn't restart a gust.
export const canopyTime={value:0};
export function animateCrown(mesh) {
  const m=mesh.material;
  const depth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map:m.map,
    alphaTest:m.alphaTest,side:THREE.DoubleSide});
  mesh.customDepthMaterial=depth;
  function sway(shader){
    shader.uniforms.canopyTime=canopyTime;
    shader.vertexShader='uniform float canopyTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 leafWorld=(instanceMatrix*vec4(position,1.)).xyz;
      float gust=sin(dot(leafWorld.xz,vec2(.37,.24))+canopyTime*1.47);
      float flutter=sin(dot(leafWorld,vec3(2.2,.85,.56))+canopyTime*3.6);
      float flex=smoothstep(-.95,.88,position.y);
      vec3 wind=vec3(.034*gust+.011*flutter,.006*flutter,.019*gust)*(.24+.76*flex);
      mat3 basis=mat3(instanceMatrix);
      transformed+=transpose(basis)*wind/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
    `);
  }
  depth.onBeforeCompile=sway;
  m.onBeforeCompile=shader=>{
    sway(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      #if NUM_DIR_LIGHTS > 0
        // Backlit leaf transmission, attenuated by the canopy's own AO.
        float forwardScatter=pow(max(dot(-normalize(vViewPosition),directionalLights[0].direction),0.),4.);
        float backlit=max(-dot(normal,directionalLights[0].direction),0.);
        outgoingLight+=diffuseColor.rgb*vec3(.92,1.,.52)*directionalLights[0].color*
          (.028+.14*forwardScatter)*(.38+.62*backlit);
      #endif
      #include <opaque_fragment>
    `);
  };
}
