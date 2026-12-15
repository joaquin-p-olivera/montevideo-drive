// Vary aggregate exposure at a larger scale than the repeating Poly Haven
// textures. Anchor to map metres so the pattern continues across UV seams.
export function pavementFinish(material, curb) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|pavement:' + curb;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.vertexShader = 'varying vec3 vPavement;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vPavement = position;');
    shader.fragmentShader = /* glsl */ `
      varying vec3 vPavement;
      float aggregateHash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
        q += dot(q,q.yzx + 19.19);
        return fract((q.x + q.y)*q.z);
      }
      float aggregate(vec2 p) {
        vec2 i = floor(p), f = smoothstep(vec2(0.),vec2(1.),fract(p));
        return mix(mix(aggregateHash(i),aggregateHash(i+vec2(1.,0.)),f.x),
                   mix(aggregateHash(i+vec2(0.,1.)),aggregateHash(i+1.),f.x),f.y);
      }
    ` + shader.fragmentShader.replace('#include <roughnessmap_fragment>', /* glsl */ `
      #include <roughnessmap_fragment>
      vec2 surface = vPavement.xz ${curb ? '+ vPavement.y * vec2(.7, .9)' : ''};
      float pavingPatch = aggregate(surface*.21) - .5;
      float grit = aggregate(surface*7.) - .5;
      float closeUp = 1. - smoothstep(.035,.13,length(fwidth(surface)));
      float wear = pavingPatch * .24 + grit * .17 * closeUp;
      diffuseColor.rgb *= 1. + wear;
      roughnessFactor = clamp(roughnessFactor - wear*.68, .48, 1.);
    `).replace('#include <normal_fragment_maps>', /* glsl */ `
      #include <normal_fragment_maps>
      // Millimetre-scale relief, filtered out as the road recedes.
      vec3 du = dFdx(-vViewPosition), dv = dFdy(-vViewPosition);
      vec3 a = cross(dv, normal), b = cross(normal, du);
      float area = dot(du, a);
      vec3 grad = dFdx(grit)*a + dFdy(grit)*b;
      normal = normalize(normal - .003 * closeUp * sign(area) * grad / max(abs(area),1.e-8));
    `);
  };
}
