import { ShaderChunk } from 'three';

// Asphalt 02 contains a long fissure around u=.12. Blend in an intact
// strip of the same scan before applying the larger street fracture mask.
// Use matching coordinates for albedo, roughness and the tangent normal.
function patchAsphalt(source) {
  for (const chunk of ['map_fragment','roughnessmap_fragment','normal_fragment_maps']) {
    source = source.replace('#include <'+chunk+'>',
      ShaderChunk[chunk].replaceAll('texture2D(', 'asphaltSample('));
  }
  return /* glsl */ `
    vec4 asphaltSample(sampler2D layer, vec2 uv) {
      float repair = 1.-smoothstep(.048,.092,abs(fract(uv.x)-.122));
      return mix(texture2D(layer,uv),texture2D(layer,uv+vec2(.34,.17)),repair);
    }
  ` + source;
}

// Vary aggregate exposure at a larger scale than the repeating Poly Haven
// textures. Anchor to map metres so the pattern continues across UV seams.
export function pavementFinish(material, kind, contact, fractures, size, polish = null) {
  const curb = kind === 'curb';
  const sidewalk = kind === 'sidewalk';
  const paint = kind === 'paint';
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|pavement:' + kind;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uPolish = {value:polish};
    shader.uniforms.uContact = {value:contact};
    shader.uniforms.uStreetSize = {value:size};
    shader.uniforms.uFractures = {value:fractures};
    shader.vertexShader = 'varying vec3 vPavement;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vPavement = position;');
    if (curb) {
      shader.vertexShader = 'attribute float curbLevel; varying float vCurbLevel;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCurbLevel = curbLevel;');
      shader.fragmentShader = 'varying float vCurbLevel;\n' + shader.fragmentShader;
    }
    shader.fragmentShader = /* glsl */ `
      varying vec3 vPavement;
      uniform sampler2D uContact, uFractures, uPolish;
      uniform vec2 uStreetSize;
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
      vec2 eastNorth = vec2(vPavement.x,-vPavement.z);
      vec2 surface = eastNorth ${curb ? '+ vPavement.y * vec2(.7, .9)' : ''};
      float contact = texture2D(uContact,eastNorth/uStreetSize+.5).r;
      float pavingPatch = aggregate(surface*.21) - .5;
      float grit = aggregate(surface*7.) - .5;
      float footprint = length(fwidth(surface));
      float closeUp = 1. - smoothstep(.035,.13,footprint);
      float grain = (aggregate(surface*51.)-.5)*(1.-smoothstep(.008,.047,footprint));
      float wear = pavingPatch*.48 + grit*.31*closeUp + grain*.47;
      // Dust in depressions and along the toe of the curb. Use the same
      // field on both sides of the seam without displacing geometry.
      float dust = smoothstep(.015,.48,contact)*(.73+.55*grit+.33*pavingPatch);
      diffuseColor.rgb *= mix(vec3(1.),vec3(.87,.75,.61),dust);
      float relief = .003*grit+.0012*grain;
      diffuseColor.rgb *= (1.+wear)*(1.-contact*${curb ? '.34' : '.86'});
      roughnessFactor = clamp(roughnessFactor-wear*.53,.48,1.);
      ${sidewalk ? `
        // Six square tiles per 1.85 m. Respect the separately surveyed
        // Rambla bands and keep the original Solano grout from world.js.
        vec2 cell = paving*6.;
        vec2 px = max(fwidth(cell),vec2(.001));
        vec2 edge = abs(fract(cell+.5)-.5);
        vec2 joint = (1.-smoothstep(vec2(0.),px*.7+.027,edge))*min(vec2(1.),.075/px);
        float groove = max(joint.x,joint.y);
        float tile = aggregateHash(floor(cell))-.5;
        float nearby = 1.-smoothstep(.1,.43,max(px.x,px.y));
        vec2 ribs = abs(fract(cell*3.+.5)-.5);
        float scoring = 1.-smoothstep(.01,.05+max(px.x,px.y),min(ribs.x,ribs.y));
        if (vRambla < .5) {
          diffuseColor.rgb *= (1.+.29*tile*nearby)*(1.-(strip ? .18 : .52)*groove-.21*scoring*nearby);
          roughnessFactor = clamp(roughnessFactor+.13*tile*nearby,.55,1.);
          float chipped=smoothstep(.08,.48,grit+.46*grain+.35*tile);
          diffuseColor.rgb *= 1.-.28*groove*chipped;
          relief -= .003*chipped*groove;
          relief -= .004*groove+.0015*scoring*nearby;
        }
      ` : curb ? `
        float pits = smoothstep(.14,.43,grain+.3*grit);
        diffuseColor.rgb *= (1.-.46*pits)*vec3(.96,.94,.92);
        float lip = smoothstep(.87,.99,vCurbLevel);
        float dirt = 1.-smoothstep(.02,.66,vCurbLevel+.24*grit);
        diffuseColor.rgb *= 1.+.36*lip-.49*dirt;
        relief -= .002*pits+.006*lip;
      ` : `
        // One world-space fracture field passes through both road
        // materials and the paint. Vary its intensity across the block.
        float crack = texture2D(uFractures,surface/16.).r;
        crack *= .66+.34*smoothstep(-.32,.21,pavingPatch);
        float stain = smoothstep(.03,.39,aggregate(surface*.73)-.5+.24*grit);
        diffuseColor.rgb *= (1.-.76*crack)*(1.-.24*stain);
        ${!paint ? `
          float track=texture2D(uPolish,eastNorth/uStreetSize+.5).r;
          track*=clamp(.72+pavingPatch+.32*grit,.12,1.);
          diffuseColor.rgb *= (1.-.20*track)*mix(vec3(1.),vec3(1.08,.96,.84),stain*.45);
          roughnessFactor-=.18*track;
          relief-=.0018*track;
        ` : ''}
        relief -= .006*crack;
        roughnessFactor = clamp(roughnessFactor+.15*crack-.13*stain,.46,1.);
        ${kind === 'road_concrete' ? `
          // Modulate both the roughness and the normal from aggregate
          // in the concrete scan, in addition to the fine normal map.
          float chips = clamp((sampledDiffuseColor.g-.17)*3.,-.4,.5);
          roughnessFactor = clamp(roughnessFactor-.24*chips,.51,1.);
          relief += .0024*chips;
        ` : ''}
        ${paint ? `
          float flake = smoothstep(.12,.41,grain+grit*.56+pavingPatch*.31);
          diffuseColor.rgb *= .87-.65*flake;

        ` : ''}
      `}
    `).replace('#include <normal_fragment_maps>', /* glsl */ `
      #include <normal_fragment_maps>
      // Millimetre-scale relief, filtered out as the road recedes.
      vec3 du = dFdx(-vViewPosition), dv = dFdy(-vViewPosition);
      vec3 a = cross(dv, normal), b = cross(normal, du);
      float area = dot(du, a);
      vec3 grad = dFdx(relief)*a + dFdy(relief)*b;
      normal = normalize(normal - closeUp * sign(area) * grad / max(abs(area),1.e-8));
      ${paint ? 'if (flake>.82 || crack>.43) discard;' : ''}
    `);
    if (kind === 'road') shader.fragmentShader = patchAsphalt(shader.fragmentShader);
  };
}
