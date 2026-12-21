// The inventory and both LODs already agree on the five fork IDs and the
// centre of each leaf spray. Shape the crown around those limbs instead of
// rounding everything off at the surveyed radius. No new meshes or passes.
const scaffold = /* glsl */ `
  // Use the same root phase as canopy.js. Open a gap on the shorter side
  // of each fork. Keep the lower leaders clear of the street even on a
  // heavily pruned tree. Do this *before* adding the world-space wind.
  float azimuth = spray.w * 2.4;
  vec2 leader = vec2(cos(azimuth),sin(azimuth));
  vec2 crossArm = vec2(-leader.y,leader.x);
  float vigour = .5+.5*arm;
  float lateral = dot(crossArm,spray.xz);
  float terminal = smoothstep(.26,.86,length(spray.xz));
  float skirt = 1.-smoothstep(-.82,.22,spray.y);
  float shoot = sin(dot(spray.xyz,vec3(9.,32.,19.))+lean*4.);
  // Narrow the lateral envelope of a weak branch without flattening
  // every leaf against the same outer cylinder. Preserve interior sprays.
  float apex = smoothstep(-.37,.53,spray.y);
  transformed += .10*(position-spray.xyz)*min(1.,sprayDensity);
  // The last 40 folded cards from secondaryForks have a 1.13x offset
  // from the stem. Anchor those to the upper limbs, carrying forward
  // their distance fade so they vanish by the existing LOD transition.
  #ifdef SOFT_FORKS
    if(gl_VertexID>=464) {
      transformed = (position-1.13*spray.xyz)*(1.57*min(1.,sprayDensity)) +
        vec3(.65*spray.x,.49+.37*spray.y,.65*spray.z);
    }
  #endif
  transformed.xz -= crossArm*lateral*(.18+.26*terminal);
  transformed.xz *= .84+.14*vigour;
  transformed.xz += leader*terminal*(.02+.12*vigour+.03*shoot);
  transformed.y *= .81+.16*vigour;
  transformed.y += (.14*arm+.09*shoot)*(1.-.7*abs(transformed.y));
  transformed.y += skirt*(.27+.035*terminal)-.09*terminal*(1.-vigour)+.13*apex;
  transformed.y = clamp(transformed.y,-1.,1.);
  transformed.xz /= max(1.,length(transformed.xz));
`;

const sprayNormals = /* glsl */ `
  #include <beginnormal_vertex>
  // Light each spray as a little volume. Its lower leaves turn down and
  // the upper leaves face the sky, independent of the card's orientation.
  objectNormal = normalize(.7*objectNormal+1.85*(position-spray.xyz)+vec3(0.,.17,0.));
`;

const pigment = /* glsl */ `
  #include <roughnessmap_fragment>
  // Scan colour x inventory tint x fork colour can push summer foliage
  // almost to pure green. Keep some blue skylight in the dark waxy leaves.
  float leafValue = dot(diffuseColor.rgb,vec3(.24,.68,.08));
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(leafValue),.26);
  diffuseColor.rgb*=mix(vec3(.85,.95,1.17),vec3(1.09,.96,.81),
                         smoothstep(.045,.28,leafValue));
`;

function grow(material, depth) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|scene-forks';
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    const wind = 'float gust=';
    if (!shader.vertexShader.includes(wind)) throw Error('Missing canopy wind stage');
    shader.vertexShader = shader.vertexShader.replace(wind, scaffold + '\n' + wind);
    if (depth) return;
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', sprayNormals);
    // A card's winding has no relation to the radial leaf normals.
    // Keep the outward normal on both faces for the existing shadowed
    // transmission term. Avoid a lighting pop when the camera crosses it.
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <normal_fragment_maps>',
        `
        #include <normal_fragment_maps>
        #ifdef DOUBLE_SIDED
          normal*=faceDirection;
        #endif
      `
      )
      .replace('#include <roughnessmap_fragment>', pigment);
  };
  material.needsUpdate = true;
}

export async function treeStudy({ scene }) {
  const seen = new Set();
  scene.traverse((mesh) => {
    if (mesh.name !== 'tree-crowns' || !mesh.userData.instanceLOD?.near) return;
    if (seen.has(mesh.material)) return;
    seen.add(mesh.material);
    grow(mesh.material, false);
    grow(mesh.customDepthMaterial, true);
  });
}
